'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
const part=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));
test('Slice Data follows Load, contains artifact selection and precedes Pre-Processing',()=>{
 const tabs=JSON.parse(html.match(/const tabs=(\[[^;]+\]);/)[1].replaceAll("'",'"'));
 assert.deepEqual(tabs.slice(0,3).map(x=>x[0]),['load','slice','quality']);
 assert.match(html,/<section[^>]+id="slice"/);
 const quality=part('<section class="section" id="slice">','<section class="section" id="events">');
 for(const id of ['slicePlot','sliceRanges','applySlice','sliceAllData','applySliceAll','qualityPanels','qcNextTracking'])assert.ok(quality.includes('id="'+id+'"'));
});
test('a single plot and top selection timeline are used, with advanced controls collapsed',()=>{
 const slice=part('<section class="section" id="slice">','<section class="section" id="quality">');
 assert.equal((slice.match(/id="slicePlot"/g)||[]).length,1);
 for(let i=0;i<4;i++)assert.ok(slice.includes('id="sliceStep'+i+'"'));
 for(const [i,label] of ['All data','Trim window','Remove low QC','Around events'].entries())assert.ok(slice.indexOf(label)>slice.indexOf('id="sliceStep'+i+'"'));
 for(const id of ['sliceAllData','sliceTrimLow','sliceTrimHigh','sliceAutoQC','sliceQCThreshold','sliceEventEnabled','sliceEventChannel','applySliceAll'])assert.ok(slice.includes('id="'+id+'"'));
 assert.ok(slice.indexOf('id="sliceTimeline"')<slice.indexOf('id="slicePlot"'));
 assert.match(slice,/<details[^>]*id="sliceDetails">/);
 assert.match(slice,/<option value="60" selected>±1 min<\/option>/);
 assert.doesNotMatch(slice,/qcArtifactReviews|sliceEventDetails/);
});
test('moving from Slice Data to Tracking does not silently apply a draft',async()=>{
 const draft=[{mode:'exclude',start:3,end:5}],calls=[];
 const ctx=vm.createContext({stage:'slice',busy:false,sliceRanges:draft,hasSliceDraft:()=>true,qualityDraftChange:()=>({count:1}),
 task:async(fn)=>fn(),applySlice:async(...args)=>calls.push(args),showStage:k=>calls.push(k),batch:null,info:null,render:async()=>{}});
 vm.runInContext(part('async function go(k)','async function openTrackingPreview()'),ctx);
 await ctx.go('tracking');assert.equal(calls.length,1);assert.equal(calls[0],'tracking');
});

