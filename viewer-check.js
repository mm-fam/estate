// Temporary self-test of the document viewer with two sample files (no family data).
(function () {
  var st = document.getElementById('st'), out = document.getElementById('out'), done = [];
  function b64(buf) { var s = '', a = new Uint8Array(buf); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s); }
  ['check-text.pdf', 'check-scan.pdf'].reduce(function (p, f) {
    return p.then(function () { return fetch('vendor/pdfjs/' + f).then(function (r) { return r.arrayBuffer(); }); })
      .then(function (buf) { return EstateViewer.render(out, b64(buf), 'application/pdf'); })
      .then(function (n) { done.push(f + ':' + n); });
  }, Promise.resolve()).then(function () { st.textContent = 'VIEWER OK ' + done.join(' '); }, function (e) { st.textContent = 'VIEWER FAILED ' + (e && e.message); });
})();
