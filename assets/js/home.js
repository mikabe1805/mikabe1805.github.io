/* Homepage progress uses the shared frame scheduler. */
(function () {
  "use strict";
  var MB = window.MB;
  if (!MB) return;

  var doc = document;
  var progBar = MB.$(".nav-progress i");

  if (progBar) {
    var docEl = doc.documentElement;
    var maxScroll = 1;
    var lastProgress = -1;

    function measureScroll() {
      maxScroll = Math.max(1, docEl.scrollHeight - (MB.vh || window.innerHeight || 1));
    }

    function tickProgress() {
      var p = MB.clamp((MB.scrollY || 0) / maxScroll, 0, 1);
      if (Math.abs(p - lastProgress) < 0.0008) return;
      lastProgress = p;
      progBar.style.transform = "scaleX(" + p.toFixed(4) + ")";
    }

    measureScroll();
    MB.onLayout(measureScroll);
    MB.loop.add(tickProgress);
  }
})();

(function () {
  'use strict';
  const link = document.getElementById('fault-invite');
  const box = document.getElementById('fault-viewer');
  if (!link || !box || typeof box.showModal !== 'function') return;
  const buttons = Array.from(box.querySelectorAll('.fv-options button'));
  const panels = Array.from(box.querySelectorAll('[data-fault-panel]'));
  const note = document.getElementById('fault-note');
  const notes = [note.textContent,
    'One row off. I aligned the video with the breadboard grid. Pin 5 is in row 27, but the yellow lead enters row 28.',
    'A second frame confirms row 28, even with another wire crossing the view. The lead missed pin 5 and connected to nothing.'];
  function show(i) {
    panels.forEach((p, n) => { p.hidden = n !== i; });
    buttons.forEach((b, n) => b.setAttribute('aria-pressed', String(n === i)));
    note.textContent = notes[i];
  }
  link.setAttribute('aria-haspopup', 'dialog');
  link.setAttribute('aria-controls', box.id);
  link.addEventListener('click', function (e) {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.button > 0) return;
    show(0);
    box.showModal();
    e.preventDefault();
    box.scrollTop = 0;
  });
  buttons.forEach((b, i) => b.addEventListener('click', () => show(i)));
  box.querySelector('.fv-close').addEventListener('click', () => box.close());
  box.addEventListener('click', e => { if (e.target === box) box.close(); });
  box.addEventListener('close', () => link.focus({preventScroll: true}));
})();
