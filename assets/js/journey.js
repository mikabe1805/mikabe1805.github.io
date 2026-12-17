/* One scroll clock for the film, fallback pen and closing flight. No scroll interception. */
(function () {
  "use strict";
  const MB = window.MB;
  if (!MB || !MB.loop) return;
  const $ = MB.$;
  const clamp = x => MB.clamp(x, 0, 1);
  const still = () => MB.reduced() || MB.tier === "still";
  const onScroll = [];

  function film() {
    const figure = $(".scanner-film");
    if (!figure) return;
    const view = $(".film-view", figure);
    const range = $(".film-control input", figure);
    const label = $("[data-angle-label]", figure);
    const target = $(".film-target", figure);
    const note = $(".film-note", figure);
    // Keep the fanned deck in place. Reuse its decoded photos for the moving view.
    const frames = [2, 3, 1].map(n => {
      const photo = $(".film-card--" + n + " img", figure).cloneNode(false);
      photo.className = "film-angle";
      photo.alt = "";
      photo.toggleAttribute("data-parked", true);
      view.insertBefore(photo, target);
      return photo;
    });
    const captions = [
      "The orange and yellow wires hide the end of the dark purple wire.",
      "The green wire crosses the row number. Look just below it for the bare lead.",
      "The purple insulation stops near row 18. The bare wire keeps going.",
      "The bend is near row 20, but the bare lead goes into hole j17."
    ];
    let index = -1, manual = false;
    function show(i) {
      if (i === index) return;
      index = i;
      frames.forEach((frame, n) => frame.toggleAttribute("data-parked", n !== i));
      target.hidden = i !== 3;
      note.textContent = captions[i];
      range.value = String(i);
      range.setAttribute("aria-valuetext", "View " + (i + 1) + " of 4. " + captions[i]);
      label.textContent = i === 3 ? "j17" : "View " + (i + 1);
    }
    function takeControl() { manual = true; }
    range.addEventListener("focus", takeControl);
    range.addEventListener("pointerdown", takeControl);
    range.addEventListener("input", () => { takeControl(); show(Number(range.value)); });
    $(".film-control", figure).hidden = false;
    // Only describe the current frame. The default image is also the no-script version.
    $("img", view).alt = "";
    onScroll.push(() => {
      if (manual) return;
      const rect = MB.rect(view);
      const middle = rect.top + rect.height / 2;
      const progress = clamp((.94 - middle / MB.vh) / .48);
      show(still() ? 3 : Math.round(progress * 3));
    });
  }

  function pen() {
    if (window.CSS && CSS.supports("animation-timeline: view()") &&
        CSS.supports("animation-range: entry 0% cover 55%")) return;
    const bridge = $(".ink-bridge"), frame = $(".frame--rn");
    if (!frame || !bridge) return;
    const margin = $(".rn-write", frame);
    const strip = $(".ink-strip", bridge);
    let active, last;
    onScroll.push(() => {
      const narrow = MB.vw <= 1180;
      const next = narrow ? strip : margin;
      if (active !== next) {
        if (active) active.classList.remove("manual-pen");
        active = next;
        active.classList.add("manual-pen");
        last = null;
      }
      const box = MB.rect(narrow ? bridge : frame);
      const distance = Math.max(1, box.height - MB.vh);
      const progress = narrow
        ? (MB.vh - box.top - .1 * box.height) / (.55 * MB.vh + .45 * box.height)
        : (-box.top / distance - .02) / .86;
      const time = still() ? -1 : -clamp(progress);
      if (time !== last) active.style.setProperty("--pen-time", time.toFixed(4) + "s");
      last = time;
    });
  }

  /* Map the visitor's ink into the embroidered band on a wing. The red replay loop is
     always excluded. Build paths only on a committed edit. Nothing leaves the page. */
  function embroider(strokes, panel) {
    const drawing = strokes.filter(s => !s.isExample && s.pts.length).slice(-32);
    panel.replaceChildren();
    if (!drawing.length) return false;
    let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
    drawing.forEach(s => s.pts.forEach(p => {
      left = Math.min(left, p.x); right = Math.max(right, p.x);
      top = Math.min(top, p.y); bottom = Math.max(bottom, p.y);
    }));
    const scale = Math.min(38 / Math.max(1, right - left), 15 / Math.max(1, bottom - top));
    const x = p => ((p.x - (left + right) / 2) * scale).toFixed(2);
    const y = p => ((p.y - (top + bottom) / 2) * scale).toFixed(2);
    drawing.forEach(s => {
      const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
      const last = s.pts.length - 1, step = Math.max(1, Math.ceil(last / 100));
      let line = "M" + x(s.pts[0]) + " " + y(s.pts[0]);
      for (let n = step; n < last; n += step) line += "L" + x(s.pts[n]) + " " + y(s.pts[n]);
      line += "L" + x(s.pts[last]) + " " + y(s.pts[last]);
      path.setAttribute("d", line);
      path.setAttribute("stroke", "rgb(" + s.color.map(c => Math.round(c * .62 + 97)).join(",") + ")");
      path.setAttribute("stroke-width", last === 0 ? 5 : s.style === "highlighter" ? 3 : 1.65);
      panel.appendChild(path);
    });
    return true;
  }

  function lamplight() {
    const scene = $("#lamplight");
    if (!scene) return;
    const button = $(".night-scene", scene), label = $(".night-action", scene);
    const flight = $(".night-flight", scene);
    const left = $(".wing-left", scene), right = $(".wing-right", scene);
    const book = $("[data-rn-book]"), bookmark = $(".ink-return");
    const caption = $("#night-caption span", scene);
    const ink = $("#moth-ink", scene), mark = $("#moth-mark", scene);
    function refresh() {
      const drawn = embroider(book._rn.strokes(), ink);
      mark.style.display = drawn ? "none" : "";
      caption.textContent = drawn ? "That’s your sketch on both wings." : "A moth by the lamp.";
      $("#night-caption a", scene).textContent = drawn ? "Change your sketch" : "Draw its wings in Room Notes";
      $("span", bookmark).textContent = drawn ? "See your sketch on the moth’s wings" : "Leave a sketch for the moth at the end.";
    }
    if (book && book._rn && bookmark) {
      book.addEventListener("mb:ink", refresh);
      bookmark.hidden = false;
      refresh();
    } else {
      $("#night-caption a", scene).hidden = true;
    }

    // Coordinates refer to the lamp and window in rod-room-still. The final pose
    // is reachable even on a tall display where the page ends halfway through a pass.
    let position = [46, 43, -12, 0], trip = null, atWindow = false, own = false;
    function pose(x, y, bank, fold) {
      position = [x, y, bank, fold];
      flight.style.transform = "translate(" + x.toFixed(2) + "%," + y.toFixed(2) + "%)";
      flight.style.setProperty("--bank", bank.toFixed(1) + "deg");
      // Each wing hinges at the thorax. Project its span and raised tip onto the page.
      const span = Math.cos(fold).toFixed(3), lift = (.32 * Math.sin(fold)).toFixed(3);
      left.setAttribute("transform", "matrix(" + span + " " + lift + " 0 1 0 0)");
      right.setAttribute("transform", "matrix(" + span + " -" + lift + " 0 1 0 0)");
    }
    const settled = () => atWindow ? [22, 29, -28, 0] : [46, 43, -12, 0];
    function land() { trip = null; pose(...settled()); }
    function fly(t, from, to, beats) {
      if (t === 1) { pose(...to); return; }
      const u = t * t * (3 - 2 * t), arc = Math.sin(Math.PI * t);
      const wave = Math.sin(2 * Math.PI * t);
      const height = MB.lerp(from[1], to[1], u);
      // Shorten the arc near the top, including when a second tap reverses the flight.
      const lift = Math.min(1, Math.max(0, (height - 22) / 23));
      pose(MB.lerp(from[0], to[0], u) + 6 * wave * arc,
           height + lift * (-16 * arc + 7 * wave),
           MB.lerp(from[2], to[2], u) + 20 * wave,
           MB.lerp(from[3], 0, u) + arc * (.48 - .48 * Math.cos(beats * 2 * Math.PI * t)));
    }
    scene.hidden = false;
    scene.parentElement.classList.add("has-scene");
    let last = -1, pageHeight;
    MB.onLayout(() => { pageHeight = document.documentElement.scrollHeight; });
    onScroll.push(() => {
      if (still()) { if (trip || last !== 1) land(); last = 1; return; }
      if (own) return;
      const box = MB.rect(button);
      if (!pageHeight) pageHeight = document.documentElement.scrollHeight;
      const end = Math.min(.58 * MB.vh, Math.max(1, pageHeight -
        (box.top + MB.scrollY) - .12 * box.height));
      const t = clamp((MB.vh - box.top - .12 * box.height) / end);
      if (last === t) return;
      last = t;
      fly(t, [77, 63, -42, .5], settled(), 4);
    });
    button.addEventListener("click", () => {
      own = true;
      atWindow = !atWindow;
      label.textContent = atWindow ? "Fly back to the lamp" : "Fly to the window";
      button.setAttribute("aria-label", label.textContent);
      if (still()) { land(); return; }
      trip = { from: position, start: performance.now() };
      MB.loop.wake();
    });
    MB.loop.add(now => {
      if (!trip) return false;
      const t = clamp((now - trip.start) / 1250);
      if (t === 1 || still()) { land(); return false; }
      fly(t, trip.from, settled(), 7);
      return true;
    });
  }

  film();
  pen();
  lamplight();
  let lastScroll, lastTier, lastMotion;
  function reset() { lastScroll = undefined; MB.loop.wake(); }
  MB.onLayout(reset);
  document.addEventListener("mb:tier", reset);
  const motion = matchMedia("(prefers-reduced-motion: reduce)");
  if (motion.addEventListener) motion.addEventListener("change", reset);
  MB.invalidate();
  MB.loop.add(() => {
    if (lastScroll === MB.scrollY && lastTier === MB.tier && lastMotion === MB.reduced()) return false;
    lastScroll = MB.scrollY; lastTier = MB.tier; lastMotion = MB.reduced();
    onScroll.forEach(fn => fn());
    return false;
  });
})();
