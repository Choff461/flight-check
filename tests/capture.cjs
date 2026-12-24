// node tests/capture.cjs <index.html to test> <out.json>   Runs every fixture through the page's own evaluator and calculator.
const {chromium}=require(process.env.PLAYWRIGHT||'playwright'),fs=require('fs'),http=require('http'),path=require('path');
const [,,page0,out]=process.argv, root=path.dirname(path.resolve(page0));
const srv=http.createServer((q,r)=>{let f=q.url.split('?')[0];if(f==='/')f='/'+path.basename(page0);try{const b=fs.readFileSync(root+decodeURI(f));r.setHeader('content-type',{'.html':'text/html','.js':'text/javascript','.css':'text/css','.webp':'image/webp'}[path.extname(f)]||'application/octet-stream');r.end(b)}catch(e){r.statusCode=404;r.end()}}).listen(0);
(async()=>{
 const b=await chromium.launch({executablePath:'/usr/bin/google-chrome'}),p=await b.newPage();
 await p.route(/^https:/,r=>r.abort());await p.goto(`http://localhost:${srv.address().port}/`);
 await p.addScriptTag({path:path.join(__dirname,'fixtures.js')});
 const res=await p.evaluate(()=>{
  const F=window.FIX,W={},M={},L={};
  S.loc={lat:40,lon:-100,name:"Test"};S.set={alt:300,hold:8,disc:20,ov:{}};S.kp="x";S.tle="x";S.air=null;S.ring=null;
  S.wx={tz:"UTC",cur:F.wx[0].s,hours:[],sun:[{rise:F.T0-5*36e5,set:F.T0+5*36e5}]};
  const run=(s,now)=>{const e=evaluate(s,now);return {level:e.level,tiles:e.tiles.map(t=>[t.id,t.l,String(t.val)]),reasons:e.reasons.map(r=>[r.l,r.title]),tip:e.tip}};
  for(const d of DRONES)for(const alt of F.alts){S.droneId=d.id;S.set.alt=alt;S.nws=null;
   for(const x of F.wx)W[`${d.id}|${alt}|${x.name}`]=run(x.s,false);
   if(alt===300){for(const x of F.miss){for(const now of [false,true])try{M[`${d.id}|${now?'now':'hour'}|${x.name}`]=run(x.s,now)}catch(e){M[`${d.id}|${now?'now':'hour'}|${x.name}`]={error:String(e.message)}}}
    F.nws.forEach((n,i)=>{S.nws=n;W[`${d.id}|now|nws${i}`]=run(F.wx[0].s,true)});S.ring={near:8};S.nws=null;W[`${d.id}|now|ring8`]=run(F.wx[0].s,true);S.ring={near:20};W[`${d.id}|now|ring20`]=run(F.wx[0].s,true);S.ring=null;}}
  for(const j of L3_JOBS)for(const h of L3_H)for(const pri of ["acc","det"]){const q=l3Plan(j.id,h,pri);L[`${j.id}|${h}|${pri}`]={rows:q.rows.map(r=>[r.g,r.k,r.v,r.why]),nums:q.nums.map(n=>[n.label,String(n.val),n.unit,n.sub]),warns:q.warns.map(w=>w.t),swath:q.swath,ft2:q.ft2,khz:q.khz}}
  return {drones:DRONES,l3h:L3_H,W,M,L,what:L3_WHAT};
 });
 fs.writeFileSync(out,JSON.stringify(res));console.log('weather',Object.keys(res.W).length,'missing-data',Object.keys(res.M).length,'lidar',Object.keys(res.L).length);
 await b.close();srv.close();
})().catch(e=>{console.error(e);process.exit(1)});
