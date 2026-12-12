/* Breadboard Scanner, "Then it followed the wires": the scanner's own 3D model of my Lab 10 board, drawn on a canvas.
   Data: assets/scanner-map/map.json, written by make_map.py from the scanner's outputs of 2026-12-05
   (link3d_joined.json: each followed wire as points in space, in hole spacings; claims3d_chain_d.json: the hole each
   end was placed in and how; scanner-redesign/out/report.json: the three chips and their pins). Nothing here changes
   a coordinate. Scrolling writes the wires from one end to the other, seen from above, then tilts the board so they
   lift off it; after that the visitor turns it. No scanner code runs on the page. */
(function scannerWires() {
  "use strict";
  var MB = window.MB;
  if (!MB) return;
  var fig = MB.$("[data-scan-wires]");
  if (!fig) return;
  var canvas = MB.$("canvas", fig), stage = MB.$(".scan-wires-stage", fig);
  if (!canvas || !canvas.getContext) return;
  var ctx = canvas.getContext("2d");
  var say = MB.$("[data-wires-say]", fig), list = MB.$("[data-wires-list]", fig), hint = MB.$("[data-wires-hint]", fig);
  var views = MB.$$("[data-wires-view]", fig);

  var INK = { yellow: "#ecc94b", red: "#e25c4f", green: "#55b56c", purple: "#a77bdc", orange: "#ee8f3c" };
  var HOW = {
    "end rule": "the wire itself comes down onto the hole",
    "frames agree": "frames from three directions were checked until they agreed",
    "tip located in 3D": "the same insulation end, seen from three or more directions, is one point in space right over one hole",
    "bare lead followed": "the insulation end was located in space, then the bare lead followed down to its hole"
  };
  var TOP = Math.PI / 2, REST_E = 0.66, REST_YAW = -0.42, CHIP_H = 1.3;
  var D = null, W = 0, H = 0, dpr = 1;
  var yaw = 0, elev = TOP, drawn = 1, pick = -1, user = false, near = false, raf = 0, tween = null;

  function clamp(v, a, b) { return v < a ? a : v > b ? b : v; }
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }
  function ease(t) { return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2; }

  function prepare(d) {
    var b = d.bounds;
    d.cx = (b[0] + b[2]) / 2; d.cy = (b[1] + b[3]) / 2; d.w = b[2] - b[0]; d.h = b[3] - b[1];
    d.full = d.wires.filter(function (w) { return w.both; });
    d.part = d.wires.filter(function (w) { return !w.both; });
    d.wires.forEach(function (w) {
      var len = [0], i;
      for (i = 1; i < w.v.length; i++) len.push(len[i - 1] + Math.hypot(w.v[i][0] - w.v[i - 1][0], w.v[i][1] - w.v[i - 1][1], w.v[i][2] - w.v[i - 1][2]));
      w.len = len; w.total = len[len.length - 1] || 1;
    });
    return d;
  }

  function size() {
    var r = stage.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = Math.max(1, Math.round(r.width)); H = Math.max(1, Math.round(r.height));
    canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr);
  }

  /* orthographic: turn about the vertical by yaw, look down from elevation elev (a right angle is straight above) */
  function projector() {
    var cs = Math.cos(yaw), sn = Math.sin(yaw), se = Math.sin(elev), ce = Math.cos(elev);
    var k = clamp((1 - se) / (1 - Math.sin(REST_E)), 0, 1);                 // 0 from above, 1 at the resting tilt
    var s0 = Math.min(W / (D.w + 1.5), H / (D.h + 1.5)), s1 = Math.min(W / 50, H / 41), s = s0 + (s1 - s0) * k;
    var lift = k * H * 0.085;                       // room above the board for the wires once it is tilted
    return function (x, y, z) {
      var dx = x - D.cx, dy = y - D.cy, xr = dx * cs - dy * sn, yr = dx * sn + dy * cs;
      return [W / 2 + xr * s, H / 2 + lift + (yr * se - z * ce) * s, yr * ce + z * se, s];
    };
  }

  function wireUpTo(w, frac) {                           // the wire's points up to a fraction of its length
    if (frac >= 1) return w.v;
    var want = w.total * frac, out = [w.v[0]], i, t, a, b;
    for (i = 1; i < w.v.length; i++) {
      if (w.len[i] <= want) { out.push(w.v[i]); continue; }
      a = w.v[i - 1]; b = w.v[i]; t = (want - w.len[i - 1]) / ((w.len[i] - w.len[i - 1]) || 1);
      out.push([a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t]);
      break;
    }
    return out;
  }

  function path(P, pts, flat) {
    var i, q;
    ctx.beginPath();
    for (i = 0; i < pts.length; i++) { q = P(pts[i][0], pts[i][1], flat ? 0 : pts[i][2]); if (i) ctx.lineTo(q[0], q[1]); else ctx.moveTo(q[0], q[1]); }
  }

  function draw() {
    raf = 0;
    if (!D || !W) return;
    var P = projector(), s = P(0, 0, 0)[3], tilt = 1 - Math.sin(elev), i, j, k, q, a;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    ctx.lineJoin = "round"; ctx.lineCap = "round";

    // the board: a plate under the part the model covers, then its holes
    var b = D.bounds, plate = [[b[0], b[1]], [b[2], b[1]], [b[2], b[3]], [b[0], b[3]]];
    ctx.beginPath(); plate.forEach(function (p, n) { var t = P(p[0], p[1], 0); if (n) ctx.lineTo(t[0], t[1]); else ctx.moveTo(t[0], t[1]); }); ctx.closePath();
    ctx.fillStyle = "rgba(255,252,246,.028)"; ctx.fill(); ctx.strokeStyle = "rgba(255,252,246,.07)"; ctx.lineWidth = 1; ctx.stroke();
    var hs = Math.max(1.1, s * 0.085), H0 = D.holes;
    ctx.fillStyle = "rgba(236,231,223," + (0.3 - tilt * 0.08) + ")";
    for (i = 0; i < H0.length; i += 2) { q = P(H0[i], H0[i + 1], 0); ctx.fillRect(q[0] - hs, q[1] - hs * Math.sin(elev), hs * 2, hs * 2 * Math.sin(elev)); }

    // the wires' shadows on the board, once it is tilted
    if (tilt > 0.02) {
      ctx.strokeStyle = "rgba(0,0,0," + Math.min(0.42, tilt * 1.1) + ")"; ctx.lineWidth = Math.max(2, s * 0.34);
      D.full.forEach(function (w, n) { var f = shown(n); if (f > 0) { path(P, wireUpTo(w, f), true); ctx.stroke(); } });
    }

    // chips: a body with its pins numbered from the notch
    D.chips.forEach(function (c) {
      var xs = c.pins.map(function (p) { return p[1]; }), ys = c.pins.map(function (p) { return p[2]; });
      var x0 = Math.min.apply(0, xs) - 0.36, x1 = Math.max.apply(0, xs) + 0.36, y0 = Math.min.apply(0, ys) - 0.5, y1 = Math.max.apply(0, ys) + 0.5;
      var c4 = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]];
      [0, CHIP_H].forEach(function (z, lvl) {
        ctx.beginPath();
        c4.forEach(function (p, n) { var t = P(p[0], p[1], z); if (n) ctx.lineTo(t[0], t[1]); else ctx.moveTo(t[0], t[1]); });
        ctx.closePath(); ctx.fillStyle = lvl ? "#2b2a2c" : "#1b1a1c"; ctx.fill();
        if (lvl) { ctx.strokeStyle = "rgba(236,231,223,.22)"; ctx.lineWidth = 1; ctx.stroke(); }
        else for (k = 0; k < 4; k++) {                                   // the four walls, as quads between the two levels
          var p0 = c4[k], p1 = c4[(k + 1) % 4], t0 = P(p0[0], p0[1], 0), t1 = P(p1[0], p1[1], 0), u1 = P(p1[0], p1[1], CHIP_H), u0 = P(p0[0], p0[1], CHIP_H);
          ctx.beginPath(); ctx.moveTo(t0[0], t0[1]); ctx.lineTo(t1[0], t1[1]); ctx.lineTo(u1[0], u1[1]); ctx.lineTo(u0[0], u0[1]); ctx.closePath(); ctx.fillStyle = "#211f21"; ctx.fill();
        }
      });
      var p1y = c.pins[0][2], top = p1y <= (y0 + y1) / 2, n0 = P((x0 + x1) / 2, top ? y0 + 0.02 : y1 - 0.02, CHIP_H);
      ctx.beginPath(); ctx.arc(n0[0], n0[1], s * 0.3, 0, Math.PI * 2); ctx.fillStyle = "#14110f"; ctx.fill();
      if (s > 9) {
        ctx.font = "600 " + Math.round(clamp(s * 0.56, 8, 12)) + "px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
        ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillStyle = "rgba(236,231,223," + (0.82 - tilt * 0.5) + ")";
        c.pins.forEach(function (p) { var mid = (x0 + x1) / 2, t = P(p[1] + (p[1] < mid ? 0.62 : -0.62), p[2], CHIP_H); ctx.fillText(String(p[0]), t[0], t[1]); });
      }
    });

    // wires that are followed but have an end still open, and ends whose wire leaves the board
    var late = clamp((drawn - 0.82) / 0.18, 0, 1);
    if (late > 0) {
      D.part.forEach(function (w) {
        ctx.globalAlpha = late * (pick < 0 ? 0.5 : 0.18); ctx.strokeStyle = INK[w.c]; ctx.lineWidth = Math.max(1.2, s * 0.1);
        path(P, w.v, false); ctx.stroke();
      });
      D.tips.forEach(function (t) {
        var c = P(t.xy[0], t.xy[1], 0), r = Math.max(4, s * 0.34);
        ctx.globalAlpha = late * (pick < 0 ? 0.9 : 0.3); ctx.strokeStyle = INK[t.c]; ctx.lineWidth = 1.6;
        ctx.beginPath(); ctx.moveTo(c[0], c[1] - r); ctx.lineTo(c[0] + r, c[1]); ctx.lineTo(c[0], c[1] + r); ctx.lineTo(c[0] - r, c[1]); ctx.closePath(); ctx.stroke();
      });
      ctx.globalAlpha = 1;
    }

    // the seven wires with both ends placed: cut into short runs, farthest first, so a nearer wire passes over
    var runs = [];
    D.full.forEach(function (w, n) {
      var f = shown(n); if (f <= 0) return;
      var pts = wireUpTo(w, f), m, d;
      for (j = 0; j < pts.length - 1; j += 5) {
        m = pts.slice(j, j + 6); d = 0;
        for (k = 0; k < m.length; k++) d += P(m[k][0], m[k][1], m[k][2])[2];
        runs.push({ n: n, pts: m, ink: pts.slice(Math.max(0, j - 2), j + 8), d: d / m.length });   // the colour reaches one point back, over the casing's cap
      }
    });
    runs.sort(function (a, b) { return a.d - b.d; });
    var wide = Math.max(2.6, s * 0.3);
    runs.forEach(function (r) {
      var dim = pick >= 0 && pick !== r.n;
      ctx.lineCap = "butt"; path(P, r.pts, false); ctx.strokeStyle = "rgba(12,11,10," + (dim ? 0.5 : 0.92) + ")"; ctx.lineWidth = wide + 2.4; ctx.stroke(); ctx.lineCap = "round";
      path(P, r.ink, false); ctx.globalAlpha = dim ? 0.22 : 1; ctx.strokeStyle = INK[D.full[r.n].c]; ctx.lineWidth = wide; ctx.stroke(); ctx.globalAlpha = 1;
    });

    // each placed end: a drop from the wire to its hole, a ring on the hole, and its name when the wire is picked
    D.full.forEach(function (w, n) {
      var f = shown(n), dim = pick >= 0 && pick !== n;
      w.ends.forEach(function (e, side) {
        if (!e || (side ? f < 1 : f <= 0)) return;
        var v = side ? w.v[w.v.length - 1] : w.v[0], from = P(v[0], v[1], v[2]), at = P(e.xy[0], e.xy[1], 0), r = Math.max(3.4, s * 0.3);
        ctx.globalAlpha = dim ? 0.2 : 1;
        ctx.strokeStyle = INK[w.c]; ctx.lineWidth = Math.max(1.4, s * 0.12); ctx.beginPath(); ctx.moveTo(from[0], from[1]); ctx.lineTo(at[0], at[1]); ctx.stroke();
        ctx.beginPath(); ctx.arc(at[0], at[1], r + 1.6, 0, Math.PI * 2); ctx.fillStyle = "#0c0b0a"; ctx.fill();
        ctx.beginPath(); ctx.arc(at[0], at[1], r, 0, Math.PI * 2); ctx.fillStyle = "#f4efe6"; ctx.fill();
        ctx.beginPath(); ctx.arc(at[0], at[1], r * 0.45, 0, Math.PI * 2); ctx.fillStyle = INK[w.c]; ctx.fill();
        ctx.globalAlpha = 1;
        if (pick === n) label(e.hole, at, r);
      });
    });
  }

  function label(text, at, r) {
    ctx.font = "600 12px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace"; ctx.textBaseline = "middle";
    var tw = ctx.measureText(text).width, left = at[0] + r + 8 + tw + 10 > W, x = left ? at[0] - r - 8 - tw - 12 : at[0] + r + 8, y = clamp(at[1] - 11, 4, H - 26);
    ctx.fillStyle = "rgba(12,13,15,.86)"; ctx.beginPath();
    if (ctx.roundRect) ctx.roundRect(x, y, tw + 12, 22, 6); else ctx.rect(x, y, tw + 12, 22);
    ctx.fill(); ctx.fillStyle = "#f4efe6"; ctx.textAlign = "left"; ctx.fillText(text, x + 6, y + 11.5);
  }

  /* how much of wire n is written at the current progress: they start one after another and overlap */
  function shown(n) { var N = D.full.length, t0 = n * 0.6 / N; return clamp((drawn - t0) / 0.4, 0, 1); }

  function ask() { if (!raf) raf = requestAnimationFrame(draw); }

  function setView(name) {
    views.forEach(function (b) { b.setAttribute("aria-pressed", String(b.getAttribute("data-wires-view") === name)); });
  }
  function glide(toYaw, toElev) {
    var y0 = yaw, e0 = elev, t0 = performance.now(), ms = MB.reduced() ? 0 : 700;
    tween = function (now) {
      var t = ms ? clamp((now - t0) / ms, 0, 1) : 1, k = ease(t);
      yaw = y0 + (toYaw - y0) * k; elev = e0 + (toElev - e0) * k; draw();
      if (t < 1 && tween) requestAnimationFrame(tween); else tween = null;
    };
    requestAnimationFrame(tween);
  }

  /* the scroll writes the wires, then tilts the board, until the visitor takes hold of it */
  function onScroll() {
    if (!D || user || !near || MB.reduced()) return;
    var r = stage.getBoundingClientRect(), vh = window.innerHeight || 1;
    var p = clamp((vh * 0.92 - r.top) / (vh * 0.92 - Math.min(vh * 0.12, Math.max(0, (vh - r.height) / 2))), 0, 1);
    drawn = clamp(p / 0.6, 0, 1);
    var t = ease(clamp((p - 0.55) / 0.45, 0, 1));
    elev = TOP - (TOP - REST_E) * t; yaw = REST_YAW * t;
    setView(t > 0.5 ? "lifted" : "above");
    ask();
  }

  function takeOver() { if (!user) { user = true; drawn = 1; tween = null; if (hint) hint.hidden = true; } }

  function buildList() {
    if (!list) return;
    D.full.forEach(function (w, n) {
      var li = document.createElement("li"), b = document.createElement("button"), dot = document.createElement("i");
      b.type = "button"; b.className = "scan-wires-wire"; b.setAttribute("aria-pressed", "false");
      dot.style.background = INK[w.c]; dot.setAttribute("aria-hidden", "true");
      b.appendChild(dot); b.appendChild(document.createTextNode(w.ends[0].hole + " to " + w.ends[1].hole));
      b.setAttribute("aria-label", "The " + w.c + " wire from " + w.ends[0].hole + " to " + w.ends[1].hole);
      function on(stick) {
        pick = n; if (drawn < 1) { drawn = 1; }
        MB.$$("button", list).forEach(function (o) { o.setAttribute("aria-pressed", String(o === b && stick)); });
        if (say) say.textContent = "The " + w.c + " wire. " + cap(w.ends[0].hole) + ": " + HOW[w.ends[0].how] + ". " + cap(w.ends[1].hole) + ": " + (w.ends[1].how === w.ends[0].how ? "the same" : HOW[w.ends[1].how]) + "." + (w.inf ? " Its two followed halves were joined by inference." : "");
        ask();
      }
      b.addEventListener("click", function () { var was = b.getAttribute("aria-pressed") === "true"; if (was) { pick = -1; b.setAttribute("aria-pressed", "false"); if (say) say.textContent = say.getAttribute("data-rest"); ask(); } else { takeOver(); on(true); } });
      b.addEventListener("pointerenter", function (e) { if (e.pointerType === "mouse" && !MB.$("button[aria-pressed='true']", list)) on(false); });
      b.addEventListener("pointerleave", function (e) { if (e.pointerType === "mouse" && !MB.$("button[aria-pressed='true']", list)) { pick = -1; if (say) say.textContent = say.getAttribute("data-rest"); ask(); } });
      li.appendChild(b); list.appendChild(li);
    });
  }

  function wire() {
    var drag = null;
    canvas.addEventListener("pointerdown", function (e) {
      if (e.button) return;
      drag = { x: e.clientX, y: e.clientY, yaw: yaw, elev: elev, touch: e.pointerType === "touch" };
      takeOver(); try { canvas.setPointerCapture(e.pointerId); } catch (x) {}
      stage.classList.add("is-held");
    });
    canvas.addEventListener("pointermove", function (e) {
      if (!drag) return;
      yaw = drag.yaw + (e.clientX - drag.x) * 0.006;
      if (!drag.touch) elev = clamp(drag.elev + (e.clientY - drag.y) * 0.005, 0.34, TOP);   // a finger turns it; up and down still scrolls the page
      setView(elev > 1.3 && Math.abs(yaw) < 0.05 ? "above" : "lifted"); ask();
    });
    ["pointerup", "pointercancel"].forEach(function (t) { canvas.addEventListener(t, function () { drag = null; stage.classList.remove("is-held"); }); });
    canvas.addEventListener("keydown", function (e) {
      var k = e.key, d = 0.12;
      if (k === "ArrowLeft") yaw -= d; else if (k === "ArrowRight") yaw += d; else if (k === "ArrowUp") elev = clamp(elev + d, 0.34, TOP); else if (k === "ArrowDown") elev = clamp(elev - d, 0.34, TOP); else return;
      e.preventDefault(); takeOver(); setView(elev > 1.3 && Math.abs(yaw) < 0.05 ? "above" : "lifted"); ask();
    });
    views.forEach(function (b) {
      b.addEventListener("click", function () {
        var name = b.getAttribute("data-wires-view"); takeOver(); setView(name);
        if (name === "above") glide(0, TOP); else glide(REST_YAW, REST_E);
      });
    });
    if ("ResizeObserver" in window) new ResizeObserver(function () { size(); ask(); }).observe(stage);
    else window.addEventListener("resize", function () { size(); ask(); });
    window.addEventListener("scroll", onScroll, { passive: true });
  }

  function start(d) {
    D = prepare(d);
    fig.classList.add("is-live");
    size(); buildList(); wire();
    if (MB.reduced()) { user = true; drawn = 1; yaw = REST_YAW; elev = REST_E; setView("lifted"); if (hint) hint.hidden = true; }
    else { drawn = 0; yaw = 0; elev = TOP; setView("above"); }
    onScroll(); ask();
  }

  function load() {
    var src = fig.getAttribute("data-src");
    if (!src || !window.fetch) return;
    fetch(src).then(function (r) { if (!r.ok) throw new Error(String(r.status)); return r.json(); }).then(start).catch(function () { fig.classList.add("is-off"); });
  }

  if ("IntersectionObserver" in window) {
    var loaded = false;
    new IntersectionObserver(function (es) {
      es.forEach(function (e) { near = e.isIntersecting; if (near && !loaded) { loaded = true; load(); } if (near) onScroll(); });
    }, { rootMargin: "60% 0px 60% 0px" }).observe(fig);
  } else { near = true; load(); }
})();
