/* Mika Be portfolio: the Room Notes page you can write on.
   [data-rn-book]   one captured page of the app (900 x 1200 page units) with an ink layer over it, the app's
                    default pen case, and two more screens that show the same page at their own zoom. Every
                    stroke is kept in page units, so it lands on the same spot of all three.
   The numbers here are the app's own (room_notes: lib/domain/notebook.dart inkStrokeWidth and inkStrokeOpacity,
   lib/features/workspace/ink_canvas_renderer.dart, pen_case.dart, ipad_quick_ink_palette.dart). A mouse or a
   finger writes at pressure 0.5, as in the app; a stylus that reports pressure gets the app's width curve.
   Hold to straighten is rn-shape.js, a port of the line and ellipse outcomes of lib/domain/shape_recognition.dart.
   Needs MB (core.js) and MB.pen.input (notes.js). */
(function () {
  "use strict";
  var MB = window.MB;
  if (!MB || !MB.pen) return;

  var PW = 900, PH = 1200;                 /* the page, in page units */
  var PAPER = [44, 44, 39];                /* night paper, 0xFF2C2C27 */
  /* the pen case on night paper: three inks of the everyday pencil, the brush, the highlighter */
  var PENS = {
    pencil: { style: "pencil", color: [199, 187, 170], width: 2.3, name: "Pencil" },
    red: { style: "pencil", color: [224, 108, 117], width: 2.3, name: "Red pencil" },
    blue: { style: "pencil", color: [120, 169, 232], width: 2.3, name: "Blue pencil" },
    brush: { style: "brush", color: [244, 234, 219], width: 4.8, name: "Brush" },
    marker: { style: "highlighter", color: [242, 189, 106], width: 18, name: "Highlighter" }
  };
  var PENCIL_RESPONSE = 0.72, BRUSH_RESPONSE = 0.9, PRESSURE_WEIGHT = 0.58;
  var HIGHLIGHT_ALPHA = 0.4 * 0.70;        /* the ink's own alpha (0x66) times the renderer's 0.70 */
  var CAPTURE_STEP_PX = 1.25;              /* a new sample is kept once the tip has moved this far on screen */

  function rgb(c) { return "rgb(" + c[0] + "," + c[1] + "," + c[2] + ")"; }
  function over(c, a) { return [0, 1, 2].map(function (i) { return Math.round(PAPER[i] + (c[i] - PAPER[i]) * a); }); }

  function widthFor(st, p) {
    if (st.style === "pencil") return st.width * 1.05 * (1 + (p - 0.5) * 0.22 * PENCIL_RESPONSE);
    if (st.style === "brush") return st.width * (1 + (0.30 + Math.pow(p, 0.72) * 1.70 - 1) * BRUSH_RESPONSE);
    return st.width;
  }
  function opacityFor(st, p) {
    if (st.style !== "pencil") return 1;
    return 0.90 + (0.86 + Math.sqrt(MB.clamp(p, 0, 1)) * 0.106 - 0.90) * PENCIL_RESPONSE;
  }
  /* pencil force goes through the app's one-pole filter; the other pens use the raw samples */
  function pressures(st) {
    var out = [], f = st.pts[0].p;
    for (var i = 0; i < st.pts.length; i++) {
      if (st.style === "pencil") { f = i ? f + (st.pts[i].p - f) * PRESSURE_WEIGHT : f; out.push(f); }
      else out.push(st.pts[i].p);
    }
    return out;
  }
  /* the pressure a straightened shape is drawn with: the 75th percentile of the stroke's interior force, the first
     and last tenth left out (shape_recognition.dart heldStrokePressure) */
  function heldPressure(pts) {
    var n = pts.length, from = Math.floor(n * 0.1), to = Math.ceil(n * 0.9), v = [];
    if (!n) return 0.5;
    if (to - from < 4) { from = 0; to = n; }
    for (var i = from; i < to; i++) v.push(MB.clamp(pts[i].p, 0, 1));
    v.sort(function (a, b) { return a - b; });
    return v[Math.round((v.length - 1) * 0.75)];
  }
  /* a recognised stroke becomes the clean shape, settled on the paper's grid where the app would settle it */
  function straighten(RN, st, shape) {
    var p = heldPressure(st.pts), lastRaw = st.pts[st.pts.length - 1];
    if (RN.settle && RN.squareGrid) shape = RN.settle(shape, { x: lastRaw.x, y: lastRaw.y }, RN.squareGrid()) || shape;
    st.pts = RN.resample(shape).map(function (q) { return { x: q.x, y: q.y, p: p }; });
    st.snapped = shape.kind;
  }
  function flat(st) {
    for (var i = 1; i < st.pts.length; i++) if (st.pts[i].p !== st.pts[0].p) return false;
    return true;
  }

  /* one stroke on a canvas whose scale is s pixels per page unit */
  function drawStroke(ctx, s, st) {
    var pts = st.pts, n = pts.length, i;
    if (!n) return;
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    if (st.style === "highlighter") {
      var sum = 0; for (i = 0; i < n; i++) sum += pts[i].p;
      ctx.globalAlpha = HIGHLIGHT_ALPHA; ctx.strokeStyle = rgb(st.color);
      ctx.lineWidth = st.width * (0.90 + sum / n * 0.20) * s;
      trace(ctx, s, pts); ctx.stroke(); ctx.globalAlpha = 1;
      return;
    }
    var p0 = pts[0].p;
    /* pencil is a touch translucent in the app; here it is drawn opaque in the colour that gives over the paper */
    ctx.strokeStyle = ctx.fillStyle = rgb(over(st.color, opacityFor(st, p0)));
    if (n === 1) {
      ctx.beginPath(); ctx.arc(pts[0].x * s, pts[0].y * s, Math.max(0.65, widthFor(st, p0) * 0.48) * s, 0, 6.2832); ctx.fill();
      return;
    }
    if (flat(st)) { ctx.lineWidth = widthFor(st, p0) * s; trace(ctx, s, pts); ctx.stroke(); return; }
    /* a stylus: one quadratic per segment through the midpoints, each with its own width */
    var pr = pressures(st), sx = pts[0].x, sy = pts[0].y;
    for (i = 1; i < n; i++) {
      var a = pts[i - 1], b = pts[i], last = i === n - 1;
      var ex = last ? b.x : (a.x + b.x) / 2, ey = last ? b.y : (a.y + b.y) / 2;
      var p = (pr[i - 1] + pr[i]) / 2;
      ctx.strokeStyle = rgb(over(st.color, opacityFor(st, p)));
      ctx.lineWidth = widthFor(st, p) * s;
      ctx.beginPath(); ctx.moveTo(sx * s, sy * s); ctx.quadraticCurveTo(a.x * s, a.y * s, ex * s, ey * s); ctx.stroke();
      sx = ex; sy = ey;
    }
  }
  function trace(ctx, s, pts) {
    var n = pts.length;
    ctx.beginPath(); ctx.moveTo(pts[0].x * s, pts[0].y * s);
    for (var i = 1; i < n - 1; i++) ctx.quadraticCurveTo(pts[i].x * s, pts[i].y * s, (pts[i].x + pts[i + 1].x) / 2 * s, (pts[i].y + pts[i + 1].y) / 2 * s);
    ctx.lineTo(pts[n - 1].x * s, pts[n - 1].y * s);
  }
  /* highlighter lies under the writing, as in the app */
  function drawAll(ctx, s, list) {
    var i;
    for (i = 0; i < list.length; i++) if (list[i].style === "highlighter") drawStroke(ctx, s, list[i]);
    for (i = 0; i < list.length; i++) if (list[i].style !== "highlighter") drawStroke(ctx, s, list[i]);
  }

  /* the loop the page asks for ("circle the carry path"): a hand-rough turn round the AND gate, its inputs and C */
  function exampleLoop() {
    var cx = 561, cy = 684, rx = 182, ry = 71, n = 104, pts = [];
    for (var i = 0; i <= n; i++) {
      var k = i / n, a = -2.72 + k * 6.6;
      var w = 1 + 0.05 * Math.sin(3 * a + 1.3) + 0.028 * Math.sin(5 * a + 0.4);
      var e = k < 0.5 ? 2 * k * k : 1 - Math.pow(-2 * k + 2, 2) / 2;
      pts.push({ x: cx + rx * w * Math.cos(a) + 7 * k, y: cy + ry * w * Math.sin(a) - 5 * k, p: 0.5, ms: Math.round(1150 * e) });
    }
    return pts;
  }

  MB.$$("[data-rn-book]").forEach(function (root) {
    var surface = MB.$("[data-rn-surface]", root), canvas = MB.$("[data-rn-ink]", root);
    if (!surface || !canvas) return;
    var ctx = canvas.getContext("2d");
    var mirrors = MB.$$("[data-rn-mirror]", root).map(function (c) { return { canvas: c, ctx: c.getContext("2d"), s: 1 }; });
    var tools = MB.$$("[data-rn-tool]", root), undoBtn = MB.$("[data-rn-undo]", root);
    var clearBtn = MB.$("[data-rn-clear]", root), replayBtn = MB.$("[data-rn-replay]", root);
    var status = MB.$("[data-rn-status]", root), sync = MB.$("[data-rn-sync]", root);
    var RN = window.RNShape;
    var touch = window.matchMedia && matchMedia("(pointer: coarse)").matches;
    var TURN = touch ? " Tap the page, then write." : " Your turn.";

    var strokes = [], history = [], cur = null, tool = "pencil";
    var s = 1, dpr = 1, done = document.createElement("canvas"), dctx = done.getContext("2d");
    var raf = 0, used = false, playing = 0, example = null;
    var still = null, tClosed = 0, tLine = 0, erasing = false;

    function say(t) { if (status && status.textContent !== t) status.textContent = t; }
    /* the status line is read out only once the visitor has done something: the example that writes itself is silent */
    function live() { if (status && !status.hasAttribute("aria-live")) status.setAttribute("aria-live", "polite"); }
    function pulse() { if (!sync) return; sync.classList.remove("is-live"); void sync.offsetWidth; sync.classList.add("is-live"); }

    function size() {
      var r = canvas.getBoundingClientRect();
      if (!r.width) return;
      dpr = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = done.width = Math.round(r.width * dpr); canvas.height = done.height = Math.round(r.height * dpr);
      s = canvas.width / PW;
      mirrors.forEach(function (m) {
        var mr = m.canvas.getBoundingClientRect();
        m.canvas.width = Math.max(1, Math.round(mr.width * dpr)); m.canvas.height = Math.max(1, Math.round(mr.height * dpr));
        m.s = m.canvas.width / PW;
      });
      bake(); mirror();
    }
    /* committed ink is kept in one picture, so a live stroke costs one blit and one path a frame */
    function bake() {
      dctx.setTransform(1, 0, 0, 1, 0, 0); dctx.clearRect(0, 0, done.width, done.height);
      drawAll(dctx, s, strokes);
      paint();
    }
    function paint() {
      raf = 0;
      ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(done, 0, 0);
      if (cur) drawStroke(ctx, s, cur);
    }
    function queue() { if (!raf) raf = requestAnimationFrame(paint); }
    function mirror() {
      mirrors.forEach(function (m) {
        m.ctx.setTransform(1, 0, 0, 1, 0, 0); m.ctx.clearRect(0, 0, m.canvas.width, m.canvas.height);
        drawAll(m.ctx, m.s, strokes);
      });
    }
    function commit(note) {
      bake(); mirror(); pulse();
      root.dispatchEvent(new CustomEvent("mb:ink"));
      undoBtn.disabled = !history.length;
      root.classList.toggle("has-ink", strokes.length > 0);
      if (note) say(note);
    }

    function setTool(name) {
      tool = name;
      tools.forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-rn-tool") === name)); });
      surface.setAttribute("data-tool", name === "eraser" ? "eraser" : "pen");
    }

    /* ---------------------------------------------------------------- hold to straighten */
    function clearHold() { clearTimeout(tClosed); clearTimeout(tLine); }
    function armHold() {
      clearHold();
      if (!RN || !cur || cur.snapped || cur.style === "highlighter") return;
      var id = cur;
      tClosed = setTimeout(function () { trySnap(id, "ellipse"); }, RN.HOLD_MS.closed);
      tLine = setTimeout(function () { trySnap(id, "line"); }, RN.HOLD_MS.line);
    }
    function trySnap(st, kind) {
      if (cur !== st || st.snapped || st.pts.length < 3) return false;
      var shape = RN.recognize(st.pts, s / dpr);
      if (!shape || shape.kind !== kind) return false;
      straighten(RN, st, shape); clearHold(); queue();
      root.classList.remove("is-snap"); void root.offsetWidth; root.classList.add("is-snap");
      say(kind === "line" ? "Held still for 600 ms: the line straightened." : "Held still for 450 ms: the loop straightened.");
      return true;
    }

    /* ---------------------------------------------------------------- eraser: the whole stroke under the tip */
    function eraseAt(pt) {
      /* the app's default radius, 20 screen pixels; the nearest of the visitor's strokes inside it goes */
      var r = 20 / (s / dpr), best = -1, bestD = Infinity;
      for (var i = 0; i < strokes.length; i++) {
        var pts = strokes[i].pts, d = Math.hypot(pt.x - pts[0].x, pt.y - pts[0].y);
        for (var j = 1; j < pts.length; j++) d = Math.min(d, segDist(pt, pts[j - 1], pts[j]));
        if (d <= r && d <= bestD) { best = i; bestD = d; }
      }
      if (best < 0) return;
      history.push({ kind: "erase", stroke: strokes[best], index: best });
      strokes.splice(best, 1);
      commit("Erased one stroke, on all three screens.");
    }
    function segDist(p, a, b) {
      var dx = b.x - a.x, dy = b.y - a.y, l = dx * dx + dy * dy;
      var t = l ? MB.clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l, 0, 1) : 0;
      return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
    }

    /* ---------------------------------------------------------------- pointer */
    function down(t, n) {
      stopExample(); live();
      used = true; root.classList.add("is-used");
      var pt = { x: n.x * PW, y: n.y * PH, p: n.p, ms: 0 };
      if (tool === "eraser") { cur = null; erasing = true; eraseAt(pt); return; }
      var pen = PENS[tool] || PENS.pencil;
      cur = { style: pen.style, color: pen.color, width: pen.width, pts: [pt], t0: t, name: pen.name };
      still = { x: pt.x, y: pt.y };
      queue();
    }
    function move(n) {
      var pt = { x: n.x * PW, y: n.y * PH, p: n.p };
      if (erasing) { eraseAt(pt); return; }
      if (!cur || cur.snapped) return;
      var lastPt = cur.pts[cur.pts.length - 1];
      if (Math.hypot(pt.x - lastPt.x, pt.y - lastPt.y) < CAPTURE_STEP_PX / (s / dpr)) return;
      pt.ms = Math.round(performance.now() - cur.t0);
      cur.pts.push(pt);
      /* the hold clock restarts whenever the tip leaves its resting spot */
      if (RN && Math.hypot(pt.x - still.x, pt.y - still.y) > RN.stillSlop(s / dpr)) { still = { x: pt.x, y: pt.y }; armHold(); }
      queue();
    }
    function up() {
      erasing = false;
      clearHold();
      if (!cur) return;
      var st = cur; cur = null;
      strokes.push(st); history.push({ kind: "add", stroke: st });
      commit(st.snapped ? null : st.name + " ink, on all three screens.");
    }
    MB.pen.input(surface, canvas, { down: down, move: move, up: up, blocked: function () { return false; } });

    /* ---------------------------------------------------------------- the example: the page's own exercise, written
       once. Arriving by scroll, the loop is drawn by the scroll itself, as the pencil at the screen's edge is: it
       grows as the page comes up the screen, waits where the scroll waits, and straightens once it has closed and
       rested. Replay the example writes it on a clock instead. */
    function stopExample() {
      scrollOff();
      if (playing) { cancelAnimationFrame(playing); playing = 0; }
      if (cur && cur === example) { cur = null; example = null; clearHold(); queue(); }
    }
    function finishExample(st) {
      var shape = RN ? RN.recognize(st.pts, s / dpr) : null;
      if (shape && shape.kind === "ellipse") straighten(RN, st, shape);
      cur = null; playing = 0; scrollOff();
      strokes.push(st); history.push({ kind: "add", stroke: st });
      root.classList.remove("is-snap"); void root.offsetWidth; root.classList.add("is-snap");
      commit(st.snapped ? "The pen rested for 450 ms and the loop straightened, on all three screens." + TURN : "The loop is on all three screens." + TURN);
    }
    function playExample() {
      if (playing) return;
      if (cur === example) stopExample();
      if (cur) return;
      var i = example ? strokes.indexOf(example) : -1;
      if (i >= 0) { strokes.splice(i, 1); history = history.filter(function (h) { return h.stroke !== example; }); bake(); mirror(); }
      var pen = PENS.red, all = exampleLoop();
      var st = example = { style: pen.style, color: pen.color, width: pen.width, pts: [], name: pen.name, isExample: true };
      if (MB.reduced()) { st.pts = all; finishExample(st); return; }
      cur = st;
      say("The page asks: circle the carry path when A = B = 1.");
      var t0 = performance.now(), k = 0, end = all[all.length - 1].ms, rest = (RN ? RN.HOLD_MS.closed : 450);
      var step = function (now) {
        var el = now - t0;
        while (k < all.length && all[k].ms <= el) st.pts.push(all[k++]);
        queue();
        if (el < end + rest) playing = requestAnimationFrame(step); else finishExample(st);
      };
      playing = requestAnimationFrame(step);
    }

    /* ---------------------------------------------------------------- controls */
    tools.forEach(function (b) { b.addEventListener("click", function () { live(); setTool(b.getAttribute("data-rn-tool")); }); });
    undoBtn.addEventListener("click", function () {
      live();
      var h = history.pop();
      if (!h) return;
      if (h.kind === "add") { var i = strokes.indexOf(h.stroke); if (i >= 0) strokes.splice(i, 1); }
      else if (h.kind === "erase") strokes.splice(Math.min(h.index, strokes.length), 0, h.stroke);
      else if (h.kind === "clear") strokes = h.strokes;
      commit("Undone, on all three screens.");
    });
    if (clearBtn) clearBtn.addEventListener("click", function () {
      stopExample(); live();
      if (!strokes.length) return;
      history.push({ kind: "clear", strokes: strokes }); strokes = [];
      commit("Cleared. The page is the same on all three screens.");
    });
    if (replayBtn) replayBtn.addEventListener("click", function () { live(); playExample(); });

    setTool(tool);
    size();
    MB.onLayout(size);
    var paper = MB.$(".rn-paper", surface);
    if (paper && !paper.complete) paper.addEventListener("load", size);

    /* the scroll writes the loop: it starts as the place where the loop goes comes over the screen's bottom edge and
       closes once that place is about a third of the way up, so all of it is written in sight. A visitor who lands
       on the room in one jump (a door, a link) gets it written on a clock instead, and one who has already written
       keeps the page to themselves. */
    var scrollOn = false, scrollRaf = 0, restTimer = 0, loop = null, begun = false;
    function scrollOff() {
      if (!scrollOn) return;
      scrollOn = false; clearTimeout(restTimer); restTimer = 0;
      window.removeEventListener("scroll", onScroll); window.removeEventListener("resize", onScroll);
    }
    function onScroll() { if (!scrollRaf) scrollRaf = requestAnimationFrame(scrollStep); }
    function scrollStep() {
      scrollRaf = 0;
      if (!scrollOn) return;
      if (used || strokes.length) { stopExample(); return; }
      var bounds = MB.rect(root), vh = MB.vh || 1;
      if (!begun && (bounds.top > vh + 100 || bounds.bottom < -100)) return;
      var r = surface.getBoundingClientRect();
      if (!r.width) return;
      var yc = r.top + r.height * (688 / PH), seen = r.top < vh && r.bottom > 0;
      var p = MB.clamp((vh * 0.96 - yc) / (vh * 0.32), 0, 1);
      if (MB.reduced()) { if (p < 0.5) return; p = 1; }
      if (p >= 1 && !begun) {
        if (!seen) return;
        scrollOff();
        setTimeout(function () { if (!used && !strokes.length) playExample(); }, MB.reduced() ? 0 : 450);
        return;
      }
      var k = Math.round(p * (loop.length - 1));
      if (k > 0) begun = true;
      if (!example) example = { style: PENS.red.style, color: PENS.red.color, width: PENS.red.width, pts: [], name: PENS.red.name, isExample: true };
      if (example.pts.length !== k + 1 || (cur === example) !== (k > 0)) {
        example.pts = loop.slice(0, k + 1);
        cur = k > 0 ? example : null;
        if (k > 0) say("The page asks: circle the carry path when A = B = 1.");
        queue();
      }
      /* closed: the pen rests for the app's 450 ms, then the loop straightens. Scrolling back before that reopens it. */
      if (p >= 1 && !restTimer) {
        var st = example;
        restTimer = setTimeout(function () { restTimer = 0; if (scrollOn && cur === st) finishExample(st); }, MB.reduced() ? 0 : (RN ? RN.HOLD_MS.closed : 450));
      } else if (p < 1 && restTimer) { clearTimeout(restTimer); restTimer = 0; }
    }
    loop = exampleLoop();
    scrollOn = true;
    window.addEventListener("scroll", onScroll, { passive: true }); window.addEventListener("resize", onScroll);
    onScroll();

    root._rn = { strokes: function () { return strokes; }, live: function () { return cur ? cur.pts.length : 0; }, play: playExample, setTool: setTool, scale: function () { return s / dpr; } };
  });
})();
