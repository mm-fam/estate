(function () {
  'use strict';
  // Everything from the sheet is shown with textContent, never as HTML.
  // The server checks the session and the person's role on every call; hiding a button here is
  // only for tidiness, never the protection.
  var HUB = null;
  var JUST_SIGNED_IN = null;   // { first: bool } right after a sign-in, for the welcome line
  var app = document.getElementById('app');

  /* ---------- small helpers ---------- */
  function el(tag, attrs, kids) {
    var e = document.createElement(tag);
    attrs = attrs || {};
    Object.keys(attrs).forEach(function (k) {
      if (k === 'text') e.textContent = attrs[k];
      else if (k === 'onclick') e.addEventListener('click', attrs[k]);
      else if (k === 'class') e.className = attrs[k];
      else e.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) e.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); });
    return e;
  }
  function clear() { app.replaceChildren(); window.scrollTo(0, 0); }
  var TOKEN_KEY = 'murelloEstateToken';
  function getToken() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function setToken(t) { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (e) {} }
  function errText(e) { return e && e.message ? e.message : String(e); }
  function isAuthError(msg) { return msg.indexOf('AUTH: ') >= 0; }
  function first() { return HUB ? HUB.user.firstName : ''; }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  function ago(ms) {
    if (!ms) return '';
    var m = Math.round((Date.now() - ms) / 60000);
    if (m < 2) return 'just now';
    if (m < 60) return m + ' minutes ago';
    var h = Math.round(m / 60);
    if (h < 24) return h + (h === 1 ? ' hour ago' : ' hours ago');
    var d = Math.round(h / 24);
    if (d < 14) return d + (d === 1 ? ' day ago' : ' days ago');
    return new Date(ms).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
  }

  // Every call is a POST to the backend. text/plain keeps it a "simple" request (no CORS preflight),
  // and the token rides in the body, never in the address.
  function api(action, args) {
    return fetch(window.ESTATE_CONFIG.API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: action, args: args || [] }),
      cache: 'no-store',
      credentials: 'omit',
      referrerPolicy: 'no-referrer'
    }).then(function (res) { return res.json(); }, function () {
      throw new Error('Could not reach Murello Estate. Check your connection and try again.');
    }).then(function (j) {
      if (!j || !j.ok) throw new Error((j && j.error) || 'Something went wrong. Please try again.');
      return j.data;
    });
  }
  // Data calls: the token goes first, always.
  function call(fn, args, ok, fail) {
    api(fn, [getToken()].concat(args || [])).then(ok, function (e) {
      var msg = errText(e);
      if (isAuthError(msg)) { setToken(''); return signIn(msg.slice(msg.indexOf('AUTH: ') + 6)); }
      if (fail) fail(msg); else alertBox(msg);
    });
  }
  // Sign-in calls: no token.
  function callOpen(fn, args, ok) {
    api(fn, args || []).then(ok, function (e) { alertBox(errText(e)); });
  }
  function alertBox(msg) {
    var old = document.getElementById('errbox'); if (old) old.remove();
    var b = el('div', { class: 'err', id: 'errbox', text: msg });
    app.insertBefore(b, app.firstChild); window.scrollTo(0, 0);
    document.querySelectorAll('button[disabled]').forEach(function (x) { if (!x.classList.contains('stay')) x.disabled = false; });
  }
  function looksLikeFullNumber(label, v) {
    if (/phone/i.test(label)) return false;
    return /\d{9,}/.test(String(v).replace(/[\s\-.]/g, ''));
  }
  function topicByName(n) { return HUB.topics.filter(function (t) { return t.name === n; })[0]; }
  function back(fn) { return el('button', { class: 'back', text: '‹ Back', onclick: fn }); }
  function topicNames() { return HUB.topics.map(function (t) { return t.name; }); }

  // A row of tap-to-pick chips. multi: several can be on at once.
  function chips(options, selected, multi, onChange) {
    var sel = (selected || []).filter(Boolean);
    var wrap = el('div', { class: 'chips' });
    function draw() {
      wrap.replaceChildren();
      options.forEach(function (o) {
        var on = sel.indexOf(o) >= 0;
        wrap.appendChild(el('button', { class: 'chip' + (on ? ' on' : ''), type: 'button', 'aria-pressed': on ? 'true' : 'false', text: o, onclick: function () {
          if (multi) { if (on) sel.splice(sel.indexOf(o), 1); else sel.push(o); }
          else sel = on ? [] : [o];
          draw();
          onChange(sel.slice());
        } }));
      });
    }
    draw();
    return wrap;
  }

  function load(then) {
    call('getHub', [], function (h) {
      HUB = h;
      document.getElementById('who').textContent = h.user.firstName;
      document.getElementById('out').hidden = false;
      (then || home)();
    });
  }
  function newCount(tab, statusCol) {
    return tab ? tab.rows.filter(function (r) { return r.cells[statusCol] === 'New'; }).length : 0;
  }

  /* ---------- Sign in with an emailed code ---------- */
  function signIn(msg) {
    HUB = null;
    document.getElementById('who').textContent = '';
    document.getElementById('out').hidden = true;
    clear();
    if (msg) app.appendChild(el('div', { class: 'notice', text: msg }));
    var email = el('input', { type: 'email', placeholder: 'you@example.com', autocomplete: 'email' });
    var go = el('button', { class: 'btn', text: 'Email me a code' });
    function send() {
      var v = email.value.trim();
      if (!v) return alertBox('Please enter your email.');
      go.disabled = true;
      callOpen('requestCode', [v], function (said) { enterCode(v, said); });
    }
    go.addEventListener('click', send);
    email.addEventListener('keydown', function (e) { if (e.key === 'Enter') send(); });
    app.appendChild(el('div', { class: 'card' }, [
      el('h2', { text: 'Sign in' }),
      el('p', { class: 'muted', text: 'Enter the email Mike added for you. We will email you a 6-digit code.' }),
      email, el('div', { class: 'row' }, [go])
    ]));
    email.focus();
  }

  function enterCode(email, said) {
    clear();
    var code = el('input', { type: 'text', class: 'code', inputmode: 'numeric', autocomplete: 'one-time-code', maxlength: '6', placeholder: '••••••' });
    var go = el('button', { class: 'btn', text: 'Sign in' });
    var busy = false;
    function check() {
      var v = code.value.replace(/\D/g, '');
      if (v.length !== 6) return alertBox('Please enter the 6-digit code from the email.');
      if (busy) return;
      busy = true; go.disabled = true;
      api('verifyCode', [email, v]).then(function (res) {
        setToken(res.token);
        JUST_SIGNED_IN = { first: !!res.first };
        load(home);
      }, function (e) { busy = false; alertBox(errText(e)); });
    }
    go.addEventListener('click', check);
    code.addEventListener('keydown', function (e) { if (e.key === 'Enter') check(); });
    code.addEventListener('input', function () { if (code.value.replace(/\D/g, '').length === 6) check(); });
    app.appendChild(el('div', { class: 'card' }, [
      el('h2', { text: 'Check your email' }),
      el('p', { class: 'muted', text: said }),
      el('p', { class: 'muted', text: 'Sent to ' + email + '. It can take a minute, and may land in spam.' }),
      code, el('div', { class: 'row' }, [go, el('button', { class: 'btn ghost', text: 'Use another email', onclick: function () { signIn(); } })])
    ]));
    code.focus();
  }

  /* ---------- Home ---------- */
  function greeting() {
    var n = first();
    if (JUST_SIGNED_IN) return JUST_SIGNED_IN.first ? 'Welcome to Murello Estate, ' + n : 'Welcome back, ' + n;
    var h = new Date().getHours();
    return (h < 12 ? 'Good morning, ' : h < 17 ? 'Good afternoon, ' : 'Good evening, ') + n;
  }
  function adminBadgeCount() {
    return newCount(HUB.inbox, 6) + newCount(HUB.uploads, 6);
  }

  var TOPIC_NOTES = {
    'People and roles': 'Who to call',
    'Legal documents': 'Wills, trust and other legal papers',
    'Homes': 'Deeds, keys, taxes',
    'Trusts and funds': 'Trusts and education funds',
    'Insurance': 'Policies and agents',
    'Accounts and bills': 'Banks and what gets paid',
    'Digital life': 'Phones, email, photos',
    'Wishes': 'What Dad and Mom want'
  };

  var LAST_Q = '';   // the search stays put when you open something and come back

  function home() {
    clear();
    var openQ = HUB.questions ? HUB.questions.rows.filter(function (r) { return r.cells[4] !== 'Answered'; }).length : 0;

    // Search is the heart of the app: results appear as you type.
    var search = el('input', { type: 'search', class: 'super', placeholder: 'Search: lawyer, Marco…',
      autocomplete: 'off', autocapitalize: 'off', spellcheck: 'false', enterkeyhint: 'search', 'aria-label': 'Search Murello Estate' });
    var x = el('button', { class: 'x', type: 'button', 'aria-label': 'Clear search', text: '×' });
    var box = el('div', { class: 'searchbox' }, [el('span', { class: 'glass', 'aria-hidden': 'true', text: '🔍' }), search, x]);

    var quick = el('div', { class: 'quick' });
    if (HUB.canUpload) quick.appendChild(el('button', { class: 'pill', onclick: function () { photo(); } }, ['📷 Send a photo']));
    quick.appendChild(el('button', { class: 'pill', onclick: function () { questions(); } }, ['? Ask',
      openQ ? el('span', { class: 'count', text: String(openQ) }) : null]));
    if (HUB.playbook) quick.appendChild(el('button', { class: 'pill', onclick: function () { playbookHome(); } }, ['📘 Playbook']));
    if (HUB.isAdmin) {
      var n = adminBadgeCount();
      quick.appendChild(el('button', { class: 'pill admin', onclick: panel }, ['⚙ Panel',
        n ? el('span', { class: 'count alert', text: String(n) }) : null]));
    }

    activeRuns().forEach(function (run) { app.appendChild(runBanner(run)); });
    app.appendChild(el('div', { class: 'card welcome' }, [el('h2', { text: greeting() }), box, quick]));
    JUST_SIGNED_IN = null;
    var below = el('div', { class: 'below' });
    app.appendChild(below);

    var timer = null;
    function draw() {
      var q = search.value.trim();
      LAST_Q = search.value;
      x.hidden = !search.value;
      if (q) searchResults(below, q); else topicGrid(below);
    }
    search.addEventListener('input', function () { clearTimeout(timer); timer = setTimeout(draw, 120); });
    search.addEventListener('keydown', function (e) { if (e.key === 'Enter') { clearTimeout(timer); draw(); search.blur(); } });
    x.addEventListener('click', function () { search.value = ''; draw(); search.focus(); });
    search.value = LAST_Q;
    draw();
  }

  function topicGrid(into) {
    var grid = el('div', { class: 'grid' });
    HUB.topics.forEach(function (t) {
      grid.appendChild(el('button', { class: 'tile', onclick: function () { topic(t.name); } }, [
        el('div', { text: t.name }),
        el('div', { class: 'n', text: (TOPIC_NOTES[t.name] ? TOPIC_NOTES[t.name] + ' · ' : '') + t.rows.length + (t.rows.length === 1 ? ' item' : ' items') })
      ]));
    });
    into.replaceChildren(grid);
  }

  // Text with the matching words marked, built from text nodes only (never HTML).
  function marked(text, terms) {
    var f = document.createDocumentFragment();
    EstateSearch.pieces(text, terms).forEach(function (p) {
      f.appendChild(p.hit ? el('mark', { text: p.text }) : document.createTextNode(p.text));
    });
    return f;
  }

  function searchResults(into, q) {
    var r = EstateSearch.run(HUB, q, TOPIC_NOTES);
    var kids = [];
    if (r.password) kids.push(el('div', { class: 'notice', text: 'Passwords are never kept in Murello Estate. Digital life says how the family can get access.' }));
    if (r.topics.length) kids.push(el('div', { class: 'chips' }, r.topics.map(function (n) {
      return el('button', { class: 'chip', type: 'button', text: 'Open ' + n + ' ›', onclick: function () { topic(n); } });
    })));
    var list = r.full.length ? r.full : r.partial;
    if (list.length) kids.push(el('div', { class: 'muted small found', text: r.full.length
      ? r.full.length + (r.full.length === 1 ? ' match' : ' matches')
      : 'No exact match. These come closest:' }));
    list.slice(0, 30).forEach(function (h) { kids.push(hitCard(h, r.terms)); });
    r.questions.forEach(function (row) {
      var c = row.cells;
      kids.push(el('div', { class: 'card hit' }, [
        el('div', { class: 'muted small', text: 'Question · ' + (c[2] || 'General') }),
        el('h3', {}, [marked(c[3] || '', r.terms)]),
        c[4] === 'Answered' ? el('div', { class: 'kv' }, [el('b', { text: (c[6] || 'Answer') + ': ' }), marked(c[5] || '', r.terms)])
                            : el('div', { class: 'muted', text: 'Not answered yet' })
      ]));
    });
    if (!list.length && !r.questions.length) {
      kids.push(el('div', { class: 'card' }, [
        el('p', { class: 'muted', text: 'Nothing about "' + q + '" yet.' }),
        el('div', { class: 'row' }, [el('button', { class: 'btn', text: 'Ask the family', onclick: function () { questions('General', q); } })])
      ]));
    }
    into.replaceChildren.apply(into, kids);
  }

  // One result: what it is, and only the details that matched. Tap to see everything.
  function hitCard(h, terms) {
    var t = topicByName(h.topic);
    var card = el('div', { class: 'card hit' });
    function brief() {
      var shown = Object.keys(h.fields).map(Number).filter(function (i) { return i > 0 && !(hasScan(t, h.row) && h.cells[i] === DOC_MARK); })
        .sort(function (a, b) { return h.fields[b] - h.fields[a]; }).slice(0, 3);
      var filled = h.cells.filter(function (c, i) { return i > 0 && String(c || '').trim(); }).length;
      card.replaceChildren(
        el('div', { class: 'muted small', text: h.topic }),
        el('h3', {}, [marked(h.cells[0] || '(untitled)', terms)]));
      shown.forEach(function (i) {
        card.appendChild(el('div', { class: 'kv' }, [el('b', { text: (h.headers[i] || '') + ': ' }), marked(String(h.cells[i]), terms)]));
      });
      if (hasScan(t, h.row)) card.appendChild(el('div', { class: 'row' }, [docButton(t, h.row, h.cells[0], home, true)]));
      if (filled > shown.length) card.appendChild(el('button', { class: 'more', type: 'button', text: 'Show everything', onclick: full }));
    }
    function full() {
      card.replaceChildren(el('div', { class: 'muted small', text: h.topic }), el('h3', {}, [marked(h.cells[0] || '(untitled)', terms)]));
      h.headers.forEach(function (hd, i) {
        if (i === 0 || !hd || !String(h.cells[i] || '').trim() || (hasScan(t, h.row) && h.cells[i] === DOC_MARK)) return;
        card.appendChild(el('div', { class: 'kv' }, [el('b', { text: hd + ': ' }), marked(String(h.cells[i]), terms)]));
      });
      card.appendChild(el('div', { class: 'row' }, [
        hasScan(t, h.row) ? docButton(t, h.row, h.cells[0], home, true) : null,
        el('button', { class: 'btn ghost small', text: 'Update this', onclick: function () { draft = newDraft(); draft.topic = t.name; pickItem(h.row); } }),
        el('button', { class: 'btn ghost small', text: 'Ask about this', onclick: function () { questions(t.name, h.cells[0] || ''); } }),
        el('button', { class: 'more', type: 'button', text: 'Show less', onclick: brief })
      ]));
    }
    brief();
    return card;
  }

  /* ---------- Scanned documents ---------- */
  // The server swaps each Drive link for this label and lists the rows that have a scan.
  var DOC_MARK = 'Scanned copy';
  function hasScan(t, row) { return !!(t && t.scans && t.scans.indexOf(row) >= 0); }
  function isMark(t, r, i) { return hasScan(t, r.row) && r.cells[i] === DOC_MARK; }
  function docButton(t, row, title, backTo, small) {
    return el('button', { class: 'btn' + (small ? ' small' : ''), type: 'button', text: '📄 View document', onclick: function () { viewDoc(t.name, row, title, backTo); } });
  }

  // Opens the scan inside the app. The server sends the file only to signed-in family.
  function viewDoc(topicName, row, title, backTo) {
    clear();
    app.appendChild(back(backTo));
    app.appendChild(el('h2', { text: title || 'Document' }));
    var status = el('p', { class: 'muted', text: 'Opening…' });
    var pages = el('div', { class: 'docview' });
    var tools = el('div', { class: 'row' });
    app.appendChild(status); app.appendChild(tools); app.appendChild(pages);
    call('getDocument', [topicName, row], function (d) {
      var ext = d.type === 'application/pdf' ? '.pdf' : '.' + d.type.split('/')[1];
      tools.appendChild(el('a', { class: 'btn ghost small', href: EstateViewer.fileUrl(d.data, d.type),
        download: String(d.name || 'document').replace(/[^\w ()'-]+/g, '').trim() + ext, text: 'Save a copy' }));
      EstateViewer.render(pages, d.data, d.type, function (n, total) {
        status.textContent = total > 1 ? 'Page ' + n + ' of ' + total + (n < total ? '…' : '') : '';
      }).then(function (total) {
        status.textContent = total > 1 ? total + ' pages. Pinch to zoom.' : 'Pinch to zoom.';
      }, function (e) { status.textContent = ''; alertBox(errText(e)); });
    }, function (m) { status.textContent = ''; alertBox(m); });
  }

  function itemCard(t, r, backTo) {
    var kids = [el('h3', { text: r.cells[0] || '(untitled)' })];
    t.headers.forEach(function (h, i) {
      if (i === 0 || !h || !String(r.cells[i] || '').trim() || isMark(t, r, i)) return;
      kids.push(el('div', { class: 'kv' }, [el('b', { text: h + ': ' }), String(r.cells[i])]));
    });
    if (hasScan(t, r.row)) kids.push(el('div', { class: 'row' }, [docButton(t, r.row, r.cells[0], backTo || function () { topic(t.name); })]));
    kids.push(el('div', { class: 'row' }, [
      el('button', { class: 'btn ghost small', text: 'Update this', onclick: function () { draft = newDraft(); draft.topic = t.name; pickItem(r.row); } }),
      el('button', { class: 'btn ghost small', text: 'Ask about this', onclick: function () { questions(t.name, r.cells[0] || ''); } })
    ]));
    return el('div', { class: 'card' }, kids);
  }

  function topic(name) {
    clear();
    var t = topicByName(name);
    app.appendChild(back(home));
    app.appendChild(el('h2', { text: t.name }));
    if (!t.rows.length) app.appendChild(el('p', { class: 'muted', text: 'Nothing here yet.' }));
    t.rows.forEach(function (r) { app.appendChild(itemCard(t, r)); });
    if (HUB.canUpload) app.appendChild(el('div', { class: 'row' }, [
      el('button', { class: 'btn', text: '📷 Send a photo', onclick: function () { photo(t.name); } })
    ]));
  }

  /* ---------- Send a photo or a file ---------- */
  var MAX_BYTES = 10 * 1024 * 1024;
  var ACCEPT = 'image/*,application/pdf,.pdf,.doc,.docx,.xls,.xlsx,.txt,.csv';

  // Phone photos are big. Shrink them to a sharp but small JPEG before sending; anything else goes as is.
  function prepare(file) {
    return new Promise(function (resolve) {
      if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(file.type) || !window.createImageBitmap) return resolve(file);
      createImageBitmap(file).then(function (img) {
        var max = 2400, s = Math.min(1, max / Math.max(img.width, img.height));
        var c = document.createElement('canvas');
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        c.toBlob(function (b) {
          if (!b || b.size >= file.size) return resolve(file);
          var name = String(file.name || 'photo').replace(/\.[^.]+$/, '') + '.jpg';
          resolve(new File([b], name, { type: 'image/jpeg' }));
        }, 'image/jpeg', 0.85);
      }, function () { resolve(file); });
    });
  }
  function toBase64(file) {
    return new Promise(function (resolve, reject) {
      var r = new FileReader();
      r.onload = function () { resolve(String(r.result).split(',')[1] || ''); };
      r.onerror = function () { reject(new Error('Could not read that file. Please try another.')); };
      r.readAsDataURL(file);
    });
  }

  function photo(preTopic) {
    clear();
    app.appendChild(back(home));
    app.appendChild(el('h2', { text: 'Send a photo' }));
    app.appendChild(el('p', { class: 'muted', text: 'Snap a page, a statement, a policy, a note on the fridge. Mike will read it and put it in the right place. PDFs and documents work too.' }));
    // One picker: the phone itself offers Take Photo, Photo Library and Files.
    var picker = el('input', { type: 'file', accept: ACCEPT, multiple: 'multiple', class: 'gone' });
    var files = [];
    var topicName = typeof preTopic === 'string' ? preTopic : '';
    var noteVal = '';
    var picked = el('div', { class: 'picked' });
    var details = el('div', { class: 'gone' });
    var sendBtn = el('button', { class: 'btn', text: 'Send to Mike' });

    function addFiles(list) {
      Array.prototype.slice.call(list || []).forEach(function (f) {
        if (files.length >= 10) return;
        if (f.size > 30 * 1024 * 1024) return alertBox(f.name + ' is too big. Please send files under 10 MB.');
        files.push(f);
      });
      drawPicked();
    }
    function drawPicked() {
      picked.replaceChildren();
      files.forEach(function (f, i) {
        var thumb = /^image\//.test(f.type) ? el('img', { class: 'thumb', alt: '' }) : el('div', { class: 'thumb doc', text: (String(f.name).split('.').pop() || 'file').toUpperCase().slice(0, 4) });
        if (thumb.tagName === 'IMG') { thumb.src = URL.createObjectURL(f); }
        picked.appendChild(el('div', { class: 'pick' }, [thumb,
          el('button', { class: 'x', type: 'button', 'aria-label': 'Remove', text: '×', onclick: function () { files.splice(i, 1); drawPicked(); } })]));
      });
      details.className = files.length ? '' : 'gone';
      pickBtn.firstChild.textContent = files.length ? '＋ Add another' : '📷 Add a photo or file';
      sendBtn.textContent = files.length > 1 ? 'Send ' + files.length + ' to Mike' : 'Send to Mike';
    }
    picker.addEventListener('change', function () { addFiles(picker.files); picker.value = ''; });

    var pickBtn = el('button', { class: 'tile big primary wide', onclick: function () { picker.click(); } }, [el('div', { text: '📷 Add a photo or file' })]);
    app.appendChild(pickBtn);
    app.appendChild(picker);
    app.appendChild(picked);

    var note = el('input', { type: 'text', placeholder: 'A few words, if you like (optional)', maxlength: '200' });
    note.addEventListener('input', function () { noteVal = note.value; });
    details.appendChild(el('h3', { class: 'section', text: 'What is it about? (optional)' }));
    details.appendChild(chips(topicNames().concat(['Not sure']), [topicName], false, function (sel) { topicName = sel[0] || ''; }));
    details.appendChild(note);
    details.appendChild(el('div', { class: 'row' }, [sendBtn]));
    app.appendChild(details);

    sendBtn.addEventListener('click', function () {
      if (!files.length) return;
      if (looksLikeFullNumber('note', noteVal)) return alertBox('Please leave full account or ID numbers out of the note. The photo itself is fine.');
      sendBtn.disabled = true; sendBtn.classList.add('stay');
      var i = 0, done = 0;
      (function next() {
        if (i >= files.length) return photoSent(done);
        var f = files[i++];
        sendBtn.textContent = files.length > 1 ? 'Sending ' + i + ' of ' + files.length + '…' : 'Sending…';
        prepare(f).then(function (p) {
          if (p.size > MAX_BYTES) throw new Error(f.name + ' is over 10 MB. Please send a smaller file.');
          return toBase64(p).then(function (b64) {
            return new Promise(function (resolve, reject) {
              call('uploadFile', [{ name: p.name, type: p.type || 'application/octet-stream', data: b64,
                topic: topicName === 'Not sure' ? '' : topicName, note: noteVal }], resolve, function (m) { reject(new Error(m)); });
            });
          });
        }).then(function () { done++; next(); }, function (e) {
          sendBtn.classList.remove('stay');
          files = files.slice(i - 1); drawPicked();
          alertBox((done ? done + ' sent. ' : '') + errText(e));
        });
      })();
    });

  }

  function photoSent(n) {
    clear();
    app.appendChild(el('div', { class: 'notice big', text: 'Got it, thanks ' + first() + '! ' + (n > 1 ? n + ' files are' : 'It is') + ' safely with Mike, and he will take it from here.' }));
    app.appendChild(el('div', { class: 'grid two' }, [
      el('button', { class: 'tile big primary', onclick: function () { photo(); } }, [el('div', { text: '📷 Send another' })]),
      el('button', { class: 'tile big', onclick: function () { load(home); } }, [el('div', { text: 'Home' })])
    ]));
  }

  /* ---------- Add something: tap through, one question per screen ---------- */

  // Tap-to-pick choices for the sheet's columns. Matched by column name, so new or renamed
  // columns still work: anything without a match gets a plain box.
  var OWNERS = ['Dad', 'Mom', 'Both', 'The trust'];
  var PLACES = ['Safe at home', 'Safe deposit box', 'File cabinet', "Attorney's office", 'With the agent', 'With the accountant'];
  var FIRST_COLUMN = {
    'Legal documents': ['Will', 'Living trust', 'Power of attorney', 'Health care proxy', 'Living will', 'House deeds', 'Insurance policies', 'Tax returns', 'Birth and marriage certificates', 'Contracts', 'Licenses'],
    'People and roles': ['Estate attorney', 'Accountant', 'Financial advisor', 'Insurance agent', 'Executor', 'Trustee', 'Doctor', 'Property manager', 'Neighbor with keys'],
    'Wishes': ['Funeral and burial', 'Medical care', 'Who gets what', 'The homes', 'Pets', 'Letters to the family'],
    'Digital life': ['Phone', 'Computer', 'Email', 'Photos', 'Password manager', 'Online banking']
  };
  function kindOf(topicName, header, index) {
    var h = header.toLowerCase();
    var people = (HUB.people || []).slice();
    if (index === 0 && FIRST_COLUMN[topicName]) return { type: 'choice', options: FIRST_COLUMN[topicName] };
    if (/as of$|date signed/.test(h)) return { type: 'date' };
    if (/^(estimated value|value|balance|coverage amount)$/.test(h)) return { type: 'money' };
    if (/last 4/.test(h)) return { type: 'last4' };
    if (/phone/.test(h)) return { type: 'phone' };
    if (/^email$/.test(h)) return { type: 'email' };
    if (h === 'title held by' || h === 'insured' || h === 'owner') return { type: 'choice', options: OWNERS };
    if (h === 'owner or joint') return { type: 'choice', options: ['Dad', 'Mom', 'Joint', 'The trust'] };
    if (/^where/.test(h)) return { type: 'choice', options: PLACES };
    if (h === 'scanned') return { type: 'choice', options: ['Yes', 'No', 'Not sure'], noOther: true };
    if (h === 'who has a copy') return { type: 'choice', multi: true, options: people.concat(['Attorney', 'Accountant', 'Nobody yet']) };
    if (/beneficiar/.test(h)) return { type: 'choice', multi: true, options: people.concat(['The grandkids', 'The trust', 'Not sure']) };
    if (/trustee|backup person/.test(h)) return { type: 'choice', options: people.concat(['A bank', 'Attorney']) };
    if (h === 'type' && topicName === 'Insurance') return { type: 'choice', options: ['Life', 'Long-term care', 'Home', 'Auto', 'Umbrella', 'Medicare supplement'] };
    if (h === 'type' && topicName === 'Trusts and funds') return { type: 'choice', options: ['Revocable trust', 'Irrevocable trust', '529 education fund', 'Custodial account'] };
    if (h === 'account type') return { type: 'choice', options: ['Checking', 'Savings', 'Brokerage', 'IRA', '401(k)', 'Annuity', 'Pension', 'Credit card', 'Mortgage'] };
    if (h === 'premium due') return { type: 'choice', options: ['Monthly', 'Quarterly', 'Twice a year', 'Yearly', 'Paid up'] };
    if (h === 'mortgage lender') return { type: 'choice', options: ['Paid off'] };
    if (h === 'tenants or manager') return { type: 'choice', options: ['Nobody, family uses it'] };
    if (/notes|wishes|payout|what it holds|access|utilities/.test(h)) return { type: 'long' };
    return { type: 'text' };
  }
  var HINTS = {
    'Last 4 digits': 'Only the last 4 digits, never the full number',
    'Payout rules': 'When money can be paid out, and to whom',
    'How the family gets access': 'Who to ask or where to look. No passwords.',
    'Property tax due dates': 'For example: April 30 and October 31',
    'Where keys are kept': 'Where, not the alarm code'
  };

  var draft = null;
  function newDraft() { return { topic: '', row: 0, fields: {}, picks: [], steps: [], urgency: 'No', note: '' }; }

  function addStart() {
    clear();
    draft = newDraft();
    app.appendChild(back(home));
    app.appendChild(el('h2', { text: 'What is it about?' }));
    var grid = el('div', { class: 'grid' });
    HUB.topics.forEach(function (t) {
      grid.appendChild(el('button', { class: 'tile', onclick: function () { pickTopic(t.name); } }, [
        el('div', { text: t.name }), el('div', { class: 'n', text: TOPIC_NOTES[t.name] || '' })]));
    });
    grid.appendChild(el('button', { class: 'tile', onclick: quickNote }, [
      el('div', { text: 'Just a quick note' }), el('div', { class: 'n', text: 'Not sure where it goes' })]));
    if (HUB.canUpload) {
      grid.appendChild(el('button', { class: 'tile', onclick: function () { photo(); } }, [
        el('div', { text: '📷 Send a photo instead' }), el('div', { class: 'n', text: 'Easiest for paperwork' })]));
    }
    app.appendChild(grid);
  }

  function pickTopic(name) {
    draft = newDraft();
    draft.topic = name;
    var t = topicByName(name);
    if (!t.rows.length) return pickItem(0);
    clear();
    app.appendChild(back(addStart));
    app.appendChild(el('div', { class: 'steps', text: name }));
    app.appendChild(el('h2', { text: 'Which one?' }));
    var grid = el('div', { class: 'grid' });
    grid.appendChild(el('button', { class: 'tile primary', onclick: function () { pickItem(0); } }, [el('div', { text: '＋ Something new' })]));
    t.rows.forEach(function (r) {
      grid.appendChild(el('button', { class: 'tile', onclick: function () { pickItem(r.row); } }, [el('div', { text: r.cells[0] || 'Row ' + r.row })]));
    });
    app.appendChild(grid);
  }

  function pickItem(row) {
    draft.row = row;
    draft.fields = {};
    var t = topicByName(draft.topic);
    var rest = t.headers.filter(function (h, i) { return h && i > 0; });
    clear();
    app.appendChild(back(function () { topic(draft.topic); }));
    app.appendChild(el('div', { class: 'steps', text: draft.topic + (row ? ' · ' + currentName() : ' · something new') }));
    app.appendChild(el('h2', { text: row ? 'What changed?' : 'What do you know about it?' }));
    app.appendChild(el('p', { class: 'muted', text: row ? 'Tap everything that changed.' : 'Tap everything you can tell us. First we will ask what it is called.' }));
    draft.picks = [];
    var next = el('button', { class: 'btn', text: 'Next' });
    next.disabled = !!row;
    app.appendChild(chips(rest, [], true, function (sel) { draft.picks = sel; next.disabled = row ? !sel.length : false; }));
    next.addEventListener('click', function () {
      var order = row ? [] : [t.headers[0]];
      t.headers.forEach(function (h) { if (draft.picks.indexOf(h) >= 0) order.push(h); });
      draft.steps = order;
      askField(0);
    });
    app.appendChild(el('div', { class: 'row' }, [next]));
  }

  function currentName() {
    var t = topicByName(draft.topic);
    var r = t.rows.filter(function (x) { return x.row === draft.row; })[0];
    return r ? (r.cells[0] || 'Row ' + r.row) : '';
  }

  function askField(i) {
    if (i >= draft.steps.length) return finish();
    var t = topicByName(draft.topic);
    var h = draft.steps[i], idx = t.headers.indexOf(h);
    var kind = kindOf(draft.topic, h, idx);
    var current = draft.row ? (t.rows.filter(function (r) { return r.row === draft.row; })[0] || { cells: [] }).cells[idx] : '';
    var value = draft.fields[h] || '';
    clear();
    app.appendChild(back(function () { if (i === 0) pickItem(draft.row); else askField(i - 1); }));
    app.appendChild(el('div', { class: 'steps', text: draft.topic + ' · ' + (i + 1) + ' of ' + draft.steps.length }));
    app.appendChild(el('h2', { text: h }));
    if (current) app.appendChild(el('p', { class: 'muted', text: 'Now: ' + current }));
    if (HINTS[h]) app.appendChild(el('div', { class: 'hint', text: HINTS[h] }));

    var collect;
    var focusMe = null;
    function go() {
      if (value && looksLikeFullNumber(h, value)) return alertBox('"' + h + '" looks like a full account or ID number. Please use the last 4 digits only.');
      if (value) draft.fields[h] = value; else delete draft.fields[h];
      askField(i + 1);
    }

    if (kind.type === 'choice') {
      var parts = value ? value.split(', ') : [];
      var picked = parts.filter(function (v) { return kind.options.indexOf(v) >= 0; });
      var other = el('input', { type: 'text', placeholder: 'Something else? Type it here' });
      other.value = parts.filter(function (v) { return kind.options.indexOf(v) < 0; }).join(', ');
      collect = function () {
        var o = other.value.trim();
        value = kind.multi ? picked.concat(o ? [o] : []).join(', ') : (o || picked[0] || '');
      };
      app.appendChild(chips(kind.options, picked, !!kind.multi, function (sel) {
        picked = sel;
        if (!kind.multi && sel.length) { other.value = ''; collect(); go(); }   // one tap and on to the next
      }));
      if (!kind.noOther) app.appendChild(other);
      if (kind.multi) app.appendChild(el('div', { class: 'hint', text: 'Tap all that apply.' }));
    } else if (kind.type === 'date') {
      var d = el('input', { type: 'date' });
      d.value = /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : '';
      app.appendChild(el('div', { class: 'chips' }, [el('button', { class: 'chip', type: 'button', text: 'Today', onclick: function () { d.value = today(); value = d.value; go(); } })]));
      app.appendChild(d);
      collect = function () { value = d.value; };
    } else if (kind.type === 'money') {
      var m = el('input', { type: 'text', inputmode: 'numeric', placeholder: '$0', class: 'money' });
      m.value = value;
      m.addEventListener('input', function () {
        var digits = m.value.replace(/[^\d]/g, '').slice(0, 12);
        m.value = digits ? '$' + Number(digits).toLocaleString('en-US') : '';
      });
      app.appendChild(m);
      app.appendChild(el('div', { class: 'hint', text: "A rough number is fine. We will note today's date with it." }));
      collect = function () { value = m.value; };
      focusMe = m;
    } else if (kind.type === 'last4') {
      var l4 = el('input', { type: 'text', inputmode: 'numeric', maxlength: '4', placeholder: '1234', class: 'code' });
      l4.value = value;
      l4.addEventListener('input', function () { l4.value = l4.value.replace(/\D/g, '').slice(0, 4); });
      app.appendChild(l4);
      collect = function () { value = l4.value; };
      focusMe = l4;
    } else {
      var box = kind.type === 'long' ? el('textarea') : el('input', { type: kind.type === 'phone' ? 'tel' : kind.type === 'email' ? 'email' : 'text' });
      box.value = value;
      app.appendChild(box);
      collect = function () { value = box.value.trim(); };
      focusMe = box;
    }

    app.appendChild(el('div', { class: 'row' }, [
      el('button', { class: 'btn', text: i + 1 < draft.steps.length ? 'Next' : 'Review', onclick: function () { collect(); go(); } }),
      el('button', { class: 'btn ghost', text: 'Skip', onclick: function () { value = ''; go(); } })
    ]));
    if (focusMe) focusMe.focus();
  }

  function addAsOfDates() {
    var t = topicByName(draft.topic);
    t.headers.forEach(function (h, i) {
      if (!draft.fields[h] || kindOf(draft.topic, h, i).type !== 'money') return;
      var asOf = t.headers[i + 1];
      if (asOf && /as of$/i.test(asOf) && !draft.fields[asOf]) draft.fields[asOf] = today();
    });
  }

  var URGENCY = { 'Just for the record': 'No', 'Soon': 'Soon', 'Urgent': 'Yes' };
  function urgencyChips() {
    var label = Object.keys(URGENCY).filter(function (k) { return URGENCY[k] === draft.urgency; })[0];
    return chips(Object.keys(URGENCY), [label], false, function (sel) { draft.urgency = URGENCY[sel[0]] || 'No'; });
  }
  function noteToggle() {
    var wrap = el('div');
    var t = el('textarea', { placeholder: 'Anything Mike should know or do' });
    t.value = draft.note || '';
    t.addEventListener('input', function () { draft.note = t.value; });
    if (draft.note) wrap.appendChild(t);
    else wrap.appendChild(el('button', { class: 'btn ghost small', text: '＋ Add a note (optional)', onclick: function () { wrap.replaceChildren(t); t.focus(); } }));
    return wrap;
  }

  function finish() {
    addAsOfDates();
    clear();
    app.appendChild(back(function () { askField(Math.max(0, draft.steps.length - 1)); }));
    app.appendChild(el('div', { class: 'steps', text: draft.topic + (draft.row ? ' · ' + currentName() : '') }));
    app.appendChild(el('h2', { text: 'How soon should the family know?' }));
    app.appendChild(urgencyChips());
    var summary = el('div', { class: 'card' }, [el('h3', { text: 'You are sending' })]);
    var keys = Object.keys(draft.fields);
    if (!keys.length) summary.appendChild(el('div', { class: 'muted', text: 'No details yet. Add a note below, or go back.' }));
    keys.forEach(function (k) { summary.appendChild(el('div', { class: 'kv' }, [el('b', { text: k + ': ' }), draft.fields[k]])); });
    app.appendChild(summary);
    app.appendChild(noteToggle());
    var send = el('button', { class: 'btn', text: 'Send to Mike' });
    send.addEventListener('click', function () {
      draft.note = (draft.note || '').trim();
      if (draft.note && looksLikeFullNumber('note', draft.note)) return alertBox('Your note looks like it holds a full account or ID number. Please use the last 4 digits only.');
      if (!keys.length && !draft.note) return alertBox('There is nothing to send yet.');
      send.disabled = true;
      call('submitEntry', [{ topic: draft.topic, row: draft.row, fields: draft.fields, urgency: draft.urgency, note: draft.note }], sent);
    });
    app.appendChild(el('div', { class: 'row' }, [send]));
  }

  function quickNote() {
    draft = newDraft();
    draft.topic = 'General';
    clear();
    app.appendChild(back(addStart));
    app.appendChild(el('h2', { text: 'What should Mike know?' }));
    app.appendChild(el('p', { class: 'muted', text: 'Say it however you like, and Mike will put it in the right place. The microphone on your keyboard works here too.' }));
    var t = el('textarea', { placeholder: 'For example: the deed for the lake house is in the safe deposit box' });
    app.appendChild(t);
    app.appendChild(el('h3', { class: 'section', text: 'How soon should the family know?' }));
    app.appendChild(urgencyChips());
    var send = el('button', { class: 'btn', text: 'Send to Mike' });
    send.addEventListener('click', function () {
      var v = t.value.trim();
      if (!v) return alertBox('Please say what you would like Mike to know.');
      if (looksLikeFullNumber('note', v)) return alertBox('That looks like it holds a full account or ID number. Please use the last 4 digits only.');
      send.disabled = true;
      call('submitEntry', [{ topic: 'General', note: v, urgency: draft.urgency }], sent);
    });
    app.appendChild(el('div', { class: 'row' }, [send]));
    t.focus();
  }

  function sent() {
    clear();
    app.appendChild(el('div', { class: 'notice big', text: 'Thank you, ' + first() + '. Mike will add it to Murello Estate.' }));
    app.appendChild(el('div', { class: 'grid two' }, [
      el('button', { class: 'tile big primary', onclick: function () { load(home); } }, [el('div', { text: 'Home' })]),
      HUB.canUpload ? el('button', { class: 'tile big', onclick: function () { photo(); } }, [el('div', { text: '📷 Send a photo' })]) : null
    ]));
  }

  /* ---------- Questions ---------- */
  var STARTERS = ['Where is ', 'Who do we call about ', 'What should we do if ', 'Can we talk about '];
  var QUICK_ANSWERS = ["Let's talk about it in person.", 'Ask Mike, he has the details.', "It's in Murello Estate now."];

  function questions(preTopic, preText) {
    clear();
    app.appendChild(back(home));
    app.appendChild(el('h2', { text: 'Ask' }));
    var topicName = typeof preTopic === 'string' ? preTopic : 'General';
    var q = el('textarea', { placeholder: 'What would you like to know?' });
    if (typeof preText === 'string' && preText) q.value = 'About ' + preText + ': ';
    var ask = el('button', { class: 'btn', text: 'Ask' });
    ask.addEventListener('click', function () {
      if (!q.value.trim()) return alertBox('Please type your question.');
      if (looksLikeFullNumber('question', q.value)) return alertBox('Please leave out full account or ID numbers.');
      ask.disabled = true;
      call('askQuestion', [{ topic: topicName, question: q.value }], function () { load(questions); });
    });
    var dadOpen = (HUB.questions ? HUB.questions.rows.slice() : []).filter(function (r) { return isForDad(r) && !isAnswered(r); });
    app.appendChild(el('h3', { class: 'section', text: 'Questions for Dad' + (dadOpen.length ? ' (' + dadOpen.length + ' open)' : '') }));
    app.appendChild(el('p', { class: 'muted small', text: 'Fill-in questions about Dad\'s notes. Each one closes when it\'s answered.' }));
    if (!dadOpen.length) app.appendChild(el('div', { class: 'card muted', text: 'All caught up. Nothing waiting for Dad.' }));
    dadOpen.forEach(function (r) { app.appendChild(questionCard(r)); });

    var labels = STARTERS.map(function (s) { return s.trim() + '…'; });
    app.appendChild(el('h3', { class: 'section', text: 'Ask a question' }));
    app.appendChild(el('div', { class: 'card' }, [
      el('div', { class: 'muted', text: 'Anything about the family, the estate or how this site works. Anyone can ask, any time.' }),
      el('div', { class: 'muted', text: 'What is it about?' }),
      chips(['General'].concat(topicNames()), [topicName], false, function (sel) { topicName = sel[0] || 'General'; }),
      el('div', { class: 'muted', text: 'Start with' }),
      chips(labels, [], false, function (sel) {
        if (!sel.length) return;
        q.value = STARTERS[labels.indexOf(sel[0])];
        q.focus();
      }),
      q, el('div', { class: 'row' }, [ask])
    ]));

    var all = (HUB.questions ? HUB.questions.rows.slice() : []).reverse();
    var openGeneral = all.filter(function (r) { return !isForDad(r) && !isAnswered(r); });
    var answered = all.filter(isAnswered);

    if (openGeneral.length) {
      app.appendChild(el('h3', { class: 'section', text: 'Waiting for an answer' }));
      openGeneral.forEach(function (r) { app.appendChild(questionCard(r)); });
    }

    var hist = el('details', { class: 'history' }, [
      el('summary', { text: 'Answered questions (' + answered.length + ')' })
    ]);
    if (!answered.length) hist.appendChild(el('p', { class: 'muted', text: 'Nothing answered yet.' }));
    answered.forEach(function (r) { hist.appendChild(questionCard(r)); });
    app.appendChild(hist);
  }

  // Questions marked "Dad" in the For column are the fill-in questions about his notes.
  function forCol() { return HUB.questions ? HUB.questions.headers.indexOf('For') : -1; }
  function isForDad(r) { var i = forCol(); return i >= 0 && String(r.cells[i] || '').trim().toLowerCase() === 'dad'; }
  function isAnswered(r) { return r.cells[4] === 'Answered'; }

  function questionCard(r) {
    var c = r.cells, answered = isAnswered(r);
    var card = el('div', { class: 'card' + (isForDad(r) && !answered ? ' fordad' : '') }, [
      el('div', { class: 'muted' }, [(c[1] || '') + ' · ' + (c[2] || '') + ' · ' + (c[0] || ''),
        el('span', { class: 'badge' + (answered ? '' : ' open'), text: answered ? 'Answered' : 'Open' })]),
      el('div', { class: 'kv', text: c[3] || '' })
    ]);
    if (answered) {
      card.appendChild(el('div', { class: 'kv' }, [el('b', { text: (c[6] || 'Answer') + ': ' }), c[5] || '']));
    } else if (HUB.canAnswer) {
      var a = el('textarea', { placeholder: 'Your answer' });
      var b = el('button', { class: 'btn', text: 'Answer' });
      b.addEventListener('click', function () {
        if (!a.value.trim()) return alertBox('Please pick or type an answer.');
        if (looksLikeFullNumber('answer', a.value)) return alertBox('That answer looks like it holds a full account or ID number. Please use the last 4 digits only.');
        b.disabled = true;
        call('answerQuestion', [r.row, a.value], function () { load(questions); });
      });
      card.appendChild(chips(QUICK_ANSWERS, [], false, function (sel) { if (sel.length) a.value = sel[0]; }));
      card.appendChild(a);
      card.appendChild(el('div', { class: 'row' }, [b]));
    }
    return card;
  }

  /* ---------- Control panel (admin only; the server refuses these calls for anyone else) ---------- */
  function panel() {
    clear();
    app.appendChild(back(function () { load(home); }));
    app.appendChild(el('h2', { text: 'Control panel' }));
    app.appendChild(el('p', { class: 'muted', text: 'Only admins see this, and the server checks it on every tap.' }));

    var health = el('div', { class: 'card' }, [el('h3', { text: 'Is everything working?' }), el('div', { class: 'muted', text: 'Checking…' })]);
    app.appendChild(health);

    var newInbox = newCount(HUB.inbox, 6), newUp = newCount(HUB.uploads, 6);
    app.appendChild(el('h3', { class: 'section', text: 'To look at' }));
    var look = el('div', { class: 'grid three' }, [
      el('button', { class: 'tile big' + (newInbox ? ' alert' : ''), onclick: inbox }, [
        el('div', { text: 'Inbox' }), el('div', { class: 'n', text: newInbox ? newInbox + ' new to file' : 'Nothing waiting' })]),
      HUB.uploads ? el('button', { class: 'tile big' + (newUp ? ' alert' : ''), onclick: uploadsList }, [
        el('div', { text: 'Photos and files' }), el('div', { class: 'n', text: newUp ? newUp + ' new' : 'Nothing new' })]) : null
    ]);
    app.appendChild(look);

    app.appendChild(el('h3', { class: 'section', text: 'People' }));
    var people = el('div', {}, [el('div', { class: 'muted', text: 'Loading…' })]);
    app.appendChild(people);

    if (HUB.playbook) {
      var pb = HUB.playbook, live = activeRuns();
      app.appendChild(el('h3', { class: 'section', text: 'Playbook' }));
      app.appendChild(el('div', { class: 'card' }, [
        el('p', { text: pb.open ? 'Everyone signed in can see the Playbook.' : 'Only you can see the Playbook right now. The family sees nothing until you show it.' }),
        el('p', { class: 'muted small', text: live.length ? live.length + ' in use now.' : 'None in use.' }),
        el('div', { class: 'row' }, [
          el('button', { class: 'btn ghost', text: 'Look at the paths', onclick: function () { playbookHome(); } }),
          el('button', { class: 'btn ghost' + (pb.open ? ' danger' : ''), text: pb.open ? 'Hide it from the family' : 'Show it to the family', onclick: function (e) {
            if (!confirm(pb.open ? 'Hide the Playbook from everyone but admins?' : 'Show the Playbook to everyone on the family list?')) return;
            e.target.disabled = true;
            call('adminPlaybookOpen', [!pb.open], function () { load(panel); });
          } })
        ])
      ]));
    }

    app.appendChild(el('h3', { class: 'section', text: 'Sign-ins' }));
    app.appendChild(el('div', { class: 'card' }, [
      el('p', { class: 'muted', text: 'Lost phone, or something feels off? End sign-ins here. People sign back in with a new emailed code.' }),
      el('div', { class: 'row' }, [
        el('button', { class: 'btn ghost', text: 'Sign out everyone else', onclick: function (e) {
          if (!confirm('Sign out every other device? You stay signed in here.')) return;
          var b = e.target; b.disabled = true;
          call('signOutEveryone', [true], function (n) { b.disabled = false; flash(n + ' device' + (n === 1 ? '' : 's') + ' signed out.'); refreshStatus(); });
        } }),
        el('button', { class: 'btn ghost danger', text: 'Sign out everyone, me too', onclick: function (e) {
          if (!confirm('Sign out every device, including this one?')) return;
          e.target.disabled = true;
          call('signOutEveryone', [false], function () { setToken(''); signIn('Everyone is signed out.'); });
        } })
      ])
    ]));
    app.appendChild(el('p', { class: 'muted small', text: 'More controls will land here as we add them.' }));

    function drawStatus(st) {
      var list = el('div', { class: 'checks' });
      list.appendChild(checkRow({ name: 'App page', ok: true, detail: 'Loaded from ' + location.host + ' and talking to the backend.' }));
      st.checks.forEach(function (c) { list.appendChild(checkRow(c)); });
      var allOk = st.checks.every(function (c) { return c.ok && !c.warn; });
      health.replaceChildren(
        el('h3', { text: allOk ? '✓ Everything is working' : 'Something needs a look' }),
        list,
        el('div', { class: 'row' }, [el('button', { class: 'btn ghost small', text: 'Check again', onclick: refreshStatus })])
      );
      people.replaceChildren();
      st.members.forEach(function (m) {
        var line = m.lastIn ? 'Signed in ' + ago(m.lastIn) : "Hasn't signed in yet";
        if (m.lastSeen && m.lastSeen > m.lastIn + 60000) line += ' · last here ' + ago(m.lastSeen);
        people.appendChild(el('button', { class: 'person', onclick: function () { person(m); } }, [
          el('div', {}, [el('b', { text: m.name + (m.you ? ' (you)' : '') }), el('span', { class: 'badge', text: m.role })]),
          el('div', { class: 'muted small', text: line })
        ]));
      });
      people.appendChild(el('div', { class: 'row' }, [el('button', { class: 'btn', text: '＋ Add a person', onclick: addPerson })]));
    }
    function refreshStatus() {
      call('adminStatus', [], drawStatus, function (m) {
        health.replaceChildren(el('h3', { text: 'Something needs a look' }), checkRow({ name: 'App backend', ok: false, detail: m }));
      });
    }
    function flash(t) {
      app.insertBefore(el('div', { class: 'notice', text: t }), app.firstChild); window.scrollTo(0, 0);
    }
    refreshStatus();
  }

  function checkRow(c) {
    var mark = !c.ok ? '✗' : c.warn ? '!' : '✓';
    return el('div', { class: 'check ' + (!c.ok ? 'bad' : c.warn ? 'warn' : 'ok') }, [
      el('span', { class: 'mark', text: mark }),
      el('div', {}, [el('b', { text: c.name }), el('div', { class: 'muted small', text: c.detail || '' })])
    ]);
  }

  function person(m) {
    clear();
    app.appendChild(back(panel));
    app.appendChild(el('h2', { text: m.name }));
    app.appendChild(el('p', { class: 'muted', text: m.email }));
    app.appendChild(el('div', { class: 'card' }, [
      el('div', { class: 'kv' }, [el('b', { text: 'Last signed in: ' }), m.lastIn ? ago(m.lastIn) : 'not yet']),
      el('div', { class: 'kv' }, [el('b', { text: 'Last here: ' }), m.lastSeen ? ago(m.lastSeen) : 'not yet']),
      el('div', { class: 'kv' }, [el('b', { text: 'Times signed in: ' }), String(m.signIns)]),
      el('div', { class: 'kv' }, [el('b', { text: 'Signed-in devices: ' }), String(m.devices)])
    ]));
    app.appendChild(el('h3', { class: 'section', text: 'Role' }));
    function note(t) { app.insertBefore(el('div', { class: 'notice', text: t }), app.firstChild); }
    if (m.you) {
      app.appendChild(el('p', { class: 'muted', text: 'This is you. Your own role stays Admin, so the app always has one.' }));
      return;
    }
    app.appendChild(el('p', { class: 'muted', text: 'Admin: everything, including this panel. Parent: can also answer questions. Family: can read, add, ask and send photos.' }));
    app.appendChild(chips(['Admin', 'Parent', 'Family'], [m.role], false, function (sel) {
      if (!sel.length || sel[0] === m.role) return person(m);
      if (sel[0] === 'Admin' && !confirm('Give ' + m.name + ' the control panel too?')) return person(m);
      call('adminSetRole', [m.email, sel[0]], function () { m.role = sel[0]; person(m); note('Saved: ' + m.name + ' is now ' + sel[0] + '.'); },
        function (msg) { person(m); alertBox(msg); });
    }));
    app.appendChild(el('div', { class: 'row' }, [
      el('button', { class: 'btn ghost', text: 'Sign out their devices', onclick: function (e) {
        e.target.disabled = true;
        call('adminSignOutMember', [m.email], function (n) { m.devices = 0; person(m); note(n + ' device' + (n === 1 ? '' : 's') + ' signed out.'); });
      } }),
      el('button', { class: 'btn ghost danger', text: 'Remove from Murello Estate', onclick: function (e) {
        if (!confirm('Remove ' + m.name + '? They will be signed out and can no longer sign in.')) return;
        e.target.disabled = true;
        call('adminRemoveMember', [m.email], function () { load(panel); });
      } })
    ]));
  }

  function addPerson() {
    clear();
    app.appendChild(back(panel));
    app.appendChild(el('h2', { text: 'Add a person' }));
    var email = el('input', { type: 'email', placeholder: 'their@email.com', autocomplete: 'off' });
    var name = el('input', { type: 'text', placeholder: 'Name, as the app should greet them' });
    var role = 'Family';
    app.appendChild(el('label', { class: 'f', text: 'Email' })); app.appendChild(email);
    app.appendChild(el('label', { class: 'f', text: 'Name' })); app.appendChild(name);
    app.appendChild(el('label', { class: 'f', text: 'Role' }));
    app.appendChild(chips(['Family', 'Parent', 'Admin'], ['Family'], false, function (sel) { role = sel[0] || 'Family'; }));
    app.appendChild(el('p', { class: 'muted', text: 'Adding someone sends them nothing. They can sign in here with that email once you share the link.' }));
    var go = el('button', { class: 'btn', text: 'Add' });
    go.addEventListener('click', function () {
      go.disabled = true;
      call('adminAddMember', [{ email: email.value, name: name.value, role: role }], function () { load(panel); });
    });
    app.appendChild(el('div', { class: 'row' }, [go]));
    email.focus();
  }

  function inbox() {
    clear();
    app.appendChild(back(panel));
    app.appendChild(el('h2', { text: 'Inbox' }));
    var rows = HUB.inbox.rows.filter(function (r) { return r.cells[6] === 'New'; });
    if (!rows.length) app.appendChild(el('p', { class: 'muted', text: 'Nothing waiting to be filed.' }));
    rows.forEach(function (r) {
      var c = r.cells, general = c[2] === 'General';
      var file = el('button', { class: 'btn', text: general ? 'Mark done' : 'File it' });
      var dismiss = el('button', { class: 'btn ghost', text: 'Dismiss' });
      file.addEventListener('click', function () { file.disabled = true; call('fileEntry', [r.row], function () { load(inbox); }); });
      dismiss.addEventListener('click', function () { dismiss.disabled = true; call('dismissEntry', [r.row], function () { load(inbox); }); });
      var u = c[5] === 'Yes' ? el('span', { class: 'badge urgent', text: 'Urgent' }) : c[5] === 'Soon' ? el('span', { class: 'badge open', text: 'Soon' }) : null;
      app.appendChild(el('div', { class: 'card' }, [
        el('div', { class: 'muted' }, [(c[1] || '') + ' · ' + (c[0] || ''), u]),
        el('h3', { text: (c[2] || '') + ' · ' + (c[3] || '') }),
        el('div', { class: 'kv', text: c[4] || '' }),
        el('div', { class: 'row' }, [file, dismiss])
      ]));
    });
  }

  // Uploads tab columns: Date, From, Topic, Note, File name, File link, Status
  function uploadsList() {
    clear();
    app.appendChild(back(panel));
    app.appendChild(el('h2', { text: 'Photos and files' }));
    app.appendChild(el('p', { class: 'muted', text: 'Saved in a private folder in your Google Drive. Links open only for you.' }));
    var all = (HUB.uploads ? HUB.uploads.rows.slice() : []).reverse();
    var fresh = all.filter(function (r) { return r.cells[6] === 'New'; });
    var older = all.filter(function (r) { return r.cells[6] !== 'New'; }).slice(0, 30);
    if (!all.length) app.appendChild(el('p', { class: 'muted', text: 'Nothing yet. Photos show up here as soon as someone sends one.' }));
    function card(r) {
      var c = r.cells;
      var link = /^https:\/\/drive\.google\.com\//.test(c[5] || '') ? el('a', { href: c[5], target: '_blank', rel: 'noopener noreferrer', class: 'btn ghost small', text: 'Open' }) : null;
      var row = el('div', { class: 'row' }, [link]);
      ['Reviewed', 'Filed'].forEach(function (s) {
        if (c[6] === s) return;
        var b = el('button', { class: 'btn ghost small', text: s === 'Reviewed' ? 'Mark reviewed' : 'Mark filed' });
        b.addEventListener('click', function () { b.disabled = true; call('markUpload', [r.row, s], function () { load(uploadsList); }); });
        row.appendChild(b);
      });
      return el('div', { class: 'card' + (c[6] === 'New' ? '' : ' dim') }, [
        el('div', { class: 'muted' }, [(c[1] || '') + ' · ' + (c[0] || ''), el('span', { class: 'badge' + (c[6] === 'New' ? ' open' : ''), text: c[6] || '' })]),
        el('h3', { text: (c[2] || 'No topic') + ' · ' + (c[4] || '') }),
        c[3] ? el('div', { class: 'kv', text: c[3] }) : null,
        row
      ]);
    }
    fresh.forEach(function (r) { app.appendChild(card(r)); });
    if (older.length) {
      app.appendChild(el('h3', { class: 'section', text: 'Earlier' }));
      older.forEach(function (r) { app.appendChild(card(r)); });
    }
  }


  /* ---------- Playbook: what to do, in order, when something happens to Dad or Mom ----------
     The steps live on the Playbook tab of the sheet; this code only arranges them. A scenario is
     { dad, mom }, each 'ok', 'passed' or 'unable'. Steps carry tags in their When column; a step shows
     when any of its tags fits the scenario, and its About column (Dad or Mom) when that person is affected. */
  var PHASES = ['First 24 hours', 'First week', 'First 30 days', 'Later'];
  var PB_TITLE = { passed: 'passed away', unable: "can't manage right now" };

  function activeRuns() {
    return HUB && HUB.playbook ? HUB.playbook.runs.filter(function (r) { return r.status === 'Active'; }) : [];
  }
  function runFor(scen) {
    return activeRuns().filter(function (r) { return r.scenario.dad === scen.dad && r.scenario.mom === scen.mom; })[0] || null;
  }
  function names(list) { return list.length === 2 ? list[0] + ' and ' + list[1] : (list[0] || ''); }
  function scenTitle(s) {
    if (s.dad === s.mom) return 'Dad and Mom ' + PB_TITLE[s.dad];
    var parts = [];
    if (s.dad !== 'ok') parts.push('Dad ' + PB_TITLE[s.dad]);
    if (s.mom !== 'ok') parts.push('Mom ' + PB_TITLE[s.mom]);
    return parts.join(', ');
  }
  function scenFacts(s) {
    var st = { Dad: s.dad, Mom: s.mom };
    function who(v) { return ['Dad', 'Mom'].filter(function (n) { return st[n] === v; }); }
    var passed = who('passed'), unable = who('unable'), ok = who('ok');
    return {
      passed: passed, unable: unable, ok: ok, affected: passed.concat(unable),
      lead: ok.length === 1 ? ok[0] : (HUB.playbook.lead || 'the successor trustee'),
      flags: {
        always: true,
        death: passed.length > 0,
        survivor: passed.length === 1 && ok.length === 1,
        last: passed.length === 2,
        unable: unable.length > 0,
        'spouse-agent': unable.length === 1 && ok.length === 1,
        'kids-agent': unable.length > 0 && ok.length === 0,
        'kids-trustee': ok.length === 0
      }
    };
  }
  function fill(text, f) {
    return String(text || '')
      .replace(/\{lead\}/g, f.lead).replace(/\{passed\}/g, names(f.passed) || 'your parent')
      .replace(/\{unable\}/g, names(f.unable) || 'your parent').replace(/\{who\}/g, names(f.affected));
  }

  // The steps for one scenario, with names filled in, in order.
  // Settings live on the Playbook tab in a row whose id starts with "_": "Parents who use the app" lists
  // the parents who sign in. When a parent who doesn't has the say, the Helper column names who does the
  // step with them. With no such row, every parent is taken to use the app.
  function appParents(t) {
    var si = t.headers.indexOf('Step'), wi = t.headers.indexOf('Who');
    var r = t.rows.filter(function (x) { return /^_/.test(String(x.cells[0] || '')) && /use the app/i.test(String(x.cells[si] || '')); })[0];
    return r ? whoList(String(r.cells[wi] || '')) : ['Dad', 'Mom'];
  }
  function pathFor(scen) {
    var t = HUB.playbook.steps, f = scenFacts(scen);
    function col(r, h) { var i = t.headers.indexOf(h); return i < 0 ? '' : String(r.cells[i] || '').trim(); }
    var parentLeads = f.ok.length === 1, leadUsesApp = !parentLeads || appParents(t).indexOf(f.lead) >= 0;
    f.withLead = !leadUsesApp;
    var out = [];
    t.rows.forEach(function (r) {
      var id = col(r, 'Step id');
      if (!id || id.charAt(0) === '_') return;
      var tags = col(r, 'When').split(/[,\s]+/).filter(Boolean);
      if (!tags.some(function (g) { return f.flags[g]; })) return;
      var about = col(r, 'About');
      if (about && f.affected.indexOf(about) < 0) return;
      var phase = PHASES.indexOf(col(r, 'Phase'));
      out.push({
        id: id, phase: phase < 0 ? PHASES.length - 1 : phase, order: Number(col(r, 'Order')) || 999,
        title: fill(col(r, 'Step'), f), who: whoFor(col(r, 'Who'), col(r, 'Helper')), why: fill(col(r, 'Why this person'), f),
        withLead: !leadUsesApp && /\{lead\}/.test(col(r, 'Who')),
        details: fill(col(r, 'Details'), f), contacts: contactRefs(col(r, 'Contacts'), f)
      });
    });
    // A parent who doesn't use the app still has the say; the helper does the step with them.
    function whoFor(who, helper) {
      if (leadUsesApp || !/\{lead\}/.test(who)) return fill(who, f);
      return (helper || HUB.playbook.lead || 'The family') + ' (with ' + f.lead + ')';
    }
    out.sort(function (a, b) { return a.phase - b.phase || a.order - b.order; });
    return { steps: out, facts: f };
  }
  function whoList(who) {
    return String(who).replace(/\s*\([^)]*\)/g, '').split(/,\s*|\s+and\s+/).map(function (x) { return x.trim(); }).filter(Boolean);
  }
  // Who the signed-in person is, as the steps name people. A shared parents' account ("Dad+Mom") is both.
  function myNames() {
    return String(HUB.user.name || HUB.user.firstName || '').split(/\s*(?:\+|&|\/|,|\band\b)\s*/)
      .map(function (x) { return x.trim().split(/\s+/)[0]; }).filter(Boolean);
  }
  // A step is someone's when it names them; "Whoever is there" steps belong to everyone.
  function stepFor(s, names) {
    var w = whoList(s.who);
    return /^whoever/i.test(s.who) || w.some(function (n) { return names.indexOf(n) >= 0; });
  }
  function nextFor(steps, names, run) {
    return steps.filter(function (s) { return stepFor(s, names) && !(run && run.checks[s.id]); })[0] || null;
  }

  // "Tab: words" lines. {passed} and {unable} expand to one line per person.
  function contactRefs(text, f) {
    var out = [];
    text.split(/\n|;/).forEach(function (line) {
      var m = line.match(/^\s*([^:]+):\s*(.+?)\s*$/);
      if (!m) return;
      var list = [m[2]];
      if (/\{passed\}/.test(m[2])) list = f.passed.map(function (n) { return m[2].replace(/\{passed\}/g, n); });
      if (/\{unable\}/.test(m[2])) list = f.unable.map(function (n) { return m[2].replace(/\{unable\}/g, n); });
      list.forEach(function (w) { out.push({ topic: m[1].trim(), words: fill(w, f) }); });
    });
    return out;
  }
  // The hub entries a reference points to: a match on the item's name, its Name or its Last 4 beats one anywhere.
  function resolveRef(ref) {
    var t = topicByName(ref.topic);
    if (!t) return [];
    var w = ref.words.toLowerCase();
    var strong = t.headers.map(function (h, i) { return i === 0 || /^(name|last 4)/i.test(h) ? i : -1; }).filter(function (i) { return i >= 0; });
    var best = 0, hits = [];
    t.rows.forEach(function (r) {
      var score = strong.some(function (i) { return String(r.cells[i] || '').toLowerCase().indexOf(w) >= 0; }) ? 3
        : r.cells.join(' ').toLowerCase().indexOf(w) >= 0 ? 1 : 0;
      if (!score) return;
      if (score > best) { best = score; hits = []; }
      if (score === best) hits.push(r);
    });
    return hits.map(function (r) { return { topic: t, row: r }; });
  }
  var PHONE = /(?:1-)?\(?\b\d{3}\)?[\s.-]?\d{3}-\d{4}\b/g;
  function phonesIn(t, r) {
    var pi = t.headers.map(function (h, i) { return /phone/i.test(h) ? i : -1; }).filter(function (i) { return i >= 0; });
    var text = (pi.length ? pi.map(function (i) { return r.cells[i]; }) : r.cells.slice(1)).join(' ');
    return (String(text).match(PHONE) || []).slice(0, 2);
  }
  function contactCard(hit, backTo) {
    var t = hit.topic, r = hit.row, ni = t.headers.indexOf('Name');
    var name = ni > 0 && r.cells[ni] ? String(r.cells[ni]) : '';
    var kids = [el('div', {}, [el('b', { text: r.cells[0] || '' }), name ? el('span', { class: 'muted', text: ' · ' + name }) : null])];
    var row = el('div', { class: 'links' });
    phonesIn(t, r).forEach(function (p) {
      row.appendChild(el('a', { class: 'btn ghost small', href: 'tel:' + p.replace(/[^\d]/g, ''), text: '📞 ' + p }));
    });
    if (hasScan(t, r.row)) row.appendChild(docButton(t, r.row, r.cells[0], backTo, true));
    row.appendChild(el('button', { class: 'btn ghost small', type: 'button', text: 'Open', onclick: function () {
      function again() {
        clear();
        app.appendChild(back(backTo));
        app.appendChild(el('div', { class: 'muted small', text: t.name }));
        app.appendChild(itemCard(t, r, again));
      }
      again();
    } }));
    kids.push(row);
    return el('div', { class: 'contact' }, kids);
  }

  function attorney() {
    var t = topicByName('People and roles');
    var r = t && t.rows.filter(function (x) { return /estate attorney/i.test(x.cells[0]); })[0];
    var ni = t ? t.headers.indexOf('Name') : -1;
    return r && ni > 0 && r.cells[ni] ? String(r.cells[ni]).split(',').pop().trim() : 'the estate attorney';
  }

  // A card on home for each Playbook in use.
  function runBanner(run) {
    var p = pathFor(run.scenario), done = p.steps.filter(function (s) { return run.checks[s.id]; }).length;
    var me = myNames(), mine = p.steps.filter(function (s) { return stepFor(s, me); });
    var left = mine.filter(function (s) { return !run.checks[s.id]; }), nx = left[0];
    return el('button', { class: 'card banner', onclick: function () { PB_VIEW = null; playbookPath(run.scenario); } }, [
      el('div', { class: 'small', text: '📘 Playbook in use · ' + (run.title || scenTitle(run.scenario)) }),
      el('b', { text: nx ? 'Your next step: ' + nx.title : mine.length ? 'Your steps are all done' : 'See the steps' }),
      el('div', { class: 'small', text: (mine.length ? left.length + ' of your ' + mine.length + ' steps left · ' : '') + done + ' of ' + p.steps.length + ' done overall ›' })
    ]);
  }

  // Start: who is it about?
  function playbookHome() {
    PB_VIEW = null;
    clear();
    app.appendChild(back(home));
    app.appendChild(el('h2', { text: 'Playbook' }));
    if (!HUB.playbook.open) app.appendChild(el('div', { class: 'notice', text: 'Only you can see this. Look through each path, then show it to the family from the control panel.' }));
    app.appendChild(el('p', { class: 'muted', text: activeRuns().length ? 'What to do, and who does it, if something happens to Dad or Mom. Two taps and you have the steps in order.'
      : "There's nothing to do here today. It's ready if it's ever needed: two taps show who does what, in order, if something happens to Dad or Mom." }));
    activeRuns().forEach(function (run) { app.appendChild(runBanner(run)); });
    app.appendChild(el('h3', { class: 'section', text: 'Who is it about?' }));
    app.appendChild(el('div', { class: 'grid three' }, ['Dad', 'Mom', 'Both'].map(function (w) {
      return el('button', { class: 'tile big', onclick: function () { pbWhat(w); } }, [el('div', { text: w === 'Both' ? 'Dad and Mom' : w })]);
    })));
  }

  // Then: what happened?
  function pbWhat(who) {
    clear();
    app.appendChild(back(playbookHome));
    app.appendChild(el('h2', { text: 'What happened?' }));
    var choices;
    if (who === 'Both') choices = [
      ['Both passed away', { dad: 'passed', mom: 'passed' }],
      ["Both can't manage right now", 'In the hospital, or can\'t handle their affairs', { dad: 'unable', mom: 'unable' }],
      ["One passed away, the other can't manage", null]
    ];
    else {
      var me = who === 'Dad' ? 'dad' : 'mom';
      choices = [['Passed away', mk(me, 'passed')],
        ["Can't manage right now", 'In the hospital, or can\'t handle money or decisions', mk(me, 'unable')]];
    }
    function mk(k, v) { var s = { dad: 'ok', mom: 'ok' }; s[k] = v; return s; }
    var grid = el('div', { class: 'grid two' });
    choices.forEach(function (c) {
      var scen = c[c.length - 1], note = c.length === 3 ? c[1] : '';
      grid.appendChild(el('button', { class: 'tile big', onclick: function () { if (scen) playbookPath(scen); else pbWhichPassed(); } },
        [el('div', { text: c[0] }), note ? el('div', { class: 'n', text: note }) : null]));
    });
    app.appendChild(grid);
  }
  function pbWhichPassed() {
    clear();
    app.appendChild(back(function () { pbWhat('Both'); }));
    app.appendChild(el('h2', { text: 'Who passed away?' }));
    app.appendChild(el('div', { class: 'grid two' }, [
      el('button', { class: 'tile big', onclick: function () { playbookPath({ dad: 'passed', mom: 'unable' }); } }, [el('div', { text: 'Dad' }), el('div', { class: 'n', text: "and Mom can't manage" })]),
      el('button', { class: 'tile big', onclick: function () { playbookPath({ dad: 'unable', mom: 'passed' }); } }, [el('div', { text: 'Mom' }), el('div', { class: 'n', text: "and Dad can't manage" })])
    ]));
  }

  var PB_VIEW = null;   // whose steps the path shows: null = the signed-in person's, '' = everyone's, or a name
  // The path: steps in order. When it's in use, every step has a shared checkmark.
  function playbookPath(scen) {
    clear();
    var run = runFor(scen), p = pathFor(scen), f = p.facts;
    app.appendChild(back(playbookHome));
    app.appendChild(el('h2', { text: scenTitle(scen) }));
    app.appendChild(el('p', { class: 'muted', text: f.withLead ? f.lead + ' has the say. The family does these steps together with ' + f.lead + '.'
      : f.ok.length === 1 ? f.lead + ' is in charge. Everyone helps.' : f.lead + ' leads, as the family papers name. Everyone helps.' }));
    app.appendChild(el('div', { class: 'notice small', text: 'General guidance to help the family, not legal advice. Legal questions go to ' + attorney() + '.' }));

    if (run) {
      var done = p.steps.filter(function (s) { return run.checks[s.id]; }).length;
      var bar = el('span');
      bar.style.width = Math.round(100 * done / Math.max(1, p.steps.length)) + '%';   // CSSOM, so the CSP allows it
      app.appendChild(el('div', { class: 'progress' }, [bar]));
      app.appendChild(el('p', { class: 'muted small', text: done + ' of ' + p.steps.length + ' done · started ' + (run.started || '') + (run.startedBy ? ' by ' + run.startedBy : '') }));
    } else {
      app.appendChild(el('p', { class: 'muted small', text: 'Exploring. Nothing is started and nobody has anything to do. ' + p.steps.length + ' steps.' }));
    }

    // It opens on the signed-in person's own steps. Everyone's steps, or anyone else's, are one tap away.
    var me = myNames();
    var people = [];
    p.steps.forEach(function (s) { whoList(s.who).forEach(function (n) { if (people.indexOf(n) < 0 && !/^whoever/i.test(n) && me.indexOf(n) < 0) people.push(n); }); });
    var haveMine = p.steps.some(function (s) { return stepFor(s, me) && !/^whoever/i.test(s.who); });
    var view = PB_VIEW === null ? (haveMine ? 'me' : '') : PB_VIEW;
    if (view && view !== 'me' && people.indexOf(view) < 0) view = haveMine ? 'me' : '';
    if (view === 'me' && !haveMine) view = '';
    var YOURS = 'Your steps', ALL = 'Everyone';
    var labels = (haveMine ? [YOURS] : []).concat([ALL]).concat(people.map(function (n) { return HUB.isAdmin ? 'As ' + n : n; }));
    var current = view === 'me' ? YOURS : !view ? ALL : (HUB.isAdmin ? 'As ' + view : view);
    app.appendChild(chips(labels, [current], false, function (sel) {
      var l = sel[0] || current;
      PB_VIEW = l === YOURS ? 'me' : l === ALL ? '' : l.replace(/^As /, '');
      playbookPath(scen);
    }));

    var names = view === 'me' ? me : view ? [view] : null;
    var shown = names ? p.steps.filter(function (s) { return stepFor(s, names); }) : p.steps;
    var nx = names && run ? nextFor(p.steps, names, run) : null;   // "Up next" only while it's in use
    if (names) {
      var whose = view === 'me' ? 'Your' : view + "'s";
      var left = shown.filter(function (s) { return !(run && run.checks[s.id]); }).length;
      app.appendChild(el('p', { class: 'muted small', text: whose + ' steps: ' + shown.length + (run ? ', ' + left + ' left' : '') +
        '. Steps for "whoever is there" show for everyone.' + (view !== 'me' && HUB.isAdmin ? ' This is what ' + view + ' sees.' : '') }));
    }
    var n = 0, phase = -1;
    shown.forEach(function (s) {
      if (s.phase !== phase) { phase = s.phase; app.appendChild(el('h3', { class: 'section', text: PHASES[phase] })); }
      n++;
      app.appendChild(stepCard(s, n, run, scen, nx === s));
    });
    if (names && !shown.length) app.appendChild(el('p', { class: 'muted', text: 'No steps for ' + (view === 'me' ? 'you' : view) + ' in this one.' }));

    if (run) {
      if (HUB.isAdmin) app.appendChild(el('div', { class: 'row' }, [
        el('button', { class: 'btn ghost small', text: 'Clear all checkmarks', onclick: function (e) {
          if (!confirm('Clear every checkmark on this Playbook?')) return;
          e.target.disabled = true;
          call('playbookClear', [run.id], function () { load(function () { playbookPath(scen); }); });
        } }),
        el('button', { class: 'btn ghost small danger', text: 'Close this Playbook', onclick: function (e) {
          if (!confirm('Close this Playbook? It leaves the home screen. Checkmarks are kept in the sheet.')) return;
          e.target.disabled = true;
          call('playbookClose', [run.id], function () { load(playbookHome); });
        } })
      ]));
    } else {
      // Exploring is free. Only Go starts it for real, and it asks twice in plain words.
      var start = el('button', { class: 'btn go', text: '▶ Go: this is happening' });
      start.addEventListener('click', function () {
        if (!confirm('Only press Go if this has really happened: ' + scenTitle(scen) + '.\n\nIt goes on everyone\'s home screen with shared checkmarks.')) return;
        if (!confirm('Start the Playbook for "' + scenTitle(scen) + '" now?')) return;
        start.disabled = true;
        call('playbookStart', [scen], function () { load(function () { playbookPath(scen); }); });
      });
      app.appendChild(el('div', { class: 'card gocard' }, [
        el('p', { class: 'muted small', text: "You're just exploring. Look around as much as you like; nothing happens and nobody is told." }),
        el('p', { class: 'muted small', text: 'If this ever really happens, press Go. It shows on everyone\'s home screen and everyone can tick off steps.' }),
        el('div', { class: 'row' }, [start])
      ]));
    }
  }

  function p_lead(s) { var m = s.who.match(/\(with ([^)]+)\)/); return m ? m[1] + ' decides. You make the calls and handle the paperwork together.' : ''; }
  function stepCard(s, n, run, scen, isNext) {
    var check = run && run.checks[s.id];
    var card = el('div', { class: 'card step' + (check ? ' done' : '') + (isNext ? ' next' : '') });
    if (isNext) card.appendChild(el('div', { class: 'upnext', text: 'Up next' }));
    var head = el('div', { class: 'stephead' });
    if (run) {
      var box = el('button', { class: 'tick' + (check ? ' on' : ''), type: 'button', 'aria-pressed': check ? 'true' : 'false',
        'aria-label': check ? 'Mark not done' : 'Mark done', text: check ? '✓' : '' });
      box.addEventListener('click', function () {
        box.disabled = true;
        call('playbookCheck', [run.id, s.id, !check], function (checks) { run.checks = checks; playbookPath(scen); },
          function (m) { box.disabled = false; alertBox(m); });
      });
      head.appendChild(box);
    } else {
      head.appendChild(el('span', { class: 'num', text: String(n) }));
    }
    head.appendChild(el('div', { class: 'grow' }, [el('h3', { text: s.title }), el('span', { class: 'badge who', text: s.who })]));
    card.appendChild(head);
    if (check) card.appendChild(el('div', { class: 'muted small', text: 'Done by ' + check.by + ' · ' + check.at }));
    if (s.withLead) card.appendChild(el('div', { class: 'muted small', text: p_lead(s) }));
    if (s.details) card.appendChild(el('div', { class: 'kv', text: s.details }));
    var seen = {};
    s.contacts.forEach(function (ref) {
      resolveRef(ref).slice(0, 3).forEach(function (hit) {
        var k = hit.topic.name + '#' + hit.row.row;
        if (seen[k]) return; seen[k] = 1;
        card.appendChild(contactCard(hit, function () { playbookPath(scen); }));
      });
    });
    if (s.why) card.appendChild(el('div', { class: 'muted small why', text: 'Why: ' + s.why }));
    return card;
  }

  document.getElementById('home').addEventListener('click', function () { if (HUB) load(home); });
  document.getElementById('out').addEventListener('click', function () {
    var t = getToken(); setToken('');
    callOpen('signOut', [t], function () { signIn('You are signed out.'); });
  });
  if (getToken()) load(home); else signIn();
})();
