/* RNShape: faithful JS port of the line and ellipse/circle outcomes of
 * lib/domain/shape_recognition.dart (Room Notes hold-to-straighten).
 * Comments ":NNN" give the Dart source line. Box, triangle, polygon and arrow
 * strokes return null here (the Dart would return those shapes).
 * Defaults taken: HoldSnapMode.shapes (plain pen, not highlighter :101),
 * recognize() uses no paper grid; settle(shape, pen, squareGrid()) adds it
 * (:1553-1735), dwell already satisfied (the demo
 * checks HOLD_MS itself), pressure/timing not ported, seamTrim = 0 (:1326).
 */
(function () {
  "use strict";

  // ---------------------------------------------------------- constants
  var HOLD_MS = { line: 600, closed: 450 };            // :26-27
  var MIN_LENGTH = 36.0;                               // :30 holdToSnapMinimumLength
  var MIN_DIRECTNESS = 0.90;                           // :31
  var STILL_SLOP = 3.0;                                // :32
  var DEV_FLOOR = 4.5;                                 // :33
  var DEV_RATIO = 0.075;                               // :34
  var LINE_ANGLE_SNAP = 4.0;                           // :39
  var AXIS_SNAP = 7.0;                                 // :43
  var SQUARE_ASPECT = 1.10;                            // :48
  var LINE_MIN_SCREEN_PX = 150.0;                      // :71

  var MIN_PATH = 40.0;                                 // :365
  var MIN_CLOSED_DIAG = 56.0;                          // :366
  var MIN_CLOSED_SHORT = 32.0;                         // :367
  var CLOSURE_FRACTION = 0.14;                         // :368
  var CLOSURE_FLOOR = 10.0;                            // :369
  var TURNING_MIN = 1.55 * Math.PI;                    // :370
  var TURNING_MAX = 2.60 * Math.PI;                    // :371
  var ELLIPSE_RMS = 0.065;                             // :372
  var CLEAN_ELLIPSE_RMS = 0.032;                       // :373
  var ELLIPSE_MAX = 0.18;                              // :374
  var RECT_RMS = 0.045;                                // :375
  var RECT_MAX = 0.12;                                 // :376
  var POLY_RMS = 0.035;                                // :377
  var POLY_MAX = 0.085;                                // :378
  var CORNER_CONC = 1.6;                               // :379
  var QUAD_CONC = 1.3;                                 // :380
  var POLY_EDGE_SPREAD = 1.8;                          // :381
  var MAX_PATH = 6000.0;                               // :382
  var MAX_POINTS = 1500;                               // :383

  // ------------------------------------------------------------ helpers
  function dist(a, b) {
    var dx = a.x - b.x, dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }
  function P(x, y) { return { x: x, y: y }; }
  // Dart num.round()/roundToDouble(): half away from zero
  function roundAway(v) { return v < 0 ? -Math.round(-v) : Math.round(v); }
  function clamp(v, lo, hi) { return v < lo ? lo : (v > hi ? hi : v); }

  function stillSlop(viewScale) {                      // :58-59
    return clamp(4.0 / Math.max(0.01, viewScale), 0.75, STILL_SLOP);
  }
  function lineMinimumLengthFor(viewScale) {           // :75-78
    return Math.max(MIN_LENGTH, LINE_MIN_SCREEN_PX / Math.max(0.01, viewScale));
  }

  function pathLength(points) {                        // :467
    var total = 0;
    for (var i = 1; i < points.length; i++) total += dist(points[i - 1], points[i]);
    return total;
  }

  function dedupe(points, minStep) {                   // :444
    var out = [];
    for (var i = 0; i < points.length; i++) {
      if (out.length === 0 || dist(out[out.length - 1], points[i]) >= minStep) out.push(points[i]);
    }
    if (out.length === 1 && points.length > 1) out.push(points[points.length - 1]);
    return out;
  }

  function thin(points, minStep) {                     // :455
    var out = dedupe(points, minStep);
    var last = points[points.length - 1];
    if (dist(out[out.length - 1], last) > 0) {
      if (out.length > 1 && dist(out[out.length - 1], last) < minStep / 2) {
        out[out.length - 1] = last;
      } else {
        out.push(last);
      }
    }
    return out;
  }

  function resampleClosed(points, count) {             // :475
    var source = points.concat([points[0]]);
    var total = pathLength(source);
    var i;
    if (total <= 0) {
      var same = [];
      for (i = 0; i < count; i++) same.push(source[0]);
      return same;
    }
    var step = total / count;
    var out = [source[0]];
    var need = step;
    var index = 1;
    var a = source[0];
    while (out.length < count && index < source.length) {
      var b = source[index];
      var d = dist(a, b);
      if (d >= need - 1e-9) {
        var t = d <= 0 ? 0.0 : need / d;
        var q = P(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t);
        out.push(q);
        a = q;
        need = step;
      } else {
        need -= d;
        a = b;
        index++;
      }
    }
    while (out.length < count) out.push(source[source.length - 1]);
    return out;
  }

  function bounds(points) {                            // :506
    var l = Infinity, r = -Infinity, t = Infinity, b = -Infinity;
    for (var i = 0; i < points.length; i++) {
      l = Math.min(l, points[i].x); r = Math.max(r, points[i].x);
      t = Math.min(t, points[i].y); b = Math.max(b, points[i].y);
    }
    return { diagonal: Math.sqrt((r - l) * (r - l) + (b - t) * (b - t)) };
  }

  function wrapPi(angle) {                             // :527
    var a = angle;
    while (a > Math.PI) a -= 2 * Math.PI;
    while (a < -Math.PI) a += 2 * Math.PI;
    return a;
  }

  function rdp(points, epsilon) {                      // :582
    if (points.length < 3) return points.slice();
    var maxDistance = 0.0, index = 0;
    var a = points[0], b = points[points.length - 1];
    var length = dist(a, b);
    for (var i = 1; i < points.length - 1; i++) {
      var d = length < 1e-9
        ? dist(points[i], a)
        : Math.abs((b.x - a.x) * (points[i].y - a.y) - (b.y - a.y) * (points[i].x - a.x)) / length;
      if (d > maxDistance) { maxDistance = d; index = i; }
    }
    if (maxDistance <= epsilon) return [a, b];
    var left = rdp(points.slice(0, index + 1), epsilon);
    var right = rdp(points.slice(index), epsilon);
    return left.slice(0, left.length - 1).concat(right);
  }

  // ----------------------------------------------------------- line gate
  function isLine(points, minimumLength) {             // :321
    if (points.length < 2) return false;
    var first = points[0];
    var last = points[points.length - 1];
    var directLength = dist(first, last);
    if (directLength < minimumLength) return false;   // :329

    var pathLen = 0.0;
    var accepted = first;
    for (var index = 1; index < points.length; index++) {
      var point = points[index];
      var d = dist(accepted, point);
      var finalPoint = index === points.length - 1;
      if (d >= STILL_SLOP || finalPoint) {             // :337
        pathLen += d;
        accepted = point;
      }
    }
    if (pathLen <= 0 || directLength / pathLen < MIN_DIRECTNESS) return false; // :342-345

    var dx = last.x - first.x;
    var dy = last.y - first.y;
    var allowed = Math.max(DEV_FLOOR, directLength * DEV_RATIO); // :349
    for (var i = 1; i < points.length - 1; i++) {
      var p = points[i];
      var dev = Math.abs(dx * (p.y - first.y) - dy * (p.x - first.x)) / directLength;
      if (dev > allowed) return false;                 // :358
    }
    return true;
  }

  // Angle snap at recognition: HeldShapeAim(shape, pen) constructs and calls
  // aim(pen) once (:1516-1522, :1615-1622, :1651-1679). Pen = last sample, no
  // grid (grid null on an ordinary page, :1612), no previous lock.
  function angleDifference(a, b) {                     // :1681
    return Math.abs((((a - b + 540) % 360) + 360) % 360 - 180);
  }
  function snapLine(first, last, pen) {
    var a = first, b = last;
    var reversed = dist(pen, a) < dist(pen, b);        // :1561
    var fixed = reversed ? b : a;                      // :1563
    var handle = reversed ? a : b;                     // :1564
    var target = handle;                               // :1616 (pen == penAtSnap)
    var dx = target.x - fixed.x, dy = target.y - fixed.y;
    var length = Math.sqrt(dx * dx + dy * dy);
    var end = target;
    if (length >= 1e-6) {                              // :1659
      var degrees = Math.atan2(dy, dx) * 180 / Math.PI;
      var nearest = roundAway(degrees / 45) * 45;      // :1667
      if (angleDifference(degrees, nearest) <= LINE_ANGLE_SNAP) { // :1668
        var rad = nearest * Math.PI / 180;
        end = P(fixed.x + Math.cos(rad) * length, fixed.y + Math.sin(rad) * length);
      }
    }
    var out = { kind: "line", ax: fixed.x, ay: fixed.y, bx: end.x, by: end.y };
    // The model the Dart recognizer hands HeldShapeAim: raw first/last points
    // (:432). Hidden so the returned shape looks the same to existing callers.
    Object.defineProperty(out, "raw", { value: [P(a.x, a.y), P(b.x, b.y)] });
    return out;
  }

  // ---------------------------------------------------------------- arrow
  // Only needed to know the Dart would return an arrow (then we return null),
  // because it is tried before the closed path (:435-438).
  function isArrow(points, length) {                   // :540
    if (length < 56) return false;
    var v = rdp(points, Math.max(3.0, 0.04 * length));
    var fs = [0.06, 0.09];
    for (var k = 0; k < fs.length; k++) {
      if (v.length === 5) break;
      v = rdp(points, Math.max(3.0, fs[k] * length));
    }
    if (v.length !== 5) return false;
    var shaft = dist(v[0], v[1]);
    if (shaft < 40) return false;
    var b1 = dist(v[1], v[2]);
    var b2 = dist(v[3], v[4]);
    var back = dist(v[2], v[3]);
    if (dist(v[3], v[1]) > 0.35 * Math.max(b1, b2) + 3) return false;
    if (b1 < 0.1 * shaft || b2 < 0.1 * shaft || b1 > 0.55 * shaft || b2 > 0.55 * shaft) return false;
    if (back < 0.5 * b1) return false;
    var shaftDirection = Math.atan2(v[0].y - v[1].y, v[0].x - v[1].x);
    function rel(a, b) { return wrapPi(Math.atan2(b.y - a.y, b.x - a.x) - shaftDirection); }
    var r1 = rel(v[1], v[2]), r2 = rel(v[1], v[4]);
    var lo = 12 * Math.PI / 180, hi = 65 * Math.PI / 180;
    if (Math.abs(r1) < lo || Math.abs(r1) > hi || Math.abs(r2) < lo || Math.abs(r2) > hi) return false;
    if (Math.sign(r1) === Math.sign(r2)) return false;
    return true;
  }

  // --------------------------------------------------------- closed shape
  function intersect(a, b, c, d) {                     // :859
    var rx = b.x - a.x, ry = b.y - a.y;
    var sx = d.x - c.x, sy = d.y - c.y;
    var den = rx * sy - ry * sx;
    if (Math.abs(den) < 1e-9) return null;
    var qx = c.x - a.x, qy = c.y - a.y;
    var t = (qx * sy - qy * sx) / den;
    var u = (qx * ry - qy * rx) / den;
    if (t < 0 || t > 1 || u < 0 || u > 1) return null;
    return P(a.x + rx * t, a.y + ry * t);
  }

  function closeStroke(points) {                       // :816
    var length = pathLength(points);
    var head = [], tail = [];
    var travelled = 0.0;
    var i, j, k;
    for (i = 0; i < points.length; i++) {
      if (i > 0) travelled += dist(points[i - 1], points[i]);
      if (travelled <= length * 0.30) head.push(i);    // :823
      if (travelled >= length * 0.70) tail.push(i);    // :824
    }
    for (k = 0; k < tail.length; k++) {
      j = tail[k];
      if (j === 0 || j >= points.length) continue;
      for (var h = 0; h < head.length; h++) {
        i = head[h];
        if (i + 1 >= points.length || i + 1 >= j) continue;
        var crossing = intersect(points[i], points[i + 1], points[j - 1], points[j]);
        if (crossing) {                                // :836-838
          return { path: [crossing].concat(points.slice(i + 1, j), [crossing]), closed: true };
        }
      }
    }
    var closest = -1;
    var closestDistance = Math.max(4.0, length * 0.03); // :846
    for (k = 0; k < tail.length; k++) {
      j = tail[k];
      var d = dist(points[j], points[0]);
      if (d < closestDistance) { closestDistance = d; closest = j; }
    }
    if (closest >= 0) return { path: points.slice(0, closest + 1), closed: true }; // :854
    var gap = dist(points[0], points[points.length - 1]);
    return { path: points, closed: gap <= Math.max(CLOSURE_FLOOR, length * CLOSURE_FRACTION) }; // :856
  }

  function turning(res) {                              // :873
    var sum = 0.0, n = res.length, k = 3;
    for (var i = 0; i < n; i++) {
      var p0 = res[i], p1 = res[(i + k) % n], p2 = res[(i + 2 * k) % n];
      var a1 = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      var a2 = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      sum += wrapPi(a2 - a1);
    }
    return sum / k;
  }

  function fitEllipse(res) {                           // :902
    var n = res.length, cx = 0.0, cy = 0.0, i, p;
    for (i = 0; i < n; i++) { cx += res[i].x; cy += res[i].y; }
    cx /= n; cy /= n;
    var sxx = 0.0, syy = 0.0, sxy = 0.0;
    for (i = 0; i < n; i++) {
      var dx = res[i].x - cx, dy = res[i].y - cy;
      sxx += dx * dx; syy += dy * dy; sxy += dx * dy;
    }
    sxx /= n; syy /= n; sxy /= n;
    var trace = sxx + syy;
    var determinant = sxx * syy - sxy * sxy;
    var disc = Math.sqrt(Math.max(0, trace * trace / 4 - determinant));
    var l1 = trace / 2 + disc;
    var l2 = Math.max(1e-9, trace / 2 - disc);
    var theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
    var ux = Math.cos(theta), uy = Math.sin(theta);
    var a = Math.sqrt(2 * l1), b = Math.sqrt(2 * l2);  // :930
    function radialError(ea, eb) {                     // :931
      var squares = 0.0;
      for (var q = 0; q < n; q++) {
        var ddx = res[q].x - cx, ddy = res[q].y - cy;
        var u = ddx * ux + ddy * uy, v = -ddx * uy + ddy * ux;
        var rho = Math.sqrt((u / ea) * (u / ea) + (v / eb) * (v / eb));
        squares += (rho - 1) * (rho - 1);
      }
      return squares;
    }
    var best = radialError(a, b);
    var step = 0.08;                                   // :946
    var moves = [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1]]; // :949-956
    for (var iteration = 0; iteration < 40 && step > 0.004; iteration++) { // :947
      var improved = false;
      for (var m = 0; m < moves.length; m++) {
        var ea = a * (1 + moves[m][0] * step), eb = b * (1 + moves[m][1] * step);
        var error = radialError(ea, eb);
        if (error < best) { best = error; a = ea; b = eb; improved = true; }
      }
      if (!improved) step /= 2;
    }
    var squares = 0.0, maximum = 0.0;
    for (i = 0; i < n; i++) {
      var ex = res[i].x - cx, ey = res[i].y - cy;
      var uu = ex * ux + ey * uy, vv = -ex * uy + ey * ux;
      var rho2 = Math.sqrt((uu / a) * (uu / a) + (vv / b) * (vv / b));
      var e = Math.abs(rho2 - 1);                      // radialError per point
      squares += e * e;
      maximum = Math.max(maximum, e);
    }
    return { cx: cx, cy: cy, ux: ux, uy: uy, a: a, b: b,
             rms: Math.sqrt(squares / n), max: maximum };
  }

  function fitRect(res) {                              // :1005
    var best = Infinity, bestAngle = 0.0, i, p;
    var minU, maxU, minV, maxV, c, s, t;
    for (var degrees = 0; degrees < 90; degrees++) {
      t = degrees * Math.PI / 180;
      c = Math.cos(t); s = Math.sin(t);
      minU = Infinity; maxU = -Infinity; minV = Infinity; maxV = -Infinity;
      for (i = 0; i < res.length; i++) {
        p = res[i];
        var u0 = p.x * c + p.y * s, v0 = -p.x * s + p.y * c;
        minU = Math.min(minU, u0); maxU = Math.max(maxU, u0);
        minV = Math.min(minV, v0); maxV = Math.max(maxV, v0);
      }
      var area = (maxU - minU) * (maxV - minV);
      if (area < best) { best = area; bestAngle = t; }
    }
    c = Math.cos(bestAngle); s = Math.sin(bestAngle);
    minU = Infinity; maxU = -Infinity; minV = Infinity; maxV = -Infinity;
    for (i = 0; i < res.length; i++) {
      p = res[i];
      var u1 = p.x * c + p.y * s, v1 = -p.x * s + p.y * c;
      minU = Math.min(minU, u1); maxU = Math.max(maxU, u1);
      minV = Math.min(minV, v1); maxV = Math.max(maxV, v1);
    }
    var cu = (minU + maxU) / 2, cv = (minV + maxV) / 2;
    var hu = (maxU - minU) / 2, hv = (maxV - minV) / 2;
    var short = 2 * Math.min(hu, hv);
    var squares = 0.0, maximum = 0.0;
    var share = [0.0, 0.0, 0.0, 0.0];
    for (i = 0; i < res.length; i++) {
      p = res[i];
      var u = p.x * c + p.y * s - cu, v = -p.x * s + p.y * c - cv;
      var dx = Math.abs(u) - hu, dy = Math.abs(v) - hv;
      var d;
      if (dx > 0 || dy > 0) {
        d = Math.sqrt(Math.pow(Math.max(dx, 0), 2) + Math.pow(Math.max(dy, 0), 2));
      } else {
        d = Math.min(-dx, -dy);
      }
      var du = hu - Math.abs(u), dv = hv - Math.abs(v);
      var side;
      if (du < dv) side = u > 0 ? 1 : 3; else side = v > 0 ? 2 : 0;
      share[side] += 1;
      var e = d / short;
      squares += e * e;
      maximum = Math.max(maximum, e);
    }
    for (i = 0; i < 4; i++) share[i] = share[i] / res.length;
    return { hu: hu, hv: hv, rms: Math.sqrt(squares / res.length), max: maximum, sideShare: share };
  }

  function closedRdp(res, epsilon) {                   // :1078
    var cx = 0.0, cy = 0.0, i;
    for (i = 0; i < res.length; i++) { cx += res[i].x; cy += res[i].y; }
    cx /= res.length; cy /= res.length;
    var start = 0, far = -1.0;
    for (i = 0; i < res.length; i++) {
      var d = Math.pow(res[i].x - cx, 2) + Math.pow(res[i].y - cy, 2);
      if (d > far) { far = d; start = i; }
    }
    var rotated = res.slice(start).concat(res.slice(0, start), [res[start]]);
    var middle = 1, maxDistance = -1.0;
    for (i = 1; i < rotated.length - 1; i++) {
      var dd = dist(rotated[i], rotated[0]);
      if (dd > maxDistance) { maxDistance = dd; middle = i; }
    }
    var a = rdp(rotated.slice(0, middle + 1), epsilon);
    var b = rdp(rotated.slice(middle), epsilon);
    return a.slice(0, a.length - 1).concat(b.slice(0, b.length - 1));
  }

  function distanceToSegment(p, a, b) {                // :1110
    var dx = b.x - a.x, dy = b.y - a.y;
    var l2 = dx * dx + dy * dy;
    if (l2 < 1e-12) return dist(p, a);
    var t = clamp(((p.x - a.x) * dx + (p.y - a.y) * dy) / l2, 0.0, 1.0);
    return dist(p, P(a.x + dx * t, a.y + dy * t));
  }

  function polyResidual(vertices, res) {               // :1119
    var squares = 0.0, maximum = 0.0;
    for (var k = 0; k < res.length; k++) {
      var best = Infinity;
      for (var i = 0; i < vertices.length; i++) {
        best = Math.min(best, distanceToSegment(res[k], vertices[i], vertices[(i + 1) % vertices.length]));
      }
      squares += best * best;
      maximum = Math.max(maximum, best);
    }
    return [Math.sqrt(squares / res.length), maximum];
  }

  function refinePolygon(vertices, res, diagonal) {    // :1139
    var n = vertices.length;
    var reach = Math.max(4.0, 0.06 * diagonal);
    var lines = [], i, k;
    for (i = 0; i < n; i++) {
      var a = vertices[i], b = vertices[(i + 1) % n];
      var dx = b.x - a.x, dy = b.y - a.y;
      var l2 = dx * dx + dy * dy;
      var mine = [];
      for (k = 0; k < res.length; k++) {
        var p = res[k];
        var t = ((p.x - a.x) * dx + (p.y - a.y) * dy) / l2;
        if (t < 0.12 || t > 0.88) continue;
        if (distanceToSegment(p, a, b) > reach) continue;
        mine.push(p);
      }
      var length = Math.sqrt(l2);
      if (mine.length < 3) { lines.push([a, P(dx / length, dy / length)]); continue; }
      var mx = 0.0, my = 0.0;
      for (k = 0; k < mine.length; k++) { mx += mine[k].x; my += mine[k].y; }
      mx /= mine.length; my /= mine.length;
      var sxx = 0.0, syy = 0.0, sxy = 0.0;
      for (k = 0; k < mine.length; k++) {
        var ex = mine[k].x - mx, ey = mine[k].y - my;
        sxx += ex * ex; syy += ey * ey; sxy += ex * ey;
      }
      var theta = 0.5 * Math.atan2(2 * sxy, sxx - syy);
      var direction = P(Math.cos(theta), Math.sin(theta));
      if (direction.x * dx + direction.y * dy < 0) direction = P(-direction.x, -direction.y);
      lines.push([P(mx, my), direction]);
    }
    var out = [];
    for (i = 0; i < n; i++) {
      var previous = lines[(i - 1 + n) % n], current = lines[i];
      var den = previous[1].x * current[1].y - previous[1].y * current[1].x;
      if (Math.abs(den) < 0.25) { out.push(vertices[i]); continue; }
      var qx = current[0].x - previous[0].x, qy = current[0].y - previous[0].y;
      var tt = (qx * current[1].y - qy * current[1].x) / den;
      var q = P(previous[0].x + previous[1].x * tt, previous[0].y + previous[1].y * tt);
      out.push(dist(q, vertices[i]) < reach ? q : vertices[i]);
    }
    return out;
  }

  function angleAt(previous, v, next) {                // :1205
    var a1 = Math.atan2(previous.y - v.y, previous.x - v.x);
    var a2 = Math.atan2(next.y - v.y, next.x - v.x);
    var d = Math.abs(a2 - a1);
    if (d > Math.PI) d = 2 * Math.PI - d;
    return d;
  }

  function concentration(res, corners) {               // :1217 (window = 3)
    var n = res.length, windowSize = 3, k = 3, i;
    var turns = [];
    for (i = 0; i < n; i++) {
      var p0 = res[(i - k + n) % n], p1 = res[i], p2 = res[(i + k) % n];
      var a1 = Math.atan2(p1.y - p0.y, p1.x - p0.x);
      var a2 = Math.atan2(p2.y - p1.y, p2.x - p1.x);
      turns.push(Math.abs(wrapPi(a2 - a1)));
    }
    var total = 0;
    for (i = 0; i < n; i++) total += turns[i];
    if (total <= 0) return 0;
    var seen = {}, order = [];
    for (var c = 0; c < corners.length; c++) {
      var best = 0, bestDistance = Infinity;
      for (i = 0; i < n; i++) {
        var d = dist(res[i], corners[c]);
        if (d < bestDistance) { bestDistance = d; best = i; }
      }
      for (var o = -windowSize; o <= windowSize; o++) {
        var idx = (best + o + n) % n;
        if (!seen[idx]) { seen[idx] = true; order.push(idx); }
      }
    }
    var inside = 0.0;
    for (i = 0; i < order.length; i++) inside += turns[order[i]];
    return (inside / total) / (order.length / n);
  }

  function dropShort(vertices, minimumEdge) {          // :1255
    var out = vertices.slice();
    var changed = true;
    while (changed && out.length > 3) {
      changed = false;
      for (var i = 0; i < out.length; i++) {
        var a = out[i], b = out[(i + 1) % out.length];
        if (dist(a, b) < minimumEdge) {
          out[i] = P((a.x + b.x) / 2, (a.y + b.y) / 2);
          out.splice((i + 1) % out.length, 1);
          changed = true;
          break;
        }
      }
    }
    return out;
  }

  function dropStraight(vertices) {                    // :1277
    var minimumTurn = 22 * Math.PI / 180;
    var out = vertices.slice();
    while (out.length > 3) {
      var gentlest = -1, gentlestTurn = minimumTurn;
      for (var i = 0; i < out.length; i++) {
        var previous = out[(i - 1 + out.length) % out.length];
        var next = out[(i + 1) % out.length];
        var turn = Math.PI - angleAt(previous, out[i], next);
        if (turn < gentlestTurn) { gentlestTurn = turn; gentlest = i; }
      }
      if (gentlest < 0) break;
      out.splice(gentlest, 1);
    }
    return out;
  }

  function edgeSpread(vertices) {                      // :779
    var shortest = Infinity, longest = 0.0;
    for (var i = 0; i < vertices.length; i++) {
      var d = dist(vertices[i], vertices[(i + 1) % vertices.length]);
      shortest = Math.min(shortest, d);
      longest = Math.max(longest, d);
    }
    return shortest <= 1e-9 ? Infinity : longest / shortest;
  }

  function snapAxis(radians) {                         // :806
    var degrees = radians * 180 / Math.PI;
    var m = ((degrees % 90) + 90) % 90;
    var d = Math.min(m, 90 - m);
    if (d <= AXIS_SNAP) return roundAway(degrees / 90) * 90 * Math.PI / 180; // :810
    return radians;
  }

  // Returns an ellipse shape, or null when the Dart would return null or any
  // other shape (triangle, polygon, rectangle, square).
  function recognizeClosed(points, length) {           // :607
    var cs = closeStroke(points);
    if (!cs.closed) return null;                       // :609
    var closedPath = cs.path;
    if (pathLength(closedPath) < 0.80 * length) return null; // :613
    var diagonal = bounds(closedPath).diagonal;
    if (diagonal < MIN_CLOSED_DIAG) return null;       // :615
    var open = closedPath.slice(0, closedPath.length - 1);
    if (open.length < 6) return null;                  // :617
    var res = resampleClosed(open, 96);                // :618
    var turn = Math.abs(turning(res));
    if (turn < TURNING_MIN || turn > TURNING_MAX) return null; // :620

    var ellipse = fitEllipse(res);
    var rect = fitRect(res);
    var shortSide = Math.min(2 * Math.min(rect.hu, rect.hv), 2 * ellipse.b);
    if (shortSide < MIN_CLOSED_SHORT) return null;     // :625

    var res128 = resampleClosed(open, 128);            // :628
    var start = points[0];

    // 1. polygon model (:631-683)
    var polygon = null;                                // vertex count only matters
    var fractions = [0.045, 0.07, 0.10];               // :635
    for (var f = 0; f < fractions.length; f++) {
      var v = closedRdp(res128, Math.max(3.0, diagonal * fractions[f]));
      v = dropShort(v, diagonal * 0.10);
      v = dropStraight(v);
      if (v.length < 3 || v.length > 8) continue;      // :639
      var refined = refinePolygon(v, res128, diagonal);
      var rr = polyResidual(refined, res128);
      var rms = rr[0] / diagonal;
      var mx = rr[1] / diagonal;
      var raw = polyResidual(v, res128);
      if (raw[0] / diagonal <= rms) {
        refined = v; rms = raw[0] / diagonal; mx = raw[1] / diagonal;
      }
      if (rms > POLY_RMS || mx > POLY_MAX) continue;   // :650
      var minAngle = Math.PI;
      for (var i = 0; i < refined.length; i++) {
        minAngle = Math.min(minAngle, angleAt(
          refined[(i - 1 + refined.length) % refined.length],
          refined[i],
          refined[(i + 1) % refined.length]));
      }
      if (minAngle < 18 * Math.PI / 180) continue;     // :662
      var conc = concentration(res128, refined);
      if (refined.length >= 5 && conc < CORNER_CONC) continue; // :664
      if (refined.length === 4 && conc < QUAD_CONC) continue;  // :665
      if (refined.length >= 5 && edgeSpread(refined) > POLY_EDGE_SPREAD) continue; // :669
      polygon = { count: refined.length };             // _levelPolygon only moves vertices (:674)
      break;
    }
    if (polygon && polygon.count === 3) return null;   // :684 triangle

    // 2. rectangle / square (:689-703)
    var sidesCovered = true;
    for (var s = 0; s < 4; s++) if (!(rect.sideShare[s] >= 0.12)) sidesCovered = false;
    if (rect.rms <= RECT_RMS && rect.max <= RECT_MAX && sidesCovered) return null;

    // 3. other polygons (:709-713)
    var cleanEllipse = ellipse.rms <= CLEAN_ELLIPSE_RMS && ellipse.max <= ELLIPSE_MAX;
    if (polygon && !(cleanEllipse && polygon.count >= 5)) return null;

    // 4. ellipse / circle (:716-733)
    if (ellipse.rms <= ELLIPSE_RMS && ellipse.max <= ELLIPSE_MAX) {
      var aspect = ellipse.a / ellipse.b;
      var circle = aspect <= SQUARE_ASPECT;            // :718
      var radius = (ellipse.a + ellipse.b) / 2;
      var a = circle ? radius : ellipse.a, b = circle ? radius : ellipse.b;
      var angle = circle ? 0.0 : snapAxis(Math.atan2(ellipse.uy, ellipse.ux)); // :723
      var dx = start.x - ellipse.cx, dy = start.y - ellipse.cy;
      var u = dx * Math.cos(angle) + dy * Math.sin(angle);
      var vv = -dx * Math.sin(angle) + dy * Math.cos(angle);
      var out = { kind: "ellipse", cx: ellipse.cx, cy: ellipse.cy, rx: a, ry: b,
                  rot: angle, seam: Math.atan2(vv / b, u / a) }; // :732
      if (circle) out.circle = true;
      return out;
    }
    return null;                                       // :735
  }

  // ------------------------------------------------------------ recognize
  // Mirrors recognizeHeldShape (:398) for mode = shapes, dwell satisfied.
  function recognize(live, viewScale) {
    if (!live || live.length < 2) return null;
    if (!(viewScale > 0)) viewScale = 1;
    var raw = [], i;
    for (i = 0; i < live.length; i++) raw.push(P(live[i].x, live[i].y));
    var points = dedupe(raw, 0.4);                     // :412
    if (points.length < 2) return null;                // :415
    var length = pathLength(points);
    if (length < MIN_PATH) return null;                // :417
    if (length > MAX_PATH) return null;                // :422
    if (points.length > MAX_POINTS) {                  // :423
      points = thin(points, length / MAX_POINTS);
      length = pathLength(points);
    }
    // Line: canvas passes holdLineMinimumLengthFor(zoom) for pens (:75, :429)
    if (isLine(points, lineMinimumLengthFor(viewScale))) {
      return snapLine(points[0], points[points.length - 1], raw[raw.length - 1]);
    }
    if (isArrow(points, length)) return null;          // :435 the Dart returns an arrow
    if (points.length < 8) return null;                // :440
    return recognizeClosed(points, length);
  }

  // ----------------------------------------------------------------- grid
  var GRID_SNAP_RADIUS = 7.0;                          // :52 holdGridSnapRadius

  // HoldGrid (:257). crossingNear (:277-286): nearest crossing, or null.
  function squareGrid() {                              // :289-296 _squareGrid
    // 'engineering-grid' -> _squareGrid (:308); page 900 x 1200 draws up to these.
    return { originX: 52, stepX: 28, originY: 52, stepY: 28, limitX: 848, limitY: 1148 };
  }
  function crossingNear(grid, point) {
    if (!grid) return null;                            // :1612 grid?.
    var x = grid.originX + roundAway((point.x - grid.originX) / grid.stepX) * grid.stepX; // :281
    var y = grid.originY + roundAway((point.y - grid.originY) / grid.stepY) * grid.stepY; // :282
    if (x < grid.originX || y < grid.originY || x >= grid.limitX || y >= grid.limitY) return null; // :283
    var crossing = P(x, y);
    return dist(crossing, point) <= GRID_SNAP_RADIUS ? crossing : null; // :285
  }
  function gridOr(grid, point) { return crossingNear(grid, point) || point; }

  // _aimLine (:1651) with no previous lock (the aim is built, then aimed once).
  function aimLine(grid, fixed, target) {
    var crossing = crossingNear(grid, target);         // :1652
    if (crossing && !(crossing.x === fixed.x && crossing.y === fixed.y)) return crossing; // :1653-1656
    var dx = target.x - fixed.x, dy = target.y - fixed.y;
    var length = Math.sqrt(dx * dx + dy * dy);
    if (length < 1e-6) return target;                  // :1659
    var degrees = Math.atan2(dy, dx) * 180 / Math.PI;
    var nearest = roundAway(degrees / 45) * 45;        // :1667
    if (angleDifference(degrees, nearest) <= LINE_ANGLE_SNAP) { // :1668
      var rad = nearest * Math.PI / 180;               // :1674
      return P(fixed.x + Math.cos(rad) * length, fixed.y + Math.sin(rad) * length);
    }
    return target;                                     // :1673
  }

  function boxCorners(c, angle, hu, hv) {              // :238
    var cs = Math.cos(angle), sn = Math.sin(angle);
    function corner(su, sv) {
      return P(c.x + cs * hu * su - sn * hv * sv, c.y + sn * hu * su + cs * hv * sv);
    }
    return [corner(-1, -1), corner(1, -1), corner(1, 1), corner(-1, 1)];
  }

  // HeldShapeAim(shape, pen, grid): _begin (:1553) then aim(pen) (:1615) with
  // the pen where it rests, so target == handle at the snap (:1616-1619).
  function settle(shape, pen, grid) {
    if (!shape || !pen) return shape;
    var penAtSnap = P(pen.x, pen.y);
    var target, fixed, handleAtSnap;
    if (shape.kind === "line") {
      var a = shape.raw ? shape.raw[0] : P(shape.ax, shape.ay);
      var b = shape.raw ? shape.raw[1] : P(shape.bx, shape.by);
      var reversed = dist(penAtSnap, a) < dist(penAtSnap, b);        // :1561
      fixed = gridOr(grid, reversed ? b : a);                         // :1563
      handleAtSnap = reversed ? a : b;                                // :1564
      target = P(handleAtSnap.x + pen.x - penAtSnap.x, handleAtSnap.y + pen.y - penAtSnap.y); // :1616
      var end = aimLine(grid, fixed, target);                         // :1622
      var line = { kind: "line", ax: fixed.x, ay: fixed.y, bx: end.x, by: end.y };
      Object.defineProperty(line, "raw", { value: shape.raw || [a, b] });
      return line;
    }
    if (shape.kind === "ellipse") {
      var verts = boxCorners(P(shape.cx, shape.cy), shape.rot, shape.rx, shape.ry); // :724
      var equalLock = !!shape.circle;                                 // :1569
      var handle = 0, bestD = Infinity;                               // _nearest :1594
      for (var i = 0; i < 4; i++) {
        var d = dist(penAtSnap, verts[i]);
        if (d < bestD) { bestD = d; handle = i; }
      }
      var opposite = verts[(handle + 2) % 4];                         // :1573
      var quarter = shape.rot / (Math.PI / 2);                        // :1608
      var aligned = Math.abs(quarter - roundAway(quarter)) < 1e-6;    // :1609
      fixed = aligned ? gridOr(grid, opposite) : opposite;            // :1574-1576
      handleAtSnap = verts[handle];                                   // :1577
      var raw = P(handleAtSnap.x + pen.x - penAtSnap.x, handleAtSnap.y + pen.y - penAtSnap.y);
      // _aimBox (:1684)
      target = aligned ? gridOr(grid, raw) : raw;                     // :1686
      var ex = P(Math.cos(shape.rot), Math.sin(shape.rot));           // :1688
      var ey = P(-Math.sin(shape.rot), Math.cos(shape.rot));          // :1689
      var dx = target.x - fixed.x, dy = target.y - fixed.y;
      var u = dx * ex.x + dy * ex.y, v = dx * ey.x + dy * ey.y;       // :1691-1692
      var minimum = 12.0;                                             // :1693
      if (Math.abs(u) < minimum) u = u < 0 ? -minimum : minimum;
      if (Math.abs(v) < minimum) v = v < 0 ? -minimum : minimum;
      var longer = Math.max(Math.abs(u), Math.abs(v));
      var shorter = Math.min(Math.abs(u), Math.abs(v));
      var equal = longer / shorter <= (equalLock ? 1.16 : SQUARE_ASPECT); // :1698-1700, :49
      if (equal) {                                                    // :1702
        var side = (Math.abs(u) + Math.abs(v)) / 2;
        u = u < 0 ? -side : side;
        v = v < 0 ? -side : side;
      }
      // box spans fixed .. fixed + ex*u + ey*v (:1711-1722); centre is its middle
      var out = { kind: "ellipse",
                  cx: fixed.x + (ex.x * u + ey.x * v) / 2,
                  cy: fixed.y + (ex.y * u + ey.y * v) / 2,
                  rx: Math.abs(u) / 2, ry: Math.abs(v) / 2,
                  rot: shape.rot, seam: shape.seam };                 // :1732-1733
      if (equal) out.circle = true;                                   // :1726
      return out;
    }
    return shape;
  }

  // ------------------------------------------------------------- resample
  // sampleHeldShape (:1319) defaults: spacing 5, cornerInset 1, seamTrim 0,
  // maxEllipsePoints 160, maxPoints 480.
  function polylineLine(a, b) {                        // :1422 with corners=false
    var spacing = 5.0, maxPoints = 480;
    var total = dist(a, b);
    var step = Math.max(spacing, total / Math.max(1, maxPoints - 2 * 3)); // :1433
    var out = [a];
    var length = total;
    if (length <= 1e-9) return out;
    var dx = (b.x - a.x) / length, dy = (b.y - a.y) / length;
    var pieces = Math.max(1, Math.ceil(length / step));
    for (var piece = 1; piece < pieces; piece++) {
      var d = length * piece / pieces;
      out.push(P(a.x + dx * d, a.y + dy * d));
    }
    out.push(b);
    return out;
  }

  function ellipsePath(shape) {                        // :1466 (trim 0)
    var a = shape.rx, b = shape.ry;
    if (shape.circle) { a = b = (a + b) / 2; }         // :1478
    var cosA = Math.cos(shape.rot), sinA = Math.sin(shape.rot);
    var h = (a - b) * (a - b) / ((a + b) * (a + b));
    var perimeter = Math.PI * (a + b) * (1 + 3 * h / (10 + Math.sqrt(4 - 3 * h))); // :1483
    var count = clamp(Math.ceil(perimeter / 6), 24, 160); // :1484
    var sweep = 2 * Math.PI;                           // :1485 with trim 0
    var seam = shape.seam || 0;
    var out = [];
    for (var i = 0; i <= count; i++) {
      var t = seam + sweep * i / count;
      var u = a * Math.cos(t), v = b * Math.sin(t);
      out.push(P(shape.cx + cosA * u - sinA * v, shape.cy + sinA * u + cosA * v));
    }
    return out;
  }

  function resample(shape) {
    if (!shape) return [];
    if (shape.kind === "line") return polylineLine(P(shape.ax, shape.ay), P(shape.bx, shape.by));
    if (shape.kind === "ellipse") return ellipsePath(shape);
    return [];
  }

  var root = (typeof window !== "undefined" ? window : globalThis);
  root.RNShape = {
    recognize: recognize,
    resample: resample,
    squareGrid: squareGrid,
    settle: settle,
    HOLD_MS: HOLD_MS,
    stillSlop: stillSlop
  };
})();
