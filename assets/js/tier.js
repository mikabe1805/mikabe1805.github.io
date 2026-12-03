/* Mika Be portfolio: render tier.
   Some browsers draw every layer on the CPU: graphics acceleration switched off in the browser's settings, a
   blocked GPU, most remote desktops. There a backdrop blur, a blend mode or a rescaled layer costs tens of
   milliseconds a frame, and the Room of Days stage drops to about 20 frames a second under a moving pointer.
   This file finds that out and sets a class on <html>; site.css then draws the same rooms the cheap way.

     full   the default: the GPU composites, nothing changes
     lite   html.lite: no backdrop blur or blend modes, planes move in whole pixels, no pointer-following lights
     still  html.lite.still: lite, and the room's fire and pointer depth are parked

   Two signals decide it:
   1. the probe: a WebGL context the browser will only give "with a major performance caveat", or one that names a
      software renderer, means the page is drawn on the CPU;
   2. the governor: if frames stay under about 25 a second while the page animates, step down one tier.
   The tier is remembered for the visit (sessionStorage), and the page's head applies a remembered tier before the
   first paint. ?tier=full|lite|still forces one, for testing. */
(function () {
  "use strict";
  var MB = window.MB, root = document.documentElement, KEY = "mb-tier";
  if (!MB) return;
  var ORDER = ["full", "lite", "still"];

  function read() { return root.classList.contains("still") ? "still" : root.classList.contains("lite") ? "lite" : "full"; }
  function apply(t, why, keep) {
    if (ORDER.indexOf(t) < 0) t = "full";
    var was = MB.tier;
    root.classList.toggle("lite", t !== "full");
    root.classList.toggle("still", t === "still");
    MB.tier = t; MB.lite = t !== "full"; MB.tierWhy = why;
    if (keep !== false) { try { sessionStorage.setItem(KEY, t); } catch (e) { /* storage blocked */ } }
    if (t !== "full") flatten();
    if (was !== t) {
      if (MB.invalidate) MB.invalidate(); /* rooms re-render in the new tier */
      try { document.dispatchEvent(new CustomEvent("mb:tier", { detail: { tier: t, why: why } })); } catch (e) { /* old engine */ }
    }
  }

  /* the lite tier's rooms: load each flattened picture once, and switch to it only when it has decoded, so the
     live planes stay up until then and a failed load changes nothing */
  var flattened = false;
  function flatten() {
    if (flattened) return; flattened = true;
    MB.$$("img[data-src-lite]").forEach(function (img) {
      var room = img.closest(".depth-room"); if (!room) return;
      var done = function () { room.classList.add("has-flat"); if (MB.invalidate) MB.invalidate(); };
      img.addEventListener("load", function () { (img.decode ? img.decode() : Promise.resolve()).then(done, done); }, { once: true });
      img.src = (MB.base || "") + img.getAttribute("data-src-lite");
    });
  }

  /* 1. the probe */
  function software() {
    try {
      var c = document.createElement("canvas");
      var gl = c.getContext("webgl", { failIfMajorPerformanceCaveat: true }) || c.getContext("experimental-webgl", { failIfMajorPerformanceCaveat: true });
      if (!gl) return true;
      var ext = gl.getExtension("WEBGL_debug_renderer_info");
      var name = ext ? String(gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) || "") : "";
      var lose = gl.getExtension("WEBGL_lose_context"); if (lose) lose.loseContext();
      return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
    } catch (e) { return false; }
  }

  var forced = (/[?&]tier=(full|lite|still)\b/.exec(location.search) || [])[1];
  var known = null;
  try { known = sessionStorage.getItem(KEY); } catch (e) { /* storage blocked */ }
  if (forced) apply(forced, "forced", false);
  else if (known && ORDER.indexOf(known) >= 0) apply(known, "remembered");
  else {
    apply(read(), "default", false);
    /* off the critical path: making a WebGL context can take some milliseconds on a first visit */
    var probe = function () { if (MB.tier === "full" && software()) apply("lite", "software renderer"); else if (MB.tier === "full") apply("full", "probe"); };
    if (window.requestIdleCallback) requestIdleCallback(probe, { timeout: 400 }); else setTimeout(probe, 120);
  }

  /* 2. the governor. It only watches frames the shared loop is already drawing (a moving pointer, a scroll, a
     settling room), never keeps the loop awake itself, and ignores the first seconds of a page load. A browser
     that caps animation at 30 frames a second (a phone saving power) sits at 33 ms and is left alone. */
  if (forced) return;
  var ema = 16.7, run = 0, born = performance.now(), SLOW = 40, NEED = 45;
  MB.loop.add(function (now, dt) {
    if (MB.tier === "still" || document.hidden || now - born < 2500) { run = 0; return false; }
    if (dt >= 64) { run = 0; ema = 16.7; return false; } /* a clamped gap: the loop slept or the tab was away */
    ema += (dt - ema) * 0.1;
    if (ema > SLOW) run++; else run = 0;
    if (run >= NEED) {
      run = 0; ema = 16.7; born = now - 1500; /* give the new tier a second to prove itself */
      apply(ORDER[Math.min(ORDER.length - 1, ORDER.indexOf(MB.tier) + 1)], "slow frames");
    }
    return false;
  });
})();
