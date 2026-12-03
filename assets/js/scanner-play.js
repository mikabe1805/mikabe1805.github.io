/* The Breadboard Scanner's wire-reading round. The visitor reads one wire end of my board from one frame
   of the phone clip, then from all 25, and then sees the scanner's own read of the same end. Loaded on demand
   (data-load-js on the bench) and run after core.js.

   Every fact here is from the scanner repository, read only:
   - the 25 frames are the ones its registry holds for board M4, in order of camera position, left to right;
   - frame 6 (f072) has the registry's highest sharpness score of the 25;
   - the saved reference puts this end in a10 and the wire tracer proposed a11 (blind-read/targets.json, w00b);
   - the Nov 17 blind reader got three close-ups of it, cut from f072, f054 and f069 (evaluator-key.json). Its
     verdicts and notes are in the page's markup as it wrote them (answers.json: t096, t083, t027).
   The dark look, the stack and the focus pull are drawn from the registry's homographies and camera positions.
   They are pictures of the scanner's data, not steps it runs.

   One subscriber on the shared scheduler draws the canvas, and only while something is moving. Rings and labels
   are DOM over the canvas. Only transform and opacity animate in CSS. */
(function () {
  "use strict";
  var MB = window.MB, doc = document;
  if (!MB || !MB.$ || !MB.loop) return;
  var root = MB.$("[data-scan-play]");
  if (!root || root.hasAttribute("data-play-on")) return;

  /* ---------------------------------------------------------------- the round */
  var N = 25, START = 5;                                 /* the opening frame: 6 of 25 */
  var LOOKS = [5, 21, 16];                               /* the frames the reader's three close-ups were cut from */
  var C = { x0: -3.2, y0: 2.6, w: 10, h: 800 / 60 };     /* the close-up, in hole spacings from hole a1 */
  var F = { x0: -5.1, y0: -1.7, w: 21.15, h: 32.5 };     /* the whole board */
  var PLANES = 18, TOP = PLANES / 2;                     /* focus planes half a hole spacing apart, up to 9 */
  var ANSWER = { x: 0, y: 9 };                           /* a10 */
  var ROW0 = 3, ROW1 = 15;                               /* rows 4 to 16 are in view, columns a to e */
  /* the board’s 23 wire ends by their reference holes: the 14 the two reads placed in the right row and the 9
     left unread (the repo’s union_score.py, single-sighting policy, replayed read only on 2026-12-01) */
  var PLACED = "a10 a30 a4 b1 d1 e10 f17 f2 g2 g3 g8 h1 i17 j17".split(" "), UNREAD = "c1 d5 f7 f8 h17 h7 h8 i9 j30".split(" ");
  var DIR = "assets/scanner-play/";

  function q(name) { return MB.$("[data-play-" + name + "]", root); }
  var stage = q("stage"), cv = q("canvas"), marks = q("marks"), chip = q("chip"), hint = q("hint"), lamps = q("lamps"), kicker = q("kicker");
  var head = q("head"), say = q("say"), go = q("go"), skip = q("skip"), again = q("again"), fine = q("fine"), live = q("live");
  var frames = q("frames"), focus = q("focus"), track = q("ticks"), notes = q("notes"), stats = q("stats"), ends = MB.$$("[data-play-end]", root);
  if (!stage || !cv || !cv.getContext || !head || !say || !go || !frames || !focus || !track) return;
  root.setAttribute("data-play-on", "");
  var ctx = cv.getContext("2d"), buf = doc.createElement("canvas"), bctx = buf.getContext("2d");
  var noteRows = notes ? MB.$$("[data-note]", notes) : [];
  var fineBase = fine ? fine.textContent : "";

  var clamp = MB.clamp, lerp = MB.lerp;
  function ease(t) { return t * t * (3 - 2 * t); }
  function pad(i) { return (i < 10 ? "0" : "") + i; }
  function holeName(h) { return "abcde".charAt(h.x) + (h.y + 1); }
  function same(a, b) { return !!a && !!b && a.x === b.x && a.y === b.y; }
  /* a numbered half-row is one strip of metal: any hole of row 10, a to e, is the same connection */
  function judge(h) { return same(h, ANSWER) ? "hit" : h.y === ANSWER.y ? "row" : "miss"; }
  var VERDICT = { hit: "right", row: "right row", miss: "wrong row" };

  var COPY = {
    look: { head: "Which hole does the orange wire go into?", say: "This is one frame from a phone video of my breadboard. Tap the hole you think its end is plugged into.", hint: "Tap a hole" },
    drag: { head: "Now use the rest of the clip.", say: "Drag sideways across the picture to move through all 25 frames. Tap a hole to change your answer.", hint: "Drag sideways" },
    reveal: { head: "What the scanner saw", say: "Its OpenCV tracer proposed a hole for this end. Then a vision model read three close-ups of it, cut from three of these frames, with no answer key." },
    after: { head: "It’s in a10." },
    scan: { head: "Every frame is pinned to the same holes.", say: "OpenCV finds the hole grid in each frame, so a hole is the same hole in all 25. Each one the camera can see is drawn here as a light. Drag again: the lights hold still and the wires swing.", hint: "Drag sideways",
      fine: "This picture is drawn from the scanner’s frame registration. It shows the scanner’s data and is not a step the scanner runs." },
    stack: { head: "All 25 frames, stacked.", say: "Anything that moves between frames fades out. The board never moves, so it stays.",
      fine: "This picture is drawn from the scanner’s frame registration. It shows the scanner’s data and is not a step the scanner runs." },
    focus: { head: "Pull the focus up through the wires.", say: "The scanner works out where the camera was for every frame. Lining the frames up at a height above the board brings a wire into focus at its own height. Drag sideways.", hint: "Drag sideways",
      fine: "This picture is drawn from the scanner’s frame registration and camera positions. It shows the scanner’s data and is not a step the scanner runs." },
    card: { head: "14 of 23 wire ends placed. None in a wrong row.", say: "That is this whole board, from two model reads of the one clip. The scanner places an end only where a frame shows it clearly, and it left the other 9 unread.",
      fine: "The lamps are the board’s 23 wire ends at their reference holes, lit where the two reads placed the end in the right row. The picture under them is drawn from the scanner’s frame registration and camera positions." },
    fail: "The frames did not load. Reload the page to try again."
  };

  /* ---------------------------------------------------------------- state */
  var S = { phase: "", pick1: null, pick2: null, cursor: null, answer: false, pos: START, target: START, night: 0, stack: 0, zoom: 0, focus: 0, focusT: 0, lock: true };
  var SW = 0, SH = 0, DPR = 1, dirty = true, visible = true, run = 0, tweens = {}, shown = { frame: -1, chip: "", f: -1 };
  var img = { p: [], n: [], pl: [], board: null }, ready = { p: false, n: false, deep: false }, waiting = null, deepStarted = false, failed = false;
  var hinted = {}, nudged = false;

  function touch() { dirty = true; MB.loop.wake(); }
  function wait(ms) { return new Promise(function (res) { setTimeout(res, ms); }); }
  function tween(key, to, ms) {
    return new Promise(function (res) {
      if (MB.reduced() || ms <= 0) { delete tweens[key]; S[key] = to; touch(); res(); return; }
      tweens[key] = { from: S[key], to: to, t0: performance.now(), ms: ms, res: res };
      touch();
    });
  }

  /* ---------------------------------------------------------------- images
     The first frame is the poster already in the markup. The other photo frames load as soon as this script does
     (the bench is near the viewport by then). The dark frames, the stack and the focus planes wait for the first
     sign of play. A step the visitor asks for before its images are in runs when they arrive. */
  function load(name) {
    return new Promise(function (res, rej) {
      var im = new Image();
      im.decoding = "async";
      im.onload = function () { if (im.decode) im.decode().then(function () { res(im); }, function () { res(im); }); else res(im); };
      im.onerror = function () { rej(new Error(name)); };
      im.src = MB.base + DIR + name;
    });
  }
  function loadSet(kind, count, from) {
    var jobs = [];
    for (var i = 0; i < count; i++) (function (i) { jobs.push(load(kind + pad(i + from) + ".webp").then(function (im) { img[kind][i] = im; })); })(i);
    return Promise.all(jobs);
  }
  function arrive(kind) {
    ready[kind] = true;
    if (waiting && waiting.need === kind) { var w = waiting; waiting = null; go.removeAttribute("aria-busy"); w.then(); }
    touch();
  }
  function fail() {
    failed = true; waiting = null; go.removeAttribute("aria-busy");
    setWords({ head: head.textContent, say: COPY.fail }); setGo("Could not load", null, false);
  }
  function need(kind, then, label) {
    if (failed) return;
    if (ready[kind]) { then(); return; }
    waiting = { need: kind, then: then };
    setGo(label || "Loading the clip", null, false); go.setAttribute("aria-busy", "true");
    if (kind !== "p") startDeep();
  }
  function startDeep() {
    if (deepStarted) return;
    deepStarted = true;
    loadSet("n", N, 0).then(function () { arrive("n"); return Promise.all([loadSet("pl", PLANES, 1), load("board0.webp").then(function (im) { img.board = im; })]); })
      .then(function () { arrive("deep"); }).catch(fail);
  }
  load("p" + pad(START) + ".webp").then(function (im) { img.p[START] = im; touch(); return loadSet("p", N, 0); })
    .then(function () { arrive("p"); }).catch(fail);

  /* ---------------------------------------------------------------- drawing */
  function closeCam() { return { x: C.x0 + C.w / 2, y: C.y0 + C.h / 2, s: SW / C.w }; }
  function fullCam() { return { x: F.x0 + F.w / 2, y: F.y0 + F.h / 2, s: Math.min(SW / F.w, SH / F.h) * 0.965 }; }
  function cam() {
    var a = closeCam(), b = fullCam(), e = ease(S.zoom);
    var s = a.s * Math.pow(b.s / a.s, e), g = (a.s - s) / ((a.s - b.s) || 1);     /* the centre moves in step with the scale */
    return { x: lerp(a.x, b.x, g), y: lerp(a.y, b.y, g), s: s };
  }
  function pair(set, to, w, h, alpha) {
    var i0 = clamp(Math.floor(S.pos), 0, N - 1), i1 = Math.min(N - 1, i0 + 1), t = S.pos - i0;
    var a = set[i0] || set[START], b = set[i1] || a;
    if (!a) return;
    to.globalAlpha = alpha; to.drawImage(a, 0, 0, w, h);
    if (t > 0.004 && b !== a) { to.globalAlpha = alpha * t; to.drawImage(b, 0, 0, w, h); }
  }
  function drawBoard(alpha) {
    var c = cam(), x = SW / 2 + (F.x0 - c.x) * c.s, y = SH / 2 + (F.y0 - c.y) * c.s, w = F.w * c.s, h = F.h * c.s;
    var f = clamp(S.focus * 2, 0, PLANES), i = Math.floor(f), t = f - i;
    var a = i === 0 ? img.board : img.pl[i - 1], b = img.pl[Math.min(PLANES - 1, i)];
    ctx.globalAlpha = alpha; ctx.drawImage(a, x, y, w, h);
    if (t > 0.004 && i < PLANES) { ctx.globalAlpha = alpha * t; ctx.drawImage(b, x, y, w, h); }
  }
  function draw() {
    if (!img.p[START] || !SW) return;                       /* until the first frame is in, the poster shows through */
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.imageSmoothingQuality = "high";
    ctx.globalAlpha = 1; ctx.fillStyle = "#0c0d0f"; ctx.fillRect(0, 0, SW, SH);
    if (S.stack < 0.999) {                                  /* under the stack while it fades in, also after a skip */
      if (S.night < 0.999 || !ready.n) pair(img.p, ctx, SW, SH, 1);
      if (S.night > 0.001 && ready.n) {
        /* composed off screen, so a half-finished crossfade between two looks stays correct */
        bctx.globalAlpha = 1; bctx.clearRect(0, 0, buf.width, buf.height);
        pair(img.n, bctx, buf.width, buf.height, 1);
        ctx.globalAlpha = S.night; ctx.drawImage(buf, 0, 0, SW, SH);
      }
    }
    if (S.stack > 0.001 && img.board) drawBoard(S.stack);
    ctx.globalAlpha = 1;
  }
  function measure() {
    var r = stage.getBoundingClientRect();
    if (!r.width) return;
    SW = r.width; SH = r.height; DPR = Math.min(window.devicePixelRatio || 1, 2.5);
    var w = Math.round(SW * DPR), h = Math.round(SH * DPR);
    if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; buf.width = w; buf.height = h; }
    shown.f = -1;
    touch();
  }

  /* ---------------------------------------------------------------- the strip under the picture */
  var ticks = [], knob = doc.createElement("b");
  for (var ti = 0; ti < N; ti++) { var tk = doc.createElement("i"); track.appendChild(tk); ticks.push(tk); }
  track.appendChild(knob);
  function sync() {
    var fr = clamp(Math.round(S.pos), 0, N - 1), p = S.phase, text = "";
    if (fr !== shown.frame) {
      if (ticks[shown.frame]) ticks[shown.frame].classList.remove("cur");
      ticks[fr].classList.add("cur"); shown.frame = fr;
      frames.value = String(fr + 1); frames.setAttribute("aria-valuetext", "frame " + (fr + 1) + " of " + N);
    }
    if (p === "drag" || p === "scan") ticks[fr].classList.add("seen");
    if (p === "look") text = "1 frame of the clip";
    else if (p === "drag" || p === "reveal" || p === "after" || p === "scan") text = "frame " + (fr + 1) + " of " + N;
    else if (p === "stack") text = N + " frames, stacked";
    else if (p === "focus" || p === "card") text = S.focus < 0.3 ? "focus on the board" : "focus above the board";
    if (text !== shown.chip) { shown.chip = text; chip.textContent = text; }
    var f = Math.round(S.focus * 2);
    if (f !== shown.f || p === "focus" || p === "card") {
      shown.f = f; focus.value = String(Math.round(S.focusT * 2));
      focus.setAttribute("aria-valuetext", f === 0 ? "on the board" : f + " of " + PLANES + " steps above the board");
      knob.style.transform = "translateX(" + (S.focus / TOP * track.clientWidth).toFixed(1) + "px)";
    }
    if (lamps) lamps.classList.toggle("is-on", p === "card" && S.stack > 0.98 && S.zoom > 0.98 && S.focus < 0.35);
  }

  /* ---------------------------------------------------------------- rings and labels */
  function ring(name) {
    var el = doc.createElement("span");
    el.className = "scan-play-ring"; el.setAttribute("data-ring", name); el.appendChild(doc.createElement("b"));
    marks.appendChild(el);
    return el;
  }
  var R = { cursor: ring("cursor"), one: ring("one"), all: ring("all"), scan: ring("scan") };
  function place(el, h, label, pos) {
    if (!h) { el.classList.remove("is-on"); return; }
    el.style.left = ((h.x - C.x0) / C.w * 100).toFixed(3) + "%";
    el.style.top = ((h.y - C.y0) / C.h * 100).toFixed(3) + "%";
    el.firstChild.textContent = label || "";
    el.setAttribute("data-side", h.x >= 3 ? "l" : "r");
    if (pos) el.setAttribute("data-pos", pos); else el.removeAttribute("data-pos");
    el.classList.add("is-on");
  }
  function showMarks() {
    var last = S.pick2 || S.pick1, first = S.pick2 && !same(S.pick1, S.pick2) ? S.pick1 : null, onAnswer = S.answer && same(last, ANSWER);
    place(R.all, last, last ? (S.answer ? "you · " : "") + holeName(last) : "", onAnswer ? "down" : "");
    place(R.one, first, first ? (S.answer ? "1 frame · " : "first · ") + holeName(first) : "", S.answer && same(first, ANSWER) ? "down" : "");
    place(R.scan, S.answer ? ANSWER : null, "scanner · " + holeName(ANSWER), onAnswer || (S.answer && same(first, ANSWER)) ? "up" : "");
    place(R.cursor, S.cursor && canPick() ? S.cursor : null, "");
  }
  /* the result’s lamps sit on the whole-board picture: the stage is 3:4, so the board’s height sets the scale */
  if (lamps) PLACED.concat(UNREAD).forEach(function (name, i) {
    var c = "abcdefghij".indexOf(name.charAt(0)), x = c < 5 ? c : c + 2, y = +name.slice(1) - 1, k = 0.965 / (F.h * 0.75);
    var el = doc.createElement("i");
    el.style.left = (50 + (x - (F.x0 + F.w / 2)) * k * 100).toFixed(3) + "%";
    el.style.top = (50 + (y - (F.y0 + F.h / 2)) * k * 75).toFixed(3) + "%";
    if (i < PLACED.length) el.className = "lit";
    if (name === "a10") el.setAttribute("data-me", "");
    lamps.appendChild(el);
  });
  function setRead(name, h, judged) {
    var cell = MB.$('[data-read="' + name + '"]', root);
    if (!cell) return;
    var b = MB.$("[data-read-hole]", cell), m = MB.$("[data-read-mark]", cell), v = h && judged ? judge(h) : "";
    b.textContent = h ? holeName(h) : "";
    m.textContent = v ? VERDICT[v] : "";
    if (v) cell.setAttribute("data-v", v === "miss" ? "miss" : "ok"); else cell.removeAttribute("data-v");
    cell.classList.toggle("is-set", !!h);
  }
  function showReads() {
    setRead("one", S.pick1, S.answer);
    setRead("all", S.phase === "look" || S.phase === "drag" ? S.pick2 : (S.pick2 || S.pick1), S.answer);
    setRead("scan", S.answer ? ANSWER : null, false);
  }

  /* ---------------------------------------------------------------- words */
  var wordTimer = 0;
  function setWords(c) {
    clearTimeout(wordTimer);
    function put() {
      head.textContent = c.head;
      say.textContent = ""; var p = doc.createElement("p"); p.textContent = c.say || ""; say.appendChild(p);
      if (fine) fine.textContent = c.fine || fineBase;
      head.classList.remove("is-out"); say.classList.remove("is-out");
    }
    if (MB.reduced() || head.textContent === c.head) { put(); return; }
    head.classList.add("is-out"); say.classList.add("is-out");
    wordTimer = setTimeout(put, 170);
  }
  function setHint(text) {
    hint.textContent = text || "";
    hint.classList.toggle("is-on", !!text && !hinted[S.phase]);
  }
  function usedHint() { hinted[S.phase] = true; hint.classList.remove("is-on"); }
  function setGo(label, fn, enabled) { go.textContent = label; go.disabled = !enabled; go.onclick = fn || null; }
  function announce(text) { if (live) live.textContent = text; }
  function setPhase(name) {
    S.phase = name; root.setAttribute("data-phase", name);
    var scrub = name === "drag" || name === "after" || name === "scan" || name === "reveal", foc = name === "focus" || name === "card";
    frames.hidden = foc; focus.hidden = !foc;
    track.setAttribute("data-kind", foc ? "focus" : "frames");
    if (ends[0]) ends[0].textContent = foc ? "on the board" : "camera left";
    if (ends[1]) ends[1].textContent = foc ? "above the wires" : "camera right";
    frames.disabled = !scrub || name === "reveal"; focus.disabled = !foc;
    stage.setAttribute("aria-label", name === "look" ? "One frame of the clip, close on rows 4 to 16 of the board. An orange wire crosses a red one and ends beside rows 10 and 11."
      : foc || name === "stack" ? "All 25 frames stacked into one picture of the whole board" : "The clip, lined up on the board’s holes");
    if (again) again.hidden = name !== "card";
    if (skip) skip.hidden = name === "card";
    if (stats) stats.hidden = name !== "card";
    if (kicker) kicker.textContent = name === "look" || name === "drag" ? "Your turn" : name === "reveal" || name === "after" ? "The scanner’s turn" : name === "card" ? "The result" : "Its data, drawn";
    shown.chip = null; shown.f = -1;
    touch();
  }
  function canPick() { return !S.lock && (S.phase === "look" || S.phase === "drag"); }
  function canScrub() { return !S.lock && (S.phase === "drag" || S.phase === "after" || S.phase === "scan"); }
  function canFocus() { return !S.lock && (S.phase === "focus" || S.phase === "card"); }

  /* ---------------------------------------------------------------- the story */
  function phaseLook() {
    setPhase("look"); S.lock = false;
    setWords(COPY.look); setHint(COPY.look.hint);
    setGo("Pick a hole first", null, false);
    showMarks(); showReads();
  }
  function pick(h) {
    if (!canPick()) return;
    usedHint();
    if (S.phase === "look") { S.pick1 = h; setGo("Lock in " + holeName(h), function () { need("p", phaseDrag); }, true); }
    else { S.pick2 = h; setGo("Final answer: " + holeName(h), phaseReveal, true); }
    S.cursor = h;
    showMarks(); showReads(); announce("Picked " + holeName(h) + ".");
    startDeep();
    /* on a small screen the first pick brings the whole bench into view, so the button under it can be reached */
    if (!nudged) {
      nudged = true;
      var g = go.getBoundingClientRect(), t = root.getBoundingClientRect();
      if (g.bottom > innerHeight - 8 && t.top > 90) root.scrollIntoView({ behavior: MB.reduced() ? "auto" : "smooth", block: "start" });
    }
  }
  function phaseDrag() {
    var mine = ++run;
    setPhase("drag"); S.lock = true;
    setWords(COPY.drag); setHint(COPY.drag.hint);
    setGo("Final answer: " + holeName(S.pick1), phaseReveal, true);
    showMarks(); showReads(); announce(COPY.drag.head);
    if (MB.reduced()) { S.lock = false; return; }
    S.target = START + 1.6; touch();                         /* a small sway, to show the picture moves */
    wait(520).then(function () { if (mine !== run) return; S.target = START; touch(); return wait(420); })
      .then(function () { if (mine === run) { S.lock = false; showMarks(); } });
  }
  function showNote(i) { if (noteRows[i]) noteRows[i].classList.add("is-in"); }
  function markLook(i) { var t = ticks[LOOKS[i]]; t.classList.add("look"); if (i === LOOKS.length - 1) t.classList.add("hit"); }
  function phaseReveal() {
    var mine = ++run, i = 0;
    setPhase("reveal"); S.lock = true; S.cursor = null;
    if (!S.pick2) S.pick2 = S.pick1;
    setWords(COPY.reveal); setHint("");
    setGo("Show the answer", phaseAfter, true);
    if (notes) notes.hidden = false;
    showMarks(); showReads(); announce(COPY.reveal.head);
    function next() {
      if (mine !== run) return;
      if (i >= LOOKS.length) { wait(1700).then(function () { if (mine === run) phaseAfter(); }); return; }
      var k = i++, dist = Math.abs(LOOKS[k] - S.target);
      S.target = LOOKS[k]; touch();
      wait(MB.reduced() ? 60 : 380 + dist * 85).then(function () {
        if (mine !== run) return;
        markLook(k); showNote(k + 1);
        if (k === LOOKS.length - 1) return wait(650).then(function () { if (mine !== run) return; S.answer = true; showMarks(); showReads(); });
      }).then(function () { return wait(1900); }).then(next);
    }
    wait(250).then(function () { if (mine !== run) return; showNote(0); return wait(2100); }).then(next);
  }
  function afterSay() {
    var a = judge(S.pick1), b = judge(S.pick2 || S.pick1), t;
    if (a === "miss" && b !== "miss") t = "One frame was not enough and the clip was. Your first frame is the sharpest of the 25, and the scanner’s reader called the end unclear in it.";
    else if (a === "miss") t = "The scanner’s reader saw the bare lead in frame 17. In the sharpest frame of the 25, the first one you saw, it called the end unclear.";
    else if (b === "miss") t = "You had it from one frame. The scanner’s reader saw the bare lead in frame 17.";
    else t = "You read it from one frame. The scanner’s reader called that frame unclear and placed the end from frame 17.";
    if (a === "row" || b === "row") t += " Row 10, a to e, is one strip of metal, so any hole in it is the same connection.";
    return t;
  }
  function phaseAfter() {
    ++run;
    setPhase("after"); S.lock = false; S.answer = true; S.cursor = null;
    if (!S.pick2) S.pick2 = S.pick1;
    if (notes) notes.hidden = false;
    noteRows.forEach(function (r) { r.classList.add("is-in"); });
    LOOKS.forEach(function (f, i) { markLook(i); });
    S.target = LOOKS[LOOKS.length - 1];
    setWords({ head: COPY.after.head, say: afterSay() }); setHint("");
    setGo("See its data as a picture", function () { need("n", phaseScan, "Loading the dark frames"); }, true);
    showMarks(); showReads(); announce(COPY.after.head + " " + afterSay());
  }
  function phaseScan() {
    var mine = ++run;
    setPhase("scan"); S.lock = true;
    setWords(COPY.scan); setHint(COPY.scan.hint);
    setGo("Stack all 25 frames", function () { need("deep", phaseStack, "Loading the stack"); }, false);
    announce(COPY.scan.head);
    tween("night", 1, 900).then(function () { if (mine !== run) return; S.lock = false; go.disabled = false; });
  }
  function phaseStack() {
    var mine = ++run;
    setPhase("stack"); S.lock = true; S.night = 1; S.target = Math.round(S.target);
    setWords(COPY.stack); setHint("");
    setGo("Stacking", null, false);
    announce(COPY.stack.head + " " + COPY.stack.say);
    tween("stack", 1, 1300).then(function () { return mine === run ? wait(MB.reduced() ? 1200 : 900) : null; })
      .then(function () { return mine === run ? tween("zoom", 1, 2000) : null; })
      .then(function () { if (mine === run) phaseFocus(true); });
  }
  function phaseFocus(intro) {
    var mine = ++run;
    setPhase("focus"); S.night = 1; S.stack = 1; S.zoom = 1; S.lock = !!intro && !MB.reduced();
    setWords(COPY.focus); setHint(COPY.focus.hint);
    setGo("Finish", phaseCard, true);
    announce(COPY.focus.head);
    if (!S.lock) return;
    S.focusT = 4.5; touch();                                  /* one pull, to show the picture has depth */
    wait(1500).then(function () { if (mine === run) S.lock = false; });
  }
  function phaseCard() {
    ++run;
    setPhase("card"); S.lock = false; S.cursor = null; S.focusT = 0;        /* back on the board, where the lamps sit on their holes */
    setWords(COPY.card); setHint("");
    setGo("How it works", function () {
      var t = doc.getElementById("scanner-how");
      if (!t) return;
      t.scrollIntoView({ behavior: MB.reduced() ? "auto" : "smooth", block: "start" });
      try { t.focus({ preventScroll: true }); } catch (e) { t.focus(); }
    }, true);
    showMarks(); showReads(); announce(COPY.card.head + " " + COPY.card.say);
    if (failed) return;
    function board() { S.night = 1; S.zoom = 1; if (S.stack < 1) tween("stack", 1, 600); else touch(); }
    if (ready.deep) board(); else { startDeep(); waiting = { need: "deep", then: board }; }
  }
  function reset() {
    ++run; waiting = null; tweens = {};
    S.pick1 = S.pick2 = S.cursor = null; S.answer = false;
    S.pos = S.target = START; S.night = S.stack = S.zoom = S.focus = S.focusT = 0;
    ticks.forEach(function (t) { t.classList.remove("seen", "look", "hit"); });
    noteRows.forEach(function (r) { r.classList.remove("is-in"); });
    if (notes) notes.hidden = true;
    hinted = {};
    phaseLook(); announce(COPY.look.head);
    try { stage.focus({ preventScroll: true }); } catch (e) { /* older engines scroll on focus: leave focus where it is */ }
  }
  if (skip) skip.addEventListener("click", phaseCard);
  if (again) again.addEventListener("click", reset);

  /* ---------------------------------------------------------------- input: pointer
     A tap picks the nearest hole. A sideways drag moves through the frames, or lifts the focus once the frames are
     stacked. The stage never takes a vertical swipe (touch-action: pan-y), so the page always scrolls past it. */
  var drag = null;
  function local(e) { var r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; }
  function holeAt(u, v) {
    var wx = C.x0 + u / SW * C.w, wy = C.y0 + v / SH * C.h, gx = clamp(Math.round(wx), 0, 4), gy = clamp(Math.round(wy), ROW0, ROW1);
    var dx = gx - wx, dy = gy - wy;
    return dx * dx + dy * dy <= 0.72 ? { x: gx, y: gy } : null;
  }
  stage.addEventListener("pointerdown", function (e) {
    if (e.button || S.lock) return;
    var p = local(e);
    drag = { id: e.pointerId, u: p[0], v: p[1], pos: S.target, focus: S.focusT, moved: false };
    try { stage.setPointerCapture(e.pointerId); } catch (err) { /* the pointer is already gone */ }
  });
  stage.addEventListener("pointermove", function (e) {
    var p = local(e);
    if (!drag) {
      if (e.pointerType === "mouse" && canPick()) { var h = holeAt(p[0], p[1]); if (!same(h, S.cursor)) { S.cursor = h; showMarks(); } }
      return;
    }
    if (e.pointerId !== drag.id) return;
    var dx = p[0] - drag.u, dy = p[1] - drag.v;
    if (!drag.moved) {
      if (Math.abs(dx) < 7 || Math.abs(dx) < Math.abs(dy)) return;
      drag.moved = true; stage.classList.add("is-grabbing"); usedHint();
      if (S.cursor) { S.cursor = null; showMarks(); }
    }
    if (canScrub()) S.target = clamp(drag.pos - dx / (SW * 0.66) * (N - 1), 0, N - 1);      /* the wires follow the finger */
    else if (canFocus()) S.focusT = clamp(drag.focus + dx / (SW * 0.8) * TOP, 0, TOP);
    touch();
  });
  function release(e, cancelled) {
    stage.classList.remove("is-grabbing");
    if (!drag || (e && e.pointerId !== drag.id)) return;
    var d = drag; drag = null;
    if (d.moved) { if (canScrub()) { S.target = Math.round(S.target); touch(); } }       /* rest on a real frame, never a blend of two */
    else if (!cancelled) { var h = holeAt(d.u, d.v); if (h) pick(h); }
  }
  stage.addEventListener("pointerup", function (e) { release(e, false); });
  stage.addEventListener("pointercancel", function (e) { release(e, true); });
  stage.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse" && !drag && S.cursor && doc.activeElement !== stage) { S.cursor = null; showMarks(); } });

  /* ---------------------------------------------------------------- input: keyboard and the sliders */
  stage.addEventListener("keydown", function (e) {
    var k = e.key, d = k === "ArrowLeft" ? [-1, 0] : k === "ArrowRight" ? [1, 0] : k === "ArrowUp" ? [0, -1] : k === "ArrowDown" ? [0, 1] : null;
    if (canPick()) {
      if (d) {
        var c = S.cursor || S.pick2 || S.pick1 || { x: 2, y: 7 - d[1] };
        S.cursor = { x: clamp(c.x + d[0], 0, 4), y: clamp(c.y + d[1], ROW0, ROW1) };
        showMarks(); announce(holeName(S.cursor)); e.preventDefault();
      } else if ((k === "Enter" || k === " ") && S.cursor) { pick(S.cursor); e.preventDefault(); }
    } else if (d && d[0]) {
      if (canScrub()) { S.target = clamp(Math.round(S.target) + d[0], 0, N - 1); touch(); e.preventDefault(); }
      else if (canFocus()) { S.focusT = clamp(S.focusT + d[0] * 0.5, 0, TOP); touch(); e.preventDefault(); }
    }
  });
  stage.addEventListener("blur", function () { if (S.cursor && !drag) { S.cursor = null; showMarks(); } });
  frames.addEventListener("input", function () { if (!canScrub()) return; usedHint(); S.target = clamp(+frames.value - 1, 0, N - 1); touch(); });
  focus.addEventListener("input", function () { if (!canFocus()) return; usedHint(); S.focusT = clamp(+focus.value / 2, 0, TOP); touch(); });

  /* ---------------------------------------------------------------- the loop */
  if ("IntersectionObserver" in window) new IntersectionObserver(function (en) { visible = en[0].isIntersecting; if (visible) touch(); }, { rootMargin: "120px" }).observe(root);
  MB.onLayout(measure);
  measure();
  MB.loop.add(function (now, dt) {
    if (!visible) return false;
    var busy = false, d = S.target - S.pos, k, key, tw, t;
    if (d) {
      if (Math.abs(d) > 0.002 && !MB.reduced()) { S.pos += d * MB.smooth(0.24, dt); busy = true; } else S.pos = S.target;
      dirty = true;
    }
    d = S.focusT - S.focus;
    if (d) {
      if (Math.abs(d) > 0.004 && !MB.reduced()) { S.focus += d * MB.smooth(0.2, dt); busy = true; } else S.focus = S.focusT;
      dirty = true;
    }
    for (key in tweens) {
      tw = tweens[key]; t = clamp((now - tw.t0) / tw.ms, 0, 1);
      S[key] = tw.from + (tw.to - tw.from) * ease(t); dirty = true;
      if (t >= 1) { delete tweens[key]; tw.res(); } else busy = true;
    }
    if (dirty) { dirty = false; draw(); sync(); }
    return busy;
  });

  MB.scanPlay = { state: S, ready: ready, skip: function () { if (skip) skip.click(); }, reset: reset };
  phaseLook();
})();
