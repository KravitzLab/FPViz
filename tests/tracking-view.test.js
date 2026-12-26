'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {create}=require('../tracking-view');
const fs=require('node:fs');
function fixture(reducedMotion=false){
 let active=true, next=0;const jobs=new Map(), shown=[];
 const view=create({show:frame=>{shown.push(frame);},active:()=>active,reducedMotion,
  setTimer:(fn,delay)=>{assert.equal(delay,1600);jobs.set(++next,fn);return next;},clearTimer:id=>jobs.delete(id)});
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
test('detail has one trajectory container, a manual comparison and always-visible speed and settings',()=>{
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 assert.match(html,/id="tr-trajectory"/);
 assert.doesNotMatch(html,/id="tr-(original|cleaned|preview)"/);
 for(const view of ['original','cleaned','compare'])assert.match(html,new RegExp('data-tr-view="'+view+'"'));
 const section=html.split('id="tracking"')[1].split('id="slice"')[0];
 assert.match(section,/id="tr-speed"/);
 assert.doesNotMatch(section,/<details\b/);
 for(const input of ['box','height','maxSpeed','maxGap','cutoff','order'])assert.match(section,new RegExp('id="tr-'+input+'"'));
 assert.match(html,/trackingDensityTraces\(\[path\],r\.density\)/);
});
