// Run with node --test tests/journey.test.cjs. No DOM dependency.
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const code = fs.readFileSync(path.join(__dirname, "../assets/js/journey.js"), "utf8");

function fixture({ reduced = false, tier = "full", native = true } = {}) {
  const byName = {}, callbacks = [], layout = [];
  let now = 0, strokes = [];
  function element() {
    const listeners = {};
    return {
      style: { setProperty(k, v) { this[k] = v; } },
      classList: { add() {}, remove() {} },
      children: [], attrs: {}, hidden: false,
      cloneNode: element,
      setAttribute(k, v) { this.attrs[k] = String(v); },
      toggleAttribute(k, on) { if (on) this.attrs[k] = ""; else delete this.attrs[k]; },
      addEventListener(k, f) { listeners[k] = f; },
      fire(k) { listeners[k](); },
      insertBefore(v) { this.children.push(v); },
      appendChild(v) { this.children.push(v); },
      replaceChildren() { this.children = []; }
    };
  }
  const $ = (name, root) => {
    const key = root && name === "span" ? ".bookmark-copy" : name;
    return byName[key] || (byName[key] = element());
  };
  $("#lamplight").parentElement = element();
  $("[data-rn-book]")._rn = { strokes: () => strokes };
  const MB = {
    $, tier, vw: 1440, vh: 1000, scrollY: 0,
    reduced: () => reduced, lerp: (a, b, t) => a + (b - a) * t,
    clamp: (x, a, b) => Math.min(b, Math.max(a, x)),
    rect(el) {
      const [top, height] = el === $(".film-view") ? [1000, 400] :
        el === $(".night-scene") ? [7000, 340] :
        el === $(".ink-bridge") ? [4000, 140] : [3700, 2000];
      return { top: top - MB.scrollY, height };
    },
    loop: { add(fn) { callbacks.push(fn); }, wake() {} },
    onLayout(fn) { layout.push(fn); }, invalidate() { layout.forEach(fn => fn()); }
  };
  const CSS = { supports: () => native };
  vm.runInNewContext(code, {
    window: { MB, CSS }, CSS, matchMedia: element,
    document: { createElementNS: element, addEventListener() {}, documentElement: { scrollHeight: 7560 } },
    performance: { now: () => now }
  });
  function frame(y, dt = 16) {
    MB.scrollY = y;
    now += dt;
    return callbacks.map(fn => fn(now)).some(Boolean);
  }
  frame(0);
  return { $, MB, frame, write(s) { strokes = s; $("[data-rn-book]").fire("mb:ink"); } };
}

test("angles retrace on scroll until the visitor takes over", () => {
  const { $, frame } = fixture();
  const input = $(".film-control input");
  for (const [scroll, view] of [[0, 0], [420, 1], [580, 2], [820, 3], [250, 0]]) {
    frame(scroll);
    assert.equal(+input.value, view);
    assert.equal($(".film-target").hidden, view !== 3);
    assert.equal($(".film-view").children.filter(i => !("data-parked" in i.attrs)).length, view === 3 ? 0 : 1);
  }
  input.value = "1";
  input.fire("input");
  frame(1200);
  assert.equal(input.value, "1");
  assert.match(input.attrs["aria-valuetext"], /View 2 of 4/);
});

test("ink excludes replay and clears when the visitor undoes a stroke", () => {
  const { $, write } = fixture();
  const example = { isExample: true, pts: [{ x: 2, y: 5 }] };
  const stroke = { pts: [{ x: 500, y: 33 }, { x: 510, y: 33 }], color: [255, 65, 50] };
  write([example, stroke]);
  assert.equal($("#moth-ink").children.length, 1);
  assert.equal($("#moth-ink").children[0].attrs.d, "M-19.00 0.00L19.00 0.00");
  assert.equal($("#moth-mark").style.display, "none");
  write([example]);
  assert.equal($("#moth-ink").children.length, 0);
  assert.equal($("#moth-mark").style.display, "");
  write([{ ...stroke, pts: [stroke.pts[0]] }]);
  assert.doesNotMatch($("#moth-ink").children[0].attrs.d, /Infinity|NaN/);
  write([]);
  assert.equal($("#moth-ink").children.length, 0);
});

