"use strict";
/* Weather tab. Everything shown comes from evaluate() in weather-core.js; this file only draws it. */
let lastEval = null, LV = [];
const LICON = {"-1":"gap",0:"ok",1:"ok",2:"warn",3:"stop"};
const PART = {wind:"Wind", gust:"Gusts", temp:"Temperature", ice:"Icing", precip:"Precipitation", vis:"Visibility", cloud:"Cloud base", ltg:"Lightning", air:"Airspace", kp:"GPS conditions", sats:"Satellites"};
const MATE = {gust:"wind", wind:"gust", temp:"wind", ice:"temp", precip:"vis", vis:"cloud", cloud:"vis", ltg:"gust"};
const snap = () => S.sel==null? S.wx.cur : S.wx.hours[S.sel];
const hourName = (t, tz) => fmtTime(t, tz, {minute:undefined});
const STALE_MIN = 30;

/* The next stretch of forecast the existing assessment calls good, with nothing missing. */
function windowAfter(from, badNow){
  const H = S.wx.hours, tz = S.wx.tz, good = i => LV[i].l<2 && !LV[i].gap;
  if(badNow){ let a = from; while(a<H.length && !good(a)) a++; if(a>=H.length) return "No improvement in the next 24 hours of forecast."; let b = a; while(b<H.length && good(b)) b++;
    return `<b>Improves about ${dayHour(H[a].t,tz)}</b>${b<H.length? `, and stays good until about ${dayHour(H[b].t,tz)}.` : " and stays good through the end of the forecast."}`; }
  let b = from; while(b<H.length && LV[b].l<2 && !LV[b].gap) b++;
  if(b>=H.length) return "<b>Good through the end of the 24-hour forecast.</b>";
  return LV[b].l>=2? `<b>Good until about ${dayHour(H[b].t,tz)}</b>, then ${LNAME[LV[b].l].toLowerCase()}.` : `Data is missing from about ${dayHour(H[b].t,tz)}.`;
}
const dayHour = (t, tz) => (fmtDay(t,tz)===fmtDay(S.wx.cur.t,tz)? "" : fmtDay(t,tz)+" ") + hourName(t,tz);

