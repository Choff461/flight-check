"use strict";
/* LiDAR tab. Every value comes from l3Plan() in lidar-core.js. The panel, the copy text and the change list all read the same rows. */
let L3P = null, l3Shown = null;
const L3_MODE = {acc:"DJI's tested setup. Use it when you'll measure from the scan.", det:"More points and more angles, slightly less accurate. For scans you mainly look at."};
const L3_GROUPS = [["Route","Route"],["Payload settings","Payload"],["Route settings","Route settings"],["Advanced","Advanced"]];
const l3Max = () => L3.job==="line"? L3_H.indexOf(400) : L3_H.length-1;
const l3Key = () => ({job:L3.job, h:L3.h, pri:L3.pri});
const l3Ref = () => L3.job==="line"? "above the line" : "above ground";
const l3AltRow = rows => rows.find(r=>/^(Route altitude|Follow altitude|Height above line)$/.test(r.k));

$("l3job").innerHTML = L3_JOBS.map(j=>`<option value="${j.id}">${esc(j.name)}</option>`).join("");

/* What is different between two sets of active settings: changed values, plus rows that came or went. */
function l3Diff(a, b){
  const A = new Map(a.map(r=>[r.k,r.v])), B = new Map(b.map(r=>[r.k,r.v])), out = [];
  b.forEach(r=>{ if(!A.has(r.k)) out.push({k:r.k, to:r.v}); else if(A.get(r.k)!==r.v) out.push({k:r.k, from:A.get(r.k), to:r.v}); });
  a.forEach(r=>{ if(B.has(r.k)) return;
    // Pilot 2 renames the height field when Altitude mode changes: that is one change, not two
    const now = l3AltRow([r]) && out.find(d=>l3AltRow([d]) && d.from==null && !d.gone); if(now) now.was = r.k; else out.push({k:r.k, from:r.v, gone:true}); });
  return out;
}
function renderL3(){
  const P = l3Plan(L3.job, L3.h, L3.pri), line = L3.job==="line", prev = l3Shown, now = l3Key(); L3P = P;
  const switched = prev && (prev.key.job!==now.job || prev.key.pri!==now.pri), same = prev && !switched && prev.key.h===now.h, diff = prev? l3Diff(prev.rows, P.rows) : [];
  l3Rows = P.rows; l3Nums = P.nums;
  $("l3job").value = L3.job; $("l3hLab").textContent = line? "Height above the line" : "Flight height above ground";
  const inp = $("l3h"); if(document.activeElement!==inp) inp.value = L3.h; const i = L3_H.indexOf(L3.h), sl = $("l3slider"); sl.max = l3Max(); sl.value = i; sl.setAttribute("aria-valuetext", L3.h+" ft"); sl.style.setProperty("--p", (100*i/l3Max())+"%");
  $("l3minus").disabled = i<=0; $("l3plus").disabled = i>=l3Max();
  $("l3pri").classList.toggle("off", line); document.querySelectorAll("#l3pri button").forEach(b=>{ const on = !line && b.dataset.p===L3.pri; b.setAttribute("aria-checked", on); b.disabled = line; });
  $("l3warn").innerHTML = P.warns.map(w=>`<div class="warn">${ic("warn")}<span>${esc(w.t)}</span></div>`).join(""); $("l3warn").hidden = !P.warns.length;

  // Numbers
  const N = l => P.nums.find(n=>n.label===l), cards = [["Swath","Swath","swath"],["Point density","Density","dots"],["Photo detail","Photo pixel size","pic"]];
  $("l3nums").innerHTML = cards.map(([l,t,k])=>{ const n = N(l); return `<button class="card stat" data-n="${l}" aria-label="${t}: ${n.val} ${n.unit}, ${esc(n.sub)}. What is this?">${ic(k)}<span class="l">${t}<span class="q" style="width:20px;height:20px;font-size:12px" aria-hidden="true">?</span></span><span class="v num">${n.val}<small>${n.unit}</small></span><span class="s">${l==="Swath" && P.job.side!=null? "Lines "+n.sub : esc(n.sub[0].toUpperCase()+n.sub.slice(1))}</span></button>`; }).join("");

  // Panel
  const changed = new Set(diff.filter(d=>!d.gone).map(d=>d.k)), hot = switched || (prev && !same);
  const alt = l3AltRow(P.rows), mode = P.rows.find(r=>r.k==="Altitude mode");
  const top = $("l3rows").scrollTop;
  $("l3rows").innerHTML = L3_GROUPS.map(([g,name])=>{ const rs = P.rows.map((r,i)=>[r,i]).filter(x=>x[0].g===g); return rs.length? `<h3 data-g="${name}">${name}</h3><dl>${rs.map(([r,i])=>`<div class="sr-row${hot && changed.has(r.k)? " chg" : ""}"><dt>${esc(r.k)}</dt><dd class="num">${esc(r.v)}</dd><button class="qb" data-q="${i}" aria-label="About ${esc(r.k)}"><span class="q">?</span></button></div>`).join("")}</dl>${g==="Route settings"? `<p class="ref"><b>Two different heights.</b> The calculator's ${L3.h} ft is the height ${l3Ref()}. Pilot 2 measures its <b>${esc(alt.k)}</b> ${mode? (mode.v==="Relative to Takeoff"? "from where the drone took off" : "from what the LiDAR sees below") : "from the highest wire"}. ${mode && mode.v==="Relative to Takeoff"? "They match only when the ground is level with your takeoff spot." : ""}</p>` : ""}` : ""; }).join("")
    + `<div class="ba"><div><b>Before:</b> RTK shows FIX, DJI's CFexpress card is in, obstacle sensing is on.</div><div><b>After:</b> Wait 60 seconds after landing before powering off or pulling the card.</div></div>`;
  $("l3rows").scrollTop = top;
  if(!$("l3jump").children.length) $("l3jump").innerHTML = L3_GROUPS.map(g=>`<button data-j="${g[1]}">${g[1]}</button>`).join(""); l3Spy();

  // Say what a new scan type or mode really changed, from the same rows
  if(switched){ const e = $("l3diff"), what = prev.key.job!==now.job? P.job.name : now.pri==="det"? "Most detail" : "Best accuracy"; e.hidden = false;
    e.innerHTML = diff.length? `<b>${esc(what)} changed ${diff.length} setting${diff.length>1?"s":""}.</b> ${diff.slice(0,4).map(d=>d.gone? `${esc(d.k)} no longer used` : d.was? `${esc(d.was)} is now called ${esc(d.k)} (${esc(d.to)})` : `${esc(d.k)}: ${d.from!=null? esc(d.from)+" → " : ""}${esc(d.to)}`).join("; ")}${diff.length>4? `; and ${diff.length-4} more, highlighted below` : ""}.` : `<b>No settings changed.</b> At this height, ${esc(what)} only changes the guidance.`; }
  else if(!same) $("l3diff").hidden = true;

  l3Shown = {key:now, rows:P.rows.slice()};
  $("l3Tag").textContent = "One 80° pass, not to scale";
  picture($("l3Bg"), "ld-bg-"+L3.job, "bg"); l3Place();
}
function l3Set(k, v){ if(L3[k]===v) return; L3[k] = v; if(L3_H.indexOf(L3.h)>l3Max()) L3.h = L3_H[l3Max()]; store.set("l3", {job:L3.job, h:L3.h, pri:L3.pri}); renderL3(); }
const l3Step = d => l3Set("h", L3_H[Math.max(0, Math.min(l3Max(), L3_H.indexOf(L3.h)+d))]);

$("l3job").addEventListener("change", e=>l3Set("job", e.target.value));
$("l3pri").addEventListener("click", e=>{ const b = e.target.closest("button"); if(b && !b.disabled) l3Set("pri", b.dataset.p); });
$("l3pri").addEventListener("keydown", e=>{ if(/^Arrow/.test(e.key) && L3.job!=="line"){ e.preventDefault(); l3Set("pri", L3.pri==="acc"? "det" : "acc"); document.querySelector(`#l3pri [data-p=${L3.pri}]`).focus(); } });
$("l3slider").addEventListener("input", e=>l3Set("h", L3_H[+e.target.value]));
$("l3minus").addEventListener("click", ()=>l3Step(-1)); $("l3plus").addEventListener("click", ()=>l3Step(1));
{ const f = $("l3h"), go = ()=>{ const v = parseFloat(f.value); if(isFinite(v)){ const near = L3_H.slice(0, l3Max()+1).reduce((a,b)=>Math.abs(b-v)<Math.abs(a-v)? b : a); if(near!==v) toast(`Set to ${near} ft, the closest step`); l3Set("h", near); } f.value = L3.h; };
  f.addEventListener("change", go); f.addEventListener("focus", ()=>f.select()); f.addEventListener("keydown", e=>{ if(e.key==="Enter") f.blur(); if(e.key==="ArrowUp"||e.key==="ArrowDown"){ e.preventDefault(); l3Step(e.key==="ArrowUp"? 1 : -1); f.value = L3.h; } }); }

function l3Info(title, big, unit, lines){ $("tsTitle").textContent = title; $("tsBody").innerHTML = (big!==""? `<div class="res"><b class="num">${esc(String(big))}${unit?`<small>${unit}</small>`:""}</b></div>` : "") + lines.map(x=>Array.isArray(x)? `<h3>${esc(x[0])}</h3><p>${esc(x[1])}</p>` : `<p style="margin-bottom:8px">${esc(x)}</p>`).join(""); openSheet("tileSheet"); }
$("l3rows").addEventListener("click", e=>{ const b = e.target.closest("[data-q]"); if(b){ const r = l3Rows[+b.dataset.q]; l3Info(r.k, r.v, "", [["What it is", L3_WHAT[r.k]||""], ["Why this setting", r.why]]); } });
$("l3hQ").addEventListener("click", ()=>l3Info(L3.job==="line"? "Height above the line" : "Flight height", L3.h, "ft", [["What it is", "How high the drone flies during the scan."], ["How to pick", "Lower gives more points and sharper photos, but takes longer to cover the area. Stay at least 66 ft above the tallest thing you're scanning."], ["How it differs from Pilot 2", "This number is height above what you're scanning. Pilot 2's Altitude mode decides what its own height is measured from."]]));
$("l3priQ").addEventListener("click", ()=>l3Info("Accuracy or detail", L3.job==="line"? "" : L3.pri==="det"? "Most detail" : "Best accuracy", "", (L3.job==="line"? [["Power lines", "Power lines use one setup, so the mode doesn't change anything."]] : []).concat([["Best accuracy", "The settings DJI's accuracy numbers are based on. Use it any time you'll measure from the scan or compare it to a model."], ["Most detail", "Packs in more points and scans from more angles, so it shows more of the sides. DJI says it is a little less accurate. Good for a scan you mainly want to look at."]])));
$("l3nums").addEventListener("click", e=>{ const b = e.target.closest("[data-n]"); if(b){ const n = l3Nums.find(x=>x.label===b.dataset.n); l3Info(n.label, n.val, n.unit, n.detail); } });

/* Jump tabs follow the scroll, and move it */
function l3Spy(){ const box = $("l3rows"), hs = [...box.querySelectorAll("h3")], lim = box.scrollHeight>box.clientHeight+4? box.scrollTop+30 : -1; let cur = hs[0]; if(lim>=0){ hs.forEach(h=>{ if(h.offsetTop<=lim) cur = h; }); if(box.scrollTop+box.clientHeight>=box.scrollHeight-4) cur = hs[hs.length-1]; } $("l3jump").querySelectorAll("button").forEach(b=>b.classList.toggle("on", cur && b.dataset.j===cur.dataset.g)); }
$("l3rows").addEventListener("scroll", l3Spy, {passive:true});
$("l3jump").addEventListener("click", e=>{ const b = e.target.closest("button"); if(!b) return; const h = $("l3rows").querySelector(`h3[data-g="${b.dataset.j}"]`), box = $("l3rows"); if(box.scrollHeight>box.clientHeight+4) box.scrollTo({top:h.offsetTop, behavior:reduced.matches?"auto":"smooth"}); else window.scrollTo({top:h.getBoundingClientRect().top+scrollY-80, behavior:reduced.matches?"auto":"smooth"}); });

/* The whole active setup as text */
function l3CopyText(){
  const P = L3P, mode = P.rows.find(r=>r.k==="Altitude mode"), alt = l3AltRow(P.rows);
  return [`LiDAR setup: M400 with Zenmuse L3`, `Scan type: ${P.job.name}`, L3.job==="line"? "Mode: one setup for power lines" : `Mode: ${L3.pri==="det"? "Most detail" : "Best accuracy"}`, `Flight height: ${L3.h} ft ${l3Ref()} (calculator reference)`,
    `Pilot 2 height reference: ${mode? mode.v : "Height above line, from the highest wire"} (${alt.k} ${alt.v})`, ...L3_GROUPS.flatMap(([g,n])=>["", n, ...P.rows.filter(r=>r.g===g).map(r=>`${r.k}: ${r.v}`)]),
    "", "Estimates for one pass", ...P.nums.map(n=>`${n.label}: ${n.val} ${n.unit} (${n.sub})`), ...(P.warns.length? ["", "Warnings", ...P.warns.map(w=>w.t)] : [])].join("\n");
}
$("l3copy").addEventListener("click", ()=>copyText(l3CopyText(), "Settings copied"));

/* ---------- Scan overlay: drawn from the active plan, over the rendered scene ---------- */
const l3Geo = () => { const c = window.SCENES && SCENES.ld[L3.job]; if(!c) return null; const k = Math.log(L3.h/L3_H[0])/Math.log(L3_H[l3Max()]/L3_H[0]); return Object.assign({H:c.z[0]+(c.z[1]-c.z[0])*k}, c); };
const proj = (P, x, y, z) => { const w = P[8]*x+P[9]*y+P[10]*z+P[11]; return [(P[0]*x+P[1]*y+P[2]*z+P[3])/w, (P[4]*x+P[5]*y+P[6]*z+P[7])/w]; };
function l3Place(){
  const G = l3Geo(), box = $("l3Ac"); if(!G || !SCENES.sprite) return drawScan(performance.now());
  picture(box, "ld-m400l3", "ac"); const p = proj(G.P,0,0,G.H), w = G.spriteW, h = w*16/9/SCENES.sprite.aspect, L = SCENES.sprite.lens;
  box.style.cssText = `position:absolute;left:${(p[0]-w*L[0])*100}%;top:${(p[1]-h*L[1])*100}%;width:${w*100}%;height:${h*100}%;transition:${reduced.matches?"none":"top .18s ease-out"}`; box.querySelectorAll("img").forEach(i=>i.style.cssText = "inset:0;width:100%;height:100%");
  drawScan(performance.now());
}
function drawScan(t){
  if($("pgL3").hidden || !L3P) return; const c = fitCanvas($("l3Cv")), G = l3Geo(); if(!c || !G) return; const {g,w,h} = c, col = css("--scan"), at = (x,y,z)=>{ const p = proj(G.P,x,y,z); return [p[0]*w, p[1]*h]; };
  // Same 80 degree fan as the calculator; hit = first surface each ray meets
  const T40 = Math.tan(rad(40)), prof = G.prof, zAt = x => { if(x<=prof[0][0]) return prof[0][1]; for(let i=1;i<prof.length;i++) if(x<=prof[i][0]){ const a=prof[i-1], b=prof[i]; return a[1]+(b[1]-a[1])*(x-a[0])/((b[0]-a[0])||1); } return prof[prof.length-1][1]; };
  const hit = k => { let lo = 0, x = 0, z = 0; const n = 60; for(let i=1;i<=n;i++){ const s = i/n; x = k*T40*G.H*s; z = G.H*(1-s); if(z<=zAt(x)) return [x, zAt(x)]; } return [x, 0]; };
  const N = 72, line = []; for(let i=0;i<=N;i++) line.push(hit(i/N*2-1)); const L = at(0,0,G.H), S2 = line.map(p=>at(p[0],0,p[1]));
  // neighbouring flight lines, spaced by the calculator's own overlap
  const half = T40*G.H, side = L3P.job.side, dx = side==null? null : 2*half*(1-side/100);
  if(dx){ g.setLineDash([7,6]); g.lineWidth = 1.6; for(let k=-3;k<=3;k++){ const x = k*dx; if(Math.abs(x)>half*1.9 || (dx<half*.25 && Math.abs(k)>2)) continue; const a = at(x,-half*.55,Math.min(zAt(x)+.02,.6)), b = at(x,half*.9,.02); g.strokeStyle = hexA(col, k? .5 : .85); g.beginPath(); g.moveTo(a[0],a[1]); g.lineTo(b[0],b[1]); g.stroke(); } g.setLineDash([]); }
  // fan
  const gr = g.createLinearGradient(L[0],L[1],L[0],Math.max(...S2.map(p=>p[1]))); gr.addColorStop(0, hexA(col,.42)); gr.addColorStop(1, hexA(col,.1));
  g.beginPath(); g.moveTo(L[0],L[1]); S2.forEach(p=>g.lineTo(p[0],p[1])); g.closePath(); g.fillStyle = gr; g.fill();
  g.lineWidth = 1; g.strokeStyle = hexA(col,.5); for(let i=0;i<=N;i+=8){ g.beginPath(); g.moveTo(L[0],L[1]); g.lineTo(S2[i][0],S2[i][1]); g.stroke(); }
  // points on the surface: more when the calculator's density is higher
  const rows = 9, n = Math.round(26+34*Math.min(1.6, Math.log10(1+L3P.ft2)/1.6)); g.fillStyle = col;
  for(let r=0;r<rows;r++) for(let i=0;i<n;i++){ const j = Math.sin(r*91.7+i*37.3)*.5, q = hit(((i+.5+j*.7)/n)*2-1), y = (r-rows/2+j*.6)*half*.075, p = at(q[0],y,q[1]); g.globalAlpha = .3+.6*Math.abs(Math.sin(i*1.3+r*2.1+(reduced.matches?0:t*.002))); g.fillRect(p[0]-1,p[1]-1,2.1,2.1); } g.globalAlpha = 1;
  // the scan line, and the moving beam
  g.beginPath(); S2.forEach((p,i)=>i? g.lineTo(p[0],p[1]) : g.moveTo(p[0],p[1])); g.lineWidth = 6; g.strokeStyle = hexA(col,.22); g.stroke(); g.lineWidth = 2.4; g.strokeStyle = col; g.stroke();
  if(!reduced.matches){ const b = S2[Math.round((Math.sin(t*.0023)*.5+.5)*N)]; g.beginPath(); g.moveTo(L[0],L[1]); g.lineTo(b[0],b[1]); g.lineWidth = 2; g.strokeStyle = hexA(col,.95); g.stroke(); }
  // dimensions, in the calculator's numbers
  const crop = Math.max(0, (w-$("l3Scene").clientWidth)/2); // phones and narrow windows show only the middle of the frame
  const tag = (s,x,y)=>{ g.font = '700 14px "Segoe UI",system-ui,sans-serif'; const m = g.measureText(s).width+18; x = Math.max(crop+m/2+8, Math.min(w-crop-m/2-8, x)); y = Math.max(16, Math.min(h-16, y)); g.fillStyle = css("--glass"); g.strokeStyle = css("--glass-line"); g.lineWidth = 1; g.beginPath(); g.roundRect(x-m/2,y-13,m,26,8); g.fill(); g.stroke(); g.fillStyle = css("--glass-ink"); g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(s,x,y+.5); };
  const a = at(-half,-half*.5,0), b = at(half,-half*.5,0); g.strokeStyle = css("--glass-ink"); g.lineWidth = 1.6; g.beginPath(); g.moveTo(a[0],a[1]); g.lineTo(b[0],b[1]); [a,b].forEach(p=>{ g.moveTo(p[0],p[1]-6); g.lineTo(p[0],p[1]+6); }); g.stroke();
  tag(`${Math.round(L3P.swath)} ft swath`, (a[0]+b[0])/2, (a[1]+b[1])/2+4);
  if(dx && dx/half>.3){ const p = at(dx,half*.3,0); tag(`${Math.round(L3P.swath*(1-side/100))} ft between lines`, p[0]+w*.17, p[1]); }
  tag(`${L3.h} ft`, Math.min(w-40, L[0]+ w*G.spriteW*.34), L[1]+18);
}
