"use strict";
/* Shared by all three tabs: icons, theme, sheets, scene images, canvas set-up. */
const ic = (n, cls) => `<svg class="ic ${cls||""}" aria-hidden="true"><use href="#i-${n}"/></svg>`;
const reduced = matchMedia("(prefers-reduced-motion:reduce)");
const css = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
const theme = () => document.documentElement.dataset.theme;
const onTheme = [];

function setTheme(t){
  document.documentElement.dataset.theme = t; store.set("theme", t);
  document.querySelector('meta[name="theme-color"]').content = css("--bg2");
  document.querySelectorAll("[data-theme-set]").forEach(b=>b.setAttribute("aria-pressed", b.dataset.themeSet===t));
  onTheme.forEach(f=>f());   // canvases read their colours again; nothing is recalculated or reset
}
$("theme").addEventListener("click", e=>{ const b = e.target.closest("[data-theme-set]"); if(b) setTheme(b.dataset.themeSet); });

/* Sheets */
let sheetFrom = null;
function openSheet(id){ closeSheets(); sheetFrom = document.activeElement; const s = $(id); s.classList.add("on"); s.scrollTop = 0; $("scrim").classList.add("on"); const x = s.querySelector("[data-close]"); setTimeout(()=>{ if(s.classList.contains("on")) x.focus({preventScroll:true}); }, 30); }
function closeSheets(){ const on = document.querySelectorAll(".sheet.on"); on.forEach(s=>s.classList.remove("on")); $("scrim").classList.remove("on"); if(on.length && sheetFrom && sheetFrom.isConnected) sheetFrom.focus({preventScroll:true}); sheetFrom = null; }
$("scrim").addEventListener("click", closeSheets);
document.addEventListener("click", e=>{ if(e.target.closest("[data-close]")) closeSheets(); });
document.addEventListener("keydown", e=>{
  if(e.key==="Escape"){ if(document.querySelector(".sheet.on")) closeSheets(); else if(CMP && !$("pgWx").hidden) endCompare(); }
  if(e.key==="Tab"){ const s = document.querySelector(".sheet.on"); if(!s) return; const f = [...s.querySelectorAll("button,input,select,a[href]")].filter(x=>x.offsetParent); if(!f.length) return;
    if(e.shiftKey && document.activeElement===f[0]){ e.preventDefault(); f[f.length-1].focus(); } else if(!e.shiftKey && document.activeElement===f[f.length-1]){ e.preventDefault(); f[0].focus(); } }
});

function copyText(text, done){
  const old = ()=>{ const a = document.createElement("textarea"); a.value = text; a.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(a); a.select(); let ok = false; try{ ok = document.execCommand("copy"); }catch(e){} a.remove(); toast(ok? done : "Copy was blocked by the browser"); };
  if(navigator.clipboard && window.isSecureContext) navigator.clipboard.writeText(text).then(()=>toast(done), old); else old();
}

/* Scene pictures. Both themes share one camera and one model, so switching only cross-fades.
   The other theme's copy loads once the page is idle, which is what makes the switch instant. */
const ASSET_V = "1";
const small = () => innerWidth*Math.min(devicePixelRatio||1,2) < 900;
const src = (name, th) => `assets/scenes/${name}-${th}${small()? "-s" : ""}.webp?v=${ASSET_V}`;
function picture(box, name, cls, style){
  if(box.dataset.name===name) return; box.dataset.name = name; box.innerHTML = "";
  const make = th => { const i = new Image(); i.alt = ""; i.className = cls||""; i.dataset.th = th; if(style) i.style.cssText = style; i.decoding = "async"; i.onload = ()=>showPicture(box); i.onerror = ()=>{ i.dataset.bad = 1; box.dataset.bad = 1; onScene.forEach(f=>f()); }; i.src = src(name, th); box.appendChild(i); return i; };
  delete box.dataset.bad; make(theme());
  const other = theme()==="dark"? "light" : "dark"; const later = ()=>{ if(box.dataset.name===name && !box.querySelector(`[data-th=${other}]`)) make(other); };
  (window.requestIdleCallback||(f=>setTimeout(f,900)))(later, {timeout:4000});
  box._make = make;
}
function showPicture(box){ const want = box.querySelector(`[data-th=${theme()}]`); if(!want && box._make) box._make(theme()); if(want && !want.complete) return; box.querySelectorAll("img").forEach(i=>i.classList.toggle("on", i===want && !i.dataset.bad)); }
const onScene = [];
onTheme.push(()=>document.querySelectorAll(".lay").forEach(showPicture));

/* Canvas sized to its box, drawing in CSS pixels. Returns null when 2D drawing is unavailable; every value on it is also in text. */
function fitCanvas(cv){
  const w = cv.clientWidth, h = cv.clientHeight; if(!w || !h) return null; const g = cv.getContext && cv.getContext("2d"); if(!g) return null;
  const d = Math.min(devicePixelRatio||1, 2); if(cv.width!==Math.round(w*d) || cv.height!==Math.round(h*d)){ cv.width = Math.round(w*d); cv.height = Math.round(h*d); }
  g.setTransform(d,0,0,d,0,0); g.clearRect(0,0,w,h); return {g, w, h};
}
/* Runs draw(t) about 30 times a second, only while the canvas is on screen and motion is allowed. */
function loop(cv, draw){
  let on = false, last = 0; const io = new IntersectionObserver(e=>{ on = e[0].isIntersecting; if(on) draw(performance.now()); }); io.observe(cv);
  new ResizeObserver(()=>draw(performance.now())).observe(cv);
  const f = t => { requestAnimationFrame(f); if(!on || document.hidden || reduced.matches || t-last<32) return; last = t; draw(t); }; requestAnimationFrame(f);
}
const hexA = (c, a) => { c = c.trim(); if(c[0]!=="#") return c; const n = parseInt(c.slice(1),16); return `rgba(${n>>16},${n>>8&255},${n&255},${a})`; };

/* Tabs */
function showTab(t){
  if(t!=="l3" && t!=="rt") t = "wx";
  $("pgWx").hidden = t!=="wx"; $("pgL3").hidden = t!=="l3"; $("pgRt").hidden = t!=="rt";
  document.querySelectorAll("[data-tab]").forEach(b=>{ const on = b.dataset.tab===t; b.classList.toggle("on", on); if(on) b.setAttribute("aria-current","page"); else b.removeAttribute("aria-current"); });
  store.set("tab", t); closeSheets(); window.scrollTo(0,0);
  if(t==="l3") renderL3(); else if(t==="wx" && !S.loc && showTab.ready){ drawSaved(); openSheet("locSheet"); }
}
document.addEventListener("click", e=>{ const b = e.target.closest("[data-tab]"); if(b) showTab(b.dataset.tab); });

function startApp(){
  setTheme(theme()); showTab(store.get("tab","wx")); showTab.ready = true; renderRoutes(); verdictWait("Checking…","Loading live conditions","load");
  sceneSetup(); if(S.loc) loadAll(true); else useGPS(true);
}
