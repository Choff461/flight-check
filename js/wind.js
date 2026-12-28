"use strict";
/* Weather tab: hour timeline, dock and flight-height wind, and the two-hour comparison.
   Every status and reading comes from evaluate() in weather-core.js. Nothing here judges the weather. */

/* ---------- Time ---------- */
let CMP = null;                      // {a, b}: hour indexes, null = now. b is undefined until a second hour is picked
let SPOT = store.get("spot","flight")==="ground"? "ground" : "flight";
const HOUR = 36e5;
const at = i => i==null? S.wx.cur : S.wx.hours[i];
const stamp = i => { const s = at(i), tz = S.wx.tz; return `${i==null? "Now, " : ""}${fmtDay(s.t,tz)} ${fmtTime(s.t,tz)}`; };
const badge = st => `<span class="stt" data-l="${st.l}">${ic(st.wait? "load" : LICON[st.l], st.wait? "spin" : "")}${st.title}</span>`;

/* New data can start an hour later than the old. Keep the same clock hours selected, not the same positions. */
function keepHours(w){
  const old = S.wx, move = i => { if(i==null || !old) return i==null? null : -1; const t = old.hours[i].t; return w.hours.findIndex(h=>h.t===t); };
  if(old && S.sel!=null){ const n = move(S.sel); if(n<0){ S.sel = null; if(!CMP) toast("That hour has passed. Showing now."); } else S.sel = n; }
  if(CMP){ const a = move(CMP.a), b = CMP.b===undefined? undefined : move(CMP.b); if(a===-1 || b===-1){ CMP = null; S.sel = null; cmpShell(); toast("One of those hours has passed, so the comparison closed."); } else CMP = {a, b}; }
  S.wx = w;
}
function pickHour(i){                 // -1 = now
  if(!S.wx) return; const n = S.wx.hours.length, v = i<0? null : Math.min(n-1, i);
  if(CMP){ if(CMP.b===undefined && v===CMP.a) return; if(CMP.b===v) return; CMP.b = v; } else if(v===S.sel) return;
  S.sel = v; render(false);
}