function verdictWait(title, sub, icon){
  const v = $("verdict"); v.dataset.l = -1;
  v.innerHTML = `<div class="dec-h">${ic(icon, icon==="load"? "spin" : "")}<div><h2>${title}</h2><p>${sub}</p></div></div>${icon==="load"? "" : '<button class="btn" id="retry">Try again</button>'}`;
}
function render(full){
  if(!S.wx) return;
  const d = drone(), tz = S.wx.tz, s = snap(), isNow = S.sel==null, ev = evaluate(s, isNow); lastEval = ev;
  if(full!==false || !LV.length) LV = S.wx.hours.map(h=>{ const e = evaluate(h,false); return {l:e.level, gap:e.gaps.length>0, gust:e.wind? e.tiles.find(t=>t.id==="gust").val : "—"}; });

  // Decision. The status is evaluate()'s level. Missing inputs change the words, never the level.
  const drv = ev.reasons[0], gap = ev.gaps.length>0, wait = gap && isNow && S.busy && ev.level<2, state = ev.level<2 && gap? -1 : ev.level;
  const title = wait? "Checking…" : state===-1? "Data incomplete" : ev.level===3? "Do not fly" : ev.level===2? "Emergency only" : "Good to fly";
  const sub = wait? "Waiting for nearby storm reports" : state===-1? `${listAnd(ev.gaps.map(t=>t.label))} can't be checked` : ev.level===0? `Everything is inside the ${d.name}'s limits` : drv? `${PART[drv.id]||drv.title} ${ev.level<2? "is worth watching" : "driving status"}` : "";
  const when = isNow? `Now, ${fmtTime(s.t,tz)}` : `${fmtDay(s.t,tz)} ${fmtTime(s.t,tz)}`;
  const T = id => ev.tiles.find(t=>t.id===id);
  const read = t => { const long = String(t.val).length>5 && !t.unit; return `<div><b class="num${/^[\d~—+.,−-]+$/.test(t.val)? "" : " txt"}">${t.val}</b>${t.unit?`<i>${t.unit}</i>`:""}<span>${t.label}${t.id==="wind"||t.id==="gust"&&!t.ground? ` at ${S.set.alt} ft` : t.id==="gust"? ` at ${S.set.alt} ft; ${t.sub}` : t.id==="temp"? " at ground" : ""}</span></div>`; };
  const lead = drv && T(drv.id) || (state===-1? ev.gaps[0] : T("gust")), mate = T(MATE[lead.id]||"wind");
  const items = ev.reasons.slice(0,6).map(r=>`<li data-l="${r.l}"><span>${esc(r.title)}${r.l===2 && r.risk? `<small>${esc(r.risk)}</small>` : ""}</span></li>`)
    .concat(state===-1 && !wait || (gap&&!wait)? ev.gaps.map(t=>`<li data-l="-1"><span>${t.label}: ${esc(t.calc.why)}</span></li>`) : []);
  const from = isNow? 0 : S.sel;
  const vd = $("verdict"); vd.dataset.l = state;
  vd.innerHTML = `<div class="dec-h">${ic(wait? "load" : LICON[state], wait? "spin" : "")}<div><h2>${title}</h2><p>${esc(sub)}</p></div></div>
    <div class="reads">${read(lead)}${mate? read(mate) : ""}</div>
    ${items.length? `<ul class="why">${items.join("")}</ul>` : ""}
    ${ev.tip? `<p class="note">${ev.tip}</p>` : ""}
    <div class="win">${ic("clock")}<span><span class="num">${when}</span> · ${windowAfter(from, ev.level>=2)}</span></div>`;

  // Cards
  $("grid").innerHTML = ev.tiles.map(t=>`<button class="card tile" data-l="${t.l}" data-id="${t.id}" aria-label="${t.label}: ${t.val} ${t.unit}. ${esc(t.sub)}. Why this result?">${ic(t.id)}<span class="lab">${t.label}</span><span class="q" aria-hidden="true">?</span><span class="val num">${t.val}${t.unit?`<small>${t.unit}</small>`:""}</span><span class="sub">${esc(t.sub||"")}</span></button>`).join("");

  // Hours: the first cell is now, the rest are the forecast
  const H = S.wx.hours, bars = $("bars"), nowEv = isNow? ev : evaluate(S.wx.cur, true), cell = (l,g,gu,t,sel,tk)=>`<div data-l="${l<2&&g? -1 : l}" class="${sel?"sel ":""}${tk?"tk":""}"><b class="num">${gu}</b><u></u><em>${t}</em></div>`;
  bars.innerHTML = cell(nowEv.level, nowEv.gaps.length>0, T("gust")? nowEv.tiles.find(t=>t.id==="gust").val : "—", "Now", isNow, true) + H.map((h,i)=>cell(LV[i].l, LV[i].gap, LV[i].gust, fmtHour(h.t,tz), S.sel===i, i%6===5)).join("");
  bars.setAttribute("aria-valuemin",0); bars.setAttribute("aria-valuemax",H.length); bars.setAttribute("aria-valuenow", isNow? 0 : S.sel+1); bars.setAttribute("aria-valuetext", `${when}: ${title}`);
  $("tlLabel").textContent = isNow? "Next 24 hours. Drag to look ahead." : when; $("tlRight").textContent = `Gusts at ${S.set.alt} ft, mph`;

  // Scene
  const base = DRONES.find(x=>x.id===d.id), dock = base.tag.startsWith("Dock")? base.tag : "";
  $("scName").textContent = d.name; $("scDock").textContent = dock? "with "+dock : base.tag==="Indoor"? "Built for indoor flights" : "Field launch";
  picture($("wxBg"), "wx-bg-"+(dock==="Dock 3"? "dock3" : dock==="Dock 2"? "dock2" : "field"), "bg");
  const box = window.SCENES && SCENES.wx.ac[d.id]; if(box) picture($("wxAc"), "ac-"+d.id, "ac", `left:${box.x*100}%;top:${box.y*100}%;width:${box.w*100}%;height:${box.h*100}%`);
  $("scWind").innerHTML = ev.wind? `${ic("wind")}<span><small>Wind at ${S.set.alt} ft</small><b class="num">${T("wind").val} mph</b><small>${s.dir==null? "Direction missing" : "From "+compass(s.dir)}</small></span>` : `${ic("gap")}<span><b>No wind data</b></span>`;
  $("scNote").textContent = ev.wind && s.dir!=null? "Looking north. Lines follow the wind." : "Wind direction isn't available, so no wind is drawn.";
  FLOW = ev.wind && s.dir!=null? {to:rad(s.dir+180), mph:ev.wind.mph, gust:ev.wind.gust} : null; drawFlow(performance.now());

  const mins = (Date.now()-S.loadedAt)/60e3, u = $("upd"), old = mins>STALE_MIN; u.classList.toggle("stale", old); u.textContent = `Updated ${fmtTime(S.loadedAt)}${old? `, ${r0(mins)} min old` : ""}`;
  $("locName").textContent = S.loc.name || `${S.loc.lat.toFixed(3)}, ${S.loc.lon.toFixed(3)}`;
  const A = ev.air;
  $("foot").innerHTML = `<nav><button class="btn2" id="airBtn">${ic("air")}Airspace: ${esc(A.val==="…"? "checking" : A.val==="—"? "not available" : A.val.toLowerCase())}</button><a class="btn2" href="https://tfr.faa.gov/tfr3/?page=list" target="_blank" rel="noopener">Flight restrictions</a><a class="btn2" href="https://notams.aim.faa.gov/notamSearch/" target="_blank" rel="noopener">NOTAMs</a></nav>Weather: Open-Meteo, National Weather Service. Airspace: FAA.<br>A planning aid. The pilot in command makes the final call.`;
}

