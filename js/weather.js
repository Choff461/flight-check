"use strict";
/* Weather tab. Everything shown comes from evaluate() in weather-core.js; this file only draws it. */
let lastEval = null, LV = [];
const LICON = {"-1":"gap",0:"ok",1:"ok",2:"warn",3:"stop"};
const PART = {wind:"Wind", gust:"Gusts", temp:"Temperature", ice:"Icing", precip:"Precipitation", vis:"Visibility", cloud:"Cloud base", ltg:"Lightning", air:"Airspace", kp:"GPS conditions", sats:"Satellites"};
const MATE = {gust:"wind", wind:"gust", temp:"wind", ice:"temp", precip:"vis", vis:"cloud", cloud:"vis", ltg:"gust"};
const snap = () => S.sel==null? S.wx.cur : S.wx.hours[S.sel];
const hourName = (t, tz) => fmtTime(t, tz, {minute:undefined});
const STALE_MIN = 30;
const oneScreen = matchMedia("(min-width:1200px) and (min-height:720px)");   // same numbers as the one-screen block in app.css

/* The next stretch of forecast the existing assessment calls good, with nothing missing. */
function improveAt(from){ for(let i=from;i<LV.length;i++) if(LV[i].l<2 && !LV[i].gap) return i; return -1; }
const WHY = {limit:"The main source has reached its daily limit.", down:"The main source isn't answering."};
const lastHour = () => { const t = S.wx.hours[S.wx.hours.length-1].t; return `${fmtDay(t,S.wx.tz)} ${hourName(t,S.wx.tz)}`; };
function windowAfter(from, badNow){
  const H = S.wx.hours, tz = S.wx.tz, good = i => LV[i].l<2 && !LV[i].gap;
  if(badNow){ const a = improveAt(from); if(a<0) return `No improvement through ${lastHour()}, the last hour shown.`; let b = a; while(b<H.length && good(b)) b++;
    return `<b>Improves about ${dayHour(H[a].t,tz)}</b>${b<H.length? `, and stays good until about ${dayHour(H[b].t,tz)}.` : ` and stays good through ${lastHour()}, the last hour shown.`}`; }
  let b = from; while(b<H.length && good(b)) b++;
  if(b>=H.length) return `<b>Good through ${lastHour()}</b>, the last hour shown.`;
  return LV[b].l>=2? `<b>Good until about ${dayHour(H[b].t,tz)}</b>, then ${LNAME[LV[b].l].toLowerCase()}.` : `Data is missing from about ${dayHour(H[b].t,tz)}.`;
}
/* One place turns an evaluation into a status, so the decision, the timeline and the comparison can't disagree.
   The level is evaluate()'s. Missing inputs change the words, never the level. */
function statusOf(ev, isNow){
  const gap = ev.gaps.length>0, wait = gap && isNow && S.busy && ev.level<2, l = ev.level<2 && gap? -1 : ev.level;
  return {gap, wait, l, title: wait? "Checking…" : l===-1? "Data incomplete" : l===3? "Do not fly" : l===2? "Emergency only" : "Good to fly"};
}
const dayHour = (t, tz) => (fmtDay(t,tz)===fmtDay(S.wx.cur.t,tz)? "" : fmtDay(t,tz)+" ") + hourName(t,tz);