/* ---------- Timeline ---------- */
/* Slots are whole hours since the block holding "now", taken from each timestamp, so blocks and labels share one scale. */
const slotOf = t => Math.round((t - S.wx.hours[0].t)/HOUR) + 1;
function drawHours(ev, nowEv, stat){
  const H = S.wx.hours, tz = S.wx.tz, n = H.length? slotOf(H[H.length-1].t)+1 : 1, isNow = S.sel==null, A = CMP && CMP.a, B = CMP && CMP.b;
  const nowS = statusOf(nowEv, true), g = nowEv.tiles.find(t=>t.id==="gust").val;
  const cell = (x,l,gust,i)=>{ const mk = !CMP? "" : i===A? "1" : B!==undefined && i===B? "2" : ""; return `<div style="--x:${x}" data-l="${l}" data-i="${i==null? -1 : i}"${mk? ' class="mk"' : !CMP && S.sel===i? ' class="sel"' : ""}><b>${gust}</b><u>${mk}</u></div>`; };
  const hourOf = t => +new Intl.DateTimeFormat("en-US",{hour:"numeric",hourCycle:"h23",timeZone:tz||undefined}).format(t);
  $("tl").style.setProperty("--n", n);
  $("tlB").innerHTML = cell(0, nowS.wait? -1 : nowS.l, g, null) + H.map((h,i)=>cell(slotOf(h.t), LV[i].l<2&&LV[i].gap? -1 : LV[i].l, LV[i].gust, i)).join("");
  // Labels, from the same timestamps as the blocks. Now, the last sample and midnight always win; round hours fill the space left.
  const box = $("tlT"), W = box.clientWidth || 320, step = W<620? 6 : 3, end = H[H.length-1], mid = H.find(h=>hourOf(h.t)===0);
  const lab = t => fmtTime(t,tz).replace(":00",""), day = t => `<b>${fmtDay(t,tz)}</b> ${lab(t)}`;
  const want = [{x:0, h:"Now"}]; if(end) want.push({x:slotOf(end.t), h:lab(end.t), end:true, t:end.t}); if(mid && mid!==end) want.push({x:slotOf(mid.t), h:day(mid.t), mid:true});
  H.forEach(h=>{ if(h!==end && h!==mid && hourOf(h.t)%step===0) want.push({x:slotOf(h.t), h:lab(h.t)}); });
  const placed = [], put = k => { box.innerHTML = `<span>${k.h}</span>`; k.w = box.firstChild.offsetWidth; k.l = Math.max(0, Math.min(W-k.w, (k.x+.5)/n*W-k.w/2)); return placed.every(p=>k.l>=p.l+p.w+8 || k.l+k.w+8<=p.l); };
  want.forEach(k=>{ if(put(k)) placed.push(k); });
  // No room for midnight means the day has to be said at the end instead
  const E = placed.find(k=>k.end); if(E && !placed.some(k=>k.mid)){ E.h = day(E.t); for(let i=placed.length-1;i>=0;i--) if(placed[i]===E) placed.splice(i,1); put(E); for(let i=placed.length-1;i>0;i--) if(placed[i].l+placed[i].w+8>E.l) placed.splice(i,1); placed.push(E); }
  box.innerHTML = placed.sort((p,q)=>p.x-q.x).map(k=>`<i class="${k.mid? "mid" : ""}" style="--x:${k.x}"></i><span data-x="${k.x}"${k.end? ' class="end"' : ""} style="left:${k.l}px">${k.h}</span>`).join("");

  const sl = $("tl"), v = isNow? 0 : S.sel+1, txt = `${stamp(S.sel)}: ${stat.title}`;
  sl.setAttribute("aria-valuemin",0); sl.setAttribute("aria-valuemax",H.length); sl.setAttribute("aria-valuenow",v); sl.setAttribute("aria-valuetext", CMP? `Second hour. ${txt}` : txt); sl.setAttribute("aria-label", CMP? "Second hour to compare" : "Forecast hour");
  $("tlWhen").innerHTML = CMP && B===undefined? `${esc(stamp(A))} pinned. Pick a second hour.` : `<span>${CMP? "Hour 2: " : ""}${esc(stamp(S.sel))}</span>${badge(stat)}`;
  $("nowBtn").disabled = isNow && (!CMP || B!==undefined || A==null);
}
{ const tl = $("tl"); let p = null;   // p: the finger or mouse in progress
  const pick = x => { if(!S.wx) return; const r = $("tlB").getBoundingClientRect(), H = S.wx.hours, n = slotOf(H[H.length-1].t)+1, slot = Math.max(0, Math.min(n-1, Math.floor((x-r.left)/r.width*n)));
    if(!slot) return pickHour(-1); let best = 0; H.forEach((h,i)=>{ if(Math.abs(slotOf(h.t)-slot)<Math.abs(slotOf(H[best].t)-slot)) best = i; }); pickHour(best); };
  // Touch waits to see which way the finger goes: sideways scrubs, up or down scrolls the page and changes nothing.
  tl.addEventListener("pointerdown", e=>{ if(e.button) return; p = {id:e.pointerId, x:e.clientX, y:e.clientY, on:e.pointerType==="mouse"}; if(p.on){ tl.setPointerCapture(p.id); pick(e.clientX); } });
  tl.addEventListener("pointermove", e=>{ if(!p || e.pointerId!==p.id) return; if(!p.on && Math.abs(e.clientX-p.x)>6 && Math.abs(e.clientX-p.x)>Math.abs(e.clientY-p.y)){ p.on = true; try{ tl.setPointerCapture(p.id); }catch(_){} } if(p.on) pick(e.clientX); });
  tl.addEventListener("pointerup", e=>{ if(p && !p.on && Math.hypot(e.clientX-p.x, e.clientY-p.y)<10) pick(e.clientX); p = null; });
  tl.addEventListener("pointercancel", ()=>{ p = null; });
  tl.addEventListener("keydown", e=>{ if(!S.wx) return; const c = S.sel==null? -1 : S.sel, k = {ArrowRight:c+1, ArrowUp:c+1, ArrowLeft:c-1, ArrowDown:c-1, Home:-1, End:999, PageUp:c+6, PageDown:c-6}[e.key]; if(k!==undefined){ e.preventDefault(); pickHour(Math.max(-1,k)); } });
  $("nowBtn").addEventListener("click", ()=>pickHour(-1));
  let w0 = 0; new ResizeObserver(()=>{ const w = tl.clientWidth; if(w && w!==w0){ w0 = w; if(S.wx) render(false); } }).observe(tl);
  let sc = ""; new ResizeObserver(()=>{ const e = $("wxScene"), k = e.clientWidth+"x"+e.clientHeight; if(e.clientWidth && k!==sc){ sc = k; if(S.wx) render(false); } }).observe($("wxScene"));
}

