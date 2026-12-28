"use strict";
/* ---------- Fleet: manufacturer ratings (imperial) ---------- */
const DRONES = [
  {id:"m4td",  name:"M4TD",  tag:"Dock 3", wind:27, windTL:27, tmin:-4, tmax:122, rain:2, ice:1, spec:"DJI rating: 27 mph wind, −4 to 122°F, IP55, anti-ice propellers, heated in the dock."},
  {id:"m3td",  name:"M3TD",  tag:"Dock 2", wind:27, windTL:18, tmin:-4, tmax:113, rain:1, ice:0, spec:"DJI rating: 27 mph wind in flight, 18 mph for takeoff and landing, −4 to 113°F, IP54."},
  {id:"m400",  name:"M400",  tag:"",       wind:27, windTL:27, tmin:-4, tmax:122, rain:2, ice:0, spec:"DJI rating: 27 mph wind, −4 to 122°F, IP55, self-heating batteries."},
  {id:"m300",  name:"M300 RTK",tag:"",      wind:33, windTL:27, tmin:-4, tmax:122, rain:2, ice:0, spec:"DJI rating: 33 mph wind in flight, 27 mph for takeoff and landing, −4 to 122°F, IP45, self-heating batteries."},
  {id:"mavic3",name:"Mavic 3",       tag:"",       wind:27, windTL:27, tmin:14, tmax:104, rain:0, ice:0, spec:"DJI rating: 27 mph wind, 14 to 104°F. No water protection rating."},
  {id:"elios3",name:"Elios 3",       tag:"Indoor", wind:11, windTL:11, tmin:32, tmax:122, rain:0, ice:0, spec:"Flyability rating: 11 mph wind, 32 to 122°F, splash resistant. Built for indoor and confined-space flights."}
];
const LVL = {OK:0, ADV:1, EMG:2, STOP:3};
const LNAME = ["Good","Heads up","Emergency only","Do not fly"];
const MI = 1609.344, FT = 0.3048;

/* ---------- State ---------- */
const store = {
  get(k,d){ try{ const v = localStorage.getItem("fc."+k); return v==null? d : JSON.parse(v);}catch(e){return d} },
  set(k,v){ try{ localStorage.setItem("fc."+k, JSON.stringify(v)); }catch(e){} }
};
const S = {
  loc: store.get("loc", null),
  droneId: store.get("drone", "m4td"),
  set: Object.assign({alt:300, hold:8, disc:20, ov:{}}, store.get("set", {})),
  saved: store.get("saved", []),
  busy:false, wx:null, ring:null, nws:null, air:null, kp:null, tle:null, sel:null, loadedAt:null, err:null
};
const $ = id => document.getElementById(id);
function drone(){
  const base = DRONES.find(d=>d.id===S.droneId) || DRONES[0];
  return Object.assign({}, base, S.set.ov[base.id]||{});
}

/* ---------- Helpers ---------- */
const rad = d=>d*Math.PI/180;
function distMi(a,b,c,d){ const R=3958.8, dl=rad(c-a), dn=rad(d-b); const x=Math.sin(dl/2)**2+Math.cos(rad(a))*Math.cos(rad(c))*Math.sin(dn/2)**2; return 2*R*Math.asin(Math.sqrt(x)); }
function dest(lat,lon,brg,mi){ const R=3958.8, d=mi/R, b=rad(brg), p1=rad(lat), l1=rad(lon);
  const p2=Math.asin(Math.sin(p1)*Math.cos(d)+Math.cos(p1)*Math.sin(d)*Math.cos(b));
  const l2=l1+Math.atan2(Math.sin(b)*Math.sin(d)*Math.cos(p1),Math.cos(d)-Math.sin(p1)*Math.sin(p2));
  return [p2*180/Math.PI, l2*180/Math.PI]; }