function verdictWait(title, sub, icon){
  const v = $("verdict"); v.dataset.l = -1;
  v.innerHTML = `<div class="dec-h">${ic(icon, icon==="load"? "spin" : "")}<div><h2>${title}</h2><p>${sub}</p></div></div>${icon==="load"? "" : '<button class="btn" id="retry">Try again</button>'}`;
}
/* The status card above changes height from hour to hour. Hold the bar (or the open comparison) still on screen while it does. */
function render(full){
  if(!S.wx) return; const hold = CMP? $("cmp") : $("tl"), y0 = scrollY>0 && !$("pgWx").hidden? hold.getBoundingClientRect().top : null;
  draw(full);
  if(y0!=null && hold.isConnected && !hold.hidden){ const d = hold.getBoundingClientRect().top - y0; if(Math.abs(d)>.5) window.scrollBy({top:d, behavior:"instant"}); }
}
function draw(full){
  const d = drone(), tz = S.wx.tz, s = snap(), isNow = S.sel==null, ev = evaluate(s, isNow); lastEval = ev;
  if(full!==false || !LV.length) LV = S.wx.hours.map(h=>{ const e = evaluate(h,false); return {l:e.level, gap:e.gaps.length>0, gust:e.wind? e.tiles.find(t=>t.id==="gust").val : "—"}; });

  // Decision
  const drv = ev.reasons[0], stat = statusOf(ev, isNow), {gap, wait, title} = stat, state = stat.l;
  const sub = wait? "Waiting for nearby storm reports" : state===-1? `${listAnd(ev.gaps.map(t=>t.label))} can't be checked` : ev.level===0? `Everything is inside the ${d.name}'s limits` : drv? `${PART[drv.id]||drv.title} ${ev.level<2? (/s$/.test(PART[drv.id]||"")? "are" : "is")+" worth watching" : "driving status"}` : "";
  const when = isNow? `Now, ${fmtTime(s.t,tz)}` : `${fmtDay(s.t,tz)} ${fmtTime(s.t,tz)}`;
  const T = id => ev.tiles.find(t=>t.id===id);
  const read = t => { const long = String(t.val).length>5 && !t.unit; return `<div><b class="num${/^[\d~—+.,−-]+$/.test(t.val)? "" : " txt"}">${t.val}</b>${t.unit?`<i>${t.unit}</i>`:""}<span>${t.label}${t.id==="wind"? ` at ${S.set.alt} ft` : t.id==="gust"? (t.val==="—"? "" : t.est? ` at ${S.set.alt} ft, estimated${t.ground? `; ${t.sub}` : ""}` : " at ground") : t.id==="temp"? " at ground" : ""}</span></div>`; };
  const lead = drv && T(drv.id) || (state===-1? ev.gaps[0] : T("gust")), mate = T(MATE[lead.id]||"wind");
  const items = ev.reasons.slice(0,6).map(r=>`<li data-l="${r.l}"><span>${esc(r.title)}${r.l===2 && r.risk? `<small>${esc(r.risk)}</small>` : ""}</span></li>`)
    .concat(state===-1 && !wait || (gap&&!wait)? ev.gaps.map(t=>`<li data-l="-1"><span>${t.label}<q>: ${esc(t.calc.why)}</q></span></li>`) : []);
  const from = isNow? 0 : S.sel, age = (Date.now()-S.loadedAt)/60e3;
  const vd = $("verdict"); vd.dataset.l = state;
  vd.innerHTML = `<div class="dec-h">${ic(wait? "load" : LICON[state], wait? "spin" : "")}<div><h2>${title}</h2><p>${esc(sub)}</p></div></div>
    ${age>STALE_MIN? `<p class="oldwx">${ic("warn")}<span>This weather is ${age<120? r0(age)+" minutes" : r0(age/60)+" hours"} old. Check the internet connection.</span></p>` : ""}
    ${S.wx.backup? `<p class="oldwx">${ic("cloud")}<span>Backup weather from the National Weather Service. ${WHY[S.wx.backup.why]}</span></p>` : ""}
    <div class="reads">${read(lead)}${mate? read(mate) : ""}</div>
    ${items.length? `<ul class="why">${items.join("")}</ul>` : ""}
    ${ev.tip? `<p class="note">${ev.tip}</p>` : ""}
    <div class="win">${ic("clock")}<span><span class="num">${when}</span> · ${windowAfter(from, ev.level>=2)}</span></div>`;

  // Cards. Wind and gusts live in Wind by height, under the picture.
  $("grid").innerHTML = ev.tiles.filter(t=>t.id!=="wind" && t.id!=="gust").map(t=>`<button class="card tile" data-l="${t.l}" data-id="${t.id}" aria-label="${t.label}: ${t.val} ${t.unit}. ${esc(t.sub)}. Why this result?">${ic(t.id)}<span class="lab">${t.label}</span><span class="q" aria-hidden="true">?</span><span class="val num">${t.val}${t.unit?`<small>${t.unit}</small>`:""}</span><span class="sub">${esc(t.sub||"")}</span></button>`).join("");

  // Hours, scene and comparison all read this same evaluation
  const nowEv = isNow? ev : evaluate(S.wx.cur, true);
  drawHours(ev, nowEv, stat);

  // Scene
  const base = DRONES.find(x=>x.id===d.id), dock = base.tag.startsWith("Dock")? base.tag : "";
  $("scName").textContent = d.name; $("scDock").textContent = dock? "with "+dock : base.tag==="Indoor"? "Built for indoor flights" : "Field launch";
  picture($("wxBg"), "wx-bg-"+(dock==="Dock 3"? "dock3" : dock==="Dock 2"? "dock2" : "field"), "bg");
  const box = window.SCENES && SCENES.wx.ac[d.id]; if(box) picture($("wxAc"), "ac-"+d.id, "ac", `left:${box.x*100}%;top:${box.y*100}%;width:${box.w*100}%;height:${box.h*100}%`);
  drawWind(ev, dock, box); if(CMP) drawCompare(ev, stat);

  const mins = (Date.now()-S.loadedAt)/60e3, u = $("upd"), old = mins>STALE_MIN; u.classList.toggle("stale", old); u.textContent = `Updated ${fmtTime(S.loadedAt)}${old? `, ${r0(mins)} min old` : ""}`;
  $("locName").textContent = S.loc.name || `${S.loc.lat.toFixed(3)}, ${S.loc.lon.toFixed(3)}`;
  const A = ev.air;
  $("foot").innerHTML = `<nav><button class="btn2" id="airBtn" data-l="${A.val==="…"? "" : A.l}">${ic(A.l===0? "ok" : "air")}Airspace: ${esc(A.val==="…"? "checking" : A.val.charAt(0).toLowerCase()+A.val.slice(1))}</button>${S.air && !S.air.tfr.ok? `<a class="btn2" href="https://tfr.faa.gov/tfr3/?page=list" target="_blank" rel="noopener">Check TFRs</a>` : ""}<a class="btn2" href="https://notams.aim.faa.gov/notamSearch/" target="_blank" rel="noopener">Check NOTAMs</a></nav>Weather: ${S.wx.backup? "" : "Open-Meteo, "}National Weather Service. Airspace: FAA${S.air && S.air.tfr.ok? `, TFRs as of ${tfrWhen(S.air.tfr.at)}` : ""}.<br>A planning aid. The pilot in command makes the final call.`;
  fitScreen();
}

