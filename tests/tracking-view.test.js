'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {create,createPlayback,regionFromShape,calibrationFromShape,timeWindow,timeAtPixel}=require('../tracking-view');
const fs=require('node:fs');
function fixture(reducedMotion=false){
 let active=true, next=0;const jobs=new Map(), shown=[];
 const view=create({show:frame=>{shown.push(frame);},active:()=>active,reducedMotion,
  setTimer:(fn,delay)=>{assert.equal(delay,700);jobs.set(++next,fn);return next;},clearTimer:id=>jobs.delete(id)});
 const flush=()=>new Promise(resolve=>setImmediate(resolve));
 const tick=async()=>{const [id,fn]=jobs.entries().next().value; jobs.delete(id);fn();await flush();};
 return {view,shown,jobs,tick,flush,setActive:v=>{active=v;view.refresh();}};
}
test('auto comparison alternates the same view, and a manual choice pauses it',async()=>{
 const {view,shown,jobs,tick,flush}=fixture();
 assert.equal(view.mode,'compare');
 view.attach('cleaned');assert.equal(jobs.size,1);
 await tick();assert.deepEqual(shown,['original']);assert.equal(jobs.size,1);
 await tick();assert.deepEqual(shown,['original','cleaned']);
 view.choose('original');await flush();assert.equal(view.frame,'original');assert.equal(jobs.size,0);
 view.choose('compare');assert.equal(jobs.size,1);await tick();assert.equal(view.frame,'cleaned');
 view.detach();assert.equal(jobs.size,0);
});
test('reduced-motion default is static and hiding the page stops automatic comparison',async()=>{
 const {view,jobs,shown,tick,setActive}=fixture(true);
 assert.equal(view.mode,'cleaned');view.attach('cleaned');assert.equal(jobs.size,0);
 view.choose('compare');assert.equal(jobs.size,1);setActive(false);assert.equal(jobs.size,0);
 setActive(true);assert.equal(jobs.size,1);await tick();assert.deepEqual(shown,['original']);
 view.detach();setActive(false);setActive(true);assert.equal(jobs.size,0);
});
test('no stale callbacks apply after detaching a recording',async()=>{
 let resolve,shown=[];const tasks=new Map();let id=0;
 const view=create({show:frame=>{shown.push(frame);return new Promise(r=>resolve=r);},active:()=>true,setTimer:fn=>{tasks.set(++id,fn);return id;},clearTimer:k=>tasks.delete(k)});
 view.attach('cleaned');const [k,fn]=tasks.entries().next().value;tasks.delete(k);fn();
 await new Promise(r=>setImmediate(r));assert.deepEqual(shown,['original']);
 view.detach();view.attach('cleaned');resolve();await new Promise(r=>setImmediate(r));assert.equal(view.frame,'cleaned');assert.equal(tasks.size,1);
 view.detach();
});
test('detail has one trajectory container, a manual comparison and always-visible speed and fixed cleanup',()=>{
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 assert.match(html,/id="tr-trajectory"/);
 assert.doesNotMatch(html,/id="tr-(original|cleaned|preview)"/);
 for(const view of ['original','cleaned','compare'])assert.match(html,new RegExp('data-tr-view="'+view+'"'));
 const section=html.split('id="tracking"')[1].split('id="spectral"')[0];
 assert.match(section,/id="tr-speed"/);
 assert.doesNotMatch(section,/<details\b/);
 for(const input of ['calibrate','undo-line','already-cm','calibration-form','line-cm','time','span','play','exclude','undo-area','clear-areas'])assert.match(section,new RegExp('id="tr-'+input+'"'));
 assert.doesNotMatch(html,/id="(?:tr|mv)-(?:cutoff|order)"/);
 assert.match(html,/trackingDensityTraces\(\[path\],r\.density\)/);
});