test('suggested exclusion margins extend four seconds per side without changing detector bounds',()=>{
 const {artifactReviewRange}=require('../engine.js');
 const raw={start:10,end:12,viewStart:0,viewEnd:22,reference:true};
 assert.deepEqual(artifactReviewRange(raw),{...raw,start:6,end:16});
 assert.deepEqual(raw,{start:10,end:12,viewStart:0,viewEnd:22,reference:true});
 assert.deepEqual(artifactReviewRange({...raw,viewStart:9,viewEnd:13}),{...raw,viewStart:9,viewEnd:13,start:9,end:13});
});
test('Apply never prompts even for already processed and tracked recordings, but validates retained samples',async()=>{
 const calls=[],ctx=vm.createContext({info:{fit:true,tracked:true,slice:{}},stage:'slice',qualityUndo:null,sliceEventReports:null,
 call:(op,args)=>{calls.push(op);return op==='preview_slice'?{samples:8,changed:true}:true;},
 confirm:()=>assert.fail('No confirmation after explicit Apply'),refreshInfo:async()=>{},resetSliceFields(){},setInitialTimes(){},resetTrackingInputs(){},render:async()=>{},processRecordingInner:async()=>calls.push('reprocess'),status(){}});
 vm.runInContext(part('async function applySlice(','async function commitSliceWorkflow('),ctx);
 await ctx.applySlice([{mode:'exclude',start:1,end:2}]);
 assert.deepEqual(calls,['preview_slice','set_slice','reprocess']);
 ctx.call=()=>({samples:2});await assert.rejects(ctx.applySlice([]),/at least six/);
});
test('manual timeline exclusions remain drafts and preserve earlier rules',()=>{
 const controls={sliceStart:{},sliceEnd:{}};
 const sliceWorkflow={artifacts:[],trimStart:60,events:{before:60,after:60}};
 const ctx=vm.createContext({$:id=>controls[id],info:{raw_first:0,raw_last:1000},sliceWorkflow,editSliceWorkflow:edit=>edit(),applySlice(){assert.fail('Must not apply automatically');}});
 vm.runInContext(part('function addSliceRange(','function selectSliceRange('),ctx);
 ctx.addSliceRange(300,400);ctx.addSliceRange(300,400);
 assert.equal(sliceWorkflow.artifacts.length,1);
 assert.equal(sliceWorkflow.trimStart,60);assert.equal(sliceWorkflow.events.before,60);
});
test('batch copies rules but preserves only target-specific manual exclusions',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const ctx=vm.createContext({structuredClone,emptySliceWorkflow:()=>({artifacts:[],legacyKeep:null})});
 vm.runInContext(js.slice(js.indexOf('function copySliceRules('),js.indexOf("$('applySliceAll').onclick")),ctx);
 const source={artifacts:[{start:12,end:22}],trimStart:60,trimEnd:120,autoQC:{threshold:60,windowSeconds:120},events:{before:60,after:60,channels:null}};
 const target={artifacts:[{start:33,end:44}]};
 const copied=JSON.parse(JSON.stringify(ctx.copySliceRules(source,target)));
 assert.deepEqual(copied,{...source,artifacts:target.artifacts,legacyKeep:null});
 ctx.copySliceRules(source,target).autoQC.threshold=30;assert.equal(source.autoQC.threshold,60);
});
test('timeline shading uses complement of the actual sample selection',()=>{
 const ctx=vm.createContext({info:{raw_first:0,raw_last:100}});
 vm.runInContext(part('function sliceExcludedIntervals(','function sliceChartShapes('),ctx);
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.sliceExcludedIntervals([{start:10,end:30},{start:60,end:90}]))),[{start:0,end:10},{start:30,end:60},{start:90,end:100}]);
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.sliceExcludedIntervals([]))),[{start:0,end:100}]);
});

test('Slice Data auto-opens the first viable recording in file order, once, after its worker finishes',async()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const first={state:'waiting',data:{}},second={state:'done',data:{info:{}}};
 const calls=[],batch={rows:[first,second],active:null};
 const ctx=vm.createContext({stage:'slice',batch,busy:false,inspectRecording:async(row,stage)=>calls.push([row,stage])});
 vm.runInContext(js.slice(js.indexOf('async function maybeAutoOpenSlice('),js.indexOf("$('sliceBatchPause').onclick")),ctx);
 assert.equal(await ctx.maybeAutoOpenSlice(),false);
 first.state='done';first.data.info={};
 assert.equal(await ctx.maybeAutoOpenSlice(),true);
 assert.deepEqual(calls,[[first,'slice']]);
 assert.equal(await ctx.maybeAutoOpenSlice(),false);
 batch.sliceAutoOpened=false;first.data={};
 assert.equal(await ctx.maybeAutoOpenSlice(),true);
 assert.deepEqual(calls[1],[second,'slice']);
 assert.ok(html.includes('id="sliceRecordingList"'));
});