/* One-screen view: when the status card has more to say, trim the weather cards, then its own secondary lines, one step at a time. Reasons always stay. */
function fitScreen(){ const pg = $("pgWx"), v = $("verdict"); if(!oneScreen.matches || pg.hidden){ pg.dataset.fit = 0; return; } for(let n=0;n<=5;n++){ pg.dataset.fit = n; if(v.scrollHeight<=v.clientHeight+1) break; } }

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
$("foot").addEventListener("click", e=>{ if(e.target.closest("#airBtn") && lastEval) airInfo(lastEval.air); });

const tfrWhen = t => `${fmtDay(t)===fmtDay(Date.now())? "" : fmtDay(t)+" "}${fmtTime(t)}`;
/* What the app checked, and what it can't. "All clear" needs every FAA check to load and find nothing. NOTAMs are always the pilot's to check. */
function airInfo(t){
  const A = S.air, row = (ok,name,text,link)=>`<div class="ck" data-ok="${ok}">${ic(ok? "ok" : "warn")}<div><b>${name}</b><p>${text}</p>${link||""}</div></div>`;
  $("tsTitle").textContent = "Airspace";
  if(!A) $("tsBody").innerHTML = `<p class="note">Checking FAA data for this spot.</p>`;
  else { const ids = A.airports.map(a=>a.id);
    $("tsBody").innerHTML = `<div class="res"><b>${t.val}</b></div>${t.detail.length? `<ul class="why airw">${A.items.slice().sort((a,b)=>b.l-a.l).map(i=>`<li data-l="${i.l}"><span>${esc(i.t)}</span></li>`).join("")}</ul>` : ""}<h3>Check yourself</h3>
      ${row(false,"NOTAMs",ids.length? `Not part of this check. Search for ${esc(listAnd(ids))}, the closest public airports.` : "Not part of this check. Search for the airports closest to you.",`<a class="btn2" href="https://notams.aim.faa.gov/notamSearch/" target="_blank" rel="noopener">Check NOTAMs</a>`)}
      ${A.tfr.ok? "" : row(false,"Temporary flight restrictions","The FAA list isn't available in the app right now. Look for your area on the FAA site.",`<a class="btn2" href="https://tfr.faa.gov/tfr3/?page=list" target="_blank" rel="noopener">Check TFRs</a>`)}
      <h3>Checked by the app</h3>${A.groups.filter((g,i)=>i<3 || g[1]).map(([n,ok],i)=>row(ok,n, !ok? "FAA data didn't load, so this wasn't fully checked." : (A.items.length? "Checked. Anything found is listed above." : "None found at this spot.")+(i<3 && Date.now()-A.oldest>2*HOUR? ` FAA maps from ${tfrWhen(A.oldest)}.` : "")+(i===3? ` FAA list from ${tfrWhen(A.tfr.at)}. It updates once a day, so newer ones won't show.${A.tfr.wide? ` It also has ${A.tfr.wide} nationwide notices that aren't tied to a spot.` : ""}` : ""))).join("")}`; }
  openSheet("tileSheet");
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
function refreshRing(){ const L = S.loc; if(!L) return; getRing(L.lat, L.lon, S.set.hold, S.set.disc).then(r=>{ if(S.loc===L){ S.ring = r.v; S.ringAt = r.at; render(); } }).catch(()=>{ if(S.loc===L){ S.ring = null; render(); } }); }
async function loadAll(fresh){
  const L = S.loc; if(!L) return; const seq = ++loadSeq;
  if(fresh){ omWait = 0; endCompare(true); S.wx = S.ring = S.nws = S.air = null; verdictWait("Checking…","Loading live conditions","load"); $("grid").innerHTML = ""; $("locName").textContent = L.name || "Locating…"; }
  const live = ()=> seq===loadSeq && S.loc===L; S.busy = true;
  const b0 = fetchNWS(L.lat, L.lon), old = () => !S.wx || Date.now()-S.loadedAt>STALE_MIN*6e4;
  getWeather(L.lat, L.lon).then(w=>{ if(!live()) return; keepHours(w.v); S.loadedAt = w.at; render(); })
    .catch(async e=>{ const why = e.message==="HTTP 429"? "limit" : "down";
      // The last update stands for its first half hour. After that, or with none, the National Weather Service takes over until the main source answers again.
      if(live() && (old() || S.wx.backup)) try{ const w = await fetchBackup(L.lat, L.lon, await b0, why); if(live()){ keepHours(w); S.loadedAt = Date.now(); render(); } return; }catch(_){}
      if(!live()) return; if(S.wx){ toast("Couldn't refresh. Showing the last update."); return render(); }
      if(navigator.onLine===false) verdictWait("No connection","This device is offline.","gap"); else verdictWait("Weather isn't loading", (why==="limit"? "The weather source has reached its daily limit" : "The weather source isn't answering")+", and the backup didn't load.","gap"); });
  // A storm scan that can't be renewed stops counting after half an hour, so an old one can't read as clear
  const a = getRing(L.lat, L.lon, S.set.hold, S.set.disc).then(r=>{ if(live()){ S.ring = r.v; S.ringAt = r.at; render(); } }).catch(()=>{ if(live() && S.ring && Date.now()-S.ringAt>STALE_MIN*6e4){ S.ring = null; render(); } });
  const b = b0.then(n=>{ if(live()){ S.nws = n; render(); } return n; }).catch(()=>null);
  Promise.all([a,b]).then(()=>{ if(live()){ S.busy = false; render(); } });
  b.then(n=>live()? fetchAirspace(L.lat, L.lon, n&&n.state) : null).then(x=>{ if(live() && x){ S.air = x; render(); if(x.checked<x.total) setTimeout(()=>{ if(live()) fetchAirspace(L.lat, L.lon, x.state).then(y=>{ if(live()){ S.air = y; render(); } }).catch(()=>{}); }, 75e3); } }).catch(()=>{ if(live()){ S.air = {items:[], checked:0, total:8, groups:[["No-fly zones and restricted areas",false],["Controlled airspace",false],["Stadiums",false],["Temporary flight restrictions",false]], tfr:{ok:false}, airports:[]}; render(); } });
  // Left open all day, these would otherwise be read once and never again
  const due = (k,h) => !(S[k+"At"] > Date.now()-h*HOUR);
  if(S.kp==null || S.kp==="x" || fresh || due("kp",.5)) fetchKp().then(k=>{ S.kp = k; S.kpAt = Date.now(); render(); }).catch(()=>{ if(typeof S.kp!=="number"){ S.kp = "x"; render(); } });
  if(!S.tle || due("tle",12)) fetchTLE().then(t=>{ S.tle = t.length? t : "x"; S.tleAt = Date.now(); render(); }).catch(()=>{ if(!S.tle) S.tle = "x"; render(); });
}
$("verdict").addEventListener("click", e=>{ if(e.target.closest("#retry") && S.loc) loadAll(true); });
setInterval(()=>{ if(document.visibilityState==="visible") loadAll(false); }, 5*60e3);
/* One-screen desktop view, made to be left up. Someone else's picked hour must not be read as the weather now, so it goes back to now when nobody has touched it. */
const IDLE_MIN = 5;
let touched = Date.now(); for(const k of ["pointerdown","pointermove","keydown","wheel"]) addEventListener(k, ()=>{ touched = Date.now(); }, {passive:true, capture:true});
const idle = () => Date.now()-touched > IDLE_MIN*60e3;
setInterval(()=>{ if(!oneScreen.matches || $("pgWx").hidden || !S.wx || !idle()) return; closeSheets(); if(CMP || S.sel!=null){ endCompare(true); S.sel = null; render(false); } }, 15e3);
setInterval(()=>{ if(document.visibilityState==="visible" && idle()) checkUpdate(); }, 30*60e3);
document.addEventListener("visibilitychange", ()=>{ if(document.visibilityState==="visible" && (!S.wx || Date.now()-S.loadedAt>3*60e3)) loadAll(false); });
