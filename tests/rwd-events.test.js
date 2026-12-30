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

test('preview shows unclassified pulse onsets without defining event types',()=>{
  const run=createEngine();
  run('load',{text:makePhoto(),name:'Fluorescence.csv',unit:'ms'});
  const fallback=run('event_preview');
  assert.deepEqual(fallback.find(g=>g.name.includes('500 ms')).times,[2]);
  assert.deepEqual(fallback.find(g=>g.name.includes('unknown')).times,[.4]);
  assert.equal(run('info').event_types.length,0);
  run('load_events',{text:sidecar});
  const preview=run('event_preview');
  assert.equal(preview.length,2);
  assert.notEqual(preview[0].color,preview[1].color);
  assert.ok(Math.abs(preview[0].times[0]-.3752)<1e-9);
  run('define_events',rules);
  assert.equal(run('event_preview')[0].name,'Pulse');
  run('define_events',{...rules,types:rules.types.map(t=>({...t,show:false}))});
  assert.equal(run('event_preview').length,0);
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