const r0 = n => Math.round(n);
const compass = d => ["N","NNE","NE","ENE","E","ESE","SE","SSE","S","SSW","SW","WSW","W","WNW","NW","NNW"][Math.round(((d%360)+360)%360/22.5)%16];
function fmtTime(t, tz, opt){ try{ return new Intl.DateTimeFormat("en-US", Object.assign({hour:"numeric",minute:"2-digit",timeZone:tz||undefined}, opt||{})).format(t);}catch(e){ return new Date(t).toLocaleTimeString([], {hour:"numeric",minute:"2-digit"}); } }
function fmtHour(t, tz){ try{ return new Intl.DateTimeFormat("en-US",{hour:"numeric",timeZone:tz||undefined}).format(t).replace(" ","").toLowerCase(); }catch(e){ return ""; } }
function fmtDay(t, tz){ try{ return new Intl.DateTimeFormat("en-US",{weekday:"short",timeZone:tz||undefined}).format(t);}catch(e){return ""} }
async function getJSON(url, opt){
  const ctl = new AbortController(); const to = setTimeout(()=>ctl.abort(), (opt&&opt.timeout)||12000);
  try{ const r = await fetch(url, {signal:ctl.signal, headers:(opt&&opt.headers)||undefined}); if(!r.ok) throw new Error("HTTP "+r.status); return await r.json(); }
  finally{ clearTimeout(to); }
}
function toast(msg){ const t=$("toast"); t.textContent=msg; t.classList.add("on"); clearTimeout(toast._t); toast._t=setTimeout(()=>t.classList.remove("on"),3200); }
const esc = s => String(s).replace(/[&<>"]/g, c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));

/* ---------- Weather codes ---------- */
const WMO = {0:"Clear",1:"Mostly clear",2:"Partly cloudy",3:"Overcast",45:"Fog",48:"Freezing fog",51:"Light drizzle",53:"Drizzle",55:"Heavy drizzle",56:"Freezing drizzle",57:"Freezing drizzle",61:"Light rain",63:"Rain",65:"Heavy rain",66:"Freezing rain",67:"Freezing rain",71:"Light snow",73:"Snow",75:"Heavy snow",77:"Snow grains",80:"Light showers",81:"Showers",82:"Heavy showers",85:"Snow showers",86:"Heavy snow showers",95:"Thunderstorm",96:"Thunderstorm, hail",99:"Thunderstorm, hail"};
const CODE_INT = {51:1,53:1,55:2,56:1,57:2,61:1,63:2,65:3,66:1,67:3,71:1,73:2,75:3,77:1,80:1,81:2,82:3,85:1,86:3,95:2,96:3,99:3};
const isThunder = c => c===95||c===96||c===99;
const isFreezingPrecip = c => c===56||c===57||c===66||c===67;
const isSnow = c => [71,73,75,77,85,86].includes(c);
const isFog = c => c===45||c===48;

/* ---------- Data: Open-Meteo ---------- */
const AHEAD = 24; // hourly samples shown after now
/* The window is set by the clock, not by how many entries came back: one sample for each of the next 24 whole hours.
   An hour the source leaves out keeps its place as an empty sample, which the assessment reports as missing data. */
const emptyHour = t => ({t, temp:null, rh:null, dew:null, precip:0, noPrecip:true, pop:null, snow:0, code:null, cloud:null, cloudLow:null, vis:null, w10:null, w80:null, w120:null, dir:null, dir10:null, gust10:null, isDay:null, cape:null});
function hourWindow(hours, now){
  const step = 36e5, by = new Map(hours.map(h=>[h.t,h])), a = hours.length? hours[0].t : now, base = a + Math.floor((now-a)/step)*step;
  return Array.from({length:AHEAD}, (_,k)=>{ const t = base+(k+1)*step; return by.get(t) || emptyHour(t); });
}
async function fetchWeather(lat, lon){
  const hv = "temperature_2m,relative_humidity_2m,dew_point_2m,precipitation,precipitation_probability,snowfall,weather_code,cloud_cover,cloud_cover_low,visibility,wind_speed_10m,wind_speed_80m,wind_speed_120m,wind_direction_80m,wind_direction_10m,wind_gusts_10m,is_day,cape";
  const cv = "temperature_2m,relative_humidity_2m,dew_point_2m,precipitation,snowfall,weather_code,cloud_cover,wind_speed_10m,wind_direction_10m,wind_gusts_10m,is_day";
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${lat.toFixed(4)}&longitude=${lon.toFixed(4)}&current=${cv}&hourly=${hv}&daily=sunrise,sunset&temperature_unit=fahrenheit&wind_speed_unit=mph&timeformat=unixtime&timezone=auto&forecast_days=3&past_hours=1`;
  const j = await getJSON(u);
  const H = j.hourly, n = H.time.length, hours = [];
  for(let i=0;i<n;i++){
    hours.push({ t:H.time[i]*1000, temp:H.temperature_2m[i], rh:H.relative_humidity_2m[i], dew:H.dew_point_2m[i],
      precip:H.precipitation[i]||0, noPrecip:H.precipitation[i]==null, pop:H.precipitation_probability? H.precipitation_probability[i] : null, snow:H.snowfall[i]||0,
      code:H.weather_code[i], cloud:H.cloud_cover[i], cloudLow:H.cloud_cover_low[i],
      vis:H.visibility[i]==null? null : H.visibility[i]/MI, w10:H.wind_speed_10m[i], w80:H.wind_speed_80m[i], w120:H.wind_speed_120m[i],
      dir:H.wind_direction_80m[i], dir10:H.wind_direction_10m? H.wind_direction_10m[i] : null, gust10:H.wind_gusts_10m[i], isDay:H.is_day[i], cape:H.cape? H.cape[i] : null });
  }
  const C = j.current, now = C.time*1000;
  let idx = 0; for(let i=0;i<n;i++){ if(hours[i].t <= now) idx = i; }
  const h0 = hours[idx];
  const cur = Object.assign({}, h0, { t:now, temp:C.temperature_2m, rh:C.relative_humidity_2m, dew:C.dew_point_2m, precip:C.precipitation||0, noPrecip:C.precipitation==null, snow:C.snowfall||0,
    code:C.weather_code, cloud:C.cloud_cover, gust10:C.wind_gusts_10m, dir10:C.wind_direction_10m, isDay:C.is_day, dir: h0.dir!=null? h0.dir : C.wind_direction_10m, live:true });
  // keep the wind profile shape from the model but anchor it to the live 10 m wind
  if(C.wind_speed_10m!=null && h0.w10!=null){ const d = C.wind_speed_10m - h0.w10; cur.w10 = C.wind_speed_10m; if(h0.w80!=null || h0.w120!=null){ cur.w80 = Math.max(0,(h0.w80??h0.w10)+d); cur.w120 = Math.max(0,(h0.w120??h0.w80??h0.w10)+d); } }
  const sun = (j.daily.sunrise||[]).map((r,i)=>({rise:r*1000, set:j.daily.sunset[i]*1000}));
  return { tz:j.timezone, cur, hours:hourWindow(hours, now), sun, elev:j.elevation };
}
async function fetchRing(lat, lon, hold, disc){
  const pts = []; for(const r of [hold, disc]) for(let b=0;b<360;b+=45) pts.push(dest(lat,lon,b,r).concat(r));
  const u = `https://api.open-meteo.com/v1/forecast?latitude=${pts.map(p=>p[0].toFixed(3)).join(",")}&longitude=${pts.map(p=>p[1].toFixed(3)).join(",")}&current=weather_code&timeformat=unixtime`;
  const j = await getJSON(u); const arr = Array.isArray(j)? j : [j];
  let near = null; arr.forEach((o,i)=>{ if(o && o.current && isThunder(o.current.weather_code)){ const r = pts[i][2]; if(near==null || r<near) near = r; } });
  return { near };
}
/* Open-Meteo allows 10,000 calls a day for one internet address, and every screen and phone behind it shares them. It counts each place as a call, so one
   storm scan is 16 and one forecast is about 3. Its numbers move in 15-minute steps, so an answer is kept until the next quarter hour, also when the app is
   closed and opened again. Asking more often only spends the limit: at every 5 minutes, two screens left up went over it. */
const QUARTER = 9e5; let OM = {}, omWait = 0;
const omSaved = (name, lat, lon) => { const all = store.get("om", null) || OM, c = all[name]; return c && c.v && isFinite(c.at) && c.at<=Date.now() && distMi(c.lat,c.lon,lat,lon)<.5? c : null; };
async function quarterly(name, lat, lon, ask){
  const now = Date.now(), was = omSaved(name, lat, lon), next = (Math.floor(now/QUARTER)+1)*QUARTER; if(was && was.at>=next-QUARTER) return was;
  if(now<omWait) throw new Error("HTTP 429");
  try{ const got = {lat, lon, at:now, v:await ask()}; OM = Object.assign({}, store.get("om", null) || OM, {[name]:got}); store.set("om", OM); return got; }
  catch(e){ if(e.message==="HTTP 429") omWait = next; throw e; }
}
const getWeather = (lat, lon) => quarterly("wx", lat, lon, ()=>fetchWeather(lat, lon));
const getRing = (lat, lon, hold, disc) => quarterly(`ring ${hold} ${disc}`, lat, lon, ()=>fetchRing(lat, lon, hold, disc));

/* ---------- Data: National Weather Service (US) ---------- */
async function fetchNWS(lat, lon){
  const H = {headers:{Accept:"application/geo+json"}};
  const out = { stations:[], alerts:[], state:null, place:null };
  const [pt, al] = await Promise.allSettled([
    getJSON(`https://api.weather.gov/points/${lat.toFixed(4)},${lon.toFixed(4)}`, H),
    getJSON(`https://api.weather.gov/alerts/active?point=${lat.toFixed(4)},${lon.toFixed(4)}`, H)
  ]);
  out.down = pt.status!=="fulfilled"; // no station reports, so nearby storms can't be ruled out
  if(al.status==="fulfilled") out.alerts = (al.value.features||[]).map(f=>({event:f.properties.event, severity:f.properties.severity, headline:f.properties.headline, ends:f.properties.ends||f.properties.expires}));
  if(pt.status!=="fulfilled") return out;
  const P = pt.value.properties||{};
  if(P.relativeLocation && P.relativeLocation.properties){ out.state = P.relativeLocation.properties.state; out.place = P.relativeLocation.properties.city+", "+out.state; }
  out.grid = P.forecastGridData; out.tz = P.timeZone; out.sun = P.astronomicalData;
  if(!P.observationStations) return out;
  const st = await getJSON(P.observationStations, H);
  const list = (st.features||[]).map(f=>({ id:f.properties.stationIdentifier, name:f.properties.name, d:distMi(lat,lon,f.geometry.coordinates[1],f.geometry.coordinates[0]) }))
    .filter(s=>s.d<=35).sort((a,b)=>a.d-b.d).slice(0,6);
  const obs = await Promise.allSettled(list.map(s=>getJSON(`https://api.weather.gov/stations/${s.id}/observations/latest`, H)));
  obs.forEach((o,i)=>{
    if(o.status!=="fulfilled") return; const p = o.value.properties||{}; const age = (Date.now()-new Date(p.timestamp).getTime())/60000;
    if(!(age<100)) return;
    const raw = p.rawMessage||""; const txt = p.textDescription||"";
    const layers = (p.cloudLayers||[]).filter(l=>l.base && l.base.value!=null).map(l=>({ft:l.base.value/FT, amt:l.amount}));
    out.stations.push(Object.assign({}, list[i], { age, raw, txt, layers, hasSky:(p.cloudLayers||[]).length>0,
      ts:/(^|\s)[+-]?TS[A-Z]*(\s|$)/.test(raw) || /thunder/i.test(txt), vcts:/(^|\s)VCTS(\s|$)/.test(raw), ltg:/\sLTG/.test(raw), ltgDsnt:/LTG\s?DSNT/.test(raw) }));
  });
  return out;
}
/* Backup weather, used when Open-Meteo can't be read: the National Weather Service forecast for this spot, in the same shape. It has no wind above 33 ft and there is
   no storm scan with it, so those read as not checked. A saved Open-Meteo forecast up to 6 hours old fills in the wind at height, never lower than it said.
   Anything it leaves out, and any unit or kind of weather the app doesn't know, stays missing. */
const UOM = {"wmoUnit:degC":v=>v*1.8+32, "wmoUnit:km_h-1":v=>v*1000/MI, "wmoUnit:m":v=>v, "wmoUnit:mm":v=>v, "wmoUnit:percent":v=>v, "wmoUnit:degree_(angle)":v=>v};
function gridLayer(layer, raw){ // blocks of one or more hours, each with one value
  const to = raw? v=>v : UOM[layer && layer.uom], B = !layer || !to? [] : (layer.values||[]).map(x=>{ const [a,d] = String(x.validTime).split("/"), m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?)?$/.exec(d)||[], from = Date.parse(a), hrs = (+m[1]||0)*24+(+m[2]||0); return {from, to:from+hrs*36e5, hrs, v:x.value==null? null : to(x.value)}; });
  return t => B.find(x=>t>=x.from && t<x.to) || {v:undefined};
}
/* Storms and freezing rain count at any chance. Other rain and snow count from "likely" or a 50% chance; below that only the chance is shown. */
const NWS_CODE = {rain:[61,63,65], rain_showers:[80,81,82], drizzle:[51,53,55], snow:[71,73,75], snow_showers:[85,85,86], blowing_snow:[71,73,75], freezing_rain:[66,66,67], sleet:[66,66,67], freezing_drizzle:[56,56,57], fog:[45,45,45], freezing_fog:[48,48,48], ice_fog:[48,48,48], thunderstorms:[95,95,95], hail:[96,96,96]};
const NWS_NONE = new Set(["haze","smoke","frost","ice_crystals","blowing_dust","blowing_sand"]); // seen in the visibility number instead
function nwsCode(list, sky, pop){
  if(!Array.isArray(list)) return null; const got = [];
  for(const w of list){ if(!w || !w.weather || NWS_NONE.has(w.weather)) continue; const c = NWS_CODE[w.weather]; if(!c) return null;
    const code = c[{moderate:1, heavy:2}[w.intensity]||0], wet = !isThunder(code) && !isFreezingPrecip(code) && !isFog(code);
    if(wet && !(pop>=50) && !/^(likely|definite|numerous|widespread|occasional|periods|frequent|intermittent)$/.test(w.coverage||"definite")) continue; if(isFog(code) && w.coverage==="patchy") continue; got.push(code); }
  const rank = c => isThunder(c)? 100+c : isFreezingPrecip(c)? 80+c/100 : CODE_INT[c]? 10*CODE_INT[c]+(isSnow(c)? 1 : 0) : 5;
  return got.length? got.sort((a,b)=>rank(b)-rank(a))[0] : sky==null? null : sky<=12? 0 : sky<=37? 1 : sky<=75? 2 : 3;
}
async function fetchBackup(lat, lon, n, why){
  if(!n || !n.grid) throw new Error("no backup"); const P = (await getJSON(n.grid, {headers:{Accept:"application/geo+json"}})).properties||{}, now = Date.now(), h0 = Math.floor(now/36e5)*36e5;
  const L = {}; for(const k of ["temperature","dewpoint","relativeHumidity","skyCover","windDirection","windSpeed","windGust","probabilityOfPrecipitation","quantitativePrecipitation","snowfallAmount","ceilingHeight","visibility"]) L[k] = gridLayer(P[k]); L.weather = gridLayer(P.weather, true);
  const c = omSaved("wx", lat, lon), old = c && now-c.at<6*36e5? c : null, past = t => old && (old.v.hours.find(h=>h.t===t) || (Math.floor(old.v.cur.t/36e5)*36e5===t? old.v.cur : null));
  let high = false; const V = (k,t) => { const v = L[k](t).v; return v===undefined? null : v; };
  const hour = t => { const q = L.quantitativePrecipitation(t), z = L.snowfallAmount(t), sky = V("skyCover",t), pop = V("probabilityOfPrecipitation",t), w10 = V("windSpeed",t), o = past(t), up = k => { if(w10==null || !o || o[k]==null || o.w10==null) return null; high = true; return Math.max(o[k], w10+o[k]-o.w10); }, dir = V("windDirection",t), ce = L.ceilingHeight(t).v, vis = V("visibility",t);
    return Object.assign(emptyHour(t), {temp:V("temperature",t), rh:V("relativeHumidity",t), dew:V("dewpoint",t), precip:q.v>0? q.v/q.hrs : 0, noPrecip:q.v==null, pop, snow:z.v>0? z.v/z.hrs/10 : 0, code:nwsCode(L.weather(t).v, sky, pop), cloud:sky, vis:vis==null? null : vis/MI, w10, w80:up("w80"), w120:up("w120"), dir, dir10:dir, gust10:V("windGust",t)}, ce===undefined? {} : {ceil:ce==null? null : ce/FT}); };
  const hours = Array.from({length:AHEAD+1}, (_,i)=>hour(h0+i*36e5)); if(hours[0].temp==null && hours[0].w10==null) throw new Error("no backup"); // an empty answer is no answer
  const day = n.sun && Date.parse(n.sun.sunrise)? [0,864e5].map(d=>({rise:Date.parse(n.sun.sunrise)+d, set:Date.parse(n.sun.sunset)+d})) : [];
  return { tz:n.tz, cur:Object.assign({}, hours[0], {t:now, live:true}), hours:hours.slice(1), sun:day, backup:{why, high:high? old.at : null} };
}

/* ---------- Data: FAA airspace (US) ---------- */
function pip(lon, lat, rings){ let inside=false; for(const ring of rings){ for(let i=0,j=ring.length-1;i<ring.length;j=i++){ const xi=ring[i][0], yi=ring[i][1], xj=ring[j][0], yj=ring[j][1]; if(((yi>lat)!==(yj>lat)) && (lon < (xj-xi)*(lat-yi)/(yj-yi)+xi)) inside=!inside; } } return inside; }
async function faa(layer, lat, lon, mi, geom, where, max){
  const u = `https://services6.arcgis.com/ssFJjBXIUyZDrSYZ/arcgis/rest/services/${layer}/FeatureServer/0/query?where=${encodeURIComponent(where||"1=1")}&geometry=${lon.toFixed(5)}%2C${lat.toFixed(5)}&geometryType=esriGeometryPoint&inSR=4326&spatialRel=esriSpatialRelIntersects${mi?`&distance=${mi}&units=esriSRUnit_StatuteMile`:""}&outFields=*&returnGeometry=${geom?"true":"false"}&outSR=4326&geometryPrecision=4&resultRecordCount=${max||25}&f=json`;
  const j = await getJSON(u, {timeout:15000}); if(j.error) throw new Error(j.error.message||"FAA error");
  return (j.features||[]).map(f=>({a:f.attributes||{}, inside: geom && f.geometry && f.geometry.rings ? pip(lon,lat,f.geometry.rings) : !mi}));
}
const pick = (a, keys) => { for(const k of keys){ for(const n in a){ if(n.toLowerCase()===k && a[n]!=null && String(a[n]).trim()!=="") return String(a[n]).trim(); } } return ""; };
/* Temporary flight restrictions. The FAA site can't be read from another web page, so the app reads a copy of the FAA list, with its shapes, kept on this repo's faa-data branch.
   The copy is made once a day, just after midnight Central, so the screen always says when it is from: one issued later that day is not in it.
   No copy, or an old one, counts as not checked. */
const TFR_URL = "https://raw.githubusercontent.com/Choff461/flight-check/faa-data/tfr.json", TFR_MAX_MIN = 27*60, TFR_NEAR = 5;
function shapeMiles(lat, lon, polys){ // 0 inside, otherwise miles to the nearest edge
  if(polys.some(rings=>pip(lon, lat, rings))) return 0;
  const kx = 69.172*Math.cos(lat*Math.PI/180), ky = 69.05; let best = Infinity;
  for(const rings of polys) for(const g of rings) for(let i=1;i<g.length;i++){ const ax=(g[i-1][0]-lon)*kx, ay=(g[i-1][1]-lat)*ky, dx=(g[i][0]-lon)*kx-ax, dy=(g[i][1]-lat)*ky-ay, q=dx*dx+dy*dy, t=q? Math.max(0,Math.min(1,-(ax*dx+ay*dy)/q)) : 0; best = Math.min(best, Math.hypot(ax+t*dx, ay+t*dy)); }
  return best;
}
function checkTFRs(data, lat, lon, state, now){
  const no = {ok:false, items:[]}; if(!data || !Array.isArray(data.tfrs) || !data.tfrs.length || !(data.at<=now+6e5) || now-data.at>TFR_MAX_MIN*6e4) return no;
  if(!state && data.tfrs.some(t=>!t.shape)) return no; // one without a shape can only be placed by state
  const items = []; for(const t of data.tfrs){ const day = /\b(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2}), (\d{4})/.exec(t.text), later = day && Date.parse(`${day[1]} ${day[2]}, ${day[3]} 00:00 UTC`) - 864e5 > now, tag = `${t.id}: ${t.text}`;
    if(!t.shape){ if(t.state===state) items.push({l:1, t:`Temporary flight restriction in ${state} with no map. See if it covers you. ${tag}`}); continue; }
    const d = shapeMiles(lat, lon, t.shape); if(d>TFR_NEAR) continue;
    items.push(d>0? {l:1, t:`Temporary flight restriction ${d<1? "less than 1 mile" : `about ${Math.round(d)} mile${Math.round(d)>1?"s":""}`} away. ${tag}`} : later? {l:1, t:`A temporary flight restriction is coming to this spot. ${tag}`} : {l:3, t:`Inside a temporary flight restriction. Don't fly while it is in effect. ${tag}`}); }
  return {ok:true, items, at:data.at, wide:data.tfrs.filter(t=>!t.shape && t.state==="USA").length}; // nationwide notices have no spot to match
}
/* The FAA map service has one request limit for everybody and turns requests away when busy. These maps change slowly, so a good answer for this spot
   is asked for again after an hour, and still counts for a day if the FAA can't be reached. Only answers that loaded are kept. */