/* ---------- Why this result: shows the calc record made by the same evaluate() call that produced the card ---------- */
function explain(t){
  const s = snap(), tz = S.wx.tz, c = t.calc; let h = `<div class="res"><b class="num">${t.val}${t.unit?`<small>${t.unit}</small>`:""}</b><span class="badge" data-l="${t.l}">${t.l<0? "Can't be checked" : t.l===0? "Within limits" : LNAME[t.l]}</span></div>`;
  if(!c){ h += t.detail.map(x=>`<p style="margin-bottom:8px">${/<a /.test(x)? x : esc(x)}</p>`).join(""); }
  else {
    const mins = r0((Date.now()-S.loadedAt)/60e3), stale = (c.stale||[]).concat(mins>STALE_MIN? [`Weather was last loaded ${mins} minutes ago`] : []);
    h += `<p class="lead">${esc(t.id==="ice" && t.val==="None" && t.sub==="No icing indicators detected"? "No icing indicators detected. "+c.why : c.why)}</p><p class="note">${S.sel==null? "Now" : "Forecast for "+fmtDay(s.t,tz)}, ${fmtTime(s.t,tz)} · ${esc(drone().name)}</p>`;
    h += `<h3>What it checked</h3>` + c.inputs.map(i=>`<div class="in${i.v==null?" gone":""}"><span>${esc(i.k)}</span><b class="num">${i.v==null? "Missing" : esc(i.v)}</b>${i.note?`<small>${esc(i.note)}</small>`:""}</div>`).join("");
    if(c.rules.length) h += `<h3>Rules it applied</h3>` + c.rules.map(r=>`<div class="rule${r.hit? " hit" : r.hit===null? " gone" : ""}">${ic(r.hit? "warn" : r.hit===null? "gap" : "dash")}<span>${esc(r.t)}<small>${r.hit? "Met" : r.hit===null? "Couldn't be checked" : "Not met"}</small></span></div>`).join("");
    h += `<h3>Missing or old data</h3><p>${c.miss.length||stale.length? esc(c.miss.map(m=>m+" is missing").concat(stale).join(". ")+".") : "None."}</p>`;
    if(t.l>0 && t.risk) h += `<h3>If you fly anyway</h3><p>${esc(t.risk)}</p>`;
    if(t.detail.length) h += `<h3>Good to know</h3>` + t.detail.map(x=>`<p>${esc(x)}</p>`).join("");
  }
  $("tsTitle").textContent = t.id==="ice"? "Why this icing result" : `${t.label}: why this result`; $("tsBody").innerHTML = h; openSheet("tileSheet");
}
$("grid").addEventListener("click", e=>{ const b = e.target.closest(".tile"); if(b && lastEval){ const t = lastEval.tiles.find(x=>x.id===b.dataset.id); if(t) explain(t); } });
$("foot").addEventListener("click", e=>{ if(e.target.closest("#airBtn") && lastEval) explain(Object.assign({}, lastEval.air, {label:"Airspace"})); });

