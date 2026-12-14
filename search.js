// Murello Estate search. Runs in the browser on what the signed-in person already loaded;
// nothing is sent anywhere. Understands everyday words ("lawyer" finds the attorney),
// small typos ("insurence"), plurals and possessives, and ranks the best matches first.
(function (root) {
  'use strict';

  // Words that carry no meaning in a search like "where is dad's will".
  var STOP = ('a an the of to for in on at by is are was were be been it its this that these those ' +
    'where who whom whose what which when how why do does did done we i me my our ours your you ' +
    'he she him her his hers they them their there here and or with without any all some about ' +
    'find show tell give get got can could should would need want know look looking ' +
    'please has have had from into up out much many').split(/\s+/);
  // "Dad" and "Mom" help ranking but are never required: nearly everything here is theirs.
  var SOFT = ['dad', 'mom', 'father', 'mother', 'parent', 'parents', 'pop', 'pops'];

  // Everyday words that mean the same thing here. Each group is matched as one idea.
  var GROUPS = [
    ['attorney', 'lawyer', 'legal', 'counsel', 'law'],
    ['accountant', 'cpa', 'bookkeeper', 'tax preparer'],
    ['home', 'house', 'property', 'residence', 'condo', 'cabin', 'cottage', 'place', 'real estate'],
    ['insurance', 'policy', 'coverage', 'insurer', 'carrier', 'insured'],
    ['will', 'testament'],
    ['poa', 'power of attorney'],
    ['doctor', 'physician', 'dr', 'medical', 'health'],
    ['car', 'auto', 'vehicle', 'truck'],
    ['bank', 'checking', 'savings', 'account', 'credit union'],
    ['education', '529', 'college', 'school', 'tuition'],
    ['grandkid', 'grandchild', 'grandchildren', 'grandson', 'granddaughter', 'kid', 'kids'],
    ['deed', 'title'],
    ['key', 'keys', 'lockbox'],
    ['safe', 'vault', 'safe deposit box', 'lockbox'],
    ['funeral', 'burial', 'cemetery', 'memorial', 'obituary', 'buried', 'cremation'],
    ['mortgage', 'loan', 'lender', 'heloc'],
    ['phone', 'cell', 'mobile', 'number'],
    ['value', 'worth', 'price', 'estimated'],
    ['agent', 'broker', 'advisor', 'adviser', 'planner'],
    ['executor', 'executrix', 'personal representative'],
    ['beneficiary', 'beneficiaries', 'heir', 'heirs', 'inherit', 'inheritance'],
    ['trustee', 'successor'],
    ['email', 'gmail', 'mail'],
    ['password', 'login', 'passcode', 'pin'],
    ['premium', 'payment', 'bill', 'due'],
    ['ira', 'retirement', '401k', '401(k)', 'pension', 'annuity'],
    ['stock', 'brokerage', 'investment', 'investments', 'fund', 'funds'],
    ['manager', 'tenant', 'tenants', 'renter', 'rent'],
    ['utility', 'utilities', 'electric', 'gas', 'water', 'internet'],
    ['wish', 'wishes', 'want', 'wants'],
    ['original', 'copy', 'copies', 'scan', 'scanned', 'paper', 'papers']
  ];

  function stem(w) {
    w = String(w).toLowerCase().replace(/[’']/g, '');
    if (w.length > 4 && /ies$/.test(w)) return w.slice(0, -3) + 'y';
    if (w.length > 3 && /s$/.test(w) && !/ss$/.test(w)) return w.slice(0, -1);
    return w;
  }
  function words(text) {
    return String(text || '').toLowerCase().replace(/[$,]/g, '').split(/[^a-z0-9’'()]+/).filter(Boolean).map(stem);
  }

  var SYN = {};
  GROUPS.forEach(function (g) {
    var stems = g.map(function (x) { return x.split(' ').map(stem).join(' '); });
    stems.forEach(function (s) { SYN[s] = (SYN[s] || []).concat(stems.filter(function (o) { return o !== s; })); });
  });

  function lev(a, b, max) {
    if (Math.abs(a.length - b.length) > max) return max + 1;
    var prev = [], i, j;
    for (j = 0; j <= b.length; j++) prev[j] = j;
    for (i = 1; i <= a.length; i++) {
      var cur = [i], best = i;
      for (j = 1; j <= b.length; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (cur[j] < best) best = cur[j];
      }
      if (best > max) return max + 1;
      prev = cur;
    }
    return prev[b.length];
  }

  // How well one query word matches one word of the text (0 = not at all).
  function wordScore(q, w) {
    if (q === w) return 3;
    if (q.length >= 2 && w.indexOf(q) === 0) return 2.2;           // "ins" -> "insurance"
    if (/^\d+$/.test(q) && q.length >= 3 && w.indexOf(q) >= 0) return 2.5; // last 4 digits, years
    if (q.length >= 4 && w.length >= 3 && q.indexOf(w) === 0) return 1.4;
    var max = q.length >= 8 ? 2 : q.length >= 4 ? 1 : 0;
    if (max && q[0] === w[0] && lev(q, w, max) <= max) return 1.2; // small typos (first letter kept)
    return 0;
  }

  // A query word becomes a set of alternatives: itself and its everyday synonyms.
  function expand(tok) {
    var alts = [{ t: tok, w: 1 }];
    (SYN[tok] || []).forEach(function (s) { alts.push({ t: s, w: 0.8 }); });
    // Typo'd words still reach their synonyms: "lawer" -> "lawyer" -> attorney.
    if (!SYN[tok] && tok.length >= 4) {
      Object.keys(SYN).forEach(function (k) {
        if (k.indexOf(' ') < 0 && lev(tok, k, 1) <= 1) {
          alts.push({ t: k, w: 0.75 });
          SYN[k].forEach(function (s) { alts.push({ t: s, w: 0.6 }); });
        }
      });
    }
    return alts;
  }

  // Score a list of query alternatives against one piece of text.
  function textScore(alts, text) {
    var ws = words(text), best = 0;
    if (!ws.length) return 0;
    alts.forEach(function (a) {
      if (a.t.indexOf(' ') >= 0) {                                  // a phrase synonym
        if ((' ' + ws.join(' ') + ' ').indexOf(' ' + a.t + ' ') >= 0) best = Math.max(best, 3 * a.w);
        return;
      }
      ws.forEach(function (w) { var s = wordScore(a.t, w) * a.w; if (s > best) best = s; });
    });
    return best;
  }

  function parse(q) {
    var toks = words(q), need = [], soft = [];
    toks.forEach(function (t) {
      if (STOP.indexOf(t) >= 0) return;
      if (SOFT.indexOf(t) >= 0) { soft.push(t); return; }
      if (need.indexOf(t) < 0) need.push(t);
    });
    // "where is dad" still searches for dad.
    if (!need.length && soft.length) { need = soft; soft = []; }
    return { need: need.map(function (t) { return { t: t, alts: expand(t) }; }),
             soft: soft.map(function (t) { return { t: t, alts: expand(t) }; }) };
  }

  // Search topics (and questions) for q. notes: { topicName: 'short description' }.
  function run(hub, q, notes) {
    var p = parse(q);
    if (!p.need.length) return { full: [], partial: [], topics: [], terms: [], questions: [] };
    notes = notes || {};
    var hits = [];
    (hub.topics || []).forEach(function (t) {
      var topicText = t.name + ' ' + (notes[t.name] || '');
      t.rows.forEach(function (r) {
        var total = 0, got = 0, fields = {};
        function scoreTok(tok, required) {
          var best = 0;
          r.cells.forEach(function (c, i) {
            if (!String(c || '').trim()) return;
            var s = textScore(tok.alts, c) * (i === 0 ? 1.6 : 1);
            // Asking for the column ("beneficiary", "trustee") finds what is in it.
            var hs = t.headers[i] ? textScore(tok.alts, t.headers[i]) * 0.9 : 0;
            if (hs > s) s = hs;
            if (s > 0) fields[i] = Math.max(fields[i] || 0, s);
            if (s > best) best = s;
          });
          var ts = textScore(tok.alts, topicText) * 0.7;
          if (ts > best) best = ts;
          if (best > 0) { total += best; if (required) got++; }
        }
        p.need.forEach(function (tok) { scoreTok(tok, true); });
        p.soft.forEach(function (tok) { scoreTok(tok, false); });
        if (got) hits.push({ topic: t.name, row: r.row, cells: r.cells, headers: t.headers, score: total, got: got, fields: fields });
      });
    });
    var topics = (hub.topics || []).filter(function (t) {
      return p.need.some(function (tok) { return textScore(tok.alts, t.name + ' ' + (notes[t.name] || '')) >= 2.2; });
    }).map(function (t) { return t.name; });
    hits.forEach(function (h) { if (topics.indexOf(h.topic) >= 0) h.score += 1; });
    hits.sort(function (a, b) { return b.score - a.score; });
    var full = hits.filter(function (h) { return h.got === p.need.length; });
    var partial = full.length ? [] : hits.filter(function (h) { return h.got > 0; }).slice(0, 8);

    var qs = [];
    ((hub.questions && hub.questions.rows) || []).forEach(function (r) {
      var c = r.cells, text = (c[3] || '') + ' ' + (c[5] || '');
      var ok = p.need.every(function (tok) { return textScore(tok.alts, text) > 0; });
      if (ok) qs.push(r);
    });

    var terms = [];
    p.need.concat(p.soft).forEach(function (tok) { tok.alts.forEach(function (a) { if (a.t.indexOf(' ') < 0) terms.push(a.t); }); });
    return { full: full, partial: partial, topics: topics, terms: terms, questions: qs,
             password: p.need.some(function (tok) { return /^(password|login|passcode|pin)$/.test(tok.t) || (SYN[tok.t] || []).indexOf('password') >= 0; }) };
  }

  // Split text into [{text, hit}] pieces so the page can mark the matching words safely.
  function pieces(text, terms) {
    var out = [];
    String(text).split(/([A-Za-z0-9’'()$,.]+)/).forEach(function (part) {
      if (!part) return;
      var w = stem(part.replace(/[$,.()]/g, '').replace(/[’']s$/i, ''));
      var hit = /[a-z0-9]/i.test(part) && terms.some(function (t) { return wordScore(t, w) >= 1.2; });
      out.push({ text: part, hit: hit });
    });
    return out;
  }

  root.EstateSearch = { run: run, pieces: pieces, parse: parse, stem: stem };
  if (typeof module !== 'undefined') module.exports = root.EstateSearch;
})(typeof window !== 'undefined' ? window : this);