const FAA_FRESH = 36e5, FAA_KEEP = 24*36e5;
async function kept(spot, name, ask){
  const read = () => { const c = store.get("faa",{}); return c && typeof c==="object"? c : {}; }, now = Date.now(), was = (read()[spot]||{})[name], age = was? now-was.at : Infinity;
  if(age>=0 && age<FAA_FRESH) return was;
  try{ const got = {at:now, v:await ask()}, c = read(); c[spot] = Object.assign({}, c[spot], {[name]:got}); const last = k => Math.max(...Object.values(c[k]).map(x=>x.at||0));
    for(const k of Object.keys(c).sort((p,q)=>last(q)-last(p)).slice(4)) delete c[k]; store.set("faa", c); return got; }
  catch(e){ if(age>=0 && age<FAA_KEEP) return was; throw e; }
}
async function fetchAirspace(lat, lon, state){
  const items = []; let checked = 0;
  const jobs = [
    ["DoD_Mar_13", 3, true, f=>{ const n = pick(f.a,["base","facility","proponent"])||"federal facility"; return f.inside? {l:3, t:`Inside a national-security no-fly zone (${n}). Drone flights are prohibited.`} : {l:1, t:`National-security no-fly zone within 3 miles (${n}). Stay clear of it.`}; }],
    ["Part_Time_National_Security_UAS_Flight_Restrictions", 3, true, f=>{ const n = pick(f.a,["base","facility","proponent","name"])||"federal facility"; return f.inside? {l:2, t:`Inside a part-time security restriction (${n}). Confirm it is not active before flying.`} : {l:1, t:`Part-time security restriction within 3 miles (${n}).`}; }],
    ["National_Defense_Airspace_TFR_Areas", 3, true, f=>{ const n = pick(f.a,["name","title","facility","base"])||"national defense airspace"; return f.inside? {l:3, t:`Inside national defense airspace (${n}). Flight is prohibited.`} : {l:1, t:`National defense airspace within 3 miles (${n}).`}; }],
    ["Prohibited_Areas", 3, true, f=>{ const n = pick(f.a,["name","ident"])||"prohibited area"; return f.inside? {l:3, t:`Inside prohibited area ${n}.`} : {l:1, t:`Prohibited area ${n} within 3 miles.`}; }],
    ["Special_Use_Airspace", 0, false, f=>{ const ty = pick(f.a,["type_code","type"]).toUpperCase(); const n = pick(f.a,["name","ident"]); if(ty==="R") return {l:2, t:`Inside restricted area ${n}. Do not fly while it is active without the controlling agency's permission.`}; if(ty==="P") return {l:3, t:`Inside prohibited area ${n}.`}; return null; }],
    ["Stadiums", 3.45, false, f=>({l:1, t:`Stadium within 3 nautical miles (${pick(f.a,["name","stadium","venue"])||"stadium"}). No flying during major events, from one hour before to one hour after.`})],
    ["FAA_UAS_FacilityMap_Data", 0, false, f=>{ const c = f.a.CEILING, n = pick(f.a,["apt1_name","apt1_icao","apt1_faaid"])||"an airport"; return {l:1, t:`Controlled airspace near ${n}. FAA authorization is required here${c!=null?`; the pre-approved ceiling is ${c} ft`:""}.`}; }],
    // Controlled airspace that starts at the ground. Extensions (E3, E4) don't need a drone authorization.
    ["Class_Airspace", 0, false, f=>{ const c = pick(f.a,["local_type"]).replace("CLASS_",""); return /^(B|C|D|E2)$/.test(c) && f.a.LOWER_VAL===0? {l:1, t:`Class ${c[0]} airspace starts at the ground here (${pick(f.a,["ident","name"])}). FAA authorization is required.`} : null; }]
  ];
  const spot = lat.toFixed(4)+","+lon.toFixed(4); let oldest = Date.now();
  const res = await Promise.allSettled(jobs.map(j=>kept(spot, j[0], async()=>{ const seen = new Set(); return (await faa(j[0], lat, lon, j[1], j[2])).map(j[3]).filter(it=>it && !seen.has(it.t) && seen.add(it.t)); })));
  res.forEach(r=>{ if(r.status!=="fulfilled") return; checked++; oldest = Math.min(oldest, r.value.at); items.push(...r.value.v); });
  let tfr = {ok:false, items:[]}; try{ tfr = checkTFRs(await getJSON(`${TFR_URL}?t=${Math.floor(Date.now()/3e5)}`, {timeout:12000}), lat, lon, state, Date.now()); }catch(e){} items.push(...tfr.items);
  // The nearest public airports are what to type into the NOTAM search.
  let airports = []; try{ const dms = v => { const m = /^(\d+)-(\d+)-([\d.]+)([NSEW])$/.exec(v||""); return m? (+m[1] + m[2]/60 + m[3]/3600)*(/[SW]/.test(m[4])? -1 : 1) : NaN; };
    airports = (await kept(spot, "US_Airport", async()=>(await faa("US_Airport", lat, lon, 30, false, "PRIVATEUSE=0 AND OPERSTATUS='OPERATIONAL'", 300)).map(f=>f.a).filter(a=>a.PRIVATEUSE===0 && a.OPERSTATUS==="OPERATIONAL" && a.TYPE_CODE==="AD" && a.IDENT).map(a=>({id:a.IDENT, name:a.NAME, d:distMi(lat,lon,dms(a.LATITUDE),dms(a.LONGITUDE))})).filter(a=>a.d<=30).sort((p,q)=>p.d-q.d).slice(0,3))).v; }catch(e){}
  const ok = (...n) => n.every(k=>res[jobs.findIndex(j=>j[0]===k)].status==="fulfilled");
  const groups = [["No-fly zones and restricted areas", ok("DoD_Mar_13","Part_Time_National_Security_UAS_Flight_Restrictions","National_Defense_Airspace_TFR_Areas","Prohibited_Areas","Special_Use_Airspace")], ["Controlled airspace", ok("FAA_UAS_FacilityMap_Data","Class_Airspace")], ["Stadiums", ok("Stadiums")], ["Temporary flight restrictions", tfr.ok]];
  return { items, checked, total:jobs.length, groups, tfr, airports, state, oldest };
}