/* Hour strip: drag, tap or arrow keys */
{ const bars = $("bars"); let drag = false;
  const set = i => { const n = S.wx.hours.length; i = Math.max(0, Math.min(n, i)); const v = i===0? null : i-1; if(v!==S.sel){ S.sel = v; render(false); } };
  const at = e => { if(!S.wx) return; const r = bars.getBoundingClientRect(); set(Math.floor((e.clientX-r.left)/r.width*(S.wx.hours.length+1))); };
  bars.addEventListener("pointerdown", e=>{ drag = true; try{ bars.setPointerCapture(e.pointerId); }catch(_){} at(e); });
  bars.addEventListener("pointermove", e=>{ if(drag) at(e); });
  const end = ()=>{ drag = false; }; bars.addEventListener("pointerup", end); bars.addEventListener("pointercancel", end);
  bars.addEventListener("keydown", e=>{ if(!S.wx) return; const c = S.sel==null? 0 : S.sel+1, k = {ArrowRight:c+1, ArrowUp:c+1, ArrowLeft:c-1, ArrowDown:c-1, Home:0, End:99, PageUp:c+6, PageDown:c-6}[e.key]; if(k!==undefined){ e.preventDefault(); set(k); } });
}

/* ---------- Wind overlay. Direction and speed are the evaluated wind; the camera looks north. ---------- */
let FLOW = null;
function drawFlow(t){
  const c = fitCanvas($("wxCv")); if(!c || !FLOW) return; const {g,w,h} = c, col = css("--flow");
  const ux = Math.sin(FLOW.to), uy = -Math.cos(FLOW.to)*.3, len = Math.hypot(ux,uy), px = -uy/len, py = ux/len; // screen direction and its normal
  const half = w*.3, cx = w*.5, cy = h*.4, wob = Math.min(1, Math.max(0,(FLOW.gust-FLOW.mph)/20))*h*.03 + h*.012, sp = FLOW.mph/27;
  g.lineCap = "round"; g.lineJoin = "round";
  for(let i=0;i<6;i++){
    const off = (i-2.5)*h*.062, ph = i*1.7, L = half*(.72+.28*Math.cos(i*2.1)), P = u => { const a = u*L, b = off + Math.sin(u*3.4+ph)*wob*(1+.5*Math.sin(i)); return [cx+ux*a+px*b, cy+uy*a+py*b]; };
    g.beginPath(); for(let k=0;k<=40;k++){ const q = P(k/20-1); k? g.lineTo(q[0],q[1]) : g.moveTo(q[0],q[1]); }
    const a = P(-1), z = P(1), gr = g.createLinearGradient(a[0],a[1],z[0],z[1]); gr.addColorStop(0, hexA(col,0)); gr.addColorStop(.35, hexA(col,.55)); gr.addColorStop(1, hexA(col,.95));
    g.strokeStyle = gr; g.lineWidth = i%2? 1.6 : 2.4; g.stroke();
    if(!reduced.matches){ const u = ((t*.00028*(.35+sp)+i*.37)%1)*2-1; g.beginPath(); for(let k=0;k<=6;k++){ const q = P(Math.min(1,u+k*.025)); k? g.lineTo(q[0],q[1]) : g.moveTo(q[0],q[1]); } g.strokeStyle = hexA(col, .95*(1-u*u)); g.lineWidth = 4; g.stroke(); }
    const y = P(.95), an = Math.atan2(z[1]-y[1], z[0]-y[0]); g.beginPath(); g.moveTo(z[0]-Math.cos(an-.5)*10, z[1]-Math.sin(an-.5)*10); g.lineTo(z[0],z[1]); g.lineTo(z[0]-Math.cos(an+.5)*10, z[1]-Math.sin(an+.5)*10); g.strokeStyle = col; g.lineWidth = 2.2; g.stroke();
  }
}
function sceneSetup(){ loop($("wxCv"), drawFlow); loop($("l3Cv"), drawScan); onTheme.push(()=>{ drawFlow(performance.now()); drawScan(performance.now()); }); }

/* aircraft */
const sel = $("drone");
sel.innerHTML = DRONES.map(d=>`<option value="${d.id}">${d.name}${d.tag?` · ${d.tag}`:""}</option>`).join("");
sel.value = S.droneId; if(sel.value!==S.droneId){ S.droneId = DRONES[0].id; sel.value = S.droneId; }
sel.addEventListener("change", ()=>{ S.droneId = sel.value; store.set("drone", S.droneId); render(); });

