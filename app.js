(function () {
  'use strict';
  // Everything from the sheet is shown with textContent, never as HTML.
  var HUB = null;
  var app = document.getElementById('app');

  var HINTS = {
    'Title held by': "Dad, Mom, or the trust's name",
    'Where the original is': "For example: the attorney's office, the safe at home",
    'Where the policy is': "For example: the file cabinet, with the agent",
    'Where keys are kept': 'Where, not the alarm code',
    'Last 4 digits': 'Only the last 4 digits, never the full number',
    'Payout rules': 'When money can be paid out, and to whom',
    'How the family gets access': 'Who to ask or where to look. No passwords.',
    'Property tax due dates': 'For example: April 30 and October 31',
    'Estimated value': 'A rough number is fine, with a date in the next box',
    'Value': 'A rough number is fine, with a date in the next box',
    'Balance': 'A rough number is fine, with a date in the next box',
    'Coverage amount': 'The amount the policy pays out'
  };
  var LONG = /notes|wishes|payout|what it holds|access/i;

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
  function showError(msg) { clear(); app.appendChild(el('div', { class: 'err', text: msg })); }
  // The session token lives only on this device. The server checks it on every call.
  var TOKEN_KEY = 'murelloEstateToken';
  function getToken() { try { return localStorage.getItem(TOKEN_KEY) || ''; } catch (e) { return ''; } }
  function setToken(t) { try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY); } catch (e) {} }
  function errText(e) { return e && e.message ? e.message : String(e); }
  function isAuthError(msg) { return msg.indexOf('AUTH: ') >= 0; }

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
  function call(fn, args, ok) {
    api(fn, [getToken()].concat(args || [])).then(ok, function (e) {
      var msg = errText(e);
      if (isAuthError(msg)) { setToken(''); return signIn(msg.slice(msg.indexOf('AUTH: ') + 6)); }
      alertBox(msg);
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
    document.querySelectorAll('button[disabled]').forEach(function (x) { x.disabled = false; });
  }
  function looksLikeFullNumber(label, v) {
    if (/phone/i.test(label)) return false;
    return /\d{9,}/.test(String(v).replace(/[\s\-.]/g, ''));
  }
  function topicByName(n) { return HUB.topics.filter(function (t) { return t.name === n; })[0]; }
  function back(fn) { return el('button', { class: 'back', text: '‹ Back', onclick: fn }); }

  function load(then) {
    call('getHub', [], function (h) {
      HUB = h;
      document.getElementById('who').textContent = h.user.name;
      document.getElementById('out').hidden = false;
      (then || home)();
    });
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
    function check() {
      var v = code.value.replace(/\D/g, '');
      if (v.length !== 6) return alertBox('Please enter the 6-digit code from the email.');
      go.disabled = true;
      callOpen('verifyCode', [email, v], function (res) { setToken(res.token); load(home); });
    }
    go.addEventListener('click', check);
    code.addEventListener('keydown', function (e) { if (e.key === 'Enter') check(); });
    app.appendChild(el('div', { class: 'card' }, [
      el('h2', { text: 'Check your email' }),
      el('p', { class: 'muted', text: said }),
      el('p', { class: 'muted', text: 'Sent to ' + email + '. It can take a minute, and may land in spam.' }),
      code, el('div', { class: 'row' }, [go, el('button', { class: 'btn ghost', text: 'Use another email', onclick: function () { signIn(); } })])
    ]));
    code.focus();
  }

  /* ---------- Home ---------- */
  function home() {
    clear();
    var openQ = HUB.questions ? HUB.questions.rows.filter(function (r) { return r.cells[4] !== 'Answered'; }).length : 0;
    var search = el('input', { type: 'search', placeholder: 'Search everything' });
    search.addEventListener('keydown', function (e) { if (e.key === 'Enter' && search.value.trim()) results(search.value.trim()); });
    app.appendChild(el('div', { class: 'card' }, [
      el('h2', { text: 'Hi ' + HUB.user.name }),
      el('p', { class: 'muted', text: 'Where everything is, and who to call. No full account numbers or passwords live here.' }),
      search
    ]));
    var actions = el('div', { class: 'row' }, [
      el('button', { class: 'btn', text: 'Add something', onclick: function () { addStep1(); } }),
      el('button', { class: 'btn ghost', text: 'Questions' + (openQ ? ' (' + openQ + ' open)' : ''), onclick: questions })
    ]);
    if (HUB.isAdmin && HUB.inbox) {
      var n = HUB.inbox.rows.filter(function (r) { return r.cells[6] === 'New'; }).length;
      actions.appendChild(el('button', { class: 'btn ghost', text: 'Inbox' + (n ? ' (' + n + ')' : ''), onclick: inbox }));
    }
    if (HUB.isAdmin) {
      actions.appendChild(el('button', { class: 'btn ghost', text: 'Sign everyone out', onclick: function (e) {
        if (!confirm('Sign out every device, including this one?')) return;
        e.target.disabled = true;
        call('signOutEveryone', [], function () { setToken(''); signIn('Everyone is signed out.'); });
      } }));
    }
    app.appendChild(actions);
    var grid = el('div', { class: 'grid' });
    HUB.topics.forEach(function (t) {
      grid.appendChild(el('button', { class: 'tile', onclick: function () { topic(t.name); } }, [
        el('div', { text: t.name }),
        el('div', { class: 'n', text: t.rows.length + (t.rows.length === 1 ? ' item' : ' items') })
      ]));
    });
    app.appendChild(grid);
  }

  function itemCard(t, r) {
    var kids = [el('h3', { text: r.cells[0] || '(untitled)' })];
    t.headers.forEach(function (h, i) {
      if (i === 0 || !h || !String(r.cells[i] || '').trim()) return;
      kids.push(el('div', { class: 'kv' }, [el('b', { text: h + ': ' }), String(r.cells[i])]));
    });
    return el('div', { class: 'card' }, kids);
  }

  function topic(name) {
    clear();
    var t = topicByName(name);
    app.appendChild(back(home));
    app.appendChild(el('h2', { text: t.name }));
    if (!t.rows.length) app.appendChild(el('p', { class: 'muted', text: 'Nothing here yet.' }));
    t.rows.forEach(function (r) { app.appendChild(itemCard(t, r)); });
    app.appendChild(el('div', { class: 'row' }, [
      el('button', { class: 'btn', text: 'Add or update in ' + t.name, onclick: function () { addStep2(t.name); } })
    ]));
  }

  function results(q) {
    clear();
    app.appendChild(back(home));
    app.appendChild(el('h2', { text: 'Results for "' + q + '"' }));
    var ql = q.toLowerCase(), hits = 0;
    HUB.topics.forEach(function (t) {
      t.rows.forEach(function (r) {
        if (r.cells.join(' ').toLowerCase().indexOf(ql) >= 0) {
          hits++;
          var c = itemCard(t, r);
          c.insertBefore(el('div', { class: 'muted', text: t.name }), c.firstChild);
          app.appendChild(c);
        }
      });
    });
    if (!hits) app.appendChild(el('p', { class: 'muted', text: 'Nothing matched. Try another word, or ask a question.' }));
  }

  /* ---------- Add something: a guided flow ---------- */
  var draft = null;

  function addStep1() {
    clear();
    draft = { topic: '', row: 0, fields: {}, urgent: false, note: '' };
    app.appendChild(back(home));
    app.appendChild(el('div', { class: 'steps', text: 'Step 1 of 4' }));
    app.appendChild(el('h2', { text: 'What is this about?' }));
    var grid = el('div', { class: 'grid' });
    HUB.topics.forEach(function (t) {
      grid.appendChild(el('button', { class: 'tile', text: t.name, onclick: function () { addStep2(t.name); } }));
    });
    app.appendChild(grid);
  }

  function addStep2(name) {
    if (!draft || draft.topic !== name) draft = { topic: name, row: 0, fields: {}, urgent: false, note: '' };
    draft.topic = name;
    var t = topicByName(name);
    if (!t.rows.length) { draft.row = 0; return addStep3(); }
    clear();
    app.appendChild(back(addStep1));
    app.appendChild(el('div', { class: 'steps', text: 'Step 2 of 4 · ' + name }));
    app.appendChild(el('h2', { text: 'Is this something new, or an update?' }));
    var grid = el('div', { class: 'grid' });
    grid.appendChild(el('button', { class: 'tile', text: 'Something new', onclick: function () { draft.row = 0; draft.fields = {}; addStep3(); } }));
    t.rows.forEach(function (r) {
      grid.appendChild(el('button', { class: 'tile', onclick: function () { draft.row = r.row; draft.fields = {}; addStep3(); } }, [
        el('div', { text: 'Update: ' + (r.cells[0] || 'row ' + r.row) })
      ]));
    });
    app.appendChild(grid);
  }

  function addStep3() {
    clear();
    var t = topicByName(draft.topic);
    var current = draft.row ? t.rows.filter(function (r) { return r.row === draft.row; })[0] : null;
    app.appendChild(back(function () { addStep2(draft.topic); }));
    app.appendChild(el('div', { class: 'steps', text: 'Step 3 of 4 · ' + draft.topic }));
    app.appendChild(el('h2', { text: current ? 'What changed?' : 'Tell us about it' }));
    app.appendChild(el('p', { class: 'muted', text: current ? 'Fill in only what changed. Leave the rest blank.' : 'Fill in what you know. Blanks are fine.' }));
    var inputs = {};
    t.headers.forEach(function (h, i) {
      if (!h) return;
      var lab = el('label', { class: 'f', text: h });
      var input = LONG.test(h) ? el('textarea') : el('input', { type: 'text' });
      if (current && current.cells[i]) input.setAttribute('placeholder', 'Now: ' + current.cells[i]);
      input.value = draft.fields[h] || '';
      inputs[h] = input;
      app.appendChild(lab);
      if (HINTS[h]) app.appendChild(el('div', { class: 'hint', text: HINTS[h] }));
      app.appendChild(input);
    });
    app.appendChild(el('div', { class: 'row' }, [
      el('button', { class: 'btn', text: 'Next', onclick: function () {
        draft.fields = {};
        for (var h in inputs) {
          var v = inputs[h].value.trim();
          if (!v) continue;
          if (looksLikeFullNumber(h, v)) return alertBox('"' + h + '" looks like a full account or ID number. Please use the last 4 digits only.');
          draft.fields[h] = v;
        }
        addStep4();
      } })
    ]));
  }

  function addStep4() {
    clear();
    app.appendChild(back(addStep3));
    app.appendChild(el('div', { class: 'steps', text: 'Step 4 of 4 · ' + draft.topic }));
    app.appendChild(el('h2', { text: 'Anything else?' }));
    var note = el('textarea', { placeholder: 'Anything Mike should know or do' });
    note.value = draft.note || '';
    var urgent = el('input', { type: 'checkbox', id: 'urg' });
    urgent.checked = !!draft.urgent;
    app.appendChild(note);
    app.appendChild(el('p', {}, [urgent, el('label', { for: 'urg', text: ' This is urgent' })]));
    var summary = el('div', { class: 'card' }, [el('h3', { text: 'You are sending' })]);
    var keys = Object.keys(draft.fields);
    if (!keys.length) summary.appendChild(el('div', { class: 'muted', text: 'No details, only the note below.' }));
    keys.forEach(function (k) { summary.appendChild(el('div', { class: 'kv' }, [el('b', { text: k + ': ' }), draft.fields[k]])); });
    app.appendChild(summary);
    var send = el('button', { class: 'btn', text: 'Send to Murello Estate' });
    send.addEventListener('click', function () {
      draft.note = note.value.trim();
      draft.urgent = urgent.checked;
      if (draft.note && looksLikeFullNumber('note', draft.note)) return alertBox('Your note looks like it holds a full account or ID number. Please use the last 4 digits only.');
      if (!keys.length && !draft.note) return alertBox('There is nothing to send yet.');
      send.disabled = true;
      call('submitEntry', [draft], function () {
        clear();
        app.appendChild(el('div', { class: 'notice', text: 'Thanks. Mike will add it to Murello Estate.' }));
        app.appendChild(el('div', { class: 'row' }, [
          el('button', { class: 'btn', text: 'Add something else', onclick: addStep1 }),
          el('button', { class: 'btn ghost', text: 'Home', onclick: function () { load(home); } })
        ]));
      });
    });
    app.appendChild(el('div', { class: 'row' }, [send]));
  }

  /* ---------- Questions ---------- */
  function questions() {
    clear();
    app.appendChild(back(home));
    app.appendChild(el('h2', { text: 'Questions' }));
    var sel = el('select', {}, [el('option', { value: 'General', text: 'General' })]);
    HUB.topics.forEach(function (t) { sel.appendChild(el('option', { value: t.name, text: t.name })); });
    var q = el('textarea', { placeholder: 'What would you like to know?' });
    var ask = el('button', { class: 'btn', text: 'Ask' });
    ask.addEventListener('click', function () {
      if (!q.value.trim()) return alertBox('Please type your question.');
      ask.disabled = true;
      call('askQuestion', [{ topic: sel.value, question: q.value }], function () { load(questions); });
    });
    app.appendChild(el('div', { class: 'card' }, [el('h3', { text: 'Ask a question' }), sel, el('div', { class: 'gap' }), q, el('div', { class: 'row' }, [ask])]));

    var rows = (HUB.questions ? HUB.questions.rows.slice() : []).reverse();
    rows.sort(function (a, b) { return (a.cells[4] === 'Answered') - (b.cells[4] === 'Answered'); });
    if (!rows.length) app.appendChild(el('p', { class: 'muted', text: 'No questions yet.' }));
    rows.forEach(function (r) {
      var c = r.cells, answered = c[4] === 'Answered';
      var card = el('div', { class: 'card' }, [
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
          if (!a.value.trim()) return alertBox('Please type an answer.');
          if (looksLikeFullNumber('answer', a.value)) return alertBox('That answer looks like it holds a full account or ID number. Please use the last 4 digits only.');
          b.disabled = true;
          call('answerQuestion', [r.row, a.value], function () { load(questions); });
        });
        card.appendChild(a);
        card.appendChild(el('div', { class: 'row' }, [b]));
      }
      app.appendChild(card);
    });
  }

  /* ---------- Inbox (admin) ---------- */
  function inbox() {
    clear();
    app.appendChild(back(home));
    app.appendChild(el('h2', { text: 'Inbox' }));
    var rows = HUB.inbox.rows.filter(function (r) { return r.cells[6] === 'New'; });
    if (!rows.length) app.appendChild(el('p', { class: 'muted', text: 'Nothing waiting to be filed.' }));
    rows.forEach(function (r) {
      var c = r.cells;
      var file = el('button', { class: 'btn', text: 'File it' });
      var dismiss = el('button', { class: 'btn ghost', text: 'Dismiss' });
      file.addEventListener('click', function () { file.disabled = true; call('fileEntry', [r.row], function () { load(inbox); }); });
      dismiss.addEventListener('click', function () { dismiss.disabled = true; call('dismissEntry', [r.row], function () { load(inbox); }); });
      app.appendChild(el('div', { class: 'card' }, [
        el('div', { class: 'muted' }, [(c[1] || '') + ' · ' + (c[0] || ''), c[5] === 'Yes' ? el('span', { class: 'badge urgent', text: 'Urgent' }) : null]),
        el('h3', { text: (c[2] || '') + ' · ' + (c[3] || '') }),
        el('div', { class: 'kv', text: c[4] || '' }),
        el('div', { class: 'row' }, [file, dismiss])
      ]));
    });
  }

  document.getElementById('home').addEventListener('click', function () { if (HUB) load(home); });
  document.getElementById('out').addEventListener('click', function () {
    var t = getToken(); setToken('');
    callOpen('signOut', [t], function () { signIn('You are signed out.'); });
  });
  if (getToken()) load(home); else signIn();
})();