/* ---------- Data: space weather + GNSS ---------- */
async function fetchKp(){
  const j = await getJSON("https://services.swpc.noaa.gov/products/noaa-planetary-k-index.json", {timeout:9000});
  const last = j[j.length-1]; const v = Array.isArray(last)? parseFloat(last[1]) : parseFloat(last.Kp ?? last.kp_index ?? last.kp);
  if(!isFinite(v)) throw new Error("kp"); return v;
}
function loadScript(src){ return new Promise((ok,no)=>{ const s=document.createElement("script"); s.src=src; s.onload=ok; s.onerror=no; document.head.appendChild(s); }); }
async function fetchTLE(){
  let c = store.get("tle", null);
  if(!c || Date.now()-c.t > 12*3600e3){
    const r = await fetch("https://celestrak.org/NORAD/elements/gp.php?GROUP=gnss&FORMAT=tle"); if(!r.ok) throw new Error("tle");
    c = {t:Date.now(), txt:await r.text()}; store.set("tle", c);
  }
  if(!window.satellite) await loadScript("https://cdn.jsdelivr.net/npm/satellite.js@5.0.0/dist/satellite.min.js");
  const L = c.txt.split(/\r?\n/).map(s=>s.trimEnd()).filter(Boolean), sats = [];
  for(let i=0;i+2<L.length;i+=3){ if(/^(GPS|COSMOS|GSAT|BEIDOU)/i.test(L[i].trim())){ try{ sats.push(satellite.twoline2satrec(L[i+1], L[i+2])); }catch(e){} } }
  return sats;
}
function countSats(sats, lat, lon, when){
  if(!sats || sats==="x" || !window.satellite) return null;
  const d = new Date(when), g = satellite.gstime(d), obs = {latitude:rad(lat), longitude:rad(lon), height:0.4}; let n = 0;
  for(const s of sats){ try{ const pv = satellite.propagate(s, d); if(!pv.position) continue; const look = satellite.ecfToLookAngles(obs, satellite.eciToEcf(pv.position, g)); if(look.elevation > rad(10)) n++; }catch(e){} }
  return n;
}

/* ---------- Derived conditions ---------- */
function windAt(s, altFt){
  const pts = [[33,s.w10],[262,s.w80],[394,s.w120]].filter(p=>p[1]!=null);
  if(!pts.length) return null; if(altFt<=pts[0][0]) return pts[0][1];
  for(let i=1;i<pts.length;i++){ if(altFt<=pts[i][0]){ const [a,va]=pts[i-1],[b,vb]=pts[i]; return va+(vb-va)*(altFt-a)/(b-a); } }
  return pts[pts.length-1][1];
}
function sunState(t, sun){
  for(const d of sun){ if(t>=d.rise && t<=d.set) return {s:"day", next:d.set, rise:d.rise, set:d.set}; }
  for(const d of sun){ if((t<d.rise && d.rise-t<=30*60e3) || (t>d.set && t-d.set<=30*60e3)) return {s:"twilight", rise:d.rise, set:d.set}; }
  const nx = sun.find(d=>d.rise>t); return {s:"night", rise: nx? nx.rise : null, set: (sun.filter(d=>d.set<t).pop()||{}).set||null};
}
function precipClass(s){
  const mm = s.precip||0; let i = mm>7.6?3 : mm>2.5?2 : mm>0.05?1 : 0;
  const c = CODE_INT[s.code]||0; if(!isThunder(s.code) || mm>0) i = Math.max(i, isThunder(s.code)? Math.min(c, i||1) : c);
  return i;
}
/* ---------- Showing numbers next to limits ----------
   Decisions always use the unrounded value. These only choose how many digits to show, so that a
   reading never looks equal to a limit it is actually above or below (27.3 against 27 shows 27.3). */