/* limits */
const F = ["wind","windTL","tmin","tmax","rain","ice"];
function fillSettings(){
  const d = drone(), base = DRONES.find(x=>x.id===d.id);
  $("setDroneHead").textContent = d.name; $("specNote").textContent = base.spec + " Change any number to make the app stricter or more lenient.";
  F.forEach(k=>{ $("s_"+k).value = d[k]; }); $("s_alt").value = S.set.alt; $("s_hold").value = S.set.hold; $("s_disc").value = S.set.disc;
}
$("setBtn").addEventListener("click", ()=>{ fillSettings(); openSheet("setSheet"); });
$("setSheet").addEventListener("change", e=>{
  const id = e.target.id||""; if(!id.startsWith("s_")) return; const k = id.slice(2), v = parseFloat(e.target.value); if(!isFinite(v)) return;
  if(F.includes(k)){ const base = DRONES.find(x=>x.id===S.droneId); const ov = S.set.ov[S.droneId] = S.set.ov[S.droneId]||{}; if(v===base[k]) delete ov[k]; else ov[k] = v; }
  else { S.set[k] = k==="alt"? Math.min(400, Math.max(20, v)) : Math.max(1, v); if(S.set.disc < S.set.hold) S.set.disc = S.set.hold; }
  store.set("set", S.set); render(); if(k==="hold"||k==="disc") refreshRing();
});
$("resetBtn").addEventListener("click", ()=>{ delete S.set.ov[S.droneId]; store.set("set", S.set); fillSettings(); render(); toast("Back to manufacturer ratings"); });

