/* Deterministic detector checks using the shipped implementation. */
const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const c={window:{}};vm.createContext(c);vm.runInContext(fs.readFileSync(__dirname+'/../training/recorder.js','utf8'),c);
let checks=0;function ok(v,msg){assert.ok(v,msg);checks++;}
const detector=(floor=0,pause=1500)=>c.window.TCRecorder.createDetector({noiseFloor:floor,pauseMs:pause});
let d=detector();for(let t=0;t<10000;t+=30)ok(d.sample(0,t).state==='listening','silence before speech never advances');
d=detector();d.sample(.1,0);d.sample(0,30);ok(d.sample(0,3000).state==='listening','single pop ignored');
d=detector();for(let t=0;t<=150;t+=30)d.sample(.08,t);ok(d.sample(.001,180).state==='quiet','150ms No reply detected');ok(d.sample(.001,1679).state==='quiet','full pause required');ok(d.sample(.001,1680).state==='done','1.5s quiet advances');ok(d.sample(.001,4000)===undefined,'only one completion');
d=detector();d.sample(.08,0);d.sample(.08,150);d.sample(0,180);d.sample(0,1500);ok(d.sample(.08,1600).state==='voice','resumed speech resets quiet');d.sample(0,1700);ok(d.sample(0,3100).state==='quiet','old deadline cancelled');ok(d.sample(0,3200).state==='done','new deadline honored');
d=detector(.03);for(let t=0;t<6000;t+=30)d.sample(.035,t);ok(d.sample(.035,6100).state==='listening','ambient hum not speech');d.sample(.1,6200);d.sample(.1,6380);d.sample(.035,6410);ok(d.sample(.035,7910).state==='done','noise-floor quiet threshold permits completion in hum');
d=detector(0,2200);d.sample(.1,0);d.sample(.1,150);d.sample(0,180);ok(d.sample(0,1680).state==='quiet','relaxed mode not cut off at 1.5s');ok(d.sample(0,2380).state==='done','relaxed 2.2s honored');
console.log(checks+' v16 detector assertions passed.');