test('rectangles are normalized and stored in uncalibrated source units',()=>{
 assert.deepEqual(regionFromShape({type:'rect',x0:5,x1:1,y0:8,y1:2},.5),[2,10,4,16]);
 assert.equal(regionFromShape({type:'rect',x0:1,x1:1,y0:1,y1:2},1),null);
 assert.equal(regionFromShape({type:'rect',x0:1,x1:2,y0:1,y1:2},0),null);
});
test('time scrubber clips windows to the source clock including short and absolute-time recordings',()=>{
 assert.deepEqual(timeWindow([100,1000],300,800),{start:700,end:1000,span:300,offset:600,maxOffset:600,all:false});
 assert.deepEqual(timeWindow([10,25],300,5),{start:10,end:25,span:15,offset:0,maxOffset:0,all:true});
 assert.deepEqual(timeWindow([-5,15],'all',10),{start:-5,end:15,span:20,offset:0,maxOffset:0,all:true});
});

test('playback advances in recording seconds, stops on hiding, and restarts at the end',()=>{
 let t=0,offset=0,active=true,id=0;const jobs=new Map(),changes=[],frames=[];
 const playback=createPlayback({active:()=>active,getWindow:()=>timeWindow([100,120],5,offset),
   onFrame:v=>{offset=v;frames.push(v);},onChange:v=>changes.push(v),now:()=>t,
   setTimer:(fn,delay)=>{assert.equal(delay,250);jobs.set(++id,fn);return id;},clearTimer:k=>jobs.delete(k)});
 const tick=ms=>{t+=ms;const [key,fn]=jobs.entries().next().value;jobs.delete(key);fn();};
 playback.start();assert.equal(playback.playing,true);tick(250);assert.equal(offset,.25);
 tick(1250);assert.equal(offset,1.5);
 active=false;playback.refresh();assert.equal(playback.playing,false);assert.equal(jobs.size,0);
 active=true;offset=14.9;playback.start();tick(250);assert.equal(offset,15);assert.equal(playback.playing,false);
 playback.start();assert.equal(offset,0);playback.stop();assert.deepEqual(changes,[true,false,true,false,true,false]);
 assert.deepEqual(frames,[.25,1.5,15,0]);
});
test('short windows, stacked filtered panels, and 50 cm/s default are wired',()=>{
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 for(const value of [5,10,15,30])assert.match(html,new RegExp('<option value="'+value+'">'+value+' s</option>'));
 assert.doesNotMatch(html,/id="tr-(?:maxSpeed|maxGap|repair|removeSpikes|speed-hist|summary)"/);
 assert.deepEqual(require('../engine.js').trackingCleanupDefaults,{maxSpeed:50,maxGap:.5,removeSpikes:true,repair:true});
 assert.doesNotMatch(html,/tr-speed-title|track-density-key/);assert.match(html,/aria-label="Filtered speed"/);assert.match(html,/yaxis:i\?'y2':'y'/);
 assert.match(html,/createPlayback\(/);
});

test('drawn calibration line uses immutable camera coordinates and rejects zero length',()=>{
 assert.deepEqual(calibrationFromShape({type:'line',x0:2,y0:3,x1:8,y1:11},.5),{x0:4,y0:6,x1:16,y1:22});
 assert.equal(calibrationFromShape({type:'line',x0:2,y0:3,x1:2,y1:3},.5),null);
 assert.equal(calibrationFromShape({type:'rect',x0:2,y0:3,x1:8,y1:11},.5),null);
 assert.equal(calibrationFromShape({type:'line',x0:2,y0:3,x1:8,y1:11},0),null);
});
test('tracking calibration no longer requires typing coordinate units',()=>{
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const section=html.split('id="tracking"')[1].split('id="spectral"')[0];
 assert.doesNotMatch(section,/id="tr-(?:box|height|distance-hist)"/);
 assert.match(section,/Draw calibration line/);assert.match(section,/Measured length \(cm\)/);
 assert.match(html,/calibration\?'drawline':mode==='area'\?'drawrect':false/);
 assert.match(html,/calibrationLines:trackingReview.calibrationLines/);
});

test('timeline speed changes preserve elapsed recording time and stop at the end',()=>{
 const jobs=new Map();let t=0,offset=0,id=0;const frames=[],changes=[];
 const playback=createPlayback({rate:10,active:()=>true,getWindow:()=>timeWindow([100,160],5,offset),
   onFrame:v=>{offset=v;frames.push(v);},onChange:v=>changes.push(v),now:()=>t,
   setTimer:fn=>{jobs.set(++id,fn);return id;},clearTimer:key=>jobs.delete(key)});
 const tick=ms=>{t+=ms;const [key,fn]=jobs.entries().next().value;jobs.delete(key);fn();};
 playback.start();tick(250);assert.equal(offset,2.5);
 t+=100;playback.setRate(20);assert.equal(offset,3.5);assert.equal(playback.rate,20);
 tick(150);assert.equal(offset,6.5);playback.setRate(0);assert.equal(playback.rate,20);
 playback.setRate(50);tick(1000);assert.equal(offset,55);assert.equal(playback.playing,false);
 assert.deepEqual(frames,[2.5,3.5,6.5,55]);assert.deepEqual(changes,[true,false]);assert.equal(jobs.size,0);
});
test('tracking timeline offers compact 1×–200× playback controls with 20× default',()=>{
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 assert.match(html,/id="tr-rate" aria-label="Playback speed"/);
 const select=html.split('id="tr-rate"')[1].split('</select>')[0];
 for(const rate of [1,2,5,10,20,50,100,200])assert.match(select,new RegExp('value="'+rate+'"'));
 assert.match(select,/value="20" selected/);
 assert.match(html,/rate:Number\(\$\('tr-rate'\)\.value\)/);
 assert.match(html,/trackingPlayback\.setRate\(\$\('tr-rate'\)\.value\)/);
});

test('Tracking plot axes and toolbars are locked; trajectory drawing and speed seeking are explicit',()=>{
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const trajectory=html.split('async function drawTrackingTrajectory(')[1].split('async function renderTrackingReview(')[0];
 const speed=html.split('async function renderTrackingSpeed(')[1].split('function receiveTrackingShape(')[0];
 const drawing=html.split('async function startTrackingDrawing(')[1].split("$('tr-exclude').onclick")[0];
 assert.match(trajectory,/layout\.xaxis\.fixedrange=layout\.yaxis\.fixedrange=true/);
 assert.match(trajectory,/Object\.assign\(layout,trackingDrawingStyle\(trackingReview\.drawing\)\)/);
 for(const setting of ['displayModeBar:false','scrollZoom:false','doubleClick:false','showAxisDragHandles:false','showAxisRangeEntryBoxes:false'])
   assert.ok(trajectory.includes(setting),setting);
 assert.match(speed,/staticPlot:true/);
 assert.match(drawing,/await refreshTrackingWindow\(\)/);
 assert.match(html,/dragmode:calibration\?'drawline':mode==='area'\?'drawrect':false/);
 assert.match(html,/void Plotly\.relayout\(chart,\{dragmode:false\}\)/);
 assert.match(html,/#tr-trajectory:not\(\[data-drawing="true"\]\) \.plot\{pointer-events:none\}/);
});

test('speed plot pointer mapping honors plot margins, clamps edges and handles absolute time',()=>{
 assert.equal(timeAtPixel([100,1100],70,70,400),100);
 assert.equal(timeAtPixel([100,1100],270,70,400),600);
 assert.equal(timeAtPixel([100,1100],10,70,400),100);
 assert.equal(timeAtPixel([100,1100],600,70,400),1100);
 assert.equal(timeAtPixel([100,1100],270,70,0),null);
 assert.equal(timeAtPixel([100,1100],NaN,70,400),null);
});
test('tracking uses one shared toolbar and matching plot heights',()=>{
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const tracking=html.split('id="trackingReviewBody"')[1].split('id="spectral"')[0];
 const tools=tracking.split('class="track-toolbar"')[1].split('class="track-tool-status"')[0];
 for(const id of ['tr-calibrate','tr-exclude','tr-apply','tr-reset','tr-download'])assert.ok(tools.includes('id="'+id+'"'));
 assert.match(html,/#tr-trajectory \.plot,#tr-speed \.plot\{height:300px\}/);
 assert.match(html,/#tr-trajectory \.plot,#tr-speed \.plot\{height:265px\}/);
 const plots=tracking.split('class="track-plots"')[1];
 assert.doesNotMatch(plots,/<button/);
});