function near(v, lims, dec){
  if(v==null || !isFinite(v)) return "—";
  dec = dec||0;
  for(const L of lims) while(dec<2 && v!==L && Math.abs(v-L)<1 && Number(v.toFixed(dec))===Number(Number(L).toFixed(dec))) dec++;
  let s = v.toFixed(dec);
  for(const L of lims) if(v!==L && Number(s)===L) s = v<L? (L-.01).toFixed(2) : (L+.01).toFixed(2); // closer than 0.01
  return /^-0(\.0+)?$/.test(s)? s.slice(1) : s;
}
const atOver = (v, lim) => v>lim? "over" : "at";
const num = n => String(Math.round(n*100)/100);

/* Icing. Returns the level, and the inputs, tests and gaps behind it, from one pass over the rule. */
function icing(s, altFt, cloudBase, cloudMissing){
  const T = s.temp, spread = T==null||s.dew==null? null : T - s.dew, vis = s.vis, pc = precipClass(s);
  const checks = [], miss = [];
  const test = (t, hit, need)=>{ const gone = (need||[]).filter(k=>k[1]==null).map(k=>k[0]); checks.push({t, hit: hit? true : gone.length? null : false, gone}); if(!hit) gone.forEach(g=>{ if(!miss.includes(g)) miss.push(g); }); return hit; };
  const code = ["Weather code", s.code], rh = ["Humidity", s.rh], dew = ["Dew point", s.dew], vs = ["Visibility", vis];
  if(T==null) return {lv:0, none:true, why:"No temperature data, so icing can't be assessed.", checks:[{t:"Every icing test needs the temperature", hit:null, gone:["Temperature"]}], miss:["Temperature"]};
  if(test("Freezing rain or drizzle, or any rain at 32°F or colder", isFreezingPrecip(s.code) || (T<=32 && pc>0 && !isSnow(s.code) && !isThunder(s.code)), T<=32 || s.code==null? [code].concat(s.noPrecip? [["Precipitation",null]] : []) : []))
    return {lv:4, why:"Freezing rain or drizzle. Ice builds on props and airframe within seconds.", checks, miss:[]};
  let lv = 0, why = "";
  const inCloud = cloudBase!=null && cloudBase <= altFt;
  if(test("36°F or colder with 80% humidity or more", T<=36 && s.rh!=null && s.rh>=80, T<=36? [rh] : [])){ lv = 1; why = `Near freezing at ${near(T,[36])}°F with ${near(s.rh,[80])}% humidity. Ice is possible on props.`; }
  if(test("33°F or colder with 90% humidity, a dew point within 3°F, snow, or visibility under 5 miles at 85% humidity", T<=33 && ((s.rh!=null && s.rh>=90) || (spread!=null && spread<=3) || isSnow(s.code) || (vis!=null && vis<5 && s.rh!=null && s.rh>=85)), T<=33? [rh,dew,code].concat(s.rh!=null&&s.rh<85? [] : [vs]) : [])){ lv = 2; why = isSnow(s.code)? `Snow at ${near(T,[33])}°F. Ice and snow can pack onto props, motors and sensors.` : `${near(T,[33])}°F with ${s.rh==null? "unknown" : near(s.rh,[90])+"%"} humidity${s.rh!=null && s.rh<90 && spread!=null && spread<=3? ` and a dew point ${near(spread,[3])}°F away`:""}. Ice is likely to build on props.`; }
  if(test(`32°F or colder in fog, inside cloud at ${altFt} ft, or in heavy wet snow`, T<=32 && (isFog(s.code) || (vis!=null && vis<1 && s.rh!=null && s.rh>=93) || inCloud || (isSnow(s.code) && T>=27 && pc>=2)), T<=32? [code].concat(cloudMissing? [["Cloud base",null]] : [], s.rh!=null&&s.rh<93? [] : [vs,rh]) : [])){
    lv = 3; why = isFog(s.code)||(vis!=null&&vis<1)? `Freezing fog at ${near(T,[32])}°F. Ice builds quickly on props and cameras.` : inCloud? `Flight height is inside freezing cloud at ${near(T,[32])}°F.` : `Heavy wet snow at ${near(T,[32])}°F. Ice builds quickly.`; }
  let eased = false;
  if(lv>0){ eased = T<5; checks.push({t:"Colder than 5°F lowers the result one step", hit:eased, gone:[]}); if(eased){ lv -= 1; why += " Very cold air holds little moisture, so buildup is slower."; } }
  // A test that did fire settles the lower ones. Gaps only matter if a worse result is still possible.
  if(!why) why = miss.length? `Can't rule icing out: ${listAnd(miss).toLowerCase()} missing for this hour.` : T>36? `${near(T,[36])}°F is above the 36°F point where this check starts.` : `${near(T,[36])}°F, but at ${near(s.rh,[80])}% humidity the air is too dry for these tests.`;
  return {lv, why, checks, miss, eased};
}
const listAnd = a => a.length<2? a.join("") : a.slice(0,-1).join(", ")+" and "+a[a.length-1];

function lightning(s, isNow){
  if(!isNow){
    if(isThunder(s.code)) return {d:0, src:"Thunderstorms are forecast for this hour.", miss:[]};
    if(s.cape!=null && s.cape>1500 && (s.pop||0)>=40) return {d:null, src:"Storms are possible this hour.", maybe:true, miss:[]};
    const miss = []; if(s.code==null) miss.push("Weather code"); if(s.cape==null && !(s.pop!=null && s.pop<40)) miss.push("Storm energy"); if(s.pop==null && !(s.cape!=null && s.cape<=1500)) miss.push("Chance of precipitation");
    return {d:null, src: miss.length? `${listAnd(miss)} missing for this hour, so storms can't be ruled out.` : "No storms forecast for this hour.", miss};
  }
  let d = null, src = "";
  const upd = (v, t)=>{ if(d==null || v<d){ d=v; src=t; } };
  if(isThunder(s.code)) upd(0, "Thunderstorm reported at your location.");
  if(S.ring && S.ring.near!=null) upd(S.ring.near, `Thunderstorm activity about ${S.ring.near} miles out.`);
  if(S.nws){
    for(const st of S.nws.stations){
      if(st.ts) upd(Math.max(0, r0(st.d)), `${st.id} (${r0(st.d)} mi away) is reporting a thunderstorm.`);
      else if(st.vcts) upd(r0(st.d)+7, `${st.id} (${r0(st.d)} mi away) reports a thunderstorm in its vicinity.`);
      else if(st.ltgDsnt) upd(Math.max(r0(st.d), 15), `${st.id} (${r0(st.d)} mi away) reports distant lightning.`);
      else if(st.ltg) upd(r0(st.d)+3, `${st.id} (${r0(st.d)} mi away) reports lightning.`);
    }
    for(const a of S.nws.alerts){ if(/Severe Thunderstorm Warning|Tornado Warning/i.test(a.event)) upd(0, `${a.event} in effect for your location.`); }
  }
  const miss = []; if(s.code==null) miss.push("Weather code"); if(!S.ring) miss.push("Storm scan around you"); if(!S.nws || S.nws.down) miss.push("Airport reports and alerts");
  return {d, src: src || (miss.length? `${listAnd(miss)} not available, so nearby storms can't be ruled out.` : `No thunderstorms detected within ${S.set.disc} miles.`), miss};
}
function cloudBaseNow(s){
  if(S.nws){ const st = S.nws.stations.find(x=>x.hasSky && x.d<=30); if(st){ const ls = st.layers.filter(l=>!/CLR|SKC/.test(l.amt||"")); const age = st.age; if(!ls.length) return {ft:null, src:`${st.id} reports clear below 12,000 ft`, clear:true, age}; return {ft:Math.min(...ls.map(l=>l.ft)), src:`Reported by ${st.id}, ${r0(st.d)} mi away`, age}; } }
  return cloudBaseEst(s);
}
function cloudBaseEst(s){
  if(isFog(s.code)) return {ft:0, src:"Fog at the surface", est:true};
  if(s.ceil!==undefined) return s.ceil==null? {ft:null, src:"No cloud ceiling in the National Weather Service forecast", clear:true} : {ft:s.ceil, src:"Cloud ceiling in the National Weather Service forecast", est:true}; // backup weather only
  const amt = s.cloudLow!=null? s.cloudLow : s.cloud;
  if(amt==null) return {ft:null, src:"Cloud cover is missing", miss:["Cloud cover"]};
  if(amt < 25) return {ft:null, src:"No low cloud expected", clear:true};
  if(s.temp==null || s.dew==null) return {ft:null, src:"Temperature or dew point is missing", miss:[s.temp==null&&"Temperature", s.dew==null&&"Dew point"].filter(Boolean)};
  return {ft:Math.max(0,(s.temp - s.dew)/4.4*1000), src:"Estimated from temperature and dew point", est:true};
}

/* ---------- The decision ----------
   Levels: -1 can't be checked (an input is missing), 0 within limits, 1 heads up, 2 emergency only, 3 do not fly.
   Every tile carries calc = {why, inputs, rules, miss}: what this evaluation actually read and compared. */