test('stacked previews preserve excluded intervals on the original clock',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const ctx=vm.createContext({});
 vm.runInContext(js.slice(js.indexOf('function slicePreviewClock('),js.indexOf('function editSliceRecording(')),ctx);
 const clock=ctx.slicePreviewClock({raw_first:0,raw_last:1000,slice:{periods:[{start_s:100,end_s:200},{start_s:500,end_s:900}]}});
 assert.deepEqual(JSON.parse(JSON.stringify(clock.excluded)),[{mode:'exclude',start:0,end:100},{mode:'exclude',start:200,end:500},{mode:'exclude',start:900,end:1000}]);
 assert.deepEqual(Array.from(clock.intervals,r=>[r.start,r.end]),[[100,200],[500,900]]);
});

test('batch Slice Data keeps the sidebar separate from the compact overview and optional detail',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8'),css=fs.readFileSync(require.resolve('../batch.css'),'utf8');
 const slice=part('<section class="section" id="slice">','<section class="section" id="quality">');
 assert.match(slice,/<aside[^>]+id="qcExclusions"/);
 assert.ok(slice.indexOf('</aside>')<slice.indexOf('id="sliceRecordingList"'));
 assert.match(slice,/<section id="sliceInspect">/);
 assert.doesNotMatch(js,/card\.replaceChildren\(head,\$\('qcExclusions'\)\)/);
 assert.match(css,/#slice\.active,main\.batch-mode #slice\.active\{display:grid;grid-template-columns:/);
 const ctx=vm.createContext({document:{documentElement:{dataset:{theme:'dark'}}}});
 vm.runInContext(js.slice(js.indexOf('const sliceColorsDark='),js.indexOf('function resetSliceRecordingList(')),ctx);
 assert.equal(new Set(Array.from({length:10},(_,i)=>ctx.sliceTraceColor(i))).size,10);
 assert.equal(new Set(Array.from({length:10},(_,i)=>ctx.sliceTraceColor(i,true))).size,10);
});

test('batch Apply to all sends the selected draft and each file’s own exclusions to workers, even if selected preview is invalid',async()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const first={options:{ranges:[]},data:{info:{}},state:'done'},second={options:{ranges:[]},data:{info:{}},state:'done',sliceWorkflow:{artifacts:[{start:9,end:10}]}};
 const batch={rows:[first,second],active:first};
 const sliceWorkflow={trimStart:60,trimEnd:0,events:{before:60,after:60,channels:['Input4']},artifacts:[{start:3,end:4}]};
 const queued=[],button={},calls=[];
 const ctx=vm.createContext({batch,sliceWorkflow,structuredClone,$:()=>button,task:fn=>fn(),emptySliceWorkflow:()=>({artifacts:[],legacyKeep:null}),
 workflowFromRanges:()=>({artifacts:[]}),saveDetail:(settings,pump)=>{assert.equal(pump,false);batch.active=null;},
 enqueueRecord:(row,options)=>queued.push([row,options.pendingSliceWorkflow]),batchOverview:async()=>calls.push('overview'),pumpBatch:()=>calls.push('pump'),updateBatchControls:()=>calls.push('update'),
 commitSliceWorkflow:()=>assert.fail('Must not gate batch rules on the highlighted recording’s preview')});
 vm.runInContext(js.slice(js.indexOf('function copySliceRules('),js.indexOf("$('batchBack').onclick")),ctx);
 await button.onclick();
 assert.equal(queued.length,2);
 assert.equal(queued[0][0],first);
 assert.deepEqual(queued[0][1],sliceWorkflow);
 assert.equal(queued[1][0],second);
 assert.deepEqual(JSON.parse(JSON.stringify(queued[1][1].artifacts)),[{start:9,end:10}]);
 assert.deepEqual(JSON.parse(JSON.stringify(queued[1][1].events)),sliceWorkflow.events);
 assert.deepEqual(calls,['overview','pump','update']);
});