test("the flight reaches the lamp at the foot of a short page and sleeps after a click", () => {
  const { $, frame } = fixture();
  const pose = () => $(".night-flight").style.transform;
  frame(6370);
  const mid = pose();
  frame(6560);
  assert.match(pose(), /46\.00%,43\.00%/);
  frame(6370);
  assert.equal(pose(), mid);
  $(".night-scene").fire("click");
  assert.equal(frame(6370, 500), true);
  assert.equal(frame(6370, 800), false);
  assert.match(pose(), /22\.00%,29\.00%/);
  $(".night-scene").fire("click");
  frame(6560, 1300);
  assert.match(pose(), /46\.00%,43\.00%/);
});

test("the fallback pen advances and reverses on desktop and on a phone", () => {
  const { MB, $, frame } = fixture({ native: false });
  frame(4150);
  assert.equal($(".rn-write").style["--pen-time"], "-0.5000s");
  MB.vw = 375;
  MB.invalidate();
  frame(3680);
  assert.equal($(".ink-strip").style["--pen-time"], "-1.0000s");
  frame(3000);
  assert.equal($(".ink-strip").style["--pen-time"], "0.0000s");
});

test("the notebook's actual snapped ellipse maps to a finite, bounded wing pattern", () => {
  require("../assets/js/rn-shape.js");
  const { write, $ } = fixture();
  const points = Array.from({ length: 101 }, (_, i) => ({
    x: 400 + 125 * Math.cos(i * Math.PI / 50), y: 680 + 70 * Math.sin(i * Math.PI / 50), p: .5
  }));
  const loop = RNShape.recognize(points, .4);
  assert.equal(loop.kind, "ellipse");
  write([{ pts: RNShape.resample(loop), color: [224, 108, 117], style: "pencil" }]);
  const d = $("#moth-ink").children[0].attrs.d;
  assert.doesNotMatch(d, /NaN|Infinity/);
  const pts = d.match(/-?\d+\.\d+/g).map(Number);
  assert.ok(pts.length > 4 && pts.length <= 202);
  assert.ok(pts.every((p, i) => Math.abs(p) <= (i % 2 ? 7.5 : 19)));
});

test("each quest can be tried once and undone without changing the starting room", () => {
  const room = require("../assets/js/quest-engine.js").create();
  const before = room.snapshot();
  for (const { id } of room.quests) {
    assert.ok(room.complete(id));
    assert.ok(room.isDone(id));
    assert.equal(room.complete(id), null);
    assert.ok(room.undo());
    assert.deepEqual(room.snapshot(), before);
  }
});

test("all eight switch combinations have matching captures and correct LED states", () => {
  const probe = require("../assets/js/probe.js");
  for (let i = 0; i < 8; i++) {
    const id = i.toString(2).padStart(3, "0");
    const net = probe.solve({ switch: !!(i & 4), pullup: !!(i & 2), stray: !!(i & 1) });
    assert.equal(net.led, i === 4 || i === 6);
    assert.equal(net.a === "CONFLICT", i === 5 || i === 7);
    assert.ok(fs.existsSync(path.join(__dirname, "../assets/knowsy-lab1-state-" + id + "-20261019.webp")));
  }
});

for (const pref of [{ reduced: true }, { tier: "still" }]) {
  test("no automatic movement with " + JSON.stringify(pref), () => {
    const { $, frame } = fixture({ ...pref, native: false });
    assert.equal($(".film-control input").value, "3");
    assert.equal($(".rn-write").style["--pen-time"], "-1.0000s");
    $(".night-scene").fire("click");
    assert.equal(frame(6400), false);
    assert.match($(".night-flight").style.transform, /22\.00%,29\.00%/);
  });
}