/* ---------- Dock and flight height ---------- */
const fromTxt = d => d==null? "Direction unavailable" : `From ${compass(d)}`;
let FLOW = null;
function drawWind(ev, dock, box){
  const R = ev.at[SPOT], G = ev.at.ground, F = ev.at.flight, alt = S.set.alt, s = snap();
  // Hotspots sit on the picture, so they follow it at any size
  const put = (id, x, y, text, on) => { const b = $(id); b.style.left = x*100+"%"; b.style.top = y*100+"%"; b.lastElementChild.textContent = text; b.setAttribute("aria-pressed", on);
    // Keep the label inside the visible picture on any screen
    const sc = $("wxScene").getBoundingClientRect(), o = b.getBoundingClientRect(), sp = b.lastElementChild, w = sp.offsetWidth, px = o.left-sc.left, py = o.top-sc.top; if(!sc.width) return;
    sp.style.left = Math.max(6-px, Math.min(sc.width-6-w-px, id==="hotFlight"? -34 : -50))+"px";
    if(id==="hotFlight") { const y = Math.min(32, py-50); sp.style.bottom = y+"px"; sp.previousElementSibling.style.height = Math.max(0,y-8)+"px"; } else { const y = Math.min(22, sc.height-50-py); sp.style.top = y+"px"; sp.previousElementSibling.style.height = Math.max(0,y-8)+"px"; } };
  const ac = box || {x:.43,y:.2,w:.44,h:.26}, gp = dock==="Dock 3"? [.325,.72] : dock==="Dock 2"? [.315,.72] : [.42,.79];
  put("hotFlight", ac.x+ac.w*.52, ac.y+ac.h*.3, `At ${alt} ft`, SPOT==="flight"); put("hotGround", gp[0], gp[1], `At the dock`, SPOT==="ground");

  // Two cards, one layout: wind, then gusts. Everything else about them is behind the ? button.
  const n = (l,v)=>`<span><small>${l}</small>${v==null? `<b class="nd">No data</b>` : `<b class="num">${v}<i>mph</i></b>`}</span>`;
  const card = (k,name,w,g,gl)=>`<button class="spot" data-spot="${k}" aria-pressed="${SPOT===k}"><strong>${name}</strong><span class="nums">${n("Wind",w)}${n(gl,g)}</span></button>`;
  const act = document.activeElement, keep = act && act.closest && act.closest("#spots .spot"), k = keep && keep.dataset.spot, sp = $("spots");
  sp.innerHTML = card("ground", `At the dock`, G.wind, G.gust, "Gusts") + card("flight", `At ${alt} ft`, F.wind, F.used, F.est && F.used!=null? "Est. gusts" : "Gusts");
  sp.classList.toggle("long", [G.wind,G.gust,F.wind,F.used].some(v=>v!=null && String(v).length>2)); // 26.9 needs more room than 27
  if(k) sp.querySelector(`[data-spot=${k}]`).focus({preventScroll:true});

  // Compass: the label says where the wind comes from, the arrow where it is going
  const to = R.dir==null? null : R.dir+180, C = $("comp");
  C.innerHTML = `<svg viewBox="0 0 64 64" fill="none" stroke="currentColor" stroke-width="2"><circle cx="32" cy="32" r="29"/><path d="M57 32h-5M12 32H7M32 57v-5" opacity=".6"/><text x="32" y="17" text-anchor="middle" fill="currentColor" stroke="none" font-size="13" font-weight="700">N</text>${to==null? '<path d="M25 34h14" stroke-width="3"/>' : `<g transform="rotate(${to} 32 34)" style="stroke:var(--flow);fill:var(--flow)"><path d="M32 47V27" stroke-width="3.500" stroke-linecap="round"/><path d="M32 20l-6 9.500h12z" stroke-linejoin="round"/></g>`}</svg>${R.dir==null? "No data" : fromTxt(R.dir)}`;
  C.setAttribute("aria-label", R.dir==null? "Wind direction unavailable" : `Wind ${fromTxt(R.dir).toLowerCase()} at ${SPOT==="flight"? "flight height" : "ground level"}, blowing toward ${compass(to)}`); C.dataset.to = to==null? "" : ((to%360)+360)%360;
  FLOW = R.dir==null || R.mph==null? null : {to:rad(to), mph:R.mph, gust:SPOT==="ground"? (G.gmph??R.mph) : R.mph*1.2, cx:SPOT==="flight"? ac.x+ac.w*.4 : gp[0]+.13, cy:SPOT==="flight"? ac.y+ac.h*.72 : gp[1]-.04, r:SPOT==="flight"? .29 : .23, gap:SPOT==="flight"? .06 : .045};
  drawFlow(performance.now());
}
function windInfo(){
  if(!lastEval) return; const {ground:G, flight:F} = lastEval.at, alt = S.set.alt, dir = d => d==null? "Direction unavailable." : `Wind from ${compass(d)} (${r0(d)}°).`, p = x => `<p>${x}</p>`, T = id => lastEval.tiles.find(t=>t.id===id);
  const go = t => `<button class="it" data-why="${t.id}"><span>${t.label}<small>How it was checked against the ${esc(drone().name)}'s limits</small></span><b class="badge" data-l="${t.l}">${t.l<0? "Can't be checked" : t.l===0? "Within limits" : LNAME[t.l]}</b></button>`;
  $("tsTitle").textContent = "Wind by height";
  $("tsBody").innerHTML = `<p class="note">${esc(stamp(S.sel))}</p><div class="lst">${go(T("wind"))}${go(T("gust"))}</div><h3>At the dock</h3>${p(`33 ft above ground. ${dir(G.dir)} This is ${S.sel==null && !S.wx.backup? "the weather model's current reading" : "a forecast"}, not a sensor.`)}<h3>At ${alt} ft</h3>${p(`${alt} ft above ground, worked out from the forecast at 33, 262 and 394 ft. ${dir(F.dir)} Change the height in Limits.`)}${p(F.used==null? "No gust data at this height for this hour." : F.est? "There is no gust forecast this high, so the gust is an estimate: 1.2 times the wind." : "There is no gust forecast this high. The ground gust is stronger than the estimate this hour, so the gust shown is the ground gust.")}<h3>Arrows and source</h3>${p("Arrows point where the wind is going, looking north. They aren't to scale. "+(!S.wx.backup? "Forecast from Open-Meteo." : "Backup forecast from the National Weather Service."+(S.wx.backup.high? ` Wind at height is from an Open-Meteo forecast saved at ${fmtTime(S.wx.backup.high, S.wx.tz)}.` : " It has no wind at height.")))}`;
  openSheet("tileSheet");
}
$("tsBody").addEventListener("click", e=>{ const b = e.target.closest("[data-why]"); if(b && lastEval) explain(lastEval.tiles.find(t=>t.id===b.dataset.why)); });
$("windQ").addEventListener("click", windInfo);
$("windc").addEventListener("click", e=>{ const b = e.target.closest("[data-spot]"); if(b){ SPOT = b.dataset.spot; store.set("spot", SPOT); if(S.wx) render(false); } });