const WORD_ICE = ["None","Possible","Likely","Severe","Extreme"];
function evaluate(s, isNow){
  const d = drone(), st = S.set, tz = S.wx.tz, tiles = [];
  const bk = S.wx.backup, model = bk? "National Weather Service forecast" : isNow? "Open-Meteo, current" : "Open-Meteo forecast", high = !bk? model : bk.high? `Open-Meteo forecast from ${fmtTime(bk.high,tz)}` : "Not in the backup weather", visSrc = bk? model : "Open-Meteo forecast";
  const add = (id,label,val,unit,sub,l,title,risk,detail,calc)=>tiles.push({id,label,val,unit,sub,l,title,risk,detail:detail||[],calc:calc||null,miss:(calc&&calc.miss)||[]});
  const pct = (v,lim)=> lim>0? v/lim : 0;
  const I = (k,v,note)=>({k, v: v==null? null : v, note:note||""}), mph = v=> v==null? null : num(v)+" mph";
  const R = (t,hit)=>({t, hit});
  const seal = (l, miss)=> l===0 && miss.length? -1 : l; // nothing over a limit, but a gap means it isn't cleared either

  // Wind
  const wa0 = windAt(s, st.alt), wa = wa0??0, windMiss = [];
  if(wa0==null) windMiss.push("Wind"); else if(s.w80==null && s.w120==null && st.alt>33) windMiss.push(`Wind above 33 ft`);
  const hasGust = s.gust10!=null || wa0!=null, ga = Math.max(s.gust10??0, wa*1.2), from = s.dir==null? "" : compass(s.dir);
  const windInputs = [I("Wind at 33 ft", mph(s.w10), model), I("Wind at 262 ft", mph(s.w80), high), I("Wind at 394 ft", mph(s.w120), high), I(`Wind at ${st.alt} ft`, windMiss.length? null : mph(wa0), "Worked out between those heights"), I("Direction", s.dir==null? null : `From the ${from} (${r0(s.dir)}°)`, bk? "At 33 ft" : "At 262 ft")];
  { const p = pct(wa,d.wind); const l = seal(p>=1?3 : p>=.85?2 : p>=.7?1 : 0, windMiss); const v = near(wa,[d.wind]), vt = near(wa,[d.wind]);
    const none = wa0==null || (l<0 && windMiss.length>0);
    add("wind","Wind", none? "—" : v, none? "" : "mph", wa0==null? "No wind data" : windMiss.length? "Only 33 ft wind available" : `${from? "From "+from : "Direction unknown"} at ${st.alt} ft`, l,
      l===3? `Wind ${vt} mph is ${atOver(wa,d.wind)} the ${d.wind} mph rating` : l===2? `Wind ${vt} mph is close to the ${d.wind} mph rating` : `Wind ${vt} mph is building toward the ${d.wind} mph rating`,
      "The drone may not hold position or make it back upwind. Expect fast battery drain and keep the return leg downwind.",
      [`${d.name} limit in flight: ${d.wind} mph.`],
      {why: wa0==null? "No wind data came back for this hour." : windMiss.length? `Only ground-level wind is available, so wind at ${st.alt} ft can't be confirmed.` : `${num(wa)} mph at ${st.alt} ft is ${num(p*100)}% of the ${d.name}'s ${d.wind} mph limit.`, inputs:windInputs, miss:windMiss,
       rules:[R(`Do not fly at ${d.wind} mph or more`, p>=1), R(`Emergency only from ${num(d.wind*.85)} mph (85%)`, p>=.85), R(`Heads up from ${num(d.wind*.7)} mph (70%)`, p>=.7)]}); }
  // Gusts
  { const p = pct(ga,d.wind), g10 = s.gust10??0, pg = pct(g10, d.windTL);
    let l = p>=1.3?3 : p>=1?2 : p>=.85?1 : 0, ground = false; const gt = near(ga,[d.wind, d.wind*1.3]), gg = near(g10,[d.windTL, d.windTL*1.25]);
    let title = l===3? `Gusts ${gt} mph are far over the ${d.wind} mph rating` : l===2? `Gusts ${gt} mph are ${atOver(ga,d.wind)} the ${d.wind} mph rating` : `Gusts ${near(ga,[d.wind])} mph are near the ${d.wind} mph rating`;
    const lg = pg>=1.25?3 : pg>=1?2 : pg>=.85?1 : 0;
    if(lg>l){ l = lg; ground = true; title = lg===3? `Ground gusts ${gg} mph are far over the ${d.windTL} mph takeoff and landing limit` : lg===2? `Ground gusts ${gg} mph are ${atOver(g10,d.windTL)} the ${d.windTL} mph takeoff and landing limit` : `Ground gusts ${near(g10,[d.windTL])} mph are near the ${d.windTL} mph takeoff and landing limit`; }
    const miss = []; if(s.gust10==null) miss.push("Ground gusts"); if(windMiss.length) miss.push(windMiss[0]); l = seal(l, miss);
    const est = wa*1.2 > g10;
    add("gust","Gusts", hasGust? near(ga,[d.wind, d.wind*1.3]) : "—", hasGust? "mph" : "", !hasGust? "No gust data" : s.gust10==null? `Ground gusts missing` : `${gg} mph at ground`, l, title,
      "Gusts can tip the drone on takeoff or landing and push it off course near structures. Dock landings are the highest-risk moment.",
      [`${d.name} limits: ${d.wind} mph in flight, ${d.windTL} mph for takeoff and landing.`],
      {why: !hasGust? "No gust or wind data came back for this hour." : windMiss.length? `${s.gust10==null? "Ground gusts are missing." : ground? `The ground gust of ${num(g10)} mph sets this result: it is ${num(pg*100)}% of the ${d.windTL} mph takeoff and landing limit.` : `The ground gust is ${num(g10)} mph.`} Gusts at ${st.alt} ft can't be confirmed without wind data at that height.` : (ground? `The ground gust of ${num(g10)} mph sets this result: it is ${num(pg*100)}% of the ${d.windTL} mph takeoff and landing limit.` : `${num(ga)} mph at ${st.alt} ft is ${num(p*100)}% of the ${d.name}'s ${d.wind} mph limit.`) + (est? ` There is no gust forecast at ${st.alt} ft, so the app uses 1.2 times the wind there.` : ` The ground gust is higher than 1.2 times the wind at ${st.alt} ft, so the app uses it.`),
       inputs:[I("Gusts at ground (33 ft)", mph(s.gust10), model), I(`Wind at ${st.alt} ft`, windMiss.length? null : mph(wa0), "Worked out from the wind profile"), I(`Gusts at ${st.alt} ft`, hasGust && !windMiss.length? mph(ga) : null, est? "Estimate: wind × 1.2" : "Ground gust")], miss,
       rules:[R(`Do not fly from ${num(d.wind*1.3)} mph at height (130%)`, p>=1.3), R(`Emergency only at ${d.wind} mph or more at height`, p>=1), R(`Heads up from ${num(d.wind*.85)} mph at height (85%)`, p>=.85), R(`Do not fly from ${num(d.windTL*1.25)} mph at ground (125%)`, pg>=1.25), R(`Emergency only at ${d.windTL} mph or more at ground`, pg>=1), R(`Heads up from ${num(d.windTL*.85)} mph at ground (85%)`, pg>=.85)]});
    Object.assign(tiles[tiles.length-1], {ground, est, gl: s.gust10==null? -1 : lg, gshow: s.gust10==null? null : gg}); }
  // The readings by height, for the scene and the hour comparison. Same values and levels as the cards above; null means the source has none.
  const gT = tiles[1], wT = tiles[0];
  const est2 = gT.est && !gT.ground; // the gust at height set the gust level, so it counts for the flight-height reading
  const at = {ground:{ft:33, wind:s.w10==null? null : near(s.w10,[]), gust:gT.gshow, l:gT.gl, dir:s.dir10==null? null : s.dir10, mph:s.w10, gmph:s.gust10},
    flight:{ft:st.alt, wind:windMiss.length? null : wT.val, l:windMiss.length? -1 : est2? Math.max(wT.l, gT.l) : wT.l, dir:s.dir==null? null : s.dir, mph:windMiss.length? null : wa0, used:hasGust && !windMiss.length? gT.val : null, est:gT.est}};
  // Temperature
  { const T = s.temp; let l = 0, title = ""; const tv = near(T,[d.tmin,d.tmax]), tt = near(T,[d.tmin,d.tmax]);
    if(T==null) l = -1;
    else if(T<d.tmin){ l=3; title=`${tt}°F is below the ${d.tmin}°F rating`; } else if(T>d.tmax){ l=3; title=`${tt}°F is above the ${d.tmax}°F rating`; }
    else if(T<d.tmin+9){ l=1; title=`${tt}°F is near the ${d.tmin}°F cold limit`; } else if(T>d.tmax-9){ l=1; title=`${tt}°F is near the ${d.tmax}°F heat limit`; }
    add("temp","Temperature", T==null? "—" : tv, T==null? "" : "°F", T==null? "No temperature data" : s.dew==null? "Dew point missing" : `Dew point ${r0(s.dew)}°F`, l, title,
      T<50? "Cold cuts battery capacity and voltage can sag under load. Launch with warm batteries and land with extra reserve." : "Heat can trigger battery and motor over-temperature warnings. Shorten the flight and watch temperatures.",
      [`${d.name} is rated from ${d.tmin}°F to ${d.tmax}°F.`],
      {why: T==null? "No temperature came back for this hour." : `${num(T)}°F at ground level, against a rating of ${d.tmin}°F to ${d.tmax}°F.`, inputs:[I("Temperature", T==null? null : num(T)+"°F", "Ground level, "+model), I("Dew point", s.dew==null? null : num(s.dew)+"°F", model), I("Humidity", s.rh==null? null : r0(s.rh)+"%", model)], miss:T==null? ["Temperature"] : [],
       rules: T==null? [] : [R(`Do not fly below ${d.tmin}°F or above ${d.tmax}°F`, T<d.tmin||T>d.tmax), R(`Heads up below ${d.tmin+9}°F or above ${d.tmax-9}°F`, T<d.tmin+9||T>d.tmax-9)]}); }
  // Icing
  const cb = isNow? cloudBaseNow(s) : cloudBaseEst(s);
  { const ic = icing(s, st.alt, cb.ft, !!cb.miss); const map = d.ice? [0,0,1,2,3] : [0,1,2,3,3]; const l = seal(map[ic.lv], ic.lv===0? ic.miss : []);
    const word = WORD_ICE[ic.lv], gap = ic.lv===0 && ic.miss.length, clean = ic.lv===0 && !gap && !ic.eased;
    add("ice","Icing", gap? "Unknown" : word,"", gap? `${ic.miss[0]} missing` : clean? "No icing indicators detected" : ic.eased && ic.lv===0? "Lowered: very cold air" : s.rh==null? "Humidity missing" : `${near(s.temp,[32,33,36])}°F, ${r0(s.rh)}% humidity`, l, ["","Icing possible on the props","Icing likely on the props","Severe icing: ice builds quickly","Freezing rain or drizzle"][ic.lv],
      "Ice on the props cuts lift and adds vibration. Watch for rising power draw or a wobble, and return to the dock at the first sign.",
      [d.ice? `${d.name} has anti-ice propellers, so it is allowed one level more icing than drones without them.` : `${d.name} has no anti-ice propellers.`, "Freezing rain or freezing drizzle is always a no-fly.", "The app uses ground temperature and humidity. It has no reading at flight height, where it can be colder."],
      {why:ic.why, checks:true, inputs:[I("Temperature", s.temp==null? null : num(s.temp)+"°F", "Ground level, "+model), I("Humidity", s.rh==null? null : num(s.rh)+"%", "Ground level, "+model), I("Dew point", s.dew==null? null : num(s.dew)+"°F", model), I("Conditions", s.code==null? null : WMO[s.code]||"Code "+s.code, model), I("Precipitation", s.noPrecip? null : precipClass(s)? ["","Light","Moderate","Heavy"][precipClass(s)] : "None", model), I("Visibility", s.vis==null? null : num(s.vis)+" mi", visSrc), I("Cloud base", cb.miss? null : cb.ft==null? "No low cloud" : r0(cb.ft).toLocaleString("en-US")+" ft", cb.src)], miss:ic.miss,
       rules:ic.checks.map(c=>R(c.t, c.hit)).concat(ic.lv>0? [R(d.ice? `Anti-ice propellers: ${word} counts as “${LNAME[map[ic.lv]]}”` : `No anti-ice propellers: ${word} counts as “${LNAME[map[ic.lv]]}”`, true)] : [])}); }
  // Precipitation
  { const pi = precipClass(s), snow = isSnow(s.code), frz = isFreezingPrecip(s.code), miss = []; let l = 0;
    if(s.noPrecip) miss.push("Precipitation amount"); if(s.code==null) miss.push("Weather code");
    if(pi>0){ l = frz? 3 : pi<=d.rain? 1 : pi===d.rain+1? 2 : 3; if(snow && l<1) l = 1; }
    l = seal(l, miss);
    const word = pi===0? "None" : ["","Light","Moderate","Heavy"][pi];
    const kind = frz? "freezing rain" : snow? "snow" : "rain";
    add("precip","Precipitation", l<0? "Unknown" : word,"", l<0? `${miss[0]} missing` : pi>0? (WMO[s.code]||kind) : (s.pop!=null? `${r0(s.pop)}% chance` : "Dry"), l,
      l===1? `${word} ${kind}, within what the ${d.name} handles` : d.rain===0? `${word} ${kind}, and the ${d.name} has no rain rating` : `${word} ${kind} is more than the ${d.name} is rated for`,
      "Water can get into motors and electronics, and droplets blind the cameras and obstacle sensors.",
      [`${d.name} can fly in: ${["no rain","light rain","moderate rain","heavy rain"][d.rain]}.`],
      {why: l<0? `${listAnd(miss)} missing, so rain or snow can't be ruled out.` : pi>0? `${WMO[s.code]||word} counts as ${word.toLowerCase()} ${kind}.` : "No rain or snow in the data for this hour.", inputs:[I("Amount", s.noPrecip? null : `${((s.precip||0)/25.4).toFixed(2)} in`, model), I("Conditions", s.code==null? null : WMO[s.code]||"Code "+s.code, model), I("Chance", s.pop==null? null : r0(s.pop)+"%", "For information only")], miss,
       rules:[R("Freezing rain or drizzle is always a no-fly", frz), R(`Do not fly two steps past the ${d.name}'s rating`, pi>d.rain+1), R("Emergency only one step past the rating", pi>0 && pi===d.rain+1), R("Heads up in any rain or snow within the rating", pi>0 && pi<=d.rain)]}); }
  // Visibility
  { const v = s.vis; const l = v==null? -1 : v<3?3 : v<5?1 : 0; const vv = v==null? "—" : v>=10? "10+" : near(v,[3,5,10],v<3?1:0);
    add("vis","Visibility", vv, v==null? "" : "mi", v==null? "No visibility data" : WMO[s.code]||"", l,
      v<3? `Visibility ${v!=null?near(v,[3],1):""} miles is under the 3 mile legal minimum` : `Visibility is down to ${v!=null?near(v,[3,5]):""} miles`,
      "You may lose sight of the drone and of other aircraft. Keep it close.",
      ["Part 107 requires at least 3 statute miles of visibility unless you hold a waiver."],
      {why: v==null? "No visibility came back for this hour." : `${num(v)} miles forecast.`, inputs:[I("Visibility", v==null? null : num(v)+" mi", visSrc)], miss:v==null? ["Visibility"] : [], rules: v==null? [] : [R("Do not fly under 3 miles", v<3), R("Heads up under 5 miles", v<5)]}); }
  // Cloud base
  { let l = 0, title = "", val = "Clear", unit = "", sub = cb.clear? "No low cloud" : ""; let room = null;
    if(cb.miss){ l = -1; val = "Unknown"; sub = `${cb.miss[0]} missing`; }
    if(cb.ft!=null){ room = cb.ft - 500; val = r0(cb.ft/50)*50; val = val.toLocaleString("en-US"); unit = "ft"; sub = (cb.est? "Estimated" : "Reported");
      if(room<=50){ l = 3; title = `Cloud base ${val} ft leaves no room to stay 500 ft below it`; }
      else if(room<st.alt){ l = 1; title = `Cloud base ${val} ft: stay at or below ${r0(room/10)*10} ft`; sub = `Max height ${r0(room/10)*10} ft`; } }
    const old = cb.age!=null && cb.age>75;
    add("cloud","Cloud base", val, unit, sub, l, title, "Climbing into cloud loses sight of the drone and, when it is cold, ices it quickly.",
      ["Part 107 requires staying 500 ft below cloud."],
      {why: cb.miss? `${cb.src}, so the cloud base can't be worked out.` : cb.ft==null? cb.src+"." : `Cloud at ${r0(cb.ft).toLocaleString("en-US")} ft leaves ${Math.max(0,r0(room)).toLocaleString("en-US")} ft to fly in after the 500 ft you must stay below it.`, inputs:[I("Cloud base", cb.miss? null : cb.ft==null? "No low cloud" : r0(cb.ft).toLocaleString("en-US")+" ft", cb.src + (cb.age!=null? `, ${r0(cb.age)} min ago` : "")), I("Low cloud cover", s.cloudLow==null? null : r0(s.cloudLow)+"%", model), I("Total cloud cover", s.cloud==null? null : r0(s.cloud)+"%", model), I("Your flight height", st.alt+" ft", "From Limits")], miss:cb.miss||[], stale: old? [`Airport report is ${r0(cb.age)} minutes old`] : [],
       rules: cb.ft==null? [] : [R("Do not fly with 50 ft or less of room", room<=50), R(`Heads up if the room is less than your ${st.alt} ft flight height`, room<st.alt)]}); }
  // Lightning
  { const lt = lightning(s, isNow); let l = 0, val = "Clear", sub = isNow? `None within ${st.disc} mi` : "None forecast", title = "";
    if(lt.d!=null){ val = lt.d<=1? "Here" : `~${lt.d}`; sub = lt.d<=1? "Storm overhead" : lt.d<=st.hold? "Hold for now" : lt.d<=st.disc? "Pilot's call" : "Outside your rings";
      if(lt.d<=st.hold){ l = 2; title = lt.d<=1? "Thunderstorm at your location: hold unless it is an emergency" : `Lightning within ${st.hold} miles: hold unless it is an emergency`; }
      else if(lt.d<=st.disc){ l = 1; title = `Lightning within ${st.disc} miles: pilot's discretion`; } }
    else if(lt.maybe){ l = 1; val = "Possible"; sub = "Storms may develop"; title = "Storms may develop this hour"; }
    if(l===0 && lt.miss.length){ l = -1; val = lt.d!=null? val : "Unknown"; sub = isNow && S.busy? "Checking nearby storms" : `${lt.miss[0]} missing`; }
    const sts = S.nws? S.nws.stations : [];
    add("ltg","Lightning", val, lt.d!=null && lt.d>1? "mi":"", sub, l, title,
      "A strike or nearby discharge can destroy the drone and its link. Storm outflow also brings sudden strong gusts.",
      [`Your rule: within ${st.hold} miles, hold unless it is an emergency. Within ${st.disc} miles, pilot's discretion.`, "Distance is an estimate from radar-based weather reports and nearby airport observations, not a strike-by-strike feed."],
      {why:lt.src, miss:lt.miss, stale:isNow? sts.filter(x=>x.age>75).map(x=>`${x.id} report is ${r0(x.age)} minutes old`) : [], inputs: isNow? [I("At your location", s.code==null? null : WMO[s.code]||"Code "+s.code, model), I("Storm scan", !S.ring? null : S.ring.near!=null? `Storm about ${S.ring.near} mi out` : "Nothing found", `Rings at ${st.hold} and ${st.disc} mi`), I("Airport reports", !S.nws||S.nws.down? null : sts.length? sts.map(x=>x.id).join(", ") : "None nearby", sts.length? `Newest ${r0(Math.min(...sts.map(x=>x.age??0)))} min old` : "National Weather Service")] : [I("Conditions", s.code==null? null : WMO[s.code]||"Code "+s.code, model), I("Storm energy (CAPE)", s.cape==null? null : r0(s.cape)+" J/kg", model), I("Chance of precipitation", s.pop==null? null : r0(s.pop)+"%", model)],
       rules: isNow? [R(`Emergency only within ${st.hold} miles`, lt.d!=null&&lt.d<=st.hold), R(`Heads up within ${st.disc} miles`, lt.d!=null&&lt.d<=st.disc)] : [R("Emergency only when a thunderstorm is forecast", lt.d===0), R("Heads up when storm energy is over 1,500 and the chance is 40% or more", !!lt.maybe)]}); }
  // Daylight
  { const su = sunState(s.t, S.wx.sun); const l = su.s==="day"? 0 : 1;
    add("sun","Daylight", su.s==="day"? "Day" : su.s==="twilight"? "Twilight" : "Night","", su.s==="day"? `Sunset ${fmtTime(su.set,tz)}` : su.rise? `Sunrise ${fmtTime(su.rise,tz)}` : "", l,
      su.s==="night"? "Night: anti-collision lights required" : "Twilight: anti-collision lights required", "Obstacles and wires are harder to see, and visual sensors work poorly in the dark.",
      ["At night and in twilight, Part 107 requires anti-collision lighting visible for 3 statute miles.", su.rise? `Sunrise ${fmtTime(su.rise,tz)}.` : "", su.set? `Sunset ${fmtTime(su.set,tz)}.` : ""].filter(Boolean)); }
  // Airspace
  { const A = S.air; let l = -1, val = "…", sub = "Checking FAA data", title = "", det = [];
    if(A){ const list = A.items.slice().sort((a,b)=>b.l-a.l); l = list.length? list[0].l : A.groups.every(g=>g[1])? 0 : -1; title = list.length? list[0].t : "";
const web = A.groups.filter(g=>!g[1]);
      val = l===3? "No-fly" : l===2? "Restricted" : l===1? "Check" : l===0? "All clear" : web.length===1 && web[0]===A.groups[3]? "Check TFRs" : "Not fully checked"; // All clear never covers NOTAMs
      sub = list.length? `${list.length} item${list.length>1?"s":""} to review` : l===0? "NOTAMs not included" : "Some FAA data is missing"; det = list.map(i=>i.t); }
    add("air","Airspace", val,"", sub, l, title, "Flying in restricted airspace can bring FAA enforcement and conflicts with other aircraft.", det); }
  // Kp
  if(S.kp!=="x"){ const k = S.kp; const l = k==null? -1 : k>=7?2 : k>=5?1 : 0;
    add("kp","Kp index", k==null? "—" : k.toFixed(1), "", k==null? "Unavailable" : k>=5? "Geomagnetic storm" : "Quiet", l, `Kp ${k!=null?k.toFixed(1):""}: GPS accuracy may drift`,
      "GPS position can wander, which affects hover, return-to-home and precise dock landings. Have RTK working and be ready to fly manually.",
      ["Kp measures geomagnetic activity. Under 5 is normal; 5 or more can degrade GPS.", "Source: NOAA Space Weather Prediction Center."]); }
  // Satellites
  if(S.tle!=="x"){ const n = countSats(S.tle, S.loc.lat, S.loc.lon, s.t); const l = n==null? -1 : n<8?1 : 0;
    add("sats","Satellites", n==null? "—" : n, "", n==null? "Unavailable" : "In view", l, `Only ${n} navigation satellites in view`, "Position hold may be weak. Wait for a solid lock before takeoff.",
      ["GPS, Galileo, BeiDou and GLONASS satellites more than 10° above an open horizon.", "Buildings, tanks and structures will block some of them."]); }

  // NWS alerts feed the verdict as notes
  const notes = [];
  if(isNow && S.nws){ for(const a of S.nws.alerts){ if(/Tornado Warning/i.test(a.event)) notes.push({l:3, title:"Tornado Warning in effect", risk:""}); else if(/Warning/i.test(a.event) && !/Severe Thunderstorm/i.test(a.event)) notes.push({l:1, title:`${a.event} in effect`, risk:""}); } }
  if(d.id==="elios3") notes.push({l:1, title:"The Elios 3 is built for indoor and confined-space flights", risk:"Outdoors it has little wind margin and no GPS hold."});

  const T = id => tiles.find(t=>t.id===id), c01 = v => Math.max(.04, Math.min(1, v||0));
  T("sun").l = 0; // the pilot knows if it is dark
  T("wind").g = c01(wa/d.wind); T("wind").dir = s.dir;
  T("gust").g = c01(Math.max(ga/(d.wind*1.3), (s.gust10||0)/(d.windTL*1.25)));
  T("temp").g = c01(Math.max(1-(s.temp-d.tmin)/40, 1-(d.tmax-s.temp)/40));
  T("ice").g = c01(["None","Possible","Likely","Severe","Extreme"].indexOf(T("ice").val)/4);
  T("precip").g = c01(precipClass(s)/(d.rain+2));
  T("vis").g = c01(s.vis==null? 0 : (10-Math.min(10,s.vis))/7);
  T("cloud").g = c01(cb.ft==null? 0 : (st.alt+500)/Math.max(cb.ft,1));
  T("ltg").g = c01([0,.55,1,1][Math.max(0,T("ltg").l)]);
  // Is it calmer lower down?
  let tip = "";
  if(Math.max(T("wind").l, T("gust").l) >= 2){
    const lvAt = h => { const w = windAt(s,h)??0, g = Math.max(s.gust10??0, w*1.2), p = w/d.wind, pg = g/d.wind, pt = (s.gust10??0)/d.windTL;
      return {l: Math.max(p>=1?3:p>=.85?2:0, pg>=1.3?3:pg>=1?2:0, pt>=1.25?3:pt>=1?2:0), w, g}; };
    for(const h of [250,200,150,100,50]){ if(h>=st.alt) continue; const r = lvAt(h); if(r.l<2){ tip = `<b>Calmer down low.</b> At or below ${h} ft the wind is about ${r0(r.w)} mph with gusts near ${r0(r.g)} mph, inside the ${esc(d.name)}'s limits.`; break; } }
  }
  const level = Math.max(0, ...tiles.map(t=>t.l), ...notes.map(n=>n.l));
  const reasons = tiles.filter(t=>t.l>0).map(t=>({id:t.id,l:t.l,title:t.title,risk:t.risk})).concat(notes).sort((a,b)=>b.l-a.l);
  const shown = tiles.filter(t=>!HIDE.has(t.id));
  return {tiles:shown, level, reasons, tip, at, air:T("air"), gaps:shown.filter(t=>t.l<0), wind:wa0==null? null : {mph:wa, gust:ga, dir:s.dir, alt:st.alt}};
}
const HIDE = new Set(["sun","air","kp","sats"]);
