"use strict";
/* ---------- L3 setup (Zenmuse L3 on M400). Rates, returns, heights and photo sizes are DJI's published figures. ---------- */
const L3_JOBS = [
  {id:"struct",  name:"Pipe racks & structures", route:"Area Route", coll:"Oblique", scan:"Star-Shaped", ret:16, mph:11, side:80, fwd:70, margin:33},
  {id:"terrain", name:"Terrain & stockpiles",    route:"Area Route", coll:"Ortho",   scan:"Linear",         ret:8,  mph:22, side:30, fwd:70},
  {id:"tank",    name:"Tanks & vessels",         route:"Area Route", coll:"Oblique", scan:"Star-Shaped",    ret:16, mph:11, side:80, fwd:70, margin:50},
  {id:"line",    name:"Power lines & corridors", route:"Power Line Follow", coll:null, scan:"Non-repetitive", ret:16, mph:22, side:null, fwd:null}
];
const L3_H = (()=>{ const a=[]; for(let h=40;h<=400;h+=10) a.push(h); for(let h=450;h<=1000;h+=50) a.push(h); for(let h=1100;h<=1600;h+=100) a.push(h); return a; })();
const L3_WHAT = {
  "Route type":"The kind of flight plan you draw in Pilot 2.",
  "Return mode":"One laser pulse can bounce back more than once: off a pipe, then the pipe behind it, then the ground. This is how many bounces the L3 keeps.",
  "Sampling rate":"How many laser pulses the L3 fires each second. More pulses means more points.",
  "Scanning mode":"The pattern the laser sweeps in under the drone.",
  "Photo resolution":"The size of the photos the L3 takes while it scans.",
  "RGB coloring":"Paints every lidar point with its real color from the photos.",
  "Collection":"Whether the sensor looks straight down or at an angle.",
  "Grid route":"Flies the box twice, once in each direction, like a tic-tac-toe grid. The camera stays straight down the whole time.",
  "Altitude mode":"What the drone measures its height from.",
  "Route altitude":"How high the drone flies the route, measured from where it took off.",
  "Follow altitude":"How high the drone stays above whatever is under it.",
  "Height above line":"How far above the wires the drone flies.",
  "Elevation optimization":"A DJI option meant to improve how accurate heights are in the scan.",
  "IMU calibration":"Quick speed-up and slow-down runs that keep the L3's motion sensor accurate, so the scan lines up.",
  "Efficiency mode":"A shortcut that skips some calibration moves to finish the flight faster.",
  "Speed":"How fast the drone flies along each pass.",
  "Side overlap (LiDAR)":"How much each pass overlaps the pass beside it.",
  "Forward overlap (Visible)":"How much each photo overlaps the next one.",
  "Margin":"How far past the edge of your box the flight lines reach.",
  "Safe takeoff altitude":"How high the drone climbs straight up before it flies to the route.",
  "Course angle":"Which direction the passes run across your box.",
  "Upon completion":"What the drone does when the scan is finished.",
  "Photo mode":"How the L3 decides when to take each photo.",
  "Custom camera angle":"Lets you tilt the camera to an angle you pick yourself.",
  "Route start point":"Which corner of the box the drone starts the first pass from.",
  "Takeoff speed":"How fast the drone flies from takeoff to the start of the route.",
  "Custom GEO zone obstacle bypassing":"Lets the route plan go around no-fly zones your team has drawn.",
  "Bypass obstacles on flight route":"Whether the drone flies around obstacles it sees on its own or stops instead."
};
const L3_RET = {4:"Quad (4)", 8:"Octa (8)", 16:"Hexadeca (16)"};
const L3_SCAN = {
  "Linear":"DJI: Linear gives the highest positional accuracy and the most even point spacing. Use it any time you'll measure from the scan.",
  "Star-Shaped":"Scans from several angles, so it sees more of the sides. DJI: slightly lower accuracy than Linear, with broader coverage.",
  "Non-repetitive":"Widest look at wires and towers, and what DJI uses for power lines. DJI: the lowest accuracy of the three modes."
};
const L3 = Object.assign({job:"struct", h:200, pri:"acc"}, store.get("l3", {}));
if(!L3_JOBS.some(j=>j.id===L3.job)) L3.job = "struct";
if(!L3_H.includes(L3.h)) L3.h = 200;
if(L3.pri!=="det") L3.pri = "acc";
let l3Rows = [], l3Nums = [];

