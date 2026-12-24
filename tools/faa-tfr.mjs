// Copies the FAA's temporary flight restrictions, with their shapes, for the app to read. The FAA site can't be read from another web page.
// node tools/faa-tfr.mjs out.json   Fails, and so leaves the last good copy in place, if anything looks wrong.
import {writeFileSync} from "node:fs";
const B = "https://tfr.faa.gov", H = {headers:{"user-agent":"flight-check (github.com/Choff461/flight-check)", accept:"application/json"}};
const get = async p => { let err; for(let i=0;i<4;i++){ try{ const r = await fetch(B+p, {...H, signal:AbortSignal.timeout(30000)}); if(!r.ok) throw new Error(`${r.status} from ${p.slice(0,60)}`); return await r.json(); }catch(e){ err = e; console.log("Try", i+1, String(e.message)); await new Promise(r=>setTimeout(r, 8000*(i+1))); } } throw err; };
const list = await get("/tfrapi/getTfrList");
const map = await get("/geoserver/TFR/ows?service=WFS&version=1.1.0&request=GetFeature&typeName=TFR:V_TFR_LOC&maxFeatures=2000&outputFormat=application/json&srsname=EPSG:4326");
if(!Array.isArray(list) || !list.length || !list.every(t=>t.notam_id)) throw new Error("Unexpected list from the FAA");
if(!Array.isArray(map.features) || !map.features.length || (map.totalFeatures||0) > map.features.length) throw new Error("Unexpected or partial map from the FAA");
const idOf = f => String(f.properties.NOTAM_KEY||"").split("-")[0], r4 = v => Math.round(v*1e4)/1e4, shapes = new Map();
for(const f of map.features){ const id = idOf(f), g = f.geometry; if(!id || !g) continue;
  const polys = g.type==="Polygon"? [g.coordinates] : g.type==="MultiPolygon"? g.coordinates : null; if(!polys) continue;
  const flat = polys.map(p=>p.map(ring=>ring.map(c=>[r4(c[0]), r4(c[1])])));
  for(const c of flat.flat(2)) if(!(c[0]>=-180 && c[0]<=180 && c[1]>=-90 && c[1]<=90)) throw new Error("Coordinates are not longitude, latitude");
  shapes.set(id, (shapes.get(id)||[]).concat(flat)); }
const tfrs = list.map(t=>({id:t.notam_id, type:t.type||"", state:t.state||"", text:t.description||"", shape:shapes.get(t.notam_id)||null}));
// A shape whose notice is missing from the list still counts
for(const f of map.features){ const id = idOf(f); if(shapes.has(id) && !tfrs.some(t=>t.id===id)) tfrs.push({id, type:f.properties.LEGAL||"", state:f.properties.STATE||"", text:f.properties.TITLE||"", shape:shapes.get(id)}); }
writeFileSync(process.argv[2], JSON.stringify({at:Date.now(), source:"tfr.faa.gov", tfrs}));
console.log(`${tfrs.length} restrictions, ${tfrs.filter(t=>!t.shape).length} without a shape`);
