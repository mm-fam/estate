// Shows a scanned document inside the page: PDFs page by page with pdf.js (kept in vendor/pdfjs,
// loaded only when a document is opened), pictures as they are. Nothing leaves the page.
(function () {
  'use strict';
  var BASE = 'vendor/pdfjs/';
  var loading = null;

  function loadPdfJs() {
    if (window.pdfjsLib) return Promise.resolve(window.pdfjsLib);
    if (!loading) loading = new Promise(function (resolve, reject) {
      var s = document.createElement('script');
      s.src = BASE + 'pdf.min.js?v=3.11.174';
      s.onload = function () {
        var lib = window.pdfjsLib;
        if (!lib) return reject(new Error('The document viewer did not load.'));
        lib.GlobalWorkerOptions.workerSrc = BASE + 'pdf.worker.min.js?v=3.11.174';
        resolve(lib);
      };
      s.onerror = function () { loading = null; reject(new Error('The document viewer did not load. Check your connection.')); };
      document.head.appendChild(s);
    });
    return loading;
  }

  function bytesOf(b64) {
    var bin = atob(b64), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  // Renders into `into` and resolves with the number of pages. onPage(n, total) reports progress.
  function render(into, b64, type, onPage) {
    var bytes = bytesOf(b64);
    if (type.indexOf('image/') === 0) {
      var img = document.createElement('img');
      img.className = 'docpage';
      img.alt = 'Scanned page';
      img.src = URL.createObjectURL(new Blob([bytes], { type: type }));
      into.appendChild(img);
      return Promise.resolve(1);
    }
    return loadPdfJs().then(function (lib) {
      return lib.getDocument({ data: bytes, isEvalSupported: false, standardFontDataUrl: BASE + 'standard_fonts/' }).promise;
    }).then(function (pdf) {
      var total = pdf.numPages, n = 0;
      var width = Math.max(280, into.clientWidth || 360);
      var ratio = Math.min(2, window.devicePixelRatio || 1);
      function next() {
        if (n >= total) return total;
        n++;
        return pdf.getPage(n).then(function (page) {
          var base = page.getViewport({ scale: 1 });
          var vp = page.getViewport({ scale: (width / base.width) * ratio });
          var c = document.createElement('canvas');
          c.className = 'docpage';
          c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
          c.style.width = '100%';   // set through CSSOM, which the page's CSP allows
          into.appendChild(c);
          return page.render({ canvasContext: c.getContext('2d'), viewport: vp }).promise.then(function () {
            page.cleanup();
            if (onPage) onPage(n, total);
            return next();
          });
        });
      }
      return next();
    });
  }

  // A file to save, for the "Save a copy" button.
  function fileUrl(b64, type) { return URL.createObjectURL(new Blob([bytesOf(b64)], { type: type })); }

  window.EstateViewer = { render: render, fileUrl: fileUrl };
})();