/* Pure: everything the L3 tab shows, from job + height (ft) + priority. */
function l3Plan(jobId, h, pri){
  const j = L3_JOBS.find(x=>x.id===jobId), line = j.id==="line", warns = [], rows = [];
  // Sampling rate. DJI: 2 MHz to 164 ft (50 m), 1 MHz to 328 ft (100 m), 350 kHz to 984 ft (300 m), 100 kHz above.
  // DJI's manual: 1 MHz and 2 MHz need Real-Time Follow (works from 98 ft / 30 m), and Power Line Follow is 350 kHz.
  const det = pri==="det" && !line;
  let khz = h>984? 100 : 350;
  if(det && h>=98){ if(h<=164) khz = 2000; else if(h<=328) khz = 1000; }
  const hi = khz>=1000, rateName = hi? `${khz/1000} MHz` : `${khz} kHz`;
  const maxRet = khz===2000? 4 : khz===1000? 8 : 16, ret = Math.min(j.ret, maxRet);
  const mp100 = h>492; // DJI: 12K (100 MP) above 492 ft (150 m), 6K (25 MP) at or below
  const scan = det || line? j.scan : "Linear";

  if(h<66) warns.push({l:2, t:`Under 66 ft the photos can show a seam. Stay 66 ft or more ${line? "from the line" : "above the subject"}.`});
  if(det && !hi) warns.push({l:2, t: h<98? `Too low for the high-detail rates. They need Real-Time Follow, which starts at 98 ft.` : `Too high for the high-detail rates. Drop to 328 ft for 1 MHz or 164 ft for 2 MHz.`});
  if(line && h>262) warns.push({l:2, t:`Farther than DJI recommends: 164 to 262 ft above transmission lines, 98 to 164 ft above distribution.`});
  if(!line && h>400) warns.push({l:2, t:`Above 400 ft needs a waiver, unless you stay within 400 ft of a structure.`});

  const R = (g,k,v,why)=>rows.push({g,k,v,why});
  R("Route","Route type", j.route, line? "Use Power Line Follow on lines of 10 kV and up. It tracks the wire for you. For pipelines and roads, use a Linear Route instead." : "Draw the box around the job and Pilot 2 plans the passes.");
  R("Payload settings","Return mode", L3_RET[ret], ret<j.ret? `${rateName} tops out at ${ret} returns. That's the trade for the faster rate.` : ret===16? "More returns catch the edges of steel and wire, and what sits behind them. It only costs file size." : "Enough to get through grass, brush and handrails. Go to Hexadeca for thick brush or trees.");
  R("Payload settings","Sampling rate", rateName,
    khz===350? (line? "DJI recommends 350 kHz for Power Line Follow." : "DJI's accuracy numbers are measured at 350 kHz. Good up to 984 ft.") :
    khz===100? "Above 984 ft the laser needs the slower, stronger pulse to reach the ground." :
    khz===1000? "About 3 times the points of 350 kHz. DJI recommends it only at 328 ft and under, requires Real-Time Follow, and warns it can produce measurement errors." :
    "About 6 times the points of 350 kHz. DJI recommends it only at 164 ft and under, requires Real-Time Follow, and warns it can produce measurement errors.");
  R("Payload settings","Scanning mode", scan, L3_SCAN[scan]);
  R("Payload settings","Photo resolution", mp100? "12K" : "6K", "DJI recommends 12K above 492 ft to keep the photos sharp. Below that, 6K is plenty and saves card space.");
  R("Payload settings","RGB coloring", "On", "Colors the point cloud from the photos, so it's far easier to read in Terra.");
  if(j.coll) R("Route settings","Collection", j.coll, j.coll==="Oblique"? "Oblique flies 5 routes in one mission: one straight down, then one tilted toward each side so it sees the walls. The gimbal points down on the first route; that's normal. To check it took: Pilot 2 shows two extra settings, Side Overlap (Oblique) and Frontal Overlap (Oblique), and the estimated time gets several times longer. Leave the oblique overlaps at their defaults." : "Straight down. Best for ground and volumes.");
  if(j.coll) R("Route settings","Grid route", j.coll==="Oblique"? "Off" : "Optional", j.coll==="Oblique"? "Turn it off. With Grid Route on, the gimbal stays pointed straight down and the drone only flies the box 2 ways, so you don't get the tilted views of the walls. With it off, Oblique flies the tilted routes." : "On flies the box 2 ways, crossing over itself, with the camera straight down. Turn it on if you want extra coverage of piles and berms; it takes about twice as long.");
  if(!line) R("Route settings","Altitude mode", hi? "Real-Time Follow" : "Relative to Takeoff", hi? `DJI requires Real-Time Follow for ${rateName}. The drone holds its height off what the lidar sees. It works from 98 to 984 ft.` : "Steady and simple on a flat site. Use Real-Time Follow if the ground rises or drops more than a quarter of your flight height.");
  R("Route settings", line? "Height above line" : hi? "Follow altitude" : "Route altitude", `${h} ft`, line? "Measured from the highest wire. DJI recommends 164 to 262 ft for transmission lines and 98 to 164 ft for distribution." : j.id==="tank"? "For a sharp 3D model, aim for about 100 ft above the top of the tank, and never closer than 66 ft." : "Keep at least 66 ft above the tallest thing in the box.");
  if(!line){
    R("Route settings","Elevation optimization", "On", "On in DJI's own setup. Leave it on.");
    R("Route settings","Safe takeoff altitude", "66 ft", "The drone climbs straight up to this height before heading to the first line. 66 ft is DJI's default. Raise it only if something taller than that sits between you and the route, like a stack or a tower.");
    R("Route settings","IMU calibration", "On", "Adds short calibration runs that keep the scan from drifting. They reach past your box, so make sure that space is clear.");
    R("Route settings","Efficiency mode", "Off", "Saves time by trimming the calibration runs, but DJI says it can slightly reduce accuracy. If you do turn it on, switch on Point Cloud Accuracy Optimization in Terra.");
  }
  R("Route settings","Speed", `${j.mph} mph`, "Slower puts more points on the subject. DJI tested accuracy at 34 mph, so there's room to speed up on big areas.");
  if(j.id==="tank") R("Route settings","Course angle", "Fly it twice", "Fly the route once at Pilot 2's angle, then save a copy turned 90° and fly that too. Every side of the shell gets scanned from two directions, which makes the 3D model much more complete.");
  else if(!line) R("Route settings","Course angle", "Pilot 2's pick", "Pilot 2 lines the passes up with the long side of your box, which means the fewest turns. For the most complete scan of tanks and steel, save a copy of the route with the angle turned 90° and fly both.");
  R("Route settings","Upon completion", "Return To Home", "Brings the drone straight back when the scan is done.");
  if(j.side!=null){
    R("Advanced","Side overlap (LiDAR)", `${j.side}%`, j.side>=50? "DJI's own tests use 20%. 80% puts the passes close together, so even a small site gets several passes and every side of the steel is seen from more than one angle." : "DJI's own tests use 20%. A little extra fills in the sides of piles and berms.");
    R("Advanced","Forward overlap (Visible)", `${j.fwd}%`, "Photo overlap, used to color the points and build the photo map.");
    if(j.margin) R("Advanced","Margin", `${j.margin} ft`, j.id==="tank"? "Set it about equal to the tank's height. The passes outside the box are the ones that scan the shell." : "Adds passes just outside your box that look back in, so the outside edges of the tanks and steel get scanned too.");
  }
  if(!line){
    R("Advanced","Photo mode", "Timed Interval Shot", "Takes photos on a steady timer so the color on the points comes out even. Leave it.");
    R("Advanced","Custom camera angle", "Off", "The collection setting already points the sensor where it needs to look.");
    R("Advanced","Route start point", "Nearest corner", "Optional. Starting at the closest corner cuts the flying out to the first line. Skip it if you don't care.");
    R("Advanced","Takeoff speed", "Leave default", "How fast it climbs and flies to the first line. It doesn't touch the scan, so the default is fine.");
    R("Advanced","Custom GEO zone obstacle bypassing", "On", "Routes around no-fly areas your team has drawn in DJI's software. If you haven't drawn any, it does nothing.");
  }
  R("Advanced","Bypass obstacles on flight route", "Off", "If it's on, the drone swerves around things it sees and bends your scan lines. Off, obstacle sensing still stops the drone instead of letting it hit something. Your height has to clear the tallest thing on the route.");

  // Numbers. Swath: 80 degree scan. Density fitted to Pilot 2's own readout (0.69 x pulses / area swept), single pass.
  const swath = 2*h*Math.tan(rad(40)), v = j.mph*MI/3600, m2 = 0.69*khz*1000/(v*swath*FT), ft2 = m2*FT*FT;
  const gsd = h*0.0012*(mp100?1:2); // inches per pixel: 100 MP is 3 cm at 300 m; 25 MP is twice that
  const nums = [
    {label:"Point density", short:"Density", val: ft2>=10? Math.round(ft2) : ft2.toFixed(1), unit:"pts/ft²", sub:"one pass", detail:["Estimated points on each square foot of ground from a single pass.", j.side? `With ${j.side}% side overlap, the overlapping strips get more.` : "Slower flight or a lower height raises it.", "Pilot 2 shows its own Point Cloud Density on the route screen. Trust that one."]},
    {label:"Swath", val: Math.round(swath), unit:"ft", sub: j.side!=null? `${Math.round(swath*(1-j.side/100))} ft apart` : "each pass", detail:["Width of ground the lidar covers on each pass.", j.side!=null? `At ${j.side}% side overlap the passes land about ${Math.round(swath*(1-j.side/100))} ft apart.` : "One pass covers this much either side of the line."]},
    {label:"Photo detail", short:"Pixel size", val: gsd<1? gsd.toFixed(2) : gsd.toFixed(1), unit:"in/px", sub: mp100? "12K photos" : "6K photos", detail:["Size of one photo pixel on the ground. Smaller is sharper.", "Pilot 2 calls this Ortho GSD."]}
  ];
  return {job:j, khz, rateName, ret, scan, warns, rows, nums, swath, ft2};
}