test('shared slice viewport clamps to recording duration and uses half-hour ticks in hours',()=>{
 const ctx=vm.createContext({});
 vm.runInContext(part('function sliceOverviewView(', 'function sliceViewState('),ctx);
 const json=x=>JSON.parse(JSON.stringify(x));
 assert.deepEqual(json(ctx.sliceOverviewView(6300,null,4200)),{start:0,end:6300,span:6300});
 assert.deepEqual(json(ctx.sliceOverviewView(6300,1800,5400)),{start:4500,end:6300,span:1800});
 assert.deepEqual(json(ctx.sliceOverviewView(180,300,300)),{start:0,end:180,span:180});
 assert.deepEqual(Array.from(ctx.sliceHourTicks(ctx.sliceOverviewView(6300)),t=>t.label),['0','0.5','1','1.5']);
 assert.deepEqual(Array.from(ctx.sliceHourTicks(ctx.sliceOverviewView(6300,3600,1800)),t=>t.label),['0.5','1','1.5']);
 assert.equal(ctx.sliceHourTicks(ctx.sliceOverviewView(6300,300,600)).length,6);
});

test('slice event overlays contain only events in retained intervals, selected inputs and the visible original-time range',()=>{
 const ctx=vm.createContext({});
 vm.runInContext(part('function sliceOverviewView(', 'function sliceViewState('),ctx);
 const events=[{name:'Input1',times:[99,100,150,200,201,300,350,400,401]},{name:'Input2',times:[160,350,500]}];
 const intervals=[{start:100,end:200},{start:350,end:400}];
 assert.deepEqual(Array.from(ctx.sliceRetainedEventTimes(events,intervals)),[100,150,160,200,350,400]);
 assert.deepEqual(Array.from(ctx.sliceRetainedEventTimes(events,intervals,['Input1'],[120,375])),[150,200,350]);
 assert.deepEqual(Array.from(ctx.sliceRetainedEventTimes(events,[],null)),[]);
 assert.deepEqual(events[0].times,[99,100,150,200,201,300,350,400,401]);
});

test('compact overview draws event markers at retained original times in a zoomed window and omits selection bars',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8'),css=fs.readFileSync(require.resolve('../batch.css'),'utf8');
 const markerRects=[],ctx2d={
  scale(){},save(){},restore(){},beginPath(){},stroke(){},fill(){},clip(){},moveTo(){},lineTo(){},fillRect(){},
  rect(x,y,w,h){if(this.fillStyle==='#f4a340')markerRects.push([x,y,w,h]);}
 };
 const canvas={clientWidth:600,clientHeight:60,getContext:()=>ctx2d};
 const context=vm.createContext({window:{devicePixelRatio:1},document:{documentElement:{dataset:{theme:'dark'}}},getComputedStyle:()=>({getPropertyValue:()=> '#444'}), FPVizEngine:{traceRange:()=>[-5,15]}});
 vm.runInContext(part('function sliceOverviewView(', 'function sliceViewState('),context);
 vm.runInContext(js.slice(js.indexOf('function drawCompactSlice('),js.indexOf('function attachCompactSliceDrag(')),context);
 const preview={plots:[],events:[{name:'Input1',times:[610,660,700,800,910]},{name:'Input2',times:[680]}],local:[]};
 const clock={first:100,last:1100,intervals:[{start:650,end:690},{start:800,end:850}],excluded:[{start:100,end:650},{start:690,end:800},{start:850,end:1100}]};
 context.drawCompactSlice(canvas,preview,clock,{start:500,end:800,span:300},'#abc',60,['Input1']);
 assert.deepEqual(markerRects,[[120,0,1,60],[400,0,1,60]]);
 assert.doesNotMatch(js,/el\('div','slice-compact-timeline'\)/);
 assert.doesNotMatch(css,/\.slice-compact-timeline\{/);
 assert.match(html,/data-slice-span="300"/);
 assert.match(html,/data-slice-span="900"/);
 assert.match(html,/data-slice-span="1800"/);
 assert.match(html,/data-slice-span="3600"/);
 assert.match(html,/data-slice-span="all"/);
 assert.match(js,/\$\('sliceBatchHead'\)\.hidden=!stacked\|\|done/);
});
