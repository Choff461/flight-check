/* Shared inputs for the baseline and the redesign. Synthetic data only. Used in the page by tests/*.cjs */
(() => {
  const T0 = Date.UTC(2026, 11, 24, 18, 0, 0);
  const base = {t:T0, temp:55, rh:45, dew:34, precip:0, pop:0, snow:0, code:0, cloud:5, cloudLow:0, vis:10, w10:6, w80:9, w120:10, dir:225, gust10:9, isDay:1, cape:0};
  const wx = [];
  const add = (name, over) => wx.push({name, s:Object.assign({}, base, over)});
  add("calm", {});
  for (const w of [18.8,18.9,18.95,22.9,22.95,23,26.4,26.5,26.99,27,27.01,27.4,27.6,33,33.1]) add("wind "+w, {w10:w, w80:w, w120:w, gust10:w});
  for (const g of [15.2,15.3,17.9,18,18.1,22.4,22.5,22.94,22.95,26.4,26.5,26.99,27,27.3,27.49,27.5,33.7,33.75,35,35.09,35.1,36]) add("gust "+g, {gust10:g});
  for (const t of [-5,-4.1,-4,-3.9,4.9,5,13.9,14,22.9,23,31.9,32,41,94.9,95,95.1,104,104.1,113,113.1,122,122.4,122.6]) add("temp "+t, {temp:t, dew:t-20, rh:35});
  for (const t of [4,5,20,26,27,32,33,34,36,37]) for (const rh of [79,80,85,90,93,100]) for (const code of [0,3,45,48,71,73]) add(`ice ${t}F ${rh}% code${code}`, {temp:t, rh, dew:t-(100-rh)/5, code, precip:code>=71?1:0, vis:code===48?0.4:6, cloudLow:code?90:0, cloud:code?95:0});
  for (const c of [51,53,55,56,57,61,63,65,66,67,71,75,77,80,81,82,85,86,95,96,99]) for (const mm of [0,1,3,8]) add(`precip code${c} ${mm}mm`, {code:c, precip:mm, temp:c>=71&&c<=86&&![80,81,82].includes(c)?25:45, dew:20, cloudLow:100, cloud:100});
  for (const v of [0.4,2.9,2.99,3,3.1,4.9,5,9.9,10]) add("vis "+v, {vis:v});
  for (const sp of [1,2,2.42,3,3.5,3.52,5,8,20]) add("cloud spread "+sp, {temp:60, dew:60-sp, cloudLow:80, cloud:90});
  for (const cape of [1500,1501,3000]) for (const pop of [39,40,90]) add(`cape ${cape} pop ${pop}`, {cape, pop});
  const miss = [];
  for (const k of ["temp","rh","dew","code","vis","w10","w80","w120","dir","gust10","cloudLow","cloud","cape","pop"]) miss.push({name:"missing "+k, s:Object.assign({}, base, {[k]:null})});
  miss.push({name:"missing all wind", s:Object.assign({}, base, {w10:null,w80:null,w120:null,gust10:null})});
  miss.push({name:"cold, missing rh+dew", s:Object.assign({}, base, {temp:30,rh:null,dew:null})});
  const nws = [
    null,
    {stations:[{id:"KEQA",d:6,age:12,ts:true,layers:[{ft:900,amt:"BKN"}],hasSky:true}],alerts:[],state:"KS"},
    {stations:[{id:"KEQA",d:6,age:12,vcts:true,layers:[{ft:700,amt:"OVC"}],hasSky:true}],alerts:[],state:"KS"},
    {stations:[{id:"KEQA",d:17,age:12,ts:true,layers:[],hasSky:true}],alerts:[{event:"Tornado Warning"}],state:"KS"},
    {stations:[{id:"KEQA",d:6,age:12,layers:[{ft:400,amt:"SCT"}],hasSky:true}],alerts:[{event:"Wind Chill Warning"}],state:"KS"}
  ];
  window.FIX = {T0, wx, miss, nws, alts:[100,300,400]};
})();
