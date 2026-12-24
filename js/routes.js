"use strict";
/* Routes tab. Reading, checking and writing files is all RouteCore (route-core.js, unchanged). This file only draws it.
   Files are read in the browser and never sent anywhere. */
var renderRoutes;
(function () {
  var C = RouteCore, FT = C.M_TO_FT;
  var MODE = { takeoff: 'above takeoff point', msl: 'above sea level (EGM96)', agl: 'above ground (AGL)', ellipsoid: 'WGS84 ellipsoid' };
  var items = [];      /* one per route: { source, out, route, built, verify, problems, ok } */
  var cur = -1, scene = null, pick = -1, picking = false, detail = null, RADG = Math.PI / 180;
  var touch = matchMedia('(pointer: coarse)').matches;
  if (touch) $('file').removeAttribute('accept');   /* phones grey out .kmz when a filter is set; the engine checks every file anyway */

  function palette() {
    var L = css('--route'), G = css('--grid'), a = function (c) { return function (o) { return 'rgba(' + c + ',' + o + ')'; }; };
    return { l: a(L), s: a(G), g: a(G), line: 'rgb(' + L + ')', line2: css('--route2'), start: css('--start'), end: css('--end'), node: css('--node'), mute: css('--mute'), ink: css('--ink'), chip: css('--glass'), shade: theme() === 'dark' ? 'rgba(0,0,0,.3)' : 'rgba(30,60,90,.12)' };
  }

  /* File-derived text only ever enters the page through textContent. */
  function el(tag, attrs) {
    var svg = tag === 'svg' || tag === 'polyline' || tag === 'circle' || tag === 'path' || tag === 'text' || tag === 'g' || tag === 'line' || tag === 'defs' || tag === 'linearGradient' || tag === 'stop';
    var n = svg ? document.createElementNS('http://www.w3.org/2000/svg', tag) : document.createElement(tag);
    for (var k in (attrs || {})) { if (attrs[k] == null) continue; if (k === 'text') n.textContent = attrs[k]; else n.setAttribute(k, attrs[k]); }
    for (var i = 2; i < arguments.length; i++) { var c = arguments[i]; if (c) n.appendChild(typeof c === 'string' ? document.createTextNode(c) : c); }
    return n;
  }
  function baseName(n) {
    n = String(n || '').replace(/[\\/:*?"<>|\u0000-\u001F]+/g, ' ');
    while (/\.(kmz|kml|wpml|zip)\s*$/i.test(n)) n = n.replace(/\.(kmz|kml|wpml|zip)\s*$/i, '');
    n = n.replace(/\s+/g, ' ').replace(/^[. ]+|[. ]+$/g, '').slice(0, 120).replace(/[. ]+$/, '');
    if (!n || /^(con|prn|aux|nul|com\d|lpt\d)(\..*)?$/i.test(n)) n = ('Route ' + n).trim();
    return n;
  }
  function ftS(m) { return Math.round(m * FT).toLocaleString('en-US'); }

  /* Convert one dropped file into one or more items. Never throws. */
  function convert(name, bytes) {
    var out = [];
    try {
      var a = C.load(bytes);
      a.routes.forEach(function (r, i) {
        var it = { source: name, route: r, problems: r.checks.filter(function (c) { return c.level !== 'pass'; }), ok: false,
          label: a.routes.length > 1 ? baseName(name) + ' - route ' + (i + 1) : baseName(name) };
        if (!r.blocked) {
          it.built = C.buildKml(r, { name: it.label, source: name });
          it.verify = C.verifyKml(it.built.kml, it.built);
          if (it.verify.ok) it.ok = true;
          else it.problems = [{ level: 'block', title: 'Self-check failed, so no KML was made', detail: 'The finished KML was read back and did not match the source route. ' + it.verify.problems.slice(0, 2).join(' ') }];
        }
        out.push(it);
      });
    } catch (e) {
      out.push({ source: name, label: baseName(name), route: null, ok: false, problems: [(e && e.isRouteError) ? { level: 'block', title: e.title, detail: e.detail }
        : { level: 'block', title: 'This file could not be read', detail: 'Something unexpected went wrong while reading it, so nothing was converted. Export the route from the controller again.' }] });
    }
    return out;
  }

  function nameOutputs() {
    var used = {};
    items.forEach(function (it) {
      if (!it.ok) return;
      var b = it.label, n = b, k = 2;
      while (used[n.toLowerCase()]) n = b + ' (' + (k++) + ')';
      used[n.toLowerCase()] = 1; it.out = n + '.kml';
    });
  }
  function mph(ms) { return (Math.round(ms * 2.2369362921 * 10) / 10).toString(); }
  /* How many different heights a route uses, judged in whole feet as shown on screen. */
  function levels(p) { var seen = {}, n = 0; p.forEach(function (q) { var k = Math.round(q.h * FT); if (!seen[k]) { seen[k] = 1; n++; } }); return n; }
  function lenS(m) { var f = m * FT; return f < 5280 ? Math.round(f).toLocaleString('en-US') + ' ft' : (f / 5280).toFixed(2) + ' mi'; }
  function timeS(s) { s = Math.round(s); var m = Math.floor(s / 60); return m ? m + ' min ' + (s % 60) + ' s' : s + ' s'; }

  /* Live 3D view of one route: drag to rotate, a drone flies the route on a loop. Drawing only; no route data is changed here. */
  function Scene3D(stage, canvas, it, onFly, onHover, onPick) {
    var K = palette();
    var pts = it.built.points, n = pts.length, rel = it.route.heightRef === 'takeoff' || it.route.heightRef === 'agl';
    var la0 = 0; pts.forEach(function (q) { la0 += q.lat; }); la0 /= n;
    var kx = RADG * 6371008.8 * Math.cos(la0 * RADG), ky = RADG * 6371008.8;
    var P = pts.map(function (q) { var d = q.lon - pts[0].lon; if (d > 180) d -= 360; if (d < -180) d += 360; return { x: d * kx, y: (q.lat - la0) * ky, h: q.h }; });
    var minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity, lo = Infinity, hi = -Infinity;
    P.forEach(function (p) { minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x); minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y); lo = Math.min(lo, p.h); hi = Math.max(hi, p.h); });
    var cx = (minX + maxX) / 2, cyy = (minY + maxY) / 2, R = 4;
    P.forEach(function (p) { p.x -= cx; p.y -= cyy; R = Math.max(R, Math.hypot(p.x, p.y)); });
    var base = rel ? Math.min(0, lo) : lo - Math.max(5, (hi - lo) * 0.25), span = Math.max(hi - base, 0.001), ve = 1;
    [2, 3, 5].forEach(function (k) { if (span * k < R * 0.5) ve = k; });
    P.forEach(function (p) { p.z = (p.h - base) * ve; });
    var zTop = (hi - base) * ve; R *= 1.14;
    var cum = [0], gcum = [0], i;
    for (i = 1; i < n; i++) { cum.push(cum[i - 1] + Math.hypot(P[i].x - P[i - 1].x, P[i].y - P[i - 1].y, P[i].z - P[i - 1].z)); gcum.push(gcum[i - 1] + it.route.stats.legs[i - 1]); }
    var total = cum[n - 1] || 1, gridM = 1, steps = [10, 25, 50, 100, 250, 500, 1000, 2500, 5280, 10560, 26400, 52800];
    for (i = 0; i < steps.length; i++) { gridM = steps[i] / FT; if (gridM >= R / 3.4) break; }
    var V = { yaw: -0.6, tilt: 60 * RADG }, auto = !reduced.matches, idleAt = 0, hot = -1, drag = null, raf = 0, alive = true, t0 = performance.now(), last = t0, flight = 0, screen = [];
    var period = Math.min(22, 6 + n * 0.45) * 1000, hold = 900, every = n <= 26 ? 1 : Math.ceil(n / 16);

    function frame(now) {
      if (!alive) return;
      var dt = Math.min(64, now - last); last = now;
      if (auto && !drag && now > idleAt) V.yaw += dt * 0.00016;
      if (!reduced.matches && hot < 0) flight = (flight + dt) % (period + hold);
      if (canvas.getClientRects().length && !document.hidden) draw(now);   /* idle while another tab is showing */
      raf = reduced.matches ? 0 : requestAnimationFrame(frame);
    }
    function dronePos() {
      if (hot >= 0) return { i: hot, f: 0, x: P[hot].x, y: P[hot].y, z: P[hot].z, h: P[hot].h, g: gcum[hot], at: hot };
      var s = Math.min(1, flight / period) * total, k = 1; while (k < n - 1 && cum[k] < s) k++;
      var f = (s - cum[k - 1]) / ((cum[k] - cum[k - 1]) || 1); f = Math.max(0, Math.min(1, f));
      var a = P[k - 1], b = P[k];
      return { i: k - 1, f: f, x: a.x + (b.x - a.x) * f, y: a.y + (b.y - a.y) * f, z: a.z + (b.z - a.z) * f, h: a.h + (b.h - a.h) * f, g: gcum[k - 1] + (gcum[k] - gcum[k - 1]) * f, at: -1 };
    }
    function draw(now) {
      var r = canvas.getBoundingClientRect(), dpr = Math.min(window.devicePixelRatio || 1, 2), W = Math.max(10, Math.round(r.width)), H = Math.max(10, Math.round(r.height));
      if (canvas.width !== Math.round(W * dpr) || canvas.height !== Math.round(H * dpr)) { canvas.width = Math.round(W * dpr); canvas.height = Math.round(H * dpr); }
      var g = canvas.getContext('2d'); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, W, H);
      var cy = Math.cos(V.yaw), sy = Math.sin(V.yaw), ct = Math.cos(V.tilt), st = Math.sin(V.tilt);
      var padX = 30, padT = 46, padB = 26, k = Math.min((W - 2 * padX) / (2 * R), (H - padT - padB) / (2 * R * ct + zTop * st));
      var ox = W / 2, oy = padT + (H - padT - padB) / 2 + (zTop * st * k) / 2;
      function pr(x, y, z) { var xr = x * cy - y * sy, yr = x * sy + y * cy; return [ox + xr * k, oy - (yr * ct + z * st) * k]; }

      /* floor grid, fading out toward the edge */
      g.save(); g.lineWidth = 1; g.strokeStyle = K.g(.34); g.beginPath();
      var m = Math.ceil(R / gridM), a, b, j;
      for (j = -m; j <= m; j++) { a = pr(j * gridM, -m * gridM, 0); b = pr(j * gridM, m * gridM, 0); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); a = pr(-m * gridM, j * gridM, 0); b = pr(m * gridM, j * gridM, 0); g.moveTo(a[0], a[1]); g.lineTo(b[0], b[1]); }
      g.stroke(); g.globalCompositeOperation = 'destination-in';
      var c0 = pr(0, 0, 0), rg = g.createRadialGradient(c0[0], c0[1], 0, c0[0], c0[1], R * k * 1.2); rg.addColorStop(0, 'rgba(0,0,0,.95)'); rg.addColorStop(0.6, 'rgba(0,0,0,.6)'); rg.addColorStop(1, 'rgba(0,0,0,0)');
      g.translate(c0[0], c0[1]); g.scale(1, Math.max(ct, 0.2)); g.translate(-c0[0], -c0[1]); g.fillStyle = rg; g.fillRect(-W, -H * 6, W * 3, H * 13); g.restore();

      var top = P.map(function (p) { return pr(p.x, p.y, p.z); }), gr = P.map(function (p) { return pr(p.x, p.y, 0); }); screen = top;
      /* shadow of the route and the height stems */
      g.beginPath(); gr.forEach(function (q, j) { j ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.closePath(); g.fillStyle = K.shade; g.fill();
      var sg = g.createLinearGradient(0, 0, 0, H); g.lineWidth = 1; g.beginPath(); top.forEach(function (q, j) { g.moveTo(q[0], q[1]); g.lineTo(gr[j][0], gr[j][1]); }); g.strokeStyle = K.s(.32); g.stroke();

      /* the route: dim full line, bright glowing part behind the drone */
      var d = dronePos(), dq = pr(d.x, d.y, d.z), dg = pr(d.x, d.y, 0);
      g.lineJoin = 'round'; g.lineCap = 'round';
      g.beginPath(); top.forEach(function (q, j) { j ? g.lineTo(q[0], q[1]) : g.moveTo(q[0], q[1]); }); g.strokeStyle = K.l(.34); g.lineWidth = 2; g.stroke();
      g.beginPath(); g.moveTo(top[0][0], top[0][1]);
      for (j = 1; j <= d.i; j++) g.lineTo(top[j][0], top[j][1]); g.lineTo(dq[0], dq[1]);
      g.strokeStyle = K.l(.14); g.lineWidth = 11; g.stroke(); g.strokeStyle = K.l(.22); g.lineWidth = 6.5; g.stroke();
      var lg = g.createLinearGradient(top[0][0], top[0][1], dq[0], dq[1]); lg.addColorStop(0, K.line2); lg.addColorStop(1, K.line); g.strokeStyle = lg; g.lineWidth = 3; g.stroke();

      /* waypoints */
      g.font = '700 13px "Segoe UI", system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'bottom';
      for (j = 0; j < n; j++) {
        var q = top[j], first = j === 0, lastP = j === n - 1, isHot = j === hot, rad = isHot ? 8 : (first || lastP) ? 6.5 : 4.5;
        g.beginPath(); g.arc(q[0], q[1], rad, 0, 7); g.fillStyle = first ? K.start : lastP ? K.end : isHot ? K.line : K.node; g.fill(); g.lineWidth = 1.6; g.strokeStyle = first ? K.start : lastP ? K.end : K.line; g.stroke();
        if (first || lastP || isHot || j % every === 0) { var lab = first ? 'START' : lastP ? 'END' : String(j + 1); g.fillStyle = (first || lastP || isHot) ? K.ink : K.mute; g.fillText(lab, q[0], q[1] - rad - 3); }
      }
      /* the drone: beam to the ground, shadow, pulsing ring, body */
      var pulse = reduced.matches ? 0.5 : (now % 1400) / 1400;
      g.strokeStyle = K.l(.55); g.lineWidth = 1; g.setLineDash([2, 4]); g.beginPath(); g.moveTo(dq[0], dq[1]); g.lineTo(dg[0], dg[1]); g.stroke(); g.setLineDash([]);
      g.save(); g.translate(dg[0], dg[1]); g.scale(1, Math.max(ct, 0.25)); g.beginPath(); g.arc(0, 0, 7, 0, 7); g.fillStyle = K.l(.22); g.fill(); g.restore();
      g.beginPath(); g.arc(dq[0], dq[1], 8 + pulse * 12, 0, 7); g.strokeStyle = K.l((0.6 * (1 - pulse)).toFixed(3)); g.lineWidth = 1.5; g.stroke();
      g.save(); g.beginPath(); g.arc(dq[0], dq[1], 10, 0, 7); g.fillStyle = K.l(.2); g.fill(); g.strokeStyle = K.ink; g.lineWidth = 1.8; g.beginPath(); g.moveTo(dq[0] - 6, dq[1] - 4); g.lineTo(dq[0] + 6, dq[1] + 4); g.moveTo(dq[0] - 6, dq[1] + 4); g.lineTo(dq[0] + 6, dq[1] - 4); g.stroke();
      [[-6, -4], [6, -4], [-6, 4], [6, 4]].forEach(function (o) { g.beginPath(); g.ellipse(dq[0] + o[0], dq[1] + o[1], 3.4, 1.7, 0, 0, 7); g.fillStyle = K.line; g.fill(); }); g.restore();

      /* compass */
      var np = pr(0, 1, 0), o0 = pr(0, 0, 0), vx = np[0] - o0[0], vy = np[1] - o0[1], vl = Math.hypot(vx, vy) || 1, nx = vx / vl, ny = vy / vl, qx = W - 26, qy = 26;
      g.beginPath(); g.arc(qx, qy, 15, 0, 7); g.fillStyle = K.chip; g.fill(); g.strokeStyle = K.g(.35); g.lineWidth = 1; g.stroke();
      g.beginPath(); g.moveTo(qx + nx * 11, qy + ny * 11); g.lineTo(qx - ny * 4 - nx * 3, qy + nx * 4 - ny * 3); g.lineTo(qx + ny * 4 - nx * 3, qy - nx * 4 - ny * 3); g.closePath(); g.fillStyle = K.line; g.fill();
      g.font = '700 9px Consolas, monospace'; g.fillStyle = K.mute; g.textBaseline = 'middle'; g.fillText('N', qx - nx * 8, qy - ny * 8 + 0.5);
      onFly(d);
    }
    function near(x, y) { var best = -1, bd = 24 * 24; screen.forEach(function (q, j) { var dd = (q[0] - x) * (q[0] - x) + (q[1] - y) * (q[1] - y); if (dd < bd) { bd = dd; best = j; } }); return best; }
    function down(e) { drag = { x: e.clientX, y: e.clientY, yaw: V.yaw, tilt: V.tilt }; stage.classList.add('drag'); if (stage.setPointerCapture) try { stage.setPointerCapture(e.pointerId); } catch (x) {} }
    function move(e) {
      var r = stage.getBoundingClientRect();
      if (drag) { V.yaw = drag.yaw + (e.clientX - drag.x) * 0.008; V.tilt = Math.max(0, Math.min(84 * RADG, drag.tilt + (e.clientY - drag.y) * 0.006)); idleAt = performance.now() + 3500; if (reduced.matches) draw(performance.now()); }
      else onHover(near(e.clientX - r.left, e.clientY - r.top));
    }
    function up(e) { if (drag && e.type === 'pointerup' && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 6) { var r = stage.getBoundingClientRect(), hit = near(e.clientX - r.left, e.clientY - r.top); if (hit >= 0) onPick(hit); } drag = null; stage.classList.remove('drag'); }
    function leave() { if (!drag) onHover(-1); }
    stage.addEventListener('pointerdown', down); stage.addEventListener('pointermove', move); stage.addEventListener('pointerup', up); stage.addEventListener('pointercancel', up); stage.addEventListener('pointerleave', leave);
    var ro = window.ResizeObserver ? new ResizeObserver(function () { if (reduced.matches) draw(performance.now()); }) : null; if (ro) ro.observe(stage);
    raf = requestAnimationFrame(frame);
    return { recolor: function () { K = palette(); if (reduced.matches) draw(performance.now()); }, view: V, setHot: function (i) { hot = i; if (reduced.matches) draw(performance.now()); }, stop: function () { alive = false; if (raf) cancelAnimationFrame(raf); if (ro) ro.disconnect(); }, ve: ve, total: gcum[n - 1] || 1 };
  }

  /* ---------- One route: 3D view, height profile and waypoint table share one selection ---------- */
  function openRoute(it) {
    var p = it.built.points, st = it.route.stats, n = p.length, ref = MODE[it.route.heightRef], Ref = ref[0].toUpperCase() + ref.slice(1), lv = levels(p), one = lv === 1;
    var H = function (i) { return Math.round(p[i].h * FT); };
    var main = el('div', { class: 'rt-main' }), side = el('div', { class: 'rt-side' }), rt = el('div', { class: 'rt' }, main, side);

    var canvas = el('canvas', { role: 'img', 'aria-label': '3D view of the route over a plain grid. The same waypoints are in the table.' }), tL = el('b'), tH = el('b'), tD = el('b');
    var stage = el('section', { class: 'stage' }, canvas, el('div', { class: 'glass tele', 'aria-hidden': 'true' }, el('span', { text: 'Waypoint' }), tL, el('span', { text: 'Height' }), tH, el('span', { text: 'Along route' }), tD));
    main.appendChild(stage);

    var prof = el('svg', { class: 'prof', role: 'img', 'aria-label': 'Height at each waypoint, in feet' });
    main.appendChild(el('section', { class: 'card prof-c' }, el('h2', { text: 'Height profile' }), el('p', { class: 'note', text: (one ? ftS(st.maxH) : ftS(st.minH) + ' to ' + ftS(st.maxH)) + ' ft, ' + ref }), prof));

    /* What the operator has to type in */
    var speed = st.speedLo == null ? null : mph(st.speedLo) === mph(st.speedHi) ? mph(st.speedLo) + ' mph' : mph(st.speedLo) + ' to ' + mph(st.speedHi) + ' mph';
    function line(k, big, small) { var dd = el('dd', { text: big }); dd.appendChild(el('small', { text: small })); return el('div', null, el('dt', { text: k }), dd); }
    var h2 = el('h2'); h2.innerHTML = ic('warn'); h2.appendChild(document.createTextNode('Set in FlytBase'));
    var ell = it.route.heightRef === 'ellipsoid';
    side.appendChild(el('section', { class: 'card setin' }, h2, el('dl', null,
      ell ? line('Heights', 'Set every height by hand', 'This file only has ellipsoid heights. Do not type them into FlytBase as sea-level or above-ground heights.')
        : line('Heights', one ? ftS(st.maxH) + ' ft for all ' + n : lv + ' different heights', one ? 'One height, so set it once.' : 'Mixed heights, ' + ftS(st.minH) + ' to ' + ftS(st.maxH) + ' ft. Enter each waypoint from the table.'),
      line('Measured', Ref, 'From the Pilot 2 export. Use the same height reference in FlytBase.'),
      line('Speed', speed || 'Not in file', speed ? 'Pilot 2 speed. FlytBase does not import it.' : 'Set the speed yourself in FlytBase.'))));

    var tb = el('tbody'), rows = [];
    p.forEach(function (q, i) {
      var tr = el('tr', { tabindex: i ? -1 : 0, 'aria-selected': 'false' }, el('td', { text: (i + 1) + (i === 0 ? ' (start)' : i === n - 1 ? ' (end)' : '') }), el('td', null, el('b', { text: H(i).toLocaleString('en-US') })), el('td', { text: i ? ftS(st.legs[i - 1]) : '–' }), el('td', { text: q.latStr }), el('td', { text: q.lonStr }));
      tr.addEventListener('mouseenter', function () { hover(i); }); tr.addEventListener('mouseleave', function () { hover(-1); });
      tr.addEventListener('click', function () { choose(i); });
      tr.addEventListener('keydown', function (e) { var j = { ArrowDown: i + 1, ArrowUp: i - 1, Home: 0, End: n - 1 }[e.key]; if (j >= 0 && j < n) { e.preventDefault(); choose(j, true); } else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choose(i); } });
      rows.push(tr); tb.appendChild(tr);
    });
    var cp = el('button', { class: 'btn2', type: 'button' }); cp.innerHTML = ic('copy') + 'Copy heights';
    cp.addEventListener('click', function () { copyText(['Waypoint\tHeight (ft, ' + ref + ')'].concat(p.map(function (q, i) { return (i + 1) + '\t' + H(i); })).join('\n'), n + ' heights copied'); });
    var box = el('div', { class: 'wps' }, el('table', null, el('thead', null, el('tr', null, el('th', { text: 'Waypoint' }), el('th', { text: 'Height (ft)' }), el('th', { text: 'From last (ft)' }), el('th', { text: 'Latitude' }), el('th', { text: 'Longitude' }))), tb));
    side.appendChild(el('section', { class: 'card tblc files' }, el('div', { class: 'tbl-h' }, el('div', null, el('h2', { text: 'Waypoint heights' }), el('p', { text: Ref })), cp), box));

    var facts = el('div', { class: 'facts' });
    [['Waypoints', String(n)], ['Route length', lenS(st.distM)], ['Pilot 2 flight time', st.durationS ? timeS(st.durationS) : 'Not in file'], ['Built on', it.route.drone || 'Not in file']].forEach(function (t) { facts.appendChild(el('div', { class: 'card' }, el('span', { text: t[0] }), el('b', { text: t[1] }))); });
    main.appendChild(facts);
    main.appendChild(el('p', { class: 'note', text: 'FlytBase imports the waypoint positions but not their heights or speed, so set those in FlytBase from the numbers here (all in feet). Actions, gimbal settings and curves are left out. After importing, compare the waypoint count and every height in FlytBase, then fly it once from the dock with a pilot watching.' }));

    /* Height profile, redrawn when its width changes */
    var cum = [0]; st.legs.forEach(function (d) { cum.push(cum[cum.length - 1] + d); });
    var total = cum[n - 1] || 1, hs = p.map(function (q) { return q.h * FT; }), lo = Math.min.apply(null, hs), hi = Math.max.apply(null, hs), rel = it.route.heightRef === 'takeoff' || it.route.heightRef === 'agl';
    var y0 = rel ? Math.min(0, lo) : lo - Math.max(10, (hi - lo) * 0.3), y1 = hi + Math.max(6, (hi - y0) * 0.12), X, Y, play, pl, dot, mark, ml, mdot, mbox, mtx, W, HH = 150, hot = -1, sc = null;
    function drawProf() {
      W = Math.max(260, prof.clientWidth || 600); var L = 60, R = 14, T = 30, B = 24; prof.setAttribute('viewBox', '0 0 ' + W + ' ' + HH); prof.textContent = '';
      X = function (d) { return L + d / total * (W - L - R); }; Y = function (v) { return T + (1 - (v - y0) / (y1 - y0 || 1)) * (HH - T - B); };
      [y0, (y0 + hi) / 2, hi].forEach(function (v) { prof.appendChild(el('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), style: 'stroke:rgba(var(--grid),.28)' })); prof.appendChild(el('text', { x: L - 8, y: Y(v) + 4.5, 'text-anchor': 'end', text: Math.round(v).toLocaleString('en-US') + ' ft' })); });
      var pts = hs.map(function (v, i) { return X(cum[i]).toFixed(1) + ',' + Y(v).toFixed(1); });
      prof.appendChild(el('path', { d: 'M' + X(0) + ',' + Y(y0) + ' L' + pts.join(' L') + ' L' + X(total) + ',' + Y(y0) + ' Z', style: 'fill:rgba(var(--route),.16)' }));
      prof.appendChild(el('polyline', { points: pts.join(' '), fill: 'none', 'stroke-width': 2.4, 'stroke-linejoin': 'round', style: 'stroke:rgb(var(--route))' }));
      if (n <= 80) hs.forEach(function (v, i) { prof.appendChild(el('circle', { cx: X(cum[i]), cy: Y(v), r: 4, 'stroke-width': 2, style: 'fill:var(--node);stroke:' + (i === 0 ? 'var(--start)' : i === n - 1 ? 'var(--end)' : 'rgb(var(--route))') })); });
      prof.appendChild(el('text', { x: L, y: HH - 5, text: 'Start' })); prof.appendChild(el('text', { x: W - R, y: HH - 5, 'text-anchor': 'end', text: lenS(total) }));
      play = el('g'); pl = el('line', { y1: T - 6, y2: HH - B, style: 'stroke:var(--ink);opacity:.5' }); dot = el('circle', { r: 4.5, style: 'fill:var(--ink)' }); play.appendChild(pl); play.appendChild(dot); prof.appendChild(play);
      mark = el('g', { visibility: 'hidden' }); ml = el('line', { y1: T, y2: HH - B, 'stroke-width': 1.5, style: 'stroke:var(--accent)' }); mdot = el('circle', { r: 6.5, style: 'fill:var(--accent)' }); mbox = el('path', { style: 'fill:var(--accent)' }); mtx = el('text', { class: 'tip', y: 17, 'text-anchor': 'middle' });
      [ml, mdot, mbox, mtx].forEach(function (x) { mark.appendChild(x); }); prof.appendChild(mark);
      var h = hot; hot = -2; show(h);
    }
    function show(i, scroll) {
      if (i === hot) return; if (rows[hot]) rows[hot].classList.remove('hot'); hot = i; if (sc) sc.setHot(i);
      play.setAttribute('visibility', i < 0 && sc ? 'visible' : 'hidden'); mark.setAttribute('visibility', i < 0 ? 'hidden' : 'visible'); if (i < 0) return;
      rows[i].classList.add('hot'); if (scroll) { var t = rows[i].offsetTop - 44; if (t < box.scrollTop || t + 92 > box.scrollTop + box.clientHeight) box.scrollTop = Math.max(0, t - box.clientHeight / 2 + 44); }
      var x = X(cum[i]), s = 'Waypoint ' + (i + 1) + ': ' + H(i).toLocaleString('en-US') + ' ft', w = s.length * 7 + 18, bx = Math.max(2, Math.min(W - w - 2, x - w / 2));
      ml.setAttribute('x1', x); ml.setAttribute('x2', x); mdot.setAttribute('cx', x); mdot.setAttribute('cy', Y(hs[i])); mtx.setAttribute('x', bx + w / 2); mtx.textContent = s;
      mbox.setAttribute('d', 'M' + (bx + 6) + ',1h' + (w - 12) + 'a6,6 0 0 1 6,6v11a6,6 0 0 1-6,6h-' + (w - 12) + 'a6,6 0 0 1-6-6v-11a6,6 0 0 1 6-6z');
    }
    function hover(i, scroll) { show(i >= 0 ? i : pick, scroll); }
    function choose(i, focus) {
      pick = pick === i && !focus ? -1 : i;
      rows.forEach(function (r, j) { r.setAttribute('aria-selected', String(j === pick)); r.tabIndex = j === (pick < 0 ? 0 : pick) ? 0 : -1; });
      show(pick, true); if (focus) rows[i].focus({ preventScroll: true });
    }
    function nearest(e) { var r = prof.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W, best = 0, bd = Infinity; for (var i = 0; i < n; i++) { var d = Math.abs(X(cum[i]) - x); if (d < bd) { bd = d; best = i; } } return best; }
    prof.addEventListener('pointermove', function (e) { hover(nearest(e), true); }); prof.addEventListener('pointerleave', function () { hover(-1); });
    prof.addEventListener('click', function (e) { var i = nearest(e); if (i !== pick) choose(i); });

    $('rtBody').appendChild(rt); drawProf(); new ResizeObserver(function () { if (prof.clientWidth && Math.abs(prof.clientWidth - W) > 2) drawProf(); }).observe(prof);
    if (canvas.getContext && canvas.getContext('2d')) {
      sc = scene = Scene3D(stage, canvas, it, function (d) {
        tL.textContent = d.at >= 0 ? d.at + 1 : (d.i + 1) + ' to ' + (d.i + 2); tH.textContent = Math.round(d.h * FT).toLocaleString('en-US') + ' ft'; tD.textContent = lenS(d.g);
        if (hot < 0) { var x = X(d.g); pl.setAttribute('x1', x); pl.setAttribute('x2', x); dot.setAttribute('cx', x); dot.setAttribute('cy', Y(d.h * FT)); }
      }, function (i) { hover(i, true); }, function (i) { choose(i); });
      play.setAttribute('visibility', 'visible');
      stage.appendChild(el('div', { class: 'glass sc-note', text: 'Drag to rotate' + (sc.ve > 1 ? '. Heights drawn ' + sc.ve + ' times taller.' : '') }));
    } else stage.appendChild(el('div', { class: 'glass sc-note', text: 'The 3D view is not available in this browser. The profile and table have every waypoint.' }));
    detail = { choose: choose }; if (pick >= 0) { var k = pick; pick = -1; choose(k); }
  }

  function chooseBtn(label, cls) { var b = el('button', { class: cls, type: 'button' }); b.innerHTML = ic('file') + label; b.addEventListener('click', function () { picking = true; $('file').click(); }); return b; }
  function dlBtn(text, list, cls) { var b = el('button', { class: cls || 'btn', type: 'button' }); b.innerHTML = ic('dl') + text; b.addEventListener('click', function () { download(list); }); return b; }

  renderRoutes = function () {
    if (scene) { scene.stop(); scene = null; } detail = null;
    var top = $('rtTop'), body = $('rtBody'); top.textContent = ''; body.textContent = '';
    if (!items.length) {
      top.appendChild(el('section', { class: 'card drop' }, chooseBtn('Choose KMZ files', 'btn'), el('p', null, el('b', { text: touch ? 'Pick the routes you exported from Pilot 2' : 'Or drop your Pilot 2 routes anywhere on this page' }), 'One or more .kmz files. They stay on this device.')));
      var c = el('canvas'); body.appendChild(el('section', { class: 'stage blank', style: 'cursor:default' }, c, el('div', { class: 'glass' }, el('b', { text: 'Your route appears here' }), el('small', { text: 'Waypoints, heights and what to set in FlytBase' })))); blankGrid(c);
      return;
    }
    var good = items.filter(function (it) { return it.ok; }), failed = items.length - good.length, many = items.length > 1, files = el('section', { class: 'card files' });
    if (many) files.appendChild(el('div', { class: 'batch' }, el('b', { text: good.length + ' of ' + items.length + ' routes converted' + (failed ? ', ' + failed + ' failed' : '') }), el('div', { style: 'display:flex;flex-wrap:wrap;gap:10px' }, chooseBtn('Replace files', 'btn2'), good.length > 1 ? dlBtn('Download ' + good.length + ' KMLs (one ZIP)', good) : null)));
    items.forEach(function (it, i) {
      var warn = it.problems.some(function (q) { return q.level === 'warn'; }), link = it.ok && many;
      var name = el(link ? 'button' : 'div', { class: 'nm', title: it.source }); name.innerHTML = ic('file'); name.appendChild(el('span', { text: /- route \d+$/.test(it.label) ? it.label : it.source }));
      if (link) { name.setAttribute('type', 'button'); name.setAttribute('aria-pressed', String(i === cur)); name.addEventListener('click', function () { if (cur !== i) { cur = i; pick = -1; renderRoutes(); } }); }
      var s = el('div', { class: 'st' }); s.innerHTML = it.ok ? '<span class="g">' + ic('ok') + 'KML verified</span>' + (warn ? '<span class="w">' + ic('warn') + 'Read the warning</span>' : '') : '<span class="b">' + ic('stop') + 'Not converted</span>';
      var row = el('div', { class: 'file' + (link && i === cur ? ' cur' : '') }, el('div', { style: 'min-width:0' }, name, s), many ? null : chooseBtn('Replace files', 'btn2'), it.ok ? dlBtn('Download KML', [it], good.length > 1 ? 'btn2' : 'btn') : null);
      if (it.problems.length) { var ms = el('div', { class: 'msgs' }); it.problems.forEach(function (q) { var m = el('div', { class: 'warn ' + (q.level === 'block' ? 'block' : q.level === 'info' ? 'info' : '') }); m.innerHTML = ic(q.level === 'block' ? 'stop' : 'warn'); m.appendChild(el('span', null, el('b', { text: q.title + '. ' }), q.detail)); ms.appendChild(m); }); row.appendChild(ms); }
      files.appendChild(row);
    });
    top.appendChild(files); if (items[cur]) openRoute(items[cur]);
  };
  var regrid = null;
  function blankGrid(c) {
    regrid = function () { var f = c.isConnected && fitCanvas(c); if (!f) return; var g = f.g, w = f.w, h = f.h, G = css('--grid'), i;
      for (i = -14; i <= 14; i++) { g.strokeStyle = 'rgba(' + G + ',.2)'; g.beginPath(); g.moveTo(w / 2 + i * w * 0.045, h * 0.3); g.lineTo(w / 2 + i * w * 0.13, h); g.stroke(); }
      for (i = 0; i < 12; i++) { var y = h * (0.3 + 0.7 * Math.pow(i / 11, 1.7)); g.strokeStyle = 'rgba(' + G + ',' + (0.08 + i * 0.014) + ')'; g.beginPath(); g.moveTo(0, y); g.lineTo(w, y); g.stroke(); } };
    new ResizeObserver(regrid).observe(c);
  }
  onTheme.push(function () { if (scene) scene.recolor(); if (regrid) regrid(); });

  function save(blob, name) {
    if (touch && navigator.canShare && window.File) {
      var f = new File([blob], name, { type: blob.type });
      if (navigator.canShare({ files: [f] })) { navigator.share({ files: [f] }).catch(function (e) { if (!e || e.name !== 'AbortError') saveLink(blob, name); }); return; }
    }
    saveLink(blob, name);
  }
  function saveLink(blob, name) {
    var url = URL.createObjectURL(blob), a = document.createElement('a');
    a.href = url; a.download = name; a.style.display = 'none'; document.body.appendChild(a); a.click(); a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 15000);
  }
  function download(list) {
    /* Check every file once more at the moment of saving. */
    var good = list.filter(function (it) { return it.ok && C.verifyKml(it.built.kml, it.built).ok; });
    if (good.length !== list.length || !good.length) return toast('The final check failed, so nothing was saved. Choose the files again.');
    if (good.length === 1) save(new Blob([good[0].built.kml], { type: 'application/vnd.google-earth.kml+xml' }), good[0].out);
    else save(new Blob([C.makeZip(good.map(function (it) { return { name: it.out, text: it.built.kml }; }))], { type: 'application/zip' }), 'FlytBase KMLs (' + good.length + ' routes).zip');
    toast(touch ? 'KML ready' : 'Download started');
  }

  var run = 0;
  function openFiles(files) {
    files = Array.prototype.slice.call(files || []); if (!files.length) return;
    var mine = ++run, results = new Array(files.length), left = files.length;
    files.forEach(function (f, i) {
      var done = function (r) { results[i] = r; if (--left === 0 && mine === run) { items = [].concat.apply([], results); nameOutputs(); pick = -1; picking = false; cur = items.findIndex(function (it) { return it.ok; }); renderRoutes(); $('file').value = ''; } };
      if (f.size > 100 * 1024 * 1024) return done([{ source: f.name, label: baseName(f.name), ok: false, route: null, problems: [{ level: 'block', title: 'This file is too large', detail: 'Pilot 2 route files are small. This one is ' + Math.round(f.size / 1048576) + ' MB.' }] }]);
      var r = new FileReader();
      r.onload = function () { done(convert(f.name, new Uint8Array(r.result))); };
      r.onerror = function () { done([{ source: f.name, label: baseName(f.name), ok: false, route: null, problems: [{ level: 'block', title: 'This file could not be opened', detail: 'The browser was not allowed to read it. If you dropped a folder, drop the .kmz files themselves.' }] }]); };
      r.readAsArrayBuffer(f);
    });
  }
  $('file').addEventListener('change', function (e) { openFiles(e.target.files); });
  function hasFiles(e) { var t = e.dataTransfer && e.dataTransfer.types; if (!t) return false; for (var i = 0; i < t.length; i++) if (t[i] === 'Files') return true; return false; }
  var depth = 0;
  window.addEventListener('dragenter', function (e) { if (hasFiles(e)) { e.preventDefault(); depth++; document.body.classList.add('dragging'); } });
  window.addEventListener('dragover', function (e) { if (hasFiles(e)) e.preventDefault(); });
  window.addEventListener('dragleave', function (e) { if (hasFiles(e) && --depth <= 0) { depth = 0; document.body.classList.remove('dragging'); } });
  window.addEventListener('drop', function (e) { if (!hasFiles(e)) return; e.preventDefault(); depth = 0; document.body.classList.remove('dragging'); showTab('rt'); openFiles(e.dataTransfer.files); });

  window.routesBusy = function () { return picking || items.length > 0; };
  window.routesState = function () { return { items: items, cur: cur, pick: pick, view: scene && scene.view, choose: detail && detail.choose }; };   /* read by tests */
})();