/* Schematic arrows for the active spot. They hold still, arrowheads and all, when motion is off. */
function drawFlow(t){
  const c = fitCanvas($("wxCv")); if(!c || !FLOW) return; const {g,w,h} = c, col = css("--flow"), f = FLOW;
  const ux = Math.sin(f.to), uy = -Math.cos(f.to)*.4, len = Math.hypot(ux,uy), px = -uy/len, py = ux/len; // screen direction and its normal
  const half = w*f.r, wob = Math.min(1, Math.max(0,(f.gust-f.mph)/20))*h*.03 + h*.01, sp = f.mph/27;
  g.lineCap = "round"; g.lineJoin = "round";
  for(let i=0;i<5;i++){
    const off = (i-2)*h*f.gap, ph = i*1.7, L = half*(.74+.26*Math.cos(i*2.1)), P = u => { const a = u*L, b = off + Math.sin(u*3.4+ph)*wob*(1+.5*Math.sin(i)); return [w*f.cx+ux*a+px*b, h*f.cy+uy*a+py*b]; };
    g.beginPath(); for(let k=0;k<=40;k++){ const q = P(k/20-1); k? g.lineTo(q[0],q[1]) : g.moveTo(q[0],q[1]); }
    const a = P(-1), z = P(1), gr = g.createLinearGradient(a[0],a[1],z[0],z[1]); gr.addColorStop(0, hexA(col,0)); gr.addColorStop(.35, hexA(col,.6)); gr.addColorStop(1, hexA(col,.95));
    g.strokeStyle = gr; g.lineWidth = i%2? 1.8 : 2.6; g.stroke();
    if(!reduced.matches){ const u = ((t*.00028*(.35+sp)+i*.37)%1)*2-1; g.beginPath(); for(let k=0;k<=6;k++){ const q = P(Math.min(1,u+k*.025)); k? g.lineTo(q[0],q[1]) : g.moveTo(q[0],q[1]); } g.strokeStyle = hexA(col, .95*(1-u*u)); g.lineWidth = 4; g.stroke(); }
    const y = P(.94), an = Math.atan2(z[1]-y[1], z[0]-y[0]); g.beginPath(); g.moveTo(z[0]-Math.cos(an-.5)*11, z[1]-Math.sin(an-.5)*11); g.lineTo(z[0],z[1]); g.lineTo(z[0]-Math.cos(an+.5)*11, z[1]-Math.sin(an+.5)*11); g.strokeStyle = col; g.lineWidth = 2.6; g.stroke();
  }
}

