'use strict';
// Run with Node 22+: node --test tests/rwd-events.test.js
const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine} = require('../engine.js');
const {discover} = require('../batch-files.js');
const makePhoto = (offset=0) => 'TimeStamp,Events,CH1-410,CH1-470\n' +
  Array.from({length:200}, (_,i) => [offset+i*100, i===4?'Input1*2*0;Input1*2*1':
    i===20?'Input1*2*0':i===25?'Input1*2*1':'', 100+i/10, 200+Math.sin(i/5)].join(',')).join('\n');
const sidecar = 'TimeStamp,Name,State\n375.2,Input1,0\n452.8,Input1,1\n1995.5,Input1,0\n2499.9,Input1,1\n';
const entry = (name,text,folder='recording') => ({path:folder+'/'+name,file:new File([text],name)});
const rules = {types:[{name:'Pulse',channel:'Input1',width:null,color:'#ff0000'}],polarity:0};

test('RWD embedded fallback preserves both same-sample transitions and flags timing', () => {
  const run = createEngine(), info = run('load',{text:makePhoto(),name:'Fluorescence.csv',unit:'ms'});
  assert.equal(info.event_source,'embedded');
  assert.equal(info.event_rows,4);
  assert.equal(info.event_warning,'No Events.csv · Embedded events');
  assert.equal(run('event_summary',{polarity:0}).channels[0].clusters.some(c=>c.width===0),true);
  assert.equal(run('define_events',rules).types[0].count,2);
  assert.deepEqual(run('event_overlay',{space:'raw'})[0].times,[.4,2]);
  assert.equal(JSON.parse(run('audit')).settings.event_source,'embedded');
});
test('sidecar replaces embedded transitions and clears warning; valid empty file stays authoritative',()=>{
  const run=createEngine();
  run('load',{text:makePhoto(),name:'Fluorescence.csv',unit:'ms'});
  assert.throws(()=>run('load_events',{text:'TimeStamp,Name,State\ninvalid,Input1,0'}));
  assert.equal(run('info').event_source,'embedded');
  run('load_events',{text:sidecar});
  assert.equal(run('info').event_source,'sidecar');
  assert.equal(run('info').event_warning,null);
  run('define_events',rules);
  const times=run('event_overlay',{space:'raw'})[0].times;
  assert.ok(Math.abs(times[0]-.3752)<1e-9);
  assert.ok(Math.abs(times[1]-1.9955)<1e-9);
  run('load_events',{text:'TimeStamp,Name,State\n'});
  assert.equal(run('info').event_rows,0);
  assert.equal(run('info').event_source,'sidecar');
});
test('canonical Events.csv matches original and verified same-clock copies only',async()=>{
  const run=createEngine();
  const {recordings}=await discover([
    entry('Fluorescence.csv',makePhoto()),
    entry('Fluorescence_copy.csv',makePhoto()),
    entry('Fluorescence_shifted.csv',makePhoto(100)),
    entry('Events.csv',sidecar),
    entry('Fluorescence.csv',makePhoto(),'different')
  ],run);
  assert.equal(recordings.find(r=>r.path==='recording/Fluorescence.csv').events.name,'Events.csv');
  assert.equal(recordings.find(r=>r.photo.name==='Fluorescence_copy.csv').events.name,'Events.csv');
  assert.equal(recordings.find(r=>r.photo.name==='Fluorescence_shifted.csv').events,undefined);
  assert.equal(recordings.find(r=>r.path==='different/Fluorescence.csv').events,undefined);
});

test('missing Events.csv adds an advisory QC flag and attaching sidecar clears it without changing score',()=>{
  const run=createEngine();
  run('load',{text:makePhoto(),name:'Fluorescence.csv',unit:'ms'});
  const before=run('quality_data')[0].score;
  assert.ok(before.review.flags.some(f=>f.key==='missing_events'));
  run('load_events',{text:sidecar});
  const after=run('quality_data')[0].score;
  assert.ok(!after.review?.flags?.some(f=>f.key==='missing_events'));
  assert.equal(after.value,before.value);
});
test('RWD without Events column is flagged, and generic named recording is not',()=>{
  const run=createEngine();
  const noEvents=makePhoto().split('\n').map(l=>l.split(',').filter((_,i)=>i!==1).join(',')).join('\n');
  run('load',{text:noEvents,name:'Fluorescence.csv',unit:'ms'});
  assert.equal(run('info').event_warning,'No Events.csv · No events');
  assert.ok(run('quality_data')[0].score.review.flags.some(f=>f.key==='missing_events'));
  const generic=noEvents.replace('TimeStamp,CH1-410,CH1-470','Time,Isosbestic,Fluorescence');
  run('load',{text:generic,name:'recording.csv',unit:'s'});
  assert.equal(run('info').event_warning,null);
  assert.ok(!run('quality_data')[0].score.review?.flags?.some(f=>f.key==='missing_events'));
});