/* location */
function drawSaved(){
  $("savedHead").style.display = S.saved.length? "" : "none";
  $("saved").innerHTML = S.saved.map((p,i)=>`<div class="it"><button class="it" data-s="${i}"><span>${esc(p.name)}</span></button><button class="xx" data-del="${i}" aria-label="Remove">×</button></div>`).join("");
}
$("locBtn").addEventListener("click", ()=>{ $("results").innerHTML = ""; $("q").value = ""; drawSaved(); openSheet("locSheet"); });
function setLoc(lat, lon, name){ S.loc = {lat, lon, name:name||""}; store.set("loc", S.loc); S.sel = null; closeSheets(); loadAll(true); if(!name) nameLoc(); }
async function nameLoc(){
  const at = S.loc;
  try{ const j = await getJSON(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&zoom=16&lat=${at.lat}&lon=${at.lon}`); const a = j.address||{};
    const city = a.city||a.town||a.village||a.hamlet||a.county||""; const st = (a["ISO3166-2-lvl4"]||"").split("-")[1]||a.state||"";
    const nm = [a.road, city, st].filter(Boolean).join(", "); if(S.loc===at && nm){ at.name = nm; store.set("loc", at); $("locName").textContent = nm; }
  }catch(e){ if(S.loc===at && S.nws && S.nws.place){ at.name = "Near "+S.nws.place; $("locName").textContent = at.name; } }
}
function useGPS(silent){
  if(!navigator.geolocation){ if(!silent) toast("This device won't share its location"); openSheet("locSheet"); return; }
  $("locName").textContent = "Finding you…";
  navigator.geolocation.getCurrentPosition(p=>setLoc(p.coords.latitude, p.coords.longitude, ""),
    ()=>{ if(S.loc) $("locName").textContent = S.loc.name; if(!silent) toast("Location is blocked. Search for a place instead."); if(!S.loc && !$("pgWx").hidden){ drawSaved(); openSheet("locSheet"); } },
    {enableHighAccuracy:true, timeout:12000, maximumAge:60000});
}
$("gpsBtn").addEventListener("click", ()=>useGPS(false));
let qT = null;
$("q").addEventListener("input", ()=>{ clearTimeout(qT); qT = setTimeout(search, 450); });
$("q").addEventListener("keydown", e=>{ if(e.key==="Enter"){ clearTimeout(qT); search(); } });
async function search(){
  const q = $("q").value.trim(), box = $("results"); if(q.length<3){ box.innerHTML = ""; return; }
  const m = q.match(/^\s*(-?\d{1,2}(?:\.\d+)?)\s*[, ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/);
  if(m){ box.innerHTML = `<button class="it" data-lat="${m[1]}" data-lon="${m[2]}" data-n=""><span>Use ${m[1]}, ${m[2]}</span></button>`; return; }
  try{ const j = await getJSON(`https://nominatim.openstreetmap.org/search?format=jsonv2&limit=5&addressdetails=1&q=${encodeURIComponent(q)}`);
    if($("q").value.trim()!==q) return;
    box.innerHTML = j.length? j.map(r=>{ const parts = r.display_name.split(", "); const short = parts.slice(0,3).join(", "); return `<button class="it" data-lat="${r.lat}" data-lon="${r.lon}" data-n="${esc(short)}"><span>${esc(parts[0])}<small>${esc(parts.slice(1,4).join(", "))}</small></span></button>`; }).join("") : `<div class="note">Nothing found. Try a fuller address, or type coordinates.</div>`;
  }catch(e){ box.innerHTML = `<div class="note">Search isn't responding. You can type coordinates like 37.79, -96.86.</div>`; }
}
$("results").addEventListener("click", e=>{ const b = e.target.closest("[data-lat]"); if(b) setLoc(+b.dataset.lat, +b.dataset.lon, b.dataset.n); });
$("saved").addEventListener("click", e=>{
  const del = e.target.closest("[data-del]"); if(del){ S.saved.splice(+del.dataset.del,1); store.set("saved", S.saved); drawSaved(); return; }
  const b = e.target.closest("[data-s]"); if(b){ const p = S.saved[+b.dataset.s]; setLoc(p.lat, p.lon, p.name); }
});
$("saveBtn").addEventListener("click", ()=>{ if(!S.loc) return; const n = S.loc.name || `${S.loc.lat.toFixed(3)}, ${S.loc.lon.toFixed(3)}`;
  if(!S.saved.some(p=>distMi(p.lat,p.lon,S.loc.lat,S.loc.lon)<0.05)){ S.saved.unshift({lat:S.loc.lat, lon:S.loc.lon, name:n}); S.saved = S.saved.slice(0,8); store.set("saved", S.saved); }
  drawSaved(); toast("Saved"); });

/* ---------- Loading ---------- */
let loadSeq = 0;
function refreshRing(){ const L = S.loc; if(!L) return; fetchRing(L.lat, L.lon, S.set.hold, S.set.disc).then(r=>{ if(S.loc===L){ S.ring = r; render(); } }).catch(()=>{}); }
async function loadAll(fresh){
  const L = S.loc; if(!L) return; const seq = ++loadSeq;
  if(fresh){ S.wx = S.ring = S.nws = S.air = null; verdictWait("Checking…","Loading live conditions","load"); $("grid").innerHTML = ""; $("locName").textContent = L.name || "Locating…"; }
  const live = ()=> seq===loadSeq && S.loc===L; S.busy = true;
  fetchWeather(L.lat, L.lon).then(w=>{ if(!live()) return; S.wx = w; S.loadedAt = Date.now(); if(S.sel!=null && S.sel>=w.hours.length) S.sel = null; render(); })
    .catch(()=>{ if(!live()) return; if(!S.wx) verdictWait("No connection","Couldn't load live weather.","gap"); else { toast("Couldn't refresh. Showing the last update."); render(); } });
  const a = fetchRing(L.lat, L.lon, S.set.hold, S.set.disc).then(r=>{ if(live()){ S.ring = r; render(); } }).catch(()=>{});
  const b = fetchNWS(L.lat, L.lon).then(n=>{ if(live()){ S.nws = n; render(); } return n; }).catch(()=>null);
  Promise.all([a,b]).then(()=>{ if(live()){ S.busy = false; render(); } });
  b.then(n=>live()? fetchAirspace(L.lat, L.lon, n&&n.state) : null).then(x=>{ if(live() && x){ S.air = x; render(); } }).catch(()=>{ if(live()){ S.air = {items:[], checked:0, total:7, tfr:null}; render(); } });
  if(S.kp==null || S.kp==="x" || fresh) fetchKp().then(k=>{ S.kp = k; render(); }).catch(()=>{ if(typeof S.kp!=="number"){ S.kp = "x"; render(); } });
  if(!S.tle) fetchTLE().then(t=>{ S.tle = t.length? t : "x"; render(); }).catch(()=>{ S.tle = "x"; render(); });
}
$("verdict").addEventListener("click", e=>{ if(e.target.closest("#retry") && S.loc) loadAll(true); });
setInterval(()=>{ if(document.visibilityState==="visible") loadAll(false); }, 5*60e3);
document.addEventListener("visibilitychange", ()=>{ if(document.visibilityState==="visible" && S.loadedAt && Date.now()-S.loadedAt>3*60e3) loadAll(false); });