/* ---------- Compare two hours ---------- */
function cmpShell(){ const on = !!CMP; $("cmp").hidden = !on; $("byH").hidden = on; $("windQ").hidden = on; $("pgWx").classList.toggle("comparing", on); $("cmpGo").innerHTML = on? "Done comparing" : ic("clock")+"Compare hours"; }
function startCompare(){ if(!S.wx) return; CMP = {a:S.sel, b:undefined}; cmpShell(); draw(false); $("cmp").focus({preventScroll:true}); if(innerWidth<900) $("cmp").style.scrollMarginTop = $("hours").offsetHeight+78+"px"; $("cmp").scrollIntoView({block:innerWidth<900? "start" : "nearest", behavior:"instant"}); }
function endCompare(quiet){ if(!CMP) return; if(!quiet) S.sel = CMP.a; CMP = null; cmpShell(); if(!quiet){ render(false); $("cmpGo").focus({preventScroll:true}); } }

/* The same measurement, height and reference at both hours. Differences use the numbers on screen, so they always add up. */
function comparePair(ea, eb){
  const alt = S.set.alt, L = [["Ground gusts","33 ft above ground",ea.at.ground.gust,eb.at.ground.gust,ea.at.ground.gmph-eb.at.ground.gmph],["Ground wind","Sustained, 33 ft above ground",ea.at.ground.wind,eb.at.ground.wind,ea.at.ground.mph-eb.at.ground.mph],[`Wind at ${alt} ft`,"Sustained, above ground",ea.at.flight.wind,eb.at.flight.wind,ea.at.flight.mph-eb.at.flight.mph]]
    .map(([name,ref,a,b,raw])=>({name, ref, a, b, raw:Math.abs(raw), d: a==null||b==null? null : Math.round((b-a)*100)/100}));
  // Mark the biggest change, unless two rows show the same size: then neither is.
  const best = L.filter(x=>x.d!=null && Math.abs(x.d)>=1).sort((p,q)=>Math.abs(q.d)-Math.abs(p.d)); if(best.length && L.filter(x=>x.d!=null).length>1 && (best.length<2 || Math.abs(best[0].d)>Math.abs(best[1].d))) best[0].big = true;
  return L;
}
/* One table: each hour is a column, each reading a row, the change at the end. The 1 and 2 match the marks on the forecast bar. */
function drawCompare(ev, stat){
  const {a, b} = CMP, two = b!==undefined, ea = evaluate(at(a), a==null), sa = statusOf(ea, a==null);
  const why = (e,st)=> e.reasons.length? e.reasons[0].title : st.l===-1? `${listAnd(e.gaps.map(t=>t.label))} can't be checked` : `Everything is inside the ${drone().name}'s limits`;
  const head = (n,i,st)=>`<div class="when" role="columnheader" data-n="${n}"><b><em>${n}</em><span>${esc(stamp(i)).replace(/(\d+:\d+ [AP]M)$/,"<i>$1</i>")}</span></b>${badge(st)}</div>`, cell = (c,x)=>`<div class="${c}" role="cell">${x}</div>`;
  const val = v => v==null? `<b class="nd">No data</b>` : `<b class="num">${v}</b><small>mph</small>`;
  const rows = comparePair(ea, two? ev : ea).map(x=>`<div class="cc${x.big? " big" : ""}${two && x.d==null? " na" : ""}" role="row" data-m="${x.name}"><div class="lb" role="rowheader">${x.name}</div>${cell("v",val(x.a))}${cell("v",two? val(x.b) : "")}${cell("d", !two? "" : x.d==null? "Can't compare" : x.d===0? "Same" : `<b class="num">${x.d<0? "▼" : "▲"} ${Math.abs(x.d)}</b> mph ${x.d<0? "lower" : "higher"}${x.big? "<small>Biggest change</small>" : ""}`)}</div>`).join("");
  const nx = ea.level>=2? improveAt(a==null? 0 : a) : -1, jump = nx>=0 && b!==nx? `<button class="btn" data-act="next">Next improvement: ${esc(stamp(nx))}</button>` : "";
  const h = `<div class="cmp-h"><h3>Compare hours</h3></div><div class="ct" role="table" aria-label="Two hours side by side"><div class="ch" role="row"><div class="lb" role="columnheader"></div>${head(1,a,sa)}${two? head(2,b,stat) : `<div class="when ask" role="columnheader"><b><em>2</em><span>Pick an hour</span></b>on the forecast bar</div>`}<div class="d" role="columnheader">Change</div></div>${rows}
    <div class="cw" role="row"><div class="lb" role="rowheader">Why</div>${cell("y",`<em>1</em><span>${esc(why(ea,sa))}</span>`)}${cell("y",two? `<em>2</em><span>${esc(why(ev,stat))}</span>` : "")}<div class="d" role="cell"></div></div></div>
    ${two? `<p class="note">${a===b? "Both are the same hour. Pick" : "To change hour 2, pick"} another hour on the forecast bar.</p>` : ""}${jump}`;
  const act = document.activeElement, k = act && act.closest && act.closest("#cmp [data-act]"), name = k && k.dataset.act; $("cmp").innerHTML = h; if(name){ const f = $("cmp").querySelector(`[data-act=${name}]`); (f||$("cmp")).focus({preventScroll:true}); }
}
$("cmpGo").addEventListener("click", ()=>CMP? endCompare() : startCompare());
$("cmp").addEventListener("click", e=>{ const b = e.target.closest("[data-act]"); if(b){ const a = CMP.a; pickHour(improveAt(a==null? 0 : a)); } });
cmpShell();