test('preview shows all raw TTL onsets as one orange series independent of event definitions',()=>{
  const run=createEngine();
  run('load',{text:makePhoto(),name:'Fluorescence.csv',unit:'ms'});
  const fallback=run('event_preview');
  assert.deepEqual(fallback[0].times,[.4,2]);
  assert.equal(fallback[0].color,'#f4a340');
  assert.equal(fallback.length,1);
  assert.equal(run('info').event_types.length,0);
  run('load_events',{text:sidecar});
  const preview=run('event_preview');
  assert.equal(preview.length,1);
  assert.equal(preview[0].times.length,2);
  assert.ok(Math.abs(preview[0].times[0]-.3752)<1e-9);
  run('define_events',rules);
  assert.equal(run('event_overlay')[0].name,'Pulse');
  assert.deepEqual(run('event_preview'),preview);
  run('define_events',{...rules,types:rules.types.map(t=>({...t,show:false}))});
  assert.equal(run('event_overlay').length,0);
  assert.deepEqual(run('event_preview'),preview);
});
test('compact trace endpoints connect only within the same acquisition or splice run',()=>{
  const {amplitudeEnvelope}=require('../engine.js');
  const continuous=amplitudeEnvelope([0,.1,.2,.3],[1,3,2,4],4);
  assert.deepEqual(Array.from(continuous.firstRun),[1,1,1,1]);
  assert.deepEqual(Array.from(continuous.first),[1,3,2,4]);
  const gap=amplitudeEnvelope([0,.1,.2,.3,1.3,1.4,1.5],[1,2,3,4,5,6,7],10);
  assert.equal(new Set(gap.firstRun.filter(Boolean)).size,2);
  const cut=amplitudeEnvelope([0,1,2,3],[1,2,3,4],4,[0,0,1,1]);
  assert.deepEqual(Array.from(cut.firstRun),[1,1,2,2]);
});

test('interactive QC window clamps to the recording and slices the full preview',()=>{
  const {qcWindow,panTrace}=require('../batch.js');
  const {amplitudeEnvelope}=require('../engine.js');
  const time=Array.from({length:101},(_,i)=>i),y=time.map(i=>i*2);
  const line={envelope:amplitudeEnvelope(time,y,101),limits:{auto:[0,200]}};
  const data={info:{first:0,last:100},norm:[{series:[line]}],panNorm:[{series:[line]}]};
  assert.deepEqual(qcWindow(data.info,20,95),{start:80,end:100,span:20,canPan:true});
  assert.deepEqual(qcWindow(data.info,null,95),{start:0,end:100,span:100,canPan:false});
  const p=panTrace(data,0,20,50);
  assert.equal(p.envelope.start,50);assert.equal(p.envelope.end,70);
  assert.equal(p.envelope.low[0],100);assert.equal(p.envelope.high.at(-1),140);
  assert.equal(panTrace(data,0,null,50),line);
  const sparse={info:data.info,norm:[{series:[{x:[0,20,40,null,60,80,100],y:[0,1,2,null,3,4,5]}]}]};
  assert.deepEqual(panTrace(sparse,0,50,30).x,[40,null,60,80]);
});


test('staged slice preserves missing-event review metadata and clearing sidecar does not change score',async()=>{
 const run=createEngine();
 const rows=['TimeStamp,CH1-410,CH1-470'];
 for(let i=0;i<2000;i++){
  const t=i/10;rows.push([i*100,900+30*Math.exp(-t/100)+Math.cos(t),1000+40*Math.exp(-t/100)+3*Math.cos(t)+7*Math.exp(-((t%4-2)**2))].join(','));
 }
 run('load',{text:rows.join('\n'),name:'Fluorescence.csv',unit:'ms'});
 const options={ranges:[{mode:'include',start:10,end:150}],fitMethod:'fast'};
 const before=(await run('slice_stage_preview',options)).reports[0].score;
 assert(Number.isFinite(before.value));
 assert(before.review.flags.some(f=>f.key==='missing_events'));
 run('load_events',{text:'TimeStamp,Name,State\n'});
 const after=(await run('slice_stage_preview',options)).reports[0].score;
 assert.equal(after.peakRawValue,before.peakRawValue);
 assert(!after.review.flags.some(f=>f.key==='missing_events'));
});
