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

/* The Lab 10 catch at the top of the page. The picture opens as the camera took it; once it is in view the read
   comes on over it: a sweep down the board, a lamp on each end as its row is passed, then the ring on the lead in
   Li28, the line to the close-up, and the close-up. The two buttons go back and forth. The line is routed along
   the hole grid from where the ring and the close-up sit at this width. Without motion the read just shows. */
(function catchFigure() {
  "use strict";
  var MB = window.MB;
  if (!MB) return;
  var fig = MB.$("[data-scan-catch]");
  if (!fig) return;
  var btns = MB.$$("[data-catch-set]", fig), path = MB.$(".scan-catch-wire path", fig);
  var ring = MB.$(".scan-catch-plane > .scan-catch-ring", fig), lens = MB.$(".scan-catch-lens-pic", fig);
  var lensRing = MB.$(".scan-catch-ring--lens", fig), stage = MB.$(".scan-catch-stage", fig);

  function set(state, sweep) {
    fig.setAttribute("data-state", state);
    btns.forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-catch-set") === state)); });
    fig.classList.remove("is-sweeping");
    if (state === "read" && sweep && !MB.reduced()) { void fig.offsetWidth; fig.classList.add("is-sweeping"); }
  }
  btns.forEach(function (b) { b.addEventListener("click", function () { set(b.getAttribute("data-catch-set"), true); }); });

  function route() {
    if (!path || !ring || !lens || !lensRing || !stage) return;
    var f = fig.getBoundingClientRect(), r = ring.getBoundingClientRect(), l = lens.getBoundingClientRect();
    var t = lensRing.getBoundingClientRect(), s = stage.getBoundingClientRect();
    if (!f.width || !r.width) return;
    var n = function (v) { return Math.round(v * 10) / 10; };
    var x = n(r.left + r.width / 2 - f.left), y = n(r.bottom - f.top + 3), ty = n(t.top + t.height / 2 - f.top), d;
    if (l.top > s.bottom - 4) {   /* the close-up sits under the board: down, across, down into its top edge */
      var tx = n(t.left + t.width / 2 - f.left), mid = n((s.bottom + l.top) / 2 - f.top);
      d = "M" + x + " " + y + "V" + mid + "H" + tx + "V" + n(l.top - f.top);
    } else d = "M" + x + " " + y + "V" + ty + "H" + n(l.left - f.left);   /* beside it: down the column, then along the row */
    path.setAttribute("d", d);
  }
  route();
  addEventListener("resize", route);
  addEventListener("load", route);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(route);
  if ("ResizeObserver" in window) new ResizeObserver(route).observe(fig);

  var live = function () { requestAnimationFrame(function () { fig.classList.add("is-live"); }); };
  if (MB.reduced() || !("IntersectionObserver" in window)) { live(); return; }
  set("filmed", false);
  live();
  var io = new IntersectionObserver(function (es) {
    if (!es.some(function (e) { return e.isIntersecting; })) return;
    io.disconnect();
    setTimeout(function () { if (fig.getAttribute("data-state") === "filmed") set("read", true); }, 700);
  }, { threshold: 0.45 });
  io.observe(stage);
})();
