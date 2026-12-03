/* Select a half-row to inspect the Coverage Assistant's saved observation. */
(function coverage() {
  "use strict";
  var MB = window.MB;
  if (!MB) return;
  var fig = MB.$("[data-scan-cov]");
  if (!fig) return;
  var rows = MB.$$(".scan-cov-row", fig), out = {};
  MB.$$("[data-cov]", fig).forEach(function (n) { out[n.getAttribute("data-cov")] = n; });
  if (!rows.length || !out.name) return;
  function pick(b, focus) {
    rows.forEach(function (r) {
      var on = r === b;
      r.setAttribute("aria-checked", String(on));
      r.tabIndex = on ? 0 : -1;
    });
    out.name.textContent = b.getAttribute("data-name");
    out.word.textContent = b.getAttribute("data-word");
    out.word.setAttribute("data-v", b.getAttribute("data-s"));
    out.why.textContent = b.getAttribute("data-why");
    out["do"].textContent = b.getAttribute("data-do");
    fig.setAttribute("data-side", b.getAttribute("data-side"));
    if (focus) b.focus();
  }
  rows.forEach(function (b, i) {
    b.addEventListener("click", function () { pick(b, false); });
    b.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse") pick(b, false); });
    b.addEventListener("keydown", function (e) {
      var n = null;
      if (e.key === "ArrowDown" || e.key === "ArrowRight") n = rows[(i + 1) % rows.length];
      else if (e.key === "ArrowUp" || e.key === "ArrowLeft") n = rows[(i + rows.length - 1) % rows.length];
      else if (e.key === "Home") n = rows[0];
      else if (e.key === "End") n = rows[rows.length - 1];
      if (n) { e.preventDefault(); pick(n, true); }
    });
  });
  /* the rows are one hole pitch tall, which is small under a finger: a tap between them goes to the nearest one */
  var sheet = MB.$(".scan-cov-rows", fig);
  if (sheet) sheet.addEventListener("click", function (e) {
    if (e.target.closest && e.target.closest(".scan-cov-row")) return;
    var best = null, bd = 30;
    rows.forEach(function (r) {
      var b = r.getBoundingClientRect();
      if (e.clientX < b.left - 12 || e.clientX > b.right + 12) return;
      var d = Math.abs(e.clientY - (b.top + b.height / 2));
      if (d < bd) { bd = d; best = r; }
    });
    if (best) pick(best, false);
  });
})();
