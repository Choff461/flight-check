// node tests/shots.cjs <outdir>   Full-page screenshots of every tab, both themes, desktop and phone, with fixed synthetic weather and routes.
const {chromium}=require(process.env.PLAYWRIGHT||'playwright'),fs=require('fs'),path=require('path'),{serve,weather}=require('./serve.cjs');
const out=process.argv[2]||'shots',only=process.argv[3];fs.mkdirSync(out,{recursive:true});
const K=f=>path.join(process.env.KMZ||__dirname+'/kmz',f+'.kmz');
(async()=>{const {url,close}=await serve(),b=await chromium.launch({executablePath:'/usr/bin/google-chrome',args:['--force-color-profile=srgb']});
 for(const [dev,vp,mob] of [['desktop',{width:1440,height:900},false],['phone',{width:390,height:844},true]])for(const th of ['dark','light']){
  if(only&&!(`${dev}-${th}`).includes(only))continue;
  const c=await b.newContext({viewport:vp,hasTouch:mob,isMobile:mob,deviceScaleFactor:mob?2:1,timezoneId:'America/Chicago'}),p=await c.newPage();p.on('pageerror',e=>console.log('ERR',dev,th,e.message));
  await p.addInitScript(t=>{localStorage.setItem('fc.theme',JSON.stringify(t));localStorage.setItem('fc.loc',JSON.stringify({lat:40.2,lon:-100.1,name:'Test site, KS'}));},th);
  await weather(p);await p.goto(url);await p.waitForTimeout(2500);// grow the window to the page so the pinned phone menu sits at the bottom, not mid-page
  const s=async n=>{await p.evaluate(()=>scrollTo(0,0));if(mob){const h=await p.evaluate(()=>document.documentElement.scrollHeight);await p.setViewportSize({width:vp.width,height:Math.max(h,vp.height)})}await p.waitForTimeout(700);await p.screenshot({path:`${out}/${n}-${dev}-${th}.png`,fullPage:true});if(mob)await p.setViewportSize(vp)};
  await s('weather');await p.click('[data-id=ice]');await p.waitForTimeout(400);await p.screenshot({path:`${out}/icing-help-${dev}-${th}.png`});await p.keyboard.press('Escape');
  await p.evaluate(()=>showTab('l3'));await p.waitForTimeout(1500);await s('lidar');
  await p.evaluate(()=>showTab('rt'));await s('routes-before');await p.setInputFiles('#file',K('good varied'));await p.waitForTimeout(1500);await s('routes-after');await c.close()}
 await b.close();close()})();
