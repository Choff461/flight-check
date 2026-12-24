/* Route conversion engine. No UI code in here.
   Reads a DJI Pilot 2 route (KMZ, or a bare template.kml / waylines.wpml),
   checks it, and writes a plain line KML. Nothing leaves the browser. */
var RouteCore = (function () {
  'use strict';

  var M_TO_FT = 3.280839895013123;
  var MAX_FILE_BYTES = 64 * 1024 * 1024;       // per file inside the KMZ
  var MAX_WAYPOINTS = 65535;                    // DJI's own index limit

  function RouteError(title, detail) {
    var e = new Error(title);
    e.isRouteError = true;
    e.title = title;
    e.detail = detail || '';
    return e;
  }

  /* ───────────── CRC-32 ───────────── */
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = (c & 1) ? (0xEDB88320 ^ (c >>> 1)) : (c >>> 1);
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(u8) {
    var c = 0xFFFFFFFF;
    for (var i = 0; i < u8.length; i++) c = CRC_TABLE[(c ^ u8[i]) & 0xFF] ^ (c >>> 8);
    return (c ^ 0xFFFFFFFF) >>> 0;
  }

  /* ───────────── Inflate (raw deflate, RFC 1951) ─────────────
     Output is always CRC-checked by the caller, so a wrong result can never pass. */
  var LEN_BASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
  var LEN_EXTRA = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
  var DIST_BASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
  var DIST_EXTRA = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
  var CL_ORDER = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];

  function buildHuff(lengths, off, n) {
    var count = new Uint16Array(16), i;
    for (i = 0; i < n; i++) count[lengths[off + i]]++;
    var offs = new Uint16Array(16);
    for (i = 1; i < 15; i++) offs[i + 1] = offs[i] + count[i];
    var symbol = new Uint16Array(n);
    for (i = 0; i < n; i++) { var l = lengths[off + i]; if (l) symbol[offs[l]++] = i; }
    count[0] = 0;
    return { count: count, symbol: symbol };
  }
  var FIXED = (function () {
    var l = new Uint8Array(288 + 30), i;
    for (i = 0; i < 144; i++) l[i] = 8;
    for (; i < 256; i++) l[i] = 9;
    for (; i < 280; i++) l[i] = 7;
    for (; i < 288; i++) l[i] = 8;
    for (i = 0; i < 30; i++) l[288 + i] = 5;
    return { lit: buildHuff(l, 0, 288), dist: buildHuff(l, 288, 30) };
  })();

  function inflateRaw(src, outSize) {
    var bad = function () { return RouteError('This file is damaged', 'The compressed data inside the KMZ could not be read. Export the route from the controller again.'); };
    var out = new Uint8Array(outSize), op = 0, pos = 0, bitBuf = 0, bitCnt = 0;
    function bits(n) {
      var v = bitBuf;
      while (bitCnt < n) {
        if (pos >= src.length) throw bad();
        v |= src[pos++] << bitCnt; bitCnt += 8;
      }
      bitBuf = v >>> n; bitCnt -= n;
      return v & ((1 << n) - 1);
    }
    function decode(h) {
      var code = 0, first = 0, index = 0;
      for (var len = 1; len <= 15; len++) {
        code |= bits(1);
        var c = h.count[len];
        if (code - c < first) return h.symbol[index + (code - first)];
        index += c; first += c; first <<= 1; code <<= 1;
      }
      throw bad();
    }
    function codes(lit, dist) {
      for (;;) {
        var sym = decode(lit);
        if (sym < 256) { if (op >= outSize) throw bad(); out[op++] = sym; }
        else if (sym === 256) return;
        else {
          sym -= 257; if (sym >= 29) throw bad();
          var len = LEN_BASE[sym] + bits(LEN_EXTRA[sym]);
          var ds = decode(dist); if (ds >= 30) throw bad();
          var d = DIST_BASE[ds] + bits(DIST_EXTRA[ds]);
          if (d > op || op + len > outSize) throw bad();
          for (var i = 0; i < len; i++, op++) out[op] = out[op - d];
        }
      }
    }
    var last;
    do {
      last = bits(1);
      var type = bits(2);
      if (type === 0) {
        bitBuf = 0; bitCnt = 0;
        if (pos + 4 > src.length) throw bad();
        var len = src[pos] | (src[pos + 1] << 8), nlen = src[pos + 2] | (src[pos + 3] << 8);
        pos += 4;
        if (len !== ((~nlen) & 0xFFFF) || pos + len > src.length || op + len > outSize) throw bad();
        out.set(src.subarray(pos, pos + len), op); op += len; pos += len;
      } else if (type === 1) {
        codes(FIXED.lit, FIXED.dist);
      } else if (type === 2) {
        var nlen2 = bits(5) + 257, ndist = bits(5) + 1, ncode = bits(4) + 4;
        if (nlen2 > 286 || ndist > 30) throw bad();
        var lengths = new Uint8Array(320), i;
        for (i = 0; i < ncode; i++) lengths[CL_ORDER[i]] = bits(3);
        var clh = buildHuff(lengths, 0, 19);
        var ll = new Uint8Array(320), idx = 0;
        while (idx < nlen2 + ndist) {
          var s = decode(clh);
          if (s < 16) ll[idx++] = s;
          else {
            var prev = 0, rep;
            if (s === 16) { if (idx === 0) throw bad(); prev = ll[idx - 1]; rep = 3 + bits(2); }
            else if (s === 17) rep = 3 + bits(3);
            else rep = 11 + bits(7);
            if (idx + rep > nlen2 + ndist) throw bad();
            while (rep--) ll[idx++] = prev;
          }
        }
        if (ll[256] === 0) throw bad();
        codes(buildHuff(ll, 0, nlen2), buildHuff(ll, nlen2, ndist));
      } else throw bad();
    } while (!last);
    if (op !== outSize) throw bad();
    return out;
  }

  /* ───────────── ZIP reader ───────────── */
  function u16(b, o) { return b[o] | (b[o + 1] << 8); }
  function u32(b, o) { return (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0; }

  function listZip(b) {
    var notZip = function () { return RouteError('This is not a readable KMZ file', 'The file looks cut off or is not a real KMZ. Export the route from the controller again.'); };
    if (b.length < 22) throw notZip();
    var eocd = -1, min = Math.max(0, b.length - 22 - 65535);
    for (var i = b.length - 22; i >= min; i--) {
      if (b[i] === 0x50 && b[i + 1] === 0x4B && b[i + 2] === 0x05 && b[i + 3] === 0x06 &&
          i + 22 + u16(b, i + 20) <= b.length) { eocd = i; break; }
    }
    if (eocd < 0) throw notZip();
    var total = u16(b, eocd + 10), cdSize = u32(b, eocd + 12), cdOff = u32(b, eocd + 16);
    if (total === 0xFFFF || cdOff === 0xFFFFFFFF || cdSize === 0xFFFFFFFF)
      throw RouteError('This KMZ is too large for this tool', 'It uses the ZIP64 format, which Pilot 2 route files never need.');
    if (cdOff + cdSize > eocd) throw notZip();
    var entries = [], p = cdOff, td = new TextDecoder('utf-8');
    for (var n = 0; n < total; n++) {
      if (p + 46 > b.length || u32(b, p) !== 0x02014B50) throw notZip();
      var nameLen = u16(b, p + 28), extraLen = u16(b, p + 30), commLen = u16(b, p + 32);
      if (p + 46 + nameLen > b.length) throw notZip();
      entries.push({
        name: td.decode(b.subarray(p + 46, p + 46 + nameLen)),
        flags: u16(b, p + 8), method: u16(b, p + 10), crc: u32(b, p + 16),
        csize: u32(b, p + 20), usize: u32(b, p + 24), lho: u32(b, p + 42)
      });
      p += 46 + nameLen + extraLen + commLen;
    }
    if (p !== cdOff + cdSize) throw notZip();
    return entries;
  }

  function readEntry(b, e) {
    var damaged = function () { return RouteError('This file is damaged', 'A file inside the KMZ failed its integrity check. Export the route from the controller again.'); };
    if (e.flags & 1) throw RouteError('This KMZ is password protected', 'Export the route again without encryption.');
    if (e.usize > MAX_FILE_BYTES || e.csize > MAX_FILE_BYTES) throw RouteError('This file is too large', 'A route file inside the KMZ is bigger than any real Pilot 2 route.');
    if (e.csize === 0xFFFFFFFF || e.usize === 0xFFFFFFFF) throw RouteError('This KMZ is too large for this tool', 'It uses the ZIP64 format, which Pilot 2 route files never need.');
    var o = e.lho;
    if (o + 30 > b.length || u32(b, o) !== 0x04034B50) throw damaged();
    var start = o + 30 + u16(b, o + 26) + u16(b, o + 28);
    if (start + e.csize > b.length) throw damaged();
    var raw = b.subarray(start, start + e.csize), data;
    if (e.method === 0) { if (e.csize !== e.usize) throw damaged(); data = raw; }
    else if (e.method === 8) data = inflateRaw(raw, e.usize);
    else throw RouteError('This KMZ uses an unsupported compression type', 'Export the route from the controller again.');
    if (crc32(data) !== e.crc) throw damaged();
    return data;
  }

  function decodeText(u8) {
    var s = new TextDecoder('utf-8').decode(u8);
    return s.charCodeAt(0) === 0xFEFF ? s.slice(1) : s;
  }

  function pickEntry(entries, base) {
    var hits = entries.filter(function (e) {
      var n = e.name.replace(/\\/g, '/').toLowerCase();
      return n === base || n.slice(-(base.length + 1)) === '/' + base;
    });
    if (hits.length <= 1) return hits[0] || null;
    throw RouteError('This KMZ holds more than one route', 'It contains ' + hits.length + ' copies of ' + base + '. A Pilot 2 export has exactly one. Export a single route from the controller and try again.');
  }

  /* Returns { templateText, waylinesText, kind } from whatever was dropped. */
  function readInput(bytes) {
    if (!bytes || !bytes.length) throw RouteError('This file is empty', 'Export the route from the controller again.');
    if (bytes[0] === 0x50 && bytes[1] === 0x4B) {
      var entries = listZip(bytes);
      var t = pickEntry(entries, 'template.kml'), w = pickEntry(entries, 'waylines.wpml');
      if (!t && !w) throw RouteError('No Pilot 2 route found in this file', 'A Pilot 2 route KMZ holds template.kml and waylines.wpml. This file has neither.');
      return {
        templateText: t ? decodeText(readEntry(bytes, t)) : null,
        waylinesText: w ? decodeText(readEntry(bytes, w)) : null,
        kind: 'kmz'
      };
    }
    var text = decodeText(bytes);
    if (text.replace(/^\s+/, '').charAt(0) !== '<') throw RouteError('This is not a route file', 'Drop the .kmz file that Pilot 2 exported.');
    if (/executeHeight/.test(text)) return { templateText: null, waylinesText: text, kind: 'wpml' };
    if (/templateType|heightMode|missionConfig/.test(text)) return { templateText: text, waylinesText: null, kind: 'kml' };
    throw RouteError('This is not a Pilot 2 route', 'It is an XML or KML file, but it has none of the DJI route data inside. Drop the .kmz file that Pilot 2 exported.');
  }

  /* ───────────── XML helpers (namespace-agnostic: DJI has shipped several) ───────────── */
  function parseXml(text, label) {
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw RouteError('This file is not a normal Pilot 2 route', label + ' contains a document type declaration, which Pilot 2 never writes. Export the route from the controller again.');
    var doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length || !doc.documentElement || doc.documentElement.localName !== 'kml')
      throw RouteError('This file is damaged', label + ' inside the route is not a valid route document. Export the route from the controller again.');
    return doc;
  }
  function kids(el, name) {
    var out = [];
    for (var c = el.firstElementChild; c; c = c.nextElementSibling) if (c.localName === name) out.push(c);
    return out;
  }
  function kid(el, name) { for (var c = el.firstElementChild; c; c = c.nextElementSibling) if (c.localName === name) return c; return null; }
  var AMBIG = '\u0000ambiguous';
  function txt(el, name) {
    if (!el) return null;
    var k = kids(el, name);
    if (k.length > 1) return AMBIG;          /* never pick one of two conflicting values */
    if (k.length && k[0].firstElementChild) return AMBIG;
    return k.length ? k[0].textContent.trim() : null;
  }
  function all(doc, name) {
    var out = [], list = doc.getElementsByTagName('*');
    for (var i = 0; i < list.length; i++) if (list[i].localName === name) out.push(list[i]);
    return out;
  }
  var NUM_RE = /^[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?$/;
  function num(s) { return (s != null && NUM_RE.test(s)) ? Number(s) : NaN; }
  function idx(s) { return (s != null && /^\d{1,5}$/.test(s)) ? Number(s) : NaN; }
  var PLAIN_RE = /^-?\d+(\.\d+)?$/;
  function coordStr(tok, v) {
    if (tok.charAt(0) === '+') tok = tok.slice(1);
    if (PLAIN_RE.test(tok)) return tok;
    return trimNum(v.toFixed(10));
  }
  function trimNum(s) {
    if (s.indexOf('.') >= 0) s = s.replace(/0+$/, '').replace(/\.$/, '');
    return s === '-0' ? '0' : s;
  }
  function altStr(v) { return trimNum(v.toFixed(3)); }
  function ftStr(m) { return trimNum((m * M_TO_FT).toFixed(1)); }

  function parsePoint(pm) {
    var pts = kids(pm, 'Point');
    var c = pts.length === 1 ? (txt(pts[0], 'coordinates') || '') : AMBIG;
    var tuples = c.replace(/\s*,\s*/g, ',').split(/\s+/).filter(Boolean);
    var tok = tuples.length === 1 ? tuples[0].split(',').map(function (t) { return t.trim(); }) : [];
    var lon = num(tok[0]), lat = num(tok[1]);
    var ok = (tok.length === 2 || (tok.length === 3 && isFinite(num(tok[2])))) && isFinite(lon) && isFinite(lat);
    return { ok: ok, lon: lon, lat: lat, lonStr: ok ? coordStr(tok[0], lon) : '', latStr: ok ? coordStr(tok[1], lat) : '' };
  }
  function turnOf(pm, globalMode, globalStraight) {
    var tp = kid(pm, 'waypointTurnParam');
    var useGlobal = txt(pm, 'useGlobalTurnParam') === '1';
    var mode = (!useGlobal && tp && txt(tp, 'waypointTurnMode')) || globalMode || null;
    var st = txt(pm, 'useStraightLine'); if (st == null || useGlobal) st = globalStraight;
    return { mode: mode, straight: st };
  }

  function strays(doc, label) {
    var inFolders = 0; all(doc, 'Folder').forEach(function (f) { inFolders += kids(f, 'Placemark').length; });
    var nested = all(doc, 'Folder').some(function (f) { for (var p = f.parentNode; p && p.nodeType === 1; p = p.parentNode) if (p.localName === 'Folder') return true; return false; });
    if (nested || all(doc, 'Placemark').length !== inFolders) throw RouteError('This route file is not laid out the way Pilot 2 writes it', label + ' holds a waypoint outside its route folder, so it may be incomplete. Export the route from the controller again.');
  }
  function show(v) { return v === AMBIG ? 'two conflicting values' : (v || 'nothing'); }

  function parseTemplate(text) {
    var doc = parseXml(text, 'template.kml');
    var folders = all(doc, 'Folder').map(function (f) {
      var csAll = kids(f, 'waylineCoordinateSysParam'), cs = csAll[0] || null;
      var gHf = txt(f, 'globalHeight'), gHc = cs ? txt(cs, 'globalHeight') : null;
      var gH = (gHf != null && gHc != null && num(gHf) !== num(gHc)) ? NaN : num(gHf != null ? gHf : gHc);
      var gTurn = txt(f, 'globalWaypointTurnMode'), gStraight = txt(f, 'globalUseStraightLine');
      var pts = [];
      kids(f, 'Placemark').forEach(function (pm) {
        var p = parsePoint(pm);
        var ownT = txt(pm, 'height'), own = num(ownT), ug = txt(pm, 'useGlobalHeight');
        p.index = idx(txt(pm, 'index'));
        p.h = (ug === AMBIG || ownT === AMBIG) ? NaN : ug === '1' ? gH : own;
        var t = turnOf(pm, gTurn, gStraight); p.turn = t.mode; p.straight = t.straight;
        pts.push(p);
      });
      return {
        type: txt(f, 'templateType'), templateId: txt(f, 'templateId'),
        heightMode: csAll.length > 1 ? AMBIG : (cs ? txt(cs, 'heightMode') : null),
        speed: num(txt(f, 'autoFlightSpeed')), points: pts
      };
    });
    strays(doc, 'template.kml');
    return { folders: folders, mission: parseMission(doc) };
  }

  function parseWaylines(text) {
    var doc = parseXml(text, 'waylines.wpml');
    var folders; folders = all(doc, 'Folder').map(function (f) {
      var pts = [];
      kids(f, 'Placemark').forEach(function (pm) {
        var p = parsePoint(pm);
        p.index = idx(txt(pm, 'index'));
        p.h = num(txt(pm, 'executeHeight'));
        p.speed = num(txt(pm, 'waypointSpeed'));
        var t = turnOf(pm, null, null); p.turn = t.mode; p.straight = t.straight;
        pts.push(p);
      });
      return {
        templateId: txt(f, 'templateId'), waylineId: txt(f, 'waylineId'),
        execMode: txt(f, 'executeHeightMode'),
        speed: num(txt(f, 'autoFlightSpeed')), duration: num(txt(f, 'duration')), points: pts
      };
    });
    strays(doc, 'waylines.wpml');
    if (folders.some(function (f) { return !f.points.length; })) folders = [];
    return { folders: folders, mission: parseMission(doc) };
  }

  var DRONES = { '60': 'Matrice 300 RTK', '89': 'Matrice 350 RTK', '67:0': 'Matrice 30', '67:1': 'Matrice 30T', '67': 'Matrice 30 Series',
    '77:0': 'Mavic 3E', '77:1': 'Mavic 3T', '77:2': 'Mavic 3M', '77': 'Mavic 3 Enterprise', '91:0': 'Matrice 3D', '91:1': 'Matrice 3TD', '91': 'Matrice 3D Series',
    '99:0': 'Matrice 4E', '99:1': 'Matrice 4T', '99': 'Matrice 4 Series', '100:0': 'Matrice 4D', '100:1': 'Matrice 4TD', '100': 'Matrice 4D Series' };
  function parseMission(doc) {
    var mc = all(doc, 'missionConfig')[0]; if (!mc) return { takeoff: null, drone: null };
    var takeoff = null, ref = txt(mc, 'takeOffRefPoint');
    if (ref) {
      var t = ref.split(/[\s,]+/).filter(Boolean), lat = num(t[0]), lon = num(t[1]), alt = num(t[2]);
      if (isFinite(lat) && isFinite(lon) && Math.abs(lat) <= 90 && Math.abs(lon) <= 180 && !(Math.abs(lat) < 1e-9 && Math.abs(lon) < 1e-9))
        takeoff = { lat: lat, lon: lon, alt: isFinite(alt) ? alt : null };
    }
    var di = kid(mc, 'droneInfo'), drone = null;
    if (di) { var e = txt(di, 'droneEnumValue'), s = txt(di, 'droneSubEnumValue'); drone = DRONES[e + ':' + s] || DRONES[e] || null; }
    return { takeoff: takeoff, drone: drone };
  }

  /* ───────────── Geometry ───────────── */
  var R_EARTH = 6371008.8, RAD = Math.PI / 180;
  function groundDist(a, b) {
    var dLat = (b.lat - a.lat) * RAD, dLon = (b.lon - a.lon) * RAD;
    if (dLon > Math.PI) dLon -= 2 * Math.PI; else if (dLon < -Math.PI) dLon += 2 * Math.PI;
    var s = Math.sin(dLat / 2), t = Math.sin(dLon / 2);
    var h = s * s + Math.cos(a.lat * RAD) * Math.cos(b.lat * RAD) * t * t;
    return 2 * R_EARTH * Math.asin(Math.min(1, Math.sqrt(h)));
  }

  /* ───────────── Ordering and validation ───────────── */
  function orderPoints(pts, checks, label) {
    var n = pts.length, haveIdx = pts.filter(function (p) { return isFinite(p.index); }).length;
    if (haveIdx === 0) { checks.push({ level: 'block', title: 'The waypoints have no usable order numbers', detail: 'Pilot 2 numbers every waypoint. The ' + label + ' has none that can be read, so the flight order cannot be trusted. Export the route again.' }); return null; }
    if (haveIdx !== n) { checks.push({ level: 'block', title: 'Some waypoints have no order number', detail: (n - haveIdx) + ' of ' + n + ' waypoints in the ' + label + ' are missing their index, so the flight order cannot be trusted.' }); return null; }
    var seen = {}, i;
    for (i = 0; i < n; i++) {
      var ix = pts[i].index;
      if (ix !== Math.floor(ix) || ix < 0) { checks.push({ level: 'block', title: 'A waypoint has an invalid order number', detail: 'An index in the ' + label + ' is not a whole number.' }); return null; }
      if (seen[ix]) { checks.push({ level: 'block', title: 'Two waypoints share the same order number', detail: 'Index ' + ix + ' appears twice in the ' + label + ', so the flight order cannot be trusted.' }); return null; }
      seen[ix] = 1;
    }
    var sorted = pts.slice().sort(function (a, b) { return a.index - b.index; });
    if (sorted[0].index !== 0) { checks.push({ level: 'block', title: 'The first waypoint is missing from the route', detail: 'Pilot 2 numbers waypoints from 0, but the ' + label + ' starts at ' + sorted[0].index + '. One or more waypoints at the start are gone. Export the route again.' }); return null; }
    for (i = 1; i < n; i++) if (sorted[i].index !== sorted[i - 1].index + 1) {
      checks.push({ level: 'block', title: 'A waypoint is missing from the route', detail: 'The order numbers jump from ' + sorted[i - 1].index + ' to ' + sorted[i].index + ' in the ' + label + '. A waypoint in between is gone. Export the route again.' });
      return null;
    }
    return sorted;
  }

  function validatePoints(pts, checks) {
    for (var i = 0; i < pts.length; i++) {
      var p = pts[i], wp = 'Waypoint ' + (i + 1);
      if (!p.ok) { checks.push({ level: 'block', title: wp + ' has no readable location', detail: 'Its coordinates in the file are not valid numbers.' }); return false; }
      if (Math.abs(p.lat) > 90 || Math.abs(p.lon) > 180) { checks.push({ level: 'block', title: wp + ' is not a real location', detail: 'Latitude ' + p.lat + ', longitude ' + p.lon + ' is outside the globe.' }); return false; }
      if (Math.abs(p.lat) < 1e-9 && Math.abs(p.lon) < 1e-9) { checks.push({ level: 'block', title: wp + ' sits at 0°, 0°', detail: 'That is an empty placeholder location in the ocean, not a real waypoint.' }); return false; }
    }
    return true;
  }

  var HEIGHT_REFS = {
    takeoff: { short: 'above takeoff', long: 'above the spot where the drone took off when the route was built', kmlMode: 'relativeToGround' },
    msl: { short: 'above sea level', long: 'above sea level (EGM96)', kmlMode: 'absolute' },
    agl: { short: 'above ground', long: 'above the ground directly below each waypoint', kmlMode: 'relativeToGround' },
    ellipsoid: { short: 'ellipsoid height', long: 'above the WGS84 ellipsoid, which is not sea level', kmlMode: 'absolute' }
  };

  function samePlace(a, b) { return Math.abs(a.lat - b.lat) <= 1e-7 && Math.abs(a.lon - b.lon) <= 1e-7; }

  /* Build one route from a waylines folder and/or its template folder. */
  function buildRoute(wf, tf, mission, haveBoth) {
    var checks = [], r = { checks: checks, blocked: false, points: [], heightRef: null, takeoff: mission.takeoff, drone: mission.drone, stats: {}, closed: false, id: (wf && wf.waylineId) || (tf && tf.templateId) || '0' };
    var fail = function () { r.blocked = true; return r; };

    if (tf && !tf.type) checks.push({ level: 'warn', title: 'The file does not say what kind of route this is', detail: 'It was treated as a waypoint route. If it is a mapping survey, do not import it as a path.' });
    if (tf && tf.type && tf.type !== 'waypoint') {
      checks.push({ level: 'block', title: 'This is a mapping route, not a waypoint route', detail: 'Pilot 2 built it as an area survey (' + show(tf.type) + '). In FlytBase, create it as a Grid mission instead of importing a line.' });
      return fail();
    }
    if ((wf && wf.execMode === 'realTimeFollowSurface') || (tf && tf.heightMode === 'realTimeFollowSurface')) {
      checks.push({ level: 'block', title: 'This route follows the terrain in real time', detail: 'Its heights are decided by the drone during flight, so there are no fixed heights to carry over.' });
      return fail();
    }

    if ((tf && (tf.heightMode === AMBIG || tf.templateId === AMBIG || tf.type === AMBIG)) || (wf && wf.templateId === AMBIG)) {
      checks.push({ level: 'block', title: 'This route file contradicts itself', detail: 'A setting that should appear once appears twice with different values, so the file cannot be trusted. Export the route from the controller again.' });
      return fail();
    }
    if (wf && wf.points.some(function (p) { return !isFinite(p.h); })) {
      checks.push({ level: 'block', title: 'A waypoint in the flight file has no height', detail: 'The flight file does not give one clear, readable height for every waypoint, so it is treated as damaged. Export the route again.' });
      return fail();
    }
    var wPts = wf ? orderPoints(wf.points, checks, 'flight file') : null;
    if (wf && !wPts) return fail();
    var tChecks = [], tPts = tf ? orderPoints(tf.points, wf ? tChecks : checks, 'route template') : null;
    if (tf && !tPts && !wf) return fail();

    var src = wPts || tPts;
    if (!validatePoints(src, checks)) return fail();
    if (src.length < 2) { checks.push({ level: 'block', title: 'This route has fewer than 2 waypoints', detail: 'A line needs at least two waypoints.' }); return fail(); }
    if (src.length > MAX_WAYPOINTS) { checks.push({ level: 'block', title: 'This route has too many waypoints', detail: 'More than ' + MAX_WAYPOINTS + ' waypoints.' }); return fail(); }

    /* Do the two files inside the KMZ agree on where the waypoints are? */
    var tMatches = false;
    if (wPts && tPts) {
      if (tPts.length === wPts.length && tPts.every(function (p, i) { return p.ok && samePlace(p, wPts[i]); })) tMatches = true;
      else checks.push({ level: 'warn', title: 'The two files inside this KMZ do not match', detail: 'The route template lists ' + tPts.length + ' waypoints and the flight file lists ' + wPts.length + ', or they sit in different places. This tool uses the flight file, which is what the drone actually flies. Check the route in FlytBase carefully.' });
    } else if (wf && tf && !tPts) {
      checks.push({ level: 'warn', title: 'The route template could not be cross-checked', detail: 'Its waypoint numbering is broken, so only the flight file was used.' });
    }

    if (tMatches && tPts.some(function (p) { return !isFinite(p.h); })) {
      checks.push({ level: 'block', title: 'A waypoint in the route template has no height', detail: 'The route template does not give one clear, readable height for every waypoint, so the two files cannot be checked against each other. Export the route again.' });
      return fail();
    }
    if (wf && tf && wf.execMode === 'relativeToStartPoint' && tf.heightMode === 'aboveGroundLevel')
      checks.push({ level: 'warn', title: 'The two files measure height differently', detail: 'The route template uses height above ground and the flight file uses height above takeoff, so their heights could not be compared. The KML uses the flight file values, which are what the drone flies.' });
    /* Heights: choose the reference and never guess. */
    var hs, ref, tMode = tf ? tf.heightMode : null;
    if (wPts) {
      var em = wf.execMode;
      if (em === 'relativeToStartPoint') { hs = wPts.map(function (p) { return p.h; }); ref = 'takeoff'; }
      else if (em === 'WGS84') {
        if (tMatches && tMode === 'EGM96') { hs = tPts.map(function (p) { return p.h; }); ref = 'msl'; }
        else if (tMatches && tMode === 'aboveGroundLevel') { hs = tPts.map(function (p) { return p.h; }); ref = 'agl'; }
        else if (tf && tMode !== 'EGM96' && tMode !== 'aboveGroundLevel') {
          checks.push({ level: 'block', title: 'The two files inside this KMZ disagree about heights', detail: 'The flight file uses ellipsoid heights but the route template says "' + show(tMode) + '". Pilot 2 does not write that combination, so the heights cannot be trusted. Export the route again.' });
          return fail();
        }
        else { hs = wPts.map(function (p) { return p.h; }); ref = 'ellipsoid'; }
      } else {
        checks.push({ level: 'block', title: 'The height reference in this route is not recognised', detail: 'The flight file says "' + show(em) + '". Without knowing what the heights are measured from, converting them would be a guess.' });
        return fail();
      }
    } else {
      hs = tPts.map(function (p) { return p.h; });
      if (tMode === 'relativeToStartPoint') ref = 'takeoff';
      else if (tMode === 'EGM96') ref = 'msl';
      else if (tMode === 'aboveGroundLevel') ref = 'agl';
      else {
        checks.push({ level: 'block', title: 'The height reference in this route is not recognised', detail: 'The route template says "' + show(tMode) + '". Without knowing what the heights are measured from, converting them would be a guess.' });
        return fail();
      }
    }
    for (var i = 0; i < hs.length; i++) {
      if (!isFinite(hs[i])) { checks.push({ level: 'block', title: 'Waypoint ' + (i + 1) + ' has no height', detail: 'The file does not give one clear, readable height for it.' }); return fail(); }
      if (hs[i] < -1000 || hs[i] > 10000) { checks.push({ level: 'block', title: 'Waypoint ' + (i + 1) + ' has an impossible height', detail: 'The file says ' + hs[i] + ' m. No drone route has that height, so the file is treated as damaged.' }); return fail(); }
    }
    r.heightRef = ref;

    /* Cross-check heights between the two files. */
    var heightsAgree = null;
    if (wPts && tMatches && tPts.every(function (p) { return isFinite(p.h); }) && wPts.every(function (p) { return isFinite(p.h); })) {
      var bad = [], tol, k;
      if (wf.execMode === 'relativeToStartPoint' && tMode === 'relativeToStartPoint') {
        tol = 0.05; for (k = 0; k < wPts.length; k++) if (Math.abs(wPts[k].h - tPts[k].h) > tol) bad.push(k + 1);
        heightsAgree = !bad.length;
      } else if (tMode !== 'aboveGroundLevel' && tMode) {
        tol = 1.0; var off = wPts[0].h - tPts[0].h;
        for (k = 1; k < wPts.length; k++) if (Math.abs((wPts[k].h - tPts[k].h) - off) > tol) bad.push(k + 1);
        heightsAgree = !bad.length;
      }
      if (heightsAgree === false) checks.push({ level: 'warn', title: 'Heights differ between the two files in this KMZ', detail: 'Waypoint' + (bad.length > 1 ? 's ' : ' ') + listNums(bad) + ' ha' + (bad.length > 1 ? 've' : 's') + ' a different height in the route template than in the flight file. The KML uses the ' + (wf.execMode === 'relativeToStartPoint' ? 'flight file' : 'route template') + ' values. Compare them with what you see in Pilot 2.' });
    }

    /* Assemble the final waypoint list. */
    var pts = src.map(function (p, i) {
      var t = (tMatches ? tPts[i] : null);
      return { n: i + 1, lat: p.lat, lon: p.lon, latStr: p.latStr, lonStr: p.lonStr, h: hs[i],
        turn: p.turn || (t && t.turn) || null, straight: p.straight != null ? p.straight : (t ? t.straight : null), speed: isFinite(p.speed) ? p.speed : null };
    });
    r.points = pts;

    /* Passing checks, in plain words. */
    if (haveBoth && tMatches) checks.unshift({ level: 'pass', title: 'Both files inside the KMZ agree', detail: 'The route template and the flight file list the same ' + pts.length + ' waypoints in the same places' + (heightsAgree ? ', at the same heights.' : '.') });
    else if (!haveBoth) checks.unshift({ level: 'warn', title: 'One of the two route files is missing', detail: 'A Pilot 2 KMZ holds a route template and a flight file, and this tool compares them against each other. Only the ' + (wf ? 'flight file' : 'route template') + ' was found, so that cross-check was skipped' + (wf ? ' and the route type could not be confirmed' : '') + '. Compare every waypoint in FlytBase, or export the route again.' });
    checks.push({ level: 'pass', title: pts.length + ' waypoints, in flight order, none missing', detail: 'Order numbers run without a gap or a repeat.' });
    checks.push({ level: 'pass', title: 'Every waypoint is a valid location with a height', detail: 'All coordinates are real places on the globe and every height is a readable number.' });

    /* Stats and route-shape notes. */
    var dist = 0, legs = [], dup = [], maxLeg = 0, maxLegAt = 0, time = 0, timeOk = true, spLo = Infinity, spHi = -Infinity;
    for (i = 1; i < pts.length; i++) {
      var d = groundDist(pts[i - 1], pts[i]); legs.push(d); dist += d;
      if (d > maxLeg) { maxLeg = d; maxLegAt = i; }
      if (d < 0.05 && Math.abs(pts[i].h - pts[i - 1].h) < 0.05) dup.push(i + 1);
      var sp = pts[i - 1].speed || (wf && isFinite(wf.speed) ? wf.speed : (tf && isFinite(tf.speed) ? tf.speed : null));
      if (sp && sp > 0) { time += Math.sqrt(d * d + Math.pow(pts[i].h - pts[i - 1].h, 2)) / sp; spLo = Math.min(spLo, sp); spHi = Math.max(spHi, sp); } else timeOk = false;
    }
    var maxH = -Infinity, minH = Infinity;
    pts.forEach(function (p) { if (p.h > maxH) maxH = p.h; if (p.h < minH) minH = p.h; });
    r.stats = { distM: dist, legs: legs, maxH: maxH, minH: minH, speedLo: timeOk ? spLo : null, speedHi: timeOk ? spHi : null,
      durationS: (wf && isFinite(wf.duration) && wf.duration > 0) ? wf.duration : (timeOk ? time : null) };
    r.closed = pts.length >= 3 && groundDist(pts[0], pts[pts.length - 1]) < 0.1;

    if (ref === 'ellipsoid') checks.push({ level: 'warn', title: 'Heights are ellipsoid heights, not sea level', detail: 'This file only holds heights above the WGS84 ellipsoid. That differs from sea level by tens of feet or more, and by a different amount in every region. Do not type these numbers into FlytBase as sea-level or above-ground heights. Set every height by hand in FlytBase.' });
    if ((ref === 'takeoff' || ref === 'agl') && minH < 0) checks.push({ level: 'warn', title: 'Some waypoints are below ' + (ref === 'takeoff' ? 'the takeoff point' : 'ground level'), detail: 'The lowest waypoint is ' + fmtFt(minH) + ' ' + HEIGHT_REFS[ref].short + '. Confirm that is intended.' });
    if ((ref === 'takeoff' || ref === 'agl') && maxH > 121.92) checks.push({ level: 'warn', title: 'The route climbs above 400 ft', detail: 'The highest waypoint is ' + fmtFt(maxH) + ' ' + HEIGHT_REFS[ref].short + '. Confirm that fits your approval and airspace.' });
    var curved = pts.filter(function (p) { return p.turn === 'coordinateTurn' || p.turn === 'toPointAndStopWithContinuityCurvature' || p.turn === 'toPointAndPassWithContinuityCurvature'; }).map(function (p) { return p.n; });
    if (curved.length) checks.push({ level: 'warn', title: 'Pilot 2 flew curved turns on this route', detail: curved.length + ' of ' + pts.length + ' waypoints use a curved or rounded turn. The KML holds straight lines from waypoint to waypoint, so the drone will pass corners differently than it did in Pilot 2. Check clearance at every corner.' });
    if (r.closed) checks.push({ level: 'warn', title: 'The route ends exactly where it starts', detail: 'FlytBase can reject a closed shape for a path mission. If the import fails, move the last waypoint a few feet in Pilot 2 and export again.' });
    if (dup.length) checks.push({ level: 'info', title: dup.length + ' waypoint' + (dup.length > 1 ? 's sit' : ' sits') + ' on top of the one before', detail: 'Waypoint' + (dup.length > 1 ? 's ' : ' ') + listNums(dup) + ': same spot and same height as the previous waypoint. Kept as-is. FlytBase may merge ' + (dup.length > 1 ? 'them' : 'it') + ', so compare the waypoint count after import.' });
    if (maxLeg > 5000) checks.push({ level: 'warn', title: 'One leg is ' + fmtMi(maxLeg) + ' long', detail: 'Waypoint ' + maxLegAt + ' to ' + (maxLegAt + 1) + '. Confirm that is a real leg and not a misplaced waypoint.' });
    if (r.takeoff && groundDist(r.takeoff, pts[0]) > 20000) checks.push({ level: 'warn', title: 'The route starts ' + fmtMi(groundDist(r.takeoff, pts[0])) + ' from its planned takeoff point', detail: 'Confirm this is the route you meant to convert.' });
    return r;
  }

  function listNums(a) { return a.length <= 8 ? a.join(', ') : a.slice(0, 8).join(', ') + ' and ' + (a.length - 8) + ' more'; }
  function fmtFt(m) { return Math.round(m * M_TO_FT).toLocaleString('en-US') + ' ft'; }
  function fmtMi(m) { return (m / 1609.344).toFixed(1) + ' mi'; }

  /* Full analysis of the dropped file. Returns { routes, kind }. Throws RouteError for unreadable files. */
  function analyze(input) {
    var T = input.templateText != null ? parseTemplate(input.templateText) : null;
    var Wl = input.waylinesText != null ? parseWaylines(input.waylinesText) : null;
    var routes = [], mission;
    if (Wl && !Wl.folders.length) throw RouteError('The flight file inside this KMZ is empty', 'waylines.wpml is there but holds no waypoints. Export the route from the controller again.');
    if (T && !T.folders.length) throw RouteError('The route template inside this KMZ is empty', 'template.kml is there but holds no route. Export the route from the controller again.');
    if (Wl && Wl.folders.length) {
      mission = (T && T.mission.takeoff) ? { takeoff: T.mission.takeoff, drone: T.mission.drone || Wl.mission.drone } : { takeoff: Wl.mission.takeoff, drone: (T && T.mission.drone) || Wl.mission.drone };
      Wl.folders.forEach(function (wf, i) {
        var tf = null;
        if (T) {
          var byId = T.folders.filter(function (f) { return f.templateId != null && f.templateId === wf.templateId; });
          tf = byId.length === 1 ? byId[0] : (T.folders.length === 1 && Wl.folders.length === 1 ? T.folders[0] : null);
        }
        if (T && !tf) throw RouteError('The two files inside this KMZ do not belong together', 'The route template and the flight file carry different route IDs, so they cannot be checked against each other. Export the route from the controller again.');
        routes.push(buildRoute(wf, tf, mission, !!T));
      });
    } else if (T && T.folders.length) {
      T.folders.forEach(function (tf) { routes.push(buildRoute(null, tf, T.mission, false)); });
    }
    routes = routes.filter(function (r) { return r.blocked || r.points.length; });
    if (!routes.length) throw RouteError('No waypoints found in this route', 'The file opened, but it holds no waypoints. Open the route in Pilot 2, confirm it has waypoints, and export it again.');
    return { routes: routes, kind: input.kind };
  }

  /* ───────────── KML writer ───────────── */
  function xmlEsc(s) { return String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); }

  /* Exactly one placemark: a single line through every waypoint, in flight order. FlytBase rejects files with more than one placemark. */
  function buildKml(route, opts) {
    if (!route || route.blocked || !route.points.length) throw RouteError('This route cannot be converted', 'It did not pass the safety checks.');
    opts = opts || {};
    var pts = route.points, mode = HEIGHT_REFS[route.heightRef].kmlMode;
    var expected = pts.map(function (p) { return { lon: p.lonStr, lat: p.latStr, alt: altStr(p.h) }; });
    var name = xmlEsc(opts.name || 'Route'), lo = Infinity, hi = -Infinity;
    pts.forEach(function (p) { lo = Math.min(lo, p.h); hi = Math.max(hi, p.h); });
    var lines = expected.map(function (e) { return '          ' + e.lon + ',' + e.lat + ',' + e.alt; });
    var kml = '<?xml version="1.0" encoding="UTF-8"?>\n' +
      '<kml xmlns="http://www.opengis.net/kml/2.2">\n' +
      '  <Document>\n' +
      '    <name>' + name + '</name>\n' +
      '    <description>' + xmlEsc(pts.length + ' waypoints. Heights are measured ' + HEIGHT_REFS[route.heightRef].long + ', from ' + ftStr(lo) + ' ft to ' + ftStr(hi) + ' ft. The coordinate values in this file are in meters, because the KML format requires meters.' + (opts.source ? ' Converted from ' + opts.source + '.' : '')) + '</description>\n' +
      '    <Placemark>\n' +
      '      <name>' + name + '</name>\n' +
      '      <LineString>\n' +
      '        <altitudeMode>' + mode + '</altitudeMode>\n' +
      '        <coordinates>\n' + lines.join('\n') + '\n        </coordinates>\n' +
      '      </LineString>\n' +
      '    </Placemark>\n' +
      '  </Document>\n' +
      '</kml>\n';
    return { kml: kml, expected: expected, points: pts };
  }

  /* Read the finished KML back as a stranger would and compare it, value by value, with the source route. */
  function verifyKml(kml, built) {
    var problems = [], doc;
    try { doc = new DOMParser().parseFromString(kml, 'application/xml'); } catch (e) { doc = null; }
    if (!doc || doc.getElementsByTagName('parsererror').length) return { ok: false, count: 0, problems: ['The KML is not valid XML.'] };
    var ls = doc.getElementsByTagName('LineString'), pm = doc.getElementsByTagName('Point');
    if (ls.length !== 1) problems.push('Expected one line, found ' + ls.length + '.');
    ['Polygon', 'LinearRing', 'MultiGeometry', 'Folder'].forEach(function (t) { if (doc.getElementsByTagName(t).length) problems.push('Unexpected ' + t + ' in the KML.'); });
    var tuples = [];
    if (ls.length) {
      var c = ls[0].getElementsByTagName('coordinates');
      if (c.length !== 1) problems.push('Line has no coordinate list.');
      else tuples = c[0].textContent.trim().split(/\s+/).filter(Boolean);
    }
    var n = built.expected.length;
    if (tuples.length !== n) problems.push('The line holds ' + tuples.length + ' waypoints, the route has ' + n + '.');
    if (pm.length) problems.push('The KML holds ' + pm.length + ' point markers; FlytBase accepts one placemark only.');
    if (doc.getElementsByTagName('Placemark').length !== 1) problems.push('The KML must hold exactly one placemark.');
    function same(text, i) {
      var t = text.split(','), e = built.expected[i], p = built.points[i];
      if (t.length !== 3 || t[0] !== e.lon || t[1] !== e.lat || t[2] !== e.alt) return false;
      return Math.abs(Number(t[0]) - p.lon) <= 1e-9 && Math.abs(Number(t[1]) - p.lat) <= 1e-9 && Math.abs(Number(t[2]) - p.h) <= 0.0006;
    }
    for (var i = 0; i < Math.min(tuples.length, n); i++) if (!same(tuples[i], i)) problems.push('Waypoint ' + (i + 1) + ' on the line does not match the original.');
    return { ok: problems.length === 0 && n > 0, count: tuples.length, problems: problems };
  }

  /* Minimal ZIP writer (stored, no compression) for handing over several KMLs at once. */
  function makeZip(files) {
    var enc = new TextEncoder(), parts = [], central = [], off = 0;
    function hdr(sig, f, extra) {
      var b = new Uint8Array(extra), v = new DataView(b.buffer); v.setUint32(0, sig, true); return { b: b, v: v };
    }
    files.forEach(function (f) {
      var name = enc.encode(f.name), data = enc.encode(f.text), crc = crc32(data);
      var l = hdr(0x04034B50, f, 30); l.v.setUint16(4, 20, true); l.v.setUint16(6, 0x0800, true); l.v.setUint16(8, 0, true); l.v.setUint16(10, 0, true); l.v.setUint16(12, 0x21, true);
      l.v.setUint32(14, crc, true); l.v.setUint32(18, data.length, true); l.v.setUint32(22, data.length, true); l.v.setUint16(26, name.length, true);
      var c = hdr(0x02014B50, f, 46); c.v.setUint16(4, 20, true); c.v.setUint16(6, 20, true); c.v.setUint16(8, 0x0800, true); c.v.setUint16(14, 0x21, true);
      c.v.setUint32(16, crc, true); c.v.setUint32(20, data.length, true); c.v.setUint32(24, data.length, true); c.v.setUint16(28, name.length, true); c.v.setUint32(42, off, true);
      parts.push(l.b, name, data); central.push(c.b, name); off += 30 + name.length + data.length;
    });
    var cdSize = central.reduce(function (a, b) { return a + b.length; }, 0);
    var e = hdr(0x06054B50, null, 22); e.v.setUint16(8, files.length, true); e.v.setUint16(10, files.length, true); e.v.setUint32(12, cdSize, true); e.v.setUint32(16, off, true);
    var all = parts.concat(central, [e.b]), out = new Uint8Array(off + cdSize + 22), p = 0;
    all.forEach(function (b) { out.set(b, p); p += b.length; });
    return out;
  }

  /* One-call pipeline. */
  function load(bytes) { return analyze(readInput(bytes)); }

  return { load: load, makeZip: makeZip, readInput: readInput, analyze: analyze, buildKml: buildKml, verifyKml: verifyKml,
    crc32: crc32, inflateRaw: inflateRaw, listZip: listZip, readEntry: readEntry, groundDist: groundDist,
    HEIGHT_REFS: HEIGHT_REFS, M_TO_FT: M_TO_FT, altStr: altStr };
})();
