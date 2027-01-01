'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
const part=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));
test('Slice Data follows Load and precedes Tracking without a Pre-Processing tab',()=>{
 const tabs=JSON.parse(html.match(/const tabs=(\[[^;]+\]);/)[1].replaceAll("'",'"'));
 assert.deepEqual(tabs.slice(0,3).map(x=>x[0]),['load','slice','tracking']);
 assert.match(html,/<section[^>]+id="slice"/);
 assert.ok(!tabs.some(([k])=>k==='quality'||k==='processing'));
 assert.match(html,/id="sliceQCDialog"/);
 const quality=part('<section class="section" id="slice">','<section class="section" id="events">');
 for(const id of ['slicePlot','sliceRanges','applySlice','sliceAllData','applySliceAll','qualityPanels','sliceShowEvents','undoSlice','redoSlice'])assert.ok(quality.includes('id="'+id+'"'));
});
test('a single plot and top selection timeline are used, with advanced controls collapsed',()=>{
 const slice=part('<section class="section" id="slice">','<section class="section" id="quality">');
 assert.equal((slice.match(/id="slicePlot"/g)||[]).length,1);
 for(const i of [0,1,3])assert.ok(slice.includes('id="sliceStep'+i+'"'));
 for(const [i,label] of [[0,'Reset slicing'],[1,'Trim data'],[3,'Filter non-event data']])assert.ok(slice.indexOf(label)>slice.indexOf('id="sliceStep'+i+'"'));
 for(const id of ['sliceAllData','sliceTrimLow','sliceTrimHigh','sliceTrimEnabled','sliceAutoZoom','sliceEventEnabled','sliceEventChannel','applySliceAll'])assert.ok(slice.includes('id="'+id+'"'));
 assert.ok(slice.indexOf('id="sliceTimeline"')<slice.indexOf('id="slicePlot"'));
 assert.match(slice,/<details[^>]*id="sliceDetails">/);
 assert.doesNotMatch(slice,/qcNextTracking|sliceUseVisible/);
 assert.match(slice,/id="sliceTrimStart"[^>]+step="5"/);
 assert.match(slice,/id="sliceTrimEnd"[^>]+step="5"/);
 assert.ok(slice.indexOf('id="sliceAllData"')<slice.indexOf('id="undoSlice"'));
 assert.ok(slice.indexOf('id="undoSlice"')<slice.indexOf('id="redoSlice"')&&slice.indexOf('id="redoSlice"')<slice.indexOf('id="sliceShowEvents"'));
 assert.match(slice,/<option value="60" selected>±1 min<\/option>/);
 assert.doesNotMatch(slice,/qcArtifactReviews|sliceEventDetails/);
});
test('moving from Slice Data to Tracking does not silently apply a draft',async()=>{
 const draft=[{mode:'exclude',start:3,end:5}],calls=[];
 const ctx=vm.createContext({stage:'slice',busy:false,sliceRanges:draft,hasSliceDraft:()=>true,qualityDraftChange:()=>({count:1}),
 task:async(fn)=>fn(),applySlice:async(...args)=>calls.push(args),showStage:k=>calls.push(k),batch:null,info:null,hasLoadedData:()=>true,render:async()=>{}});
 vm.runInContext(part('async function go(k)','function showStage(k)'),ctx);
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
test('manual timeline edits preserve earlier rules',()=>{
 const controls={sliceStart:{},sliceEnd:{}};
 const sliceWorkflow={artifacts:[],trimStart:60,events:{before:60,after:60}};
 const ctx=vm.createContext({$:id=>controls[id],info:{raw_first:0,raw_last:1000},sliceWorkflow,editSliceWorkflow:edit=>edit(),applySlice(){assert.fail('Use edit dispatcher');}});
 vm.runInContext(part('function addSliceRange(','function selectSliceRange('),ctx);
 ctx.addSliceRange(300,400);ctx.addSliceRange(300,400);
 assert.equal(sliceWorkflow.artifacts.length,1);
 assert.equal(sliceWorkflow.trimStart,60);assert.equal(sliceWorkflow.events.before,60);
});
test('batch copies rules but preserves only target-specific manual exclusions',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const ctx=vm.createContext({structuredClone,emptySliceWorkflow:()=>({artifacts:[],legacyKeep:null})});
 vm.runInContext(js.slice(js.indexOf('function copySliceRules('),js.indexOf("$('applySliceAll').onclick")),ctx);
 const source={artifacts:[{start:12,end:22}],trimStart:60,trimEnd:120,autoArtifact:{threshold:15},events:{before:60,after:60,channels:null}};
 const target={artifacts:[{start:33,end:44}]};
 const copied=JSON.parse(JSON.stringify(ctx.copySliceRules(source,target)));
 assert.deepEqual(copied,{...source,artifacts:target.artifacts,legacyKeep:null});
 ctx.copySliceRules(source,target).autoArtifact.threshold=30;assert.equal(source.autoArtifact.threshold,15);
});
test('timeline shading uses complement of the actual sample selection',()=>{
 const ctx=vm.createContext({info:{raw_first:0,raw_last:100}});
 vm.runInContext(part('function sliceExcludedIntervals(','function sliceChartShapes('),ctx);
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.sliceExcludedIntervals([{start:10,end:30},{start:60,end:90}]))),[{start:0,end:10},{start:30,end:60},{start:90,end:100}]);
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.sliceExcludedIntervals([]))),[{start:0,end:100}]);
});

test('Slice Data does not open a full engine while using the batch sidebar',async()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const batch={rows:[{state:'done',data:{info:{}}}],active:null};
 let updates=0;
 const ctx=vm.createContext({stage:'slice',batch,busy:false,updateBatchAutoSliceControls:()=>updates++});
 vm.runInContext(js.slice(js.indexOf('async function maybeAutoOpenSlice('),js.indexOf("$('sliceBatchPause').onclick")),ctx);
 assert.equal(await ctx.maybeAutoOpenSlice(),false);
 assert.equal(updates,1);assert.equal(batch.active,null);
 assert.ok(html.includes('id="sliceSelectAll"')&&html.includes('id="redoSlice"')&&html.includes('id="sliceAutoZoom"'));
});

test('stacked previews preserve excluded intervals on the original clock',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const ctx=vm.createContext({});
 vm.runInContext(js.slice(js.indexOf('function slicePreviewClock('),js.indexOf('function batchSliceTargets(')),ctx);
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

test('shared automatic edits preserve unchecked files, manual exclusions, and per-file rule history',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const empty=()=>({artifacts:[],trimStart:0,trimEnd:0,trimStop:null,trimEnabled:null,autoArtifact:null,events:null,legacyKeep:null});
 const first={options:{ranges:[]},state:'done',sliceReady:true},second={options:{ranges:[]},state:'done',sliceReady:true,sliceWorkflow:{...empty(),artifacts:[{start:9,end:10}]}},third={options:{ranges:[]},state:'done',sliceReady:true,sliceIncluded:false};
 const batch={rows:[first,second,third],active:null};
 const ctx=vm.createContext({batch,sliceAutoZoomEnabled:true,structuredClone,sliceWorkflow:empty(),emptySliceWorkflow:empty,
 workflowFromRanges:empty,syncBatchSliceFields(){},updateBatchAutoSliceControls(){},refreshSliceRecordingRow(){},updateBatchControls(){},pumpBatch(){}});
 vm.runInContext(js.slice(js.indexOf('function batchSliceTargets('),js.indexOf('function syncBatchSliceFields(')),ctx);
 vm.runInContext(js.slice(js.indexOf('function queueSliceWorkflow('),js.indexOf('function addBatchSliceArtifact(')),ctx);
 ctx.editBatchSliceWorkflow(()=>{ctx.sliceWorkflow.trimStop=1800;ctx.sliceWorkflow.trimEnabled=true;},'trim');
 assert.equal(first.sliceDesired.workflow.trimStop,1800);
 assert.equal(second.sliceDesired.workflow.trimStop,1800);
 assert.equal(second.sliceDesired.workflow.trimEnabled,true);
 assert.deepEqual(second.sliceDesired.workflow.artifacts,[{start:9,end:10}]);
 assert.equal(third.sliceDesired,undefined);
 assert.equal(batch.sliceUndoStack.length,1);
 assert.deepEqual(Array.from(batch.sliceAutoZoomPending),[first,second]);
 const old=first.sliceDesired;
 first.state=second.state='running';
 ctx.batchSliceHistory(false);
 assert.notEqual(first.sliceDesired,old);
 assert.equal(first.sliceDesired.workflow.trimStop,null);
 assert.equal(batch.sliceRedoStack.length,1);
 ctx.batchSliceHistory(true);
 assert.equal(first.sliceDesired.workflow.trimStop,1800);
 assert.deepEqual(second.sliceDesired.workflow.artifacts,[{start:9,end:10}]);
 assert.equal(third.sliceDesired,undefined);
});

test('shared slice viewport clamps to duration and uses seconds, minutes or hours at the appropriate zoom',()=>{
 const ctx=vm.createContext({});
 vm.runInContext(part('function sliceOverviewView(', 'function sliceViewState('),ctx);
 const json=x=>JSON.parse(JSON.stringify(x));
 assert.deepEqual(json(ctx.sliceOverviewView(6300,null,4200)),{start:0,end:6300,span:6300});
 assert.deepEqual(json(ctx.sliceOverviewView(6300,1800,5400)),{start:4500,end:6300,span:1800});
 assert.deepEqual(json(ctx.sliceOverviewView(180,300,300)),{start:0,end:180,span:180});
 assert.deepEqual(Array.from(ctx.sliceTimeTicks(ctx.sliceOverviewView(6300)),t=>t.label),['0','0.5','1','1.5']);
 assert.deepEqual(Array.from(ctx.sliceTimeTicks(ctx.sliceOverviewView(6300,3600,1800)),t=>t.label),['0.5','1','1.5']);
 assert.deepEqual(Array.from(ctx.sliceTimeTicks(ctx.sliceOverviewView(6300,300,600)),t=>t.label),['10','11','12','13','14','15']);
 assert.deepEqual(Array.from(ctx.sliceTimeTicks(ctx.sliceOverviewView(6300,1800,0)),t=>t.label),['0','5','10','15','20','25','30']);
 assert.deepEqual(Array.from(ctx.sliceTimeTicks(ctx.sliceOverviewView(6300,15,90)),t=>t.label),['90','95','100','105']);
 assert.equal(ctx.sliceAxisUnit({span:59}).label,'s');
 assert.equal(ctx.sliceAxisUnit({span:300}).label,'m');
 assert.equal(ctx.sliceAxisUnit({span:3600}).label,'h');
 assert.ok(ctx.sliceTimeTicks(ctx.sliceOverviewView(3600*24)).length<=8);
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
  rect(x,y,w,h){if(this.fillStyle==='#ff9229')markerRects.push([x+w/2,y,w,h]);}
 };
 const canvas={clientWidth:600,clientHeight:60,getContext:()=>ctx2d};
 const context=vm.createContext({window:{devicePixelRatio:1},document:{documentElement:{dataset:{theme:'dark'}}},getComputedStyle:()=>({getPropertyValue:()=> '#444'}), FPVizEngine:{traceRange:()=>[-5,15]}});
 vm.runInContext(part('function sliceOverviewView(', 'function sliceViewState('),context);
 vm.runInContext(js.slice(js.indexOf('function drawCompactSlice('),js.indexOf('function attachCompactSliceDrag(')),context);
 const preview={plots:[],events:[{name:'Input1',times:[610,660,700,800,910]},{name:'Input2',times:[680]}],local:[]};
 const clock={first:100,last:1100,intervals:[{start:650,end:690},{start:800,end:850}],excluded:[{start:100,end:650},{start:690,end:800},{start:850,end:1100}]};
 context.drawCompactSlice(canvas,preview,clock,{start:500,end:800,span:300},'#abc',['Input1']);
 assert.deepEqual(markerRects,[[120,0,1.3,60],[400,0,1.3,60]]);
 markerRects.length=0;
 context.drawCompactSlice(canvas,preview,clock,{start:500,end:800,span:300},'#abc',['Input1'],false);
 assert.deepEqual(markerRects,[]);
 assert.deepEqual(preview.events[0].times,[610,660,700,800,910]);
 assert.doesNotMatch(js,/el\('div','slice-compact-timeline'\)/);
 assert.doesNotMatch(css,/\.slice-compact-timeline\{/);
 assert.match(html,/data-slice-span="300"/);
 assert.match(html,/data-slice-span="900"/);
 assert.match(html,/data-slice-span="1800"/);
 assert.match(html,/data-slice-span="3600"/);
 assert.match(html,/data-slice-span="all"/);
 assert.match(js,/\$\('sliceBatchHead'\)\.hidden=!stacked\|\|done/);
});

test('both slice QC badges use the same absolute grade bands, with a retained-data donut',()=>{
 const ctx=vm.createContext({});
 vm.runInContext(part('function sliceQualityLevel(', 'function sliceQCBadge('),ctx);
 const grade=ctx.sliceQualityLevel;
 assert.equal(grade(100),'Strong');
 assert.equal(grade(80),'Strong');
 assert.equal(grade(79),'Review');
 assert.equal(grade(50),'Review');
 assert.equal(grade(49),'Poor');
 assert.equal(grade(0),'Poor');
 assert.equal(grade(null),'Unscored');
 assert.match(html,/id="sliceAllData" type="button"/);
 assert.doesNotMatch(html,/id="sliceArtifactThreshold"/);
 assert.doesNotMatch(html,/sliceAutoQC|sliceQCThreshold|Remove low QC/);
 assert.match(html,/sliceRetention\(/);
});

test('trim snapping uses five-minute grid, exact final endpoint and nearest non-crossing handle',()=>{
 const ctx=vm.createContext({});
 vm.runInContext(part('function snapSliceTrimTime(', 'function updateTrimFields('),ctx);
 const json=x=>JSON.parse(JSON.stringify(x));
 const {snapSliceTrimTime:snap,nearestSliceTrimHandle:nearest,moveSliceTrimHandle:move}=ctx;
 assert.equal(snap(333,6100),300);
 assert.equal(snap(470,6100),600);
 assert.equal(snap(6100,6100),6100);
 assert.equal(snap(6070,6100),6100);
 assert.equal(nearest(400,300,1800),'low');
 assert.equal(nearest(1650,300,1800),'high');
 assert.deepEqual(json(move('low',1500,0,1200,6100)),{lo:900,hi:1200});
 assert.deepEqual(json(move('high',0,600,1800,6100)),{lo:600,hi:900});
 assert.deepEqual(json(move('high',6100,6000,6100,6100)),{lo:6000,hi:6100});
 assert.deepEqual(json(move('low',30,0,90,90)),{lo:0,hi:90});
});
test('auto-zoom uses the envelope of retained original-clock intervals for all recordings',()=>{
 const ctx=vm.createContext({});
 vm.runInContext(part('function sliceRetainedExtent(', 'function zoomToRetainedSlice('),ctx);
 const json=x=>JSON.parse(JSON.stringify(x));
 assert.deepEqual(json(ctx.sliceRetainedExtent([
   {raw_first:100,raw_last:3700,slice:{periods:[{start_s:400,end_s:700},{start_s:1000,end_s:1500}]}},
   {raw_first:25,raw_last:3025,slice:{periods:[{start_s:625,end_s:1825}]}}
 ])),{start:300,end:1800});
 assert.deepEqual(json(ctx.sliceRetainedExtent([{raw_first:100,raw_last:1000}])),{start:0,end:900});
 assert.equal(ctx.sliceRetainedExtent([]),null);
});
test('trim toggle preserves configured endpoints while disabled, and works with other rules',()=>{
 const ctx=vm.createContext({});
 vm.runInContext(part('function sliceTrimActive(', 'function updateTrimRail('),ctx);
 assert.equal(ctx.sliceTrimActive({trimStop:1800}),true);
 assert.equal(ctx.sliceTrimActive({trimStop:1800,trimEnabled:false}),false);
 assert.equal(ctx.sliceTrimActive({trimStop:1800,trimEnabled:true}),true);
 assert.equal(ctx.sliceWorkflowIsFull({trimStop:1800,trimEnabled:false,artifacts:[]}),true);
 assert.equal(ctx.sliceWorkflowIsFull({trimStop:1800,trimEnabled:false,artifacts:[{start:0,end:1}]}),false);
});
test('toggling shared trim retains each target’s independently configured endpoints',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const empty=()=>({artifacts:[],trimStart:0,trimEnd:0,trimStop:null,trimEnabled:null,autoArtifact:null,events:null,legacyKeep:null});
 const first={options:{ranges:[]},state:'done',sliceReady:true,sliceWorkflow:{...empty(),trimStart:300,trimStop:1800,trimEnabled:true}};
 const second={options:{ranges:[]},state:'done',sliceReady:true,sliceWorkflow:{...empty(),trimStart:600,trimStop:1500,trimEnabled:true}};
 const batch={rows:[first,second]};
 const ctx=vm.createContext({batch,sliceAutoZoomEnabled:true,structuredClone,sliceWorkflow:structuredClone(first.sliceWorkflow),emptySliceWorkflow:empty,workflowFromRanges:empty,
 syncBatchSliceFields(){},updateBatchAutoSliceControls(){},refreshSliceRecordingRow(){},updateBatchControls(){},pumpBatch(){}});
 vm.runInContext(js.slice(js.indexOf('function batchSliceTargets('),js.indexOf('function syncBatchSliceFields(')),ctx);
 vm.runInContext(js.slice(js.indexOf('function queueSliceWorkflow('),js.indexOf('function addBatchSliceArtifact(')),ctx);
 ctx.editBatchSliceWorkflow(()=>{ctx.sliceWorkflow.trimEnabled=false;},'trimEnabled');
 assert.equal(first.sliceDesired.workflow.trimEnabled,false);
 assert.equal(second.sliceDesired.workflow.trimEnabled,false);
 assert.equal(second.sliceDesired.workflow.trimStart,600);
 assert.equal(second.sliceDesired.workflow.trimStop,1500);
 ctx.editBatchSliceWorkflow(()=>{ctx.sliceWorkflow.trimEnabled=true;},'trimEnabled');
 assert.equal(first.sliceDesired,null); // returning to the applied rule cancels the queued work
 assert.equal(second.sliceDesired,null);
});

test('dragging to reject an artifact edits only that recording, even while other files are checked',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const empty=()=>({artifacts:[],trimStart:0,trimEnd:0,trimStop:null,trimEnabled:null,autoArtifact:null,events:null,legacyKeep:null});
 const make=(checked)=>({sliceIncluded:checked,sliceReady:true,state:'done',options:{ranges:[]},data:{info:{raw_first:100,raw_last:1000}}});
 const first=make(true),second=make(true),third=make(false);
 const original={...empty(),trimStart:30,trimEnabled:true,events:{before:60,after:60},autoArtifact:{threshold:15},artifacts:[{start:150,end:160}]};
 second.sliceWorkflow=original;
 const batch={rows:[first,second,third]};let refreshed=[];
 const ctx=vm.createContext({batch,sliceRezero:false,sliceAutoZoomEnabled:true,structuredClone,emptySliceWorkflow:empty,workflowFromRanges:empty,syncBatchSliceFields(){},updateBatchAutoSliceControls(){},updateBatchControls(){},pumpBatch(){},refreshSliceRecordingRow:r=>refreshed.push(r)});
 vm.runInContext(js.slice(js.indexOf('function batchSliceTargets('),js.indexOf('function syncBatchSliceFields(')),ctx);
 vm.runInContext(js.slice(js.indexOf('function queueSliceWorkflow('),js.indexOf('function refreshBatchSliceEventOptions(')),ctx);
 vm.runInContext(part('function sliceDisplayOrigin(', 'function sliceViewState(')+part('function sliceRetainedExtent(', 'function zoomToRetainedSlice('),ctx);
 assert.equal(ctx.addBatchSliceArtifact(second,400,425),true);
 assert.deepEqual(second.sliceDesired.workflow,{...original,artifacts:[{start:150,end:160},{start:400,end:425}]});
 assert.deepEqual(original.artifacts,[{start:150,end:160}]);
 assert.equal(first.sliceDesired,undefined);assert.equal(third.sliceDesired,undefined);
 assert.deepEqual(batch.rows.map(r=>r.sliceIncluded),[true,true,false]);
 assert.deepEqual(refreshed,[second]);assert.equal(batch.sliceUndoStack[0].length,1);
 assert.deepEqual(JSON.parse(JSON.stringify(batch.sliceAutoZoomPending.extentBefore)),{start:0,end:900}); // conditional zoom waits for actual bounds
 assert.equal(batch.sliceUndoStack[0].extentAutoZoom,true);
 assert.equal(ctx.addBatchSliceArtifact(second,401,424),false);
 assert.equal(ctx.addBatchSliceArtifact(second,1200,1220),false);
 assert.equal(ctx.addBatchSliceArtifact(second,NaN,800),false);
 ctx.batchSliceHistory(false);assert.equal(second.state,'done');assert.equal(second.sliceDesired,null);
 ctx.batchSliceHistory(true);assert.deepEqual(second.sliceDesired.workflow.artifacts,[{start:150,end:160},{start:400,end:425}]);
 // An unchecked recording can still be edited directly without changing
 // the shared scope (including during a pending shared update).
 third.sliceDesired={workflow:{...empty(),trimStop:600,trimEnabled:true}};third.state='running';
 assert.equal(ctx.addBatchSliceArtifact(third,90,180),true);
 assert.deepEqual(third.sliceDesired.workflow.artifacts,[{start:100,end:180}]);
 assert.equal(third.sliceDesired.workflow.trimStop,600);
 assert.deepEqual(batch.rows.map(r=>r.sliceIncluded),[true,true,false]);
 assert.equal(first.sliceDesired,undefined);
});

test('compact drag uses original acquisition time within a zoom, including reverse drags and cancellation',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const row={sliceReady:true},batch={rows:[row]},commits=[],clicks=[],refreshes=[],marks=[];
 const ctx=vm.createContext({batch,busy:false,stage:'slice',orderSliceRows(){},sliceDragMode:'artifacts',el:()=>({style:{},remove(){this.removed=true;}}),addBatchSliceArtifact:(...args)=>{commits.push(args);return true;},editSliceRecording:r=>clicks.push(r),refreshSliceRecordingRow:r=>refreshes.push(r)});
 vm.runInContext(js.slice(js.indexOf('function compactSliceTime('),js.indexOf('function refreshBatchSliceEventOptions(')),ctx);
 vm.runInContext(js.slice(js.indexOf('function attachCompactSliceDrag('),js.indexOf('function refreshSliceRecordingRow(')),ctx);
 const canvas={isConnected:true,getBoundingClientRect:()=>({left:50,width:600}),setPointerCapture:id=>assert.equal(id,1)};
 const body={append:mark=>marks.push(mark)},clock={first:1000,last:1460},view={start:300,end:600,span:300};
 ctx.attachCompactSliceDrag(canvas,body,row,clock,view);
 const event=(x,id=1)=>({clientX:x,pointerId:id,isPrimary:true,button:0,preventDefault(){}});
 canvas.onpointerdown(event(250));assert.equal(row.sliceDragCanvas,canvas);
 canvas.onpointermove(event(150));assert.ok(Math.abs(parseFloat(marks[0].style.left)-100/6)<1e-8);
 canvas.onpointerup(event(150));
 assert.deepEqual(commits,[[row,1350,1400]]);assert.equal(marks[0].removed,true);assert.equal(row.sliceDragCanvas,undefined);
 canvas.onpointerdown(event(150));row.sliceDragRefresh=true;
 canvas.onpointercancel(event(200));assert.equal(commits.length,1);assert.deepEqual(refreshes,[row]);assert.equal(clicks.length,0);
 canvas.onpointerdown(event(200));canvas.onpointerup(event(200));assert.deepEqual(clicks,[row]);
 canvas.onpointerdown(event(550));canvas.onpointerup(event(200));assert.equal(commits.length,1); // outside actual recording
 canvas.onpointerdown(event(150));canvas.onpointerup(event(650));
 assert.deepEqual(commits.at(-1),[row,1350,1460]); // clamp at recording end
 assert.match(js,/if\(row\.sliceDragCanvas\?\.isConnected\|\|row\.slicePanCanvas\?\.isConnected\)\{row\.sliceDragRefresh=true;return;\}/);
});

test('single recording plot supports horizontal artifact selection as well as the timeline',()=>{
 const chart=part('async function drawSliceChart(', "$('sliceResetZoom').onclick");
 assert.match(chart,/layout\.dragmode='select';layout\.selectdirection='h'/);
 assert.match(chart,/chart\.on\('plotly_selected',selectSliceRange\)/);
 assert.match(chart,/trace\[0\]\.mode='lines\+markers'/);
 const calls=[],ctx=vm.createContext({stage:'slice',busy:false,info:{raw_first:100,raw_last:500},sliceDragMode:'artifacts',commitSingleSliceDrag:(a,b)=>{calls.push([a,b]);}});
 vm.runInContext(part('function selectSliceRange(', 'function qualityDraftChange('),ctx);
 ctx.selectSliceRange({range:{x:[300,250]}});ctx.selectSliceRange({range:{x:[90,125]}});ctx.selectSliceRange({range:{x:[502,510]}});
 assert.deepEqual(calls,[[250,300],[100,125]]);
});

test('a rejected event workflow stays visible in controls and can be undone without exporting stale data',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const empty=()=>({artifacts:[],trimStart:0,trimEnd:0,trimStop:null,trimEnabled:null,autoArtifact:null,events:null,legacyKeep:null});
 const previous={...empty(),trimStop:1800,trimEnabled:true};
 const rejected={...previous,events:{before:60,after:60,channels:null}};
 const row={options:{ranges:[]},state:'done',sliceReady:true,sliceWorkflow:previous,sliceRejectedWorkflow:rejected,sliceError:'No eligible event data in the retained window.'};
 const ctx=vm.createContext({structuredClone,workflowFromRanges:empty});
 vm.runInContext(js.slice(js.indexOf('function rowSliceWorkflow('),js.indexOf('function syncBatchSliceFields(')),ctx);
 vm.runInContext(js.slice(js.indexOf('function queueSliceWorkflow('),js.indexOf('function finishBatchSliceEdit(')),ctx);
 assert.deepEqual(ctx.rowSliceWorkflow(row),rejected);
 // Pending edits preserve the exclusion until actual recomputation succeeds.
 ctx.queueSliceWorkflow(row,{...rejected,events:{before:300,after:300,channels:null}});
 assert.ok(row.sliceError);
 ctx.queueSliceWorkflow(row,previous);
 assert.equal(row.sliceError,null);assert.equal(row.sliceRejectedWorkflow,null);assert.equal(row.state,'done');
 assert.match(js,/if\(row\.sliceError\)throw Error\('Excluded from analysis:/);
 assert.match(js,/batchOrder\(\)\.filter\(row=>row\.sliceIncluded!==false&&!row\.sliceError\)/);
 assert.match(js,/if\(blocked\)\{\s*body\.classList\.add\('slice-blocked'\)/);
});

test('failed slice rows in summary CSV report their exclusion and never their cached QC',()=>{
 const {summaryCSV}=require('../batch.js');
 const result=summaryCSV([{index:0,record:{path:'excluded-file'},options:{percentile:25,prominence:2},sliceError:'No eligible event data in the retained window.',data:{info:{n:12345,duration:999,rate:10,channels:[{label:'Test'}]},quality:[{score:{value:91}}]}}]);
 assert.match(result,/Excluded from analysis: No eligible event data/);
 assert.doesNotMatch(result,/12345|999|\b91\b/);
});

test('slicing controls are independent of the always-on direct removal cursor and Auto-zoom defaults on',()=>{
 const slice=part('<section class="section" id="slice">','<section class="section" id="quality">');
 const css=fs.readFileSync(require.resolve('../batch.css'),'utf8');
 assert.match(slice,/id="sliceAutoZoom" type="checkbox" role="switch"[^>]*checked/);
 assert.equal((slice.match(/role="switch"/g)||[]).length,2);
 assert.match(slice,/<button[^>]*id="sliceToggle1"[^>]*aria-pressed="false"[^>]*>Trim data/);
 assert.match(slice,/<button id="sliceTrimToView"[^>]*>Trim to view/);
 assert.doesNotMatch(slice,/id="sliceTrimRule"/);
 assert.doesNotMatch(slice,/id="sliceToggle2"/);
 assert.match(slice,/<button[^>]*id="sliceToggle3"[^>]*aria-pressed="false"/);
 assert.match(slice,/id="sliceSelectAll" type="checkbox"[^>]*aria-label="Include all recordings in analysis"/);
 assert.doesNotMatch(slice,/id="sliceSelectNone"/);
 assert.match(slice,/<label>Retain <select id="sliceEventWindow"/);
 assert.ok(slice.indexOf('id="sliceRezero"')>slice.indexOf('id="sliceViewControls"'));
 assert.doesNotMatch(slice,/id="sliceFindArtifacts"/);
 assert.match(slice,/id="sliceRezero" type="checkbox" role="switch" aria-label="Auto-zero" checked>/);
 assert.doesNotMatch(slice,/id="sliceRemoveArtifacts"/);
 assert.match(slice,/<div class="slice-tile-controls slice-event-controls">/);
 assert.doesNotMatch(slice,/class="slice-event-settings"/);
 assert.match(slice,/id="sliceCursor"/);
 assert.doesNotMatch(slice,/id="sliceDragHint"/);
 assert.ok(slice.indexOf('id="sliceAutoZoom"')>slice.indexOf('id="sliceRezero"'));
 assert.match(slice,/<div class="slice-clock-controls">[\s\S]*?id="sliceRezero"[\s\S]*?id="sliceAutoZoom"/);
 assert.ok(slice.indexOf('id="sliceRezero"')>slice.indexOf('id="sliceViewNext"'));
 assert.ok(slice.indexOf('id="sliceCursor"')>slice.indexOf('id="slicePlot"'));
 assert.match(slice,/<button id="sliceShowEvents"[^>]*>Show events<\/button>/);
 assert.match(css,/grid-row:1\/3;grid-column:1/);
 assert.ok(slice.indexOf('class="slice-window-buttons"')<slice.indexOf('id="sliceShowEvents"'));
 assert.doesNotMatch(css,/border-left:3px solid var\(--slice-trace-color\)/);
 assert.match(css,/\.slice-score-tile:not\(\.active\):not\(\.mixed\) \.slice-rule-toggle/);
});
test('batch auto-zoom queues only included recordings, only when enabled',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const first={},second={},third={sliceIncluded:false},batch={rows:[first,second,third]};
 const ctx=vm.createContext({batch,sliceAutoZoomEnabled:true});
 vm.runInContext(js.slice(js.indexOf('function batchIncludedRows('),js.indexOf('function rowSliceWorkflow('))+js.slice(js.indexOf('function requestBatchSliceAutoZoom('),js.indexOf('function finishBatchSliceEdit(')),ctx);
 ctx.requestBatchSliceAutoZoom([first,second]);
 assert.deepEqual(Array.from(batch.sliceAutoZoomPending),[first,second]);
 batch.sliceAutoZoomPending=null;
 ctx.requestBatchSliceAutoZoom([third]);assert.equal(batch.sliceAutoZoomPending,null);
 ctx.sliceAutoZoomEnabled=false;ctx.requestBatchSliceAutoZoom([first]);
 assert.equal(batch.sliceAutoZoomPending,null);
});

test('automatic artifact finder is removed but manual exclusion remains',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 assert.doesNotMatch(html,/id="slice(?:FindArtifacts|RemoveArtifacts|AutoArtifact|ArtifactThreshold)"/);
 assert.doesNotMatch(js,/function (?:findBatchSliceArtifacts|batchArtifactSearchIsCurrent)\(/);
 assert.match(js,/function addBatchSliceArtifact\(/);
});

test('compact stacked lanes use shared QC headings, label-free accessible badges, and names over the plots',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const render=js.slice(js.indexOf('function renderBatchSliceList('),js.indexOf('function slicePreviewClock('));
 assert.match(render,/\['Full','Slice','Kept'\]/);
 const row=js.slice(js.indexOf('function refreshSliceRecordingRow('),js.indexOf('async function maybeAutoOpenSlice('));
 assert.match(row,/sliceQCBadge\(label,value,detail,false,quality\?\.length\?\(\)=>openBatchSliceQC\(row,label\):null\)/);
 assert.match(row,/trace\.append\(head,body\);\s*card\.replaceChildren\(title,trace\)/);
 const ctx=vm.createContext({el(tag,cls,txt){return {cls,txt,dataset:{},children:[],attrs:{},append(...nodes){this.children.push(...nodes)},setAttribute(k,v){this.attrs[k]=v;}};}});
 vm.runInContext(html.slice(html.indexOf('function sliceQualityLevel('),html.indexOf('function sliceRetention(')),ctx);
 const full=ctx.sliceQCBadge('Full',99,'',false),slice=ctx.sliceQCBadge('Slice',59,'',false);
 assert.equal(full.children.length,1);
 assert.equal(full.attrs['aria-label'],'Full QC 99/100 · Strong');
 assert.equal(slice.attrs['aria-label'],'Slice QC 59/100 · Review');
 assert.equal(ctx.sliceQCBadge('Full',99).children.length,2);
 let opened=0,stopped=false;
 const button=ctx.sliceQCBadge('Full',99,'',false,()=>opened++);
 assert.equal(button.type,'button');assert.equal(button.attrs['aria-haspopup'],'dialog');
 button.onclick({stopPropagation(){stopped=true;}});
 assert.equal(opened,1);assert.equal(stopped,true);
 assert.doesNotMatch(html,/id="sliceDragHint"/);
 assert.match(fs.readFileSync(require.resolve('../batch.css'),'utf8'),/slice-compact-canvas,#sliceTimeline,#slicePlot \.nsewdrag[^\n]+cursor:url\("data:image\/svg\+xml,/);
});

test('a shared 0–60 minute trim after re-zero translates each selected file on its own current clock',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const empty=()=>({artifacts:[],trimStart:0,trimEnd:0,trimStop:null,trimEnabled:null,autoArtifact:null,events:null,legacyKeep:null});
 const make=(first,last,zero,checked=true)=>({sliceReady:true,state:'done',sliceIncluded:checked,options:{ranges:[]},
  data:{info:{raw_first:first,raw_last:last,slice:{periods:[{start_s:zero,end_s:last}]} }},
  sliceWorkflow:{...empty(),trimEnabled:true,trimStart:zero-first,artifacts:[{start:zero+200,end:zero+215}]}});
 const a=make(100,8000,1900),b=make(500,9000,1100),short=make(1000,3700,1300),unchecked=make(0,8000,300,false);
 const batch={rows:[a,b,short,unchecked],active:null};
 const ctx=vm.createContext({batch,sliceRezero:true,sliceAutoZoomEnabled:true,structuredClone,sliceWorkflow:structuredClone(a.sliceWorkflow),emptySliceWorkflow:empty,workflowFromRanges:empty,
  syncBatchSliceFields(){},updateBatchAutoSliceControls(){},refreshSliceRecordingRow(){},updateBatchControls(){},pumpBatch(){}});
 vm.runInContext(part('function sliceTrimRecords(', 'function syncWorkflowFields('),ctx);
 vm.runInContext(part('function trimWorkflowForClock(', 'function commitSingleSliceDrag('),ctx);
 vm.runInContext(part('function sliceDisplayOrigin(', 'function sliceViewState('),ctx);
 vm.runInContext(js.slice(js.indexOf('function batchSliceTargets('),js.indexOf('function syncBatchSliceFields(')),ctx);
 vm.runInContext(js.slice(js.indexOf('function queueSliceWorkflow('),js.indexOf('function compactSliceTime(')),ctx);
 assert.equal(ctx.sliceTrimDuration(),7900);
 ctx.editBatchSliceWorkflow(()=>{},'trim',[0,3600]);
 for(const [row,offset] of [[a,1800],[b,600],[short,300]]){
  const w=row.sliceDesired.workflow;
  assert.equal(w.trimStart,offset);assert.equal(w.trimStop,offset+3600);
  assert.deepEqual(w.artifacts,row.sliceWorkflow.artifacts);
  assert.deepEqual(JSON.parse(JSON.stringify(ctx.trimFieldsForClock(w,row.data.info,ctx.sliceClockOrigin(row.data.info,row),7900))),{start:0,end:3600});
 }
 assert.equal(unchecked.sliceDesired,undefined);
 // Pending edits must not move the displayed clock. Only an applied
 // result can advance it, and each row updates independently.
 assert.equal(ctx.sliceClockOrigin(a.data.info),1900);
 a.sliceWorkflow=a.sliceDesired.workflow;a.sliceDesired=null;
 a.data.info={...a.data.info,slice:{periods:[{start_s:2200,end_s:5500}]}};
 assert.equal(ctx.sliceClockOrigin(a.data.info),2200);
 assert.equal(ctx.sliceClockOrigin(b.data.info),1100);
 assert.equal(ctx.sliceClockOrigin(unchecked.data.info),300);
 assert.equal(ctx.sliceTrimDuration(),7900);
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.trimFieldsForClock(a.sliceWorkflow,a.data.info,2200,7900))),{start:0,end:3300});
 ctx.editBatchSliceWorkflow(()=>{},'trim',[0,3600]);
 assert.equal(a.sliceDesired.workflow.trimStart,2100);
 assert.equal(a.sliceDesired.workflow.trimStop,5700);
 assert.equal(b.sliceDesired.workflow.trimStart,600);
 assert.equal(b.sliceDesired.workflow.trimStop,4200);
 assert.equal(ctx.addBatchSliceArtifact(a,2200,2500),true);
 assert.ok(batch.sliceAutoZoomPending);assert.equal(batch.sliceAutoZoomPending.extentBefore,undefined);
 assert.equal(a.sliceDesired.workflow.trimStart,2100);
 assert.equal(a.sliceDesired.workflow.trimStop,5700);
 ctx.batchSliceHistory(false);assert.ok(batch.sliceAutoZoomPending);
 ctx.batchSliceHistory(true);assert.ok(batch.sliceAutoZoomPending);
 // Undo restores the earlier applied origin. Reset restores raw time.
 a.data.info={...a.data.info,slice:{periods:[{start_s:1900,end_s:5500}]}};
 assert.equal(ctx.sliceClockOrigin(a.data.info),1900);
 a.data.info={...a.data.info,slice:null};
 assert.equal(ctx.sliceClockOrigin(a.data.info),100);
 assert.equal(ctx.sliceRezero,true);
 ctx.sliceRezero=false;ctx.resetSliceClock();assert.equal(ctx.sliceRezero,true);assert.equal(ctx.sliceClockOrigin(a.data.info,a),100);
 assert.match(html,/let sliceRezero=true;/);
});

test('re-zeroing sets independent display origins while original event matching and drag timestamps remain intact',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const a={raw_first:100,raw_last:1100,slice:{periods:[{start_s:400,end_s:500},{start_s:600,end_s:900}]}};
 const b={raw_first:1000,raw_last:2400,slice:{periods:[{start_s:1800,end_s:2200}]}};
 const original=JSON.stringify([a,b]);
 const ctx=vm.createContext({});
 vm.runInContext(part('function sliceOverviewView(', 'function sliceViewState('),ctx);
 vm.runInContext(part('function sliceRetainedExtent(', 'function zoomToRetainedSlice('),ctx);
 vm.runInContext(js.slice(js.indexOf('function slicePreviewClock('),js.indexOf('function batchSliceTargets(')),ctx);
 vm.runInContext(js.slice(js.indexOf('function compactSliceTime('),js.indexOf('function refreshBatchSliceEventOptions(')),ctx);
 const clockA=ctx.slicePreviewClock(a,true),clockB=ctx.slicePreviewClock(b,true),view={start:0,end:500,span:500};
 assert.equal(clockA.origin,400);assert.equal(clockB.origin,1800);
 assert.equal(ctx.slicePreviewClock(a).origin,100);
 assert.equal(ctx.compactSliceTime(50,50,500,clockA,view),400);
 assert.equal(ctx.compactSliceTime(-40,50,500,clockA,view),400); // cannot drag into the hidden leading segment
 assert.equal(ctx.compactSliceTime(150,50,500,clockB,view),1900);
 assert.equal(ctx.compactSliceFraction(600,clockA,view),40); // the internal 100-second gap stays in place
 assert.deepEqual(Array.from(ctx.sliceRetainedEventTimes([{name:'Input 1',times:[200,450,550,650]}],clockA.intervals,null,[clockA.origin,clockA.origin+500])),[450,650]);
 assert.deepEqual(JSON.parse(JSON.stringify(ctx.sliceRetainedExtent([a,b],true))),{start:0,end:500});
 assert.equal(JSON.stringify([a,b]),original); // display transform must never mutate acquisition data
});

test('pointer drag always removes data regardless of the sidebar operation, and click still selects one trace',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const row={sliceReady:true},batch={rows:[row]},calls=[],marks=[],clicks=[];
 const ctx=vm.createContext({batch,busy:false,stage:'slice',orderSliceRows(){},
  el:(tag,cls)=>({cls,style:{},remove(){}}),addBatchSliceArtifact:(...args)=>{calls.push(args);return true;},editSliceRecording:r=>clicks.push(r),refreshSliceRecordingRow(){}});
 vm.runInContext(js.slice(js.indexOf('function compactSliceTime('),js.indexOf('function refreshBatchSliceEventOptions(')),ctx);
 vm.runInContext(js.slice(js.indexOf('function attachCompactSliceDrag('),js.indexOf('function refreshSliceRecordingRow(')),ctx);
 const canvas={isConnected:true,getBoundingClientRect:()=>({left:0,width:500}),setPointerCapture(){}},body={append:m=>marks.push(m)};
 ctx.attachCompactSliceDrag(canvas,body,row,{first:0,last:1000,origin:300},{start:0,end:500,span:500});
 const event=x=>({clientX:x,pointerId:1,isPrimary:true,button:0,preventDefault(){}});
 for(const mode of ['trim','artifacts','events']){
  ctx.sliceDragMode=mode; // there must be no dependency on the prior tool mode
  canvas.onpointerdown(event(50));assert.equal(marks.at(-1).cls,'slice-compact-drag');
  canvas.onpointerup(event(200));assert.deepEqual(calls.at(-1),[row,350,500]);
 }
 assert.equal(calls.length,3);
 canvas.onpointerdown(event(50));canvas.onpointerup(event(50));assert.deepEqual(clicks,[row]);
});

test('coordinate readout uses real plotted samples and re-zeroed time; never mouse Y or gaps',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const ctx=vm.createContext({});
 vm.runInContext(js.slice(js.indexOf('function compactSliceCoordinates('),js.indexOf('function attachCompactSliceDrag(')),ctx);
 vm.runInContext(part('const slicePointCache=', 'function updateSliceCursor(')+part('function sliceAxisUnit(', 'function sliceTimeTicks('),ctx);
 const rect={left:10,top:100,width:200,height:104},clock={first:1000,last:1450,origin:1100,intervals:[{start:1200,end:1350},{start:1390,end:1450}]},view={start:100,end:500,span:400};
 const series={x:[1200,1300,1349,null,1398,1401,1450],y:[-2,3,7,null,4,8.25,6]};
 const point=ctx.compactSliceCoordinates(110,rect,clock,view,series);
 assert.equal(point.x,301);assert.equal(point.y,8.25);
 assert.equal(ctx.sliceCursorText(point.x,point.y,view),'(5.0 m, 8.3 Z)');
 assert.equal(ctx.compactSliceCoordinates(90,rect,clock,view,series).y,null); // gap
 assert.equal(ctx.compactSliceCoordinates(210,rect,clock,view,series).y,null); // past end
 assert.equal(ctx.sliceCursorText(null,null,view),'(—, —)');
 assert.equal(ctx.sliceCursorText(4500,2.14,{span:7200}),'(1.3 h, 2.1 Z)');
 assert.equal(ctx.sliceCursorText(5.14,-1.26,{span:50}),'(5.1 s, -1.3 Z)');
 assert.equal(ctx.nearestSliceSample({x:[1,2,null,10,11],y:[5,8,null,2,4]},5,[{start:1,end:11}],[1,11]),null);
 const {amplitudeEnvelope}=require('../engine.js');
 const times=[1200,1201,1202,1203,1204,1205,1206,1207,1208,1209,1210];
 const values=[5,2,9,6,4,8,1,10,3,7,6];
 const env=amplitudeEnvelope(times,values,4,null,true);
 for(const k of ['low','high','first','last'])for(let j=0;j<env[k].length;j++)if(Number.isFinite(env[k+'Time'][j]))assert.equal(env[k][j],values[times.indexOf(env[k+'Time'][j])]);
 const sample=ctx.nearestSliceSample({envelope:env},1207.1,[{start:1200,end:1210}],[1200,1210]);
 assert.equal(sample.x,1207);assert.equal(sample.y,10);
 assert.equal(amplitudeEnvelope(times,values,4).lowTime,undefined); // other summaries retain original bounded footprint
});
test('horizontal wheel and touch swipe pan without deleting, while vertical scroll and pinch pass through',()=>{
 const calls=[],listeners={},touchEnds=[],ctx=vm.createContext({busy:false,panSliceByPixels:(...args)=>{calls.push(args);return true;}});
 vm.runInContext(part('function attachSliceNavigation(', 'function changeSliceOverview('),ctx);
 const element={addEventListener:(name,fn)=>{listeners[name]=fn;},setPointerCapture(){}};
 ctx.attachSliceNavigation(element,()=>({width:500}),()=>{},tap=>touchEnds.push(tap));
 let prevented=0;
 const wheel=(dx,dy,extra={})=>listeners.wheel({deltaX:dx,deltaY:dy,deltaMode:0,preventDefault(){prevented++;},...extra});
 wheel(30,2);wheel(2,30);wheel(40,0,{ctrlKey:true});wheel(0,-10,{shiftKey:true});
 assert.deepEqual(calls,[[30,500],[-10,500]]);assert.equal(prevented,2);
 const pointer=(type,x,y)=>listeners[type]({type,pointerType:'touch',isPrimary:true,pointerId:7,clientX:x,clientY:y,preventDefault(){prevented++;}});
 pointer('pointerdown',300,50);pointer('pointermove',200,52);pointer('pointerup',200,52);
 assert.deepEqual(calls.at(-1),[100,500]);assert.deepEqual(touchEnds,[false]);
 pointer('pointerdown',100,50);pointer('pointerup',100,50);
 pointer('pointerdown',100,50);pointer('pointermove',101,80);pointer('pointerup',101,80);
 assert.deepEqual(touchEnds,[false,true,false]);assert.equal(calls.length,3);
});
test('shared panning coalesces movement into a single frame and cancels pending auto-zoom',()=>{
 const batch={sliceAutoZoomPending:[{}],sliceWindowStart:0,sliceWindowSpan:300},frames=[],redraws=[];
 const ctx=vm.createContext({batch,stage:'slice',busy:false,requestAnimationFrame:fn=>{frames.push(fn);return frames.length;},
  sliceViewState:()=>({duration:900,requested:300,view:{start:batch.sliceWindowStart,end:batch.sliceWindowStart+300,span:300}}),
  updateBatchSliceScale:()=>redraws.push(batch.sliceWindowStart),updateSliceCursor(){}});
 vm.runInContext(part('function sliceOverviewView(', 'function sliceAxisUnit(')+part('let slicePanFrame=', '// Pan the shared time window'),ctx);
 assert.equal(ctx.panSliceByPixels(100,300),true);assert.equal(ctx.panSliceByPixels(50,300),true);
 assert.equal(batch.sliceAutoZoomPending,null);assert.equal(frames.length,1);frames.shift()();
 assert.deepEqual(redraws,[150]);
 ctx.panSliceByPixels(2000,300);frames.shift()();assert.deepEqual(redraws,[150,600]);
});

test('slice switch and cursor reflect the displayed clock and trace, and transient progress stays outside the toolbar',()=>{
 const css=fs.readFileSync(require.resolve('../batch.css'),'utf8');
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const slice=part('<section class="section" id="slice">','<section class="section" id="quality">');
 assert.ok(slice.indexOf('id="sliceBatchHead"')>slice.indexOf('id="sliceRecordingList"'));
 assert.match(css,/#sliceCursor\{[^}]*width:126px;flex:0 0 126px/);
 assert.match(js,/updateSliceCursor\(x,y,view,sliceTraceColor\(row.index\)\)/);
 assert.match(html,/updateSliceCursor\(sample\?sample.x-origin:null,sample\?\.y,view,chart.data\?\.\[0\]\?\.line\?\.color\)/);
 const nodes={sliceRezero:{checked:false,disabled:false},sliceCursor:{textContent:'',style:{color:''}}};
 const ctx=vm.createContext({$:id=>nodes[id],sliceRezero:true,busy:false,info:{},batch:null,sliceAxisUnit:()=>({label:'m',seconds:60})});
 vm.runInContext(part('function updateSliceClockControls(', 'function refreshSliceViewToolbar(')+part('function sliceCursorText(', 'let slicePanFrame='),ctx);
 ctx.updateSliceClockControls();assert.equal(nodes.sliceRezero.checked,true);
 ctx.sliceRezero=false;ctx.updateSliceClockControls();assert.equal(nodes.sliceRezero.checked,false);
 ctx.updateSliceCursor(301,2.14,{span:400},'#8ab4ff');
 assert.equal(nodes.sliceCursor.textContent,'(5.0 m, 2.1 Z)');assert.equal(nodes.sliceCursor.style.color,'#8ab4ff');
 ctx.updateSliceCursor(301,2.14,{span:400},'#f4bc70');assert.equal(nodes.sliceCursor.style.color,'#f4bc70');
 ctx.updateSliceCursor();assert.equal(nodes.sliceCursor.textContent,'(—, —)');assert.equal(nodes.sliceCursor.style.color,'');
});

test('Trim to view applies exact elapsed bounds without snapping, using existing shared or single workflow',()=>{
 const controls={sliceTrimToView:{disabled:false}},calls=[];
 const batch={active:null};
 const ctx=vm.createContext({batch,busy:false,$:id=>controls[id],sliceViewState:()=>({view:{start:317.25,end:917.25,span:600}}),editBatchSliceWorkflow:(...args)=>calls.push([args[1],Array.from(args[2])]),setTrim:(...args)=>calls.push(args),editSliceWorkflow:fn=>fn()});
 vm.runInContext(part('function commitTrimBounds(', "for(const [id,which] of [['sliceTrimStart'"),ctx);
 controls.sliceTrimToView.onclick();
 assert.deepEqual(calls,[['trim',[317.25,917.25]]]);
 ctx.batch=null;controls.sliceTrimToView.onclick();
 assert.deepEqual(calls[1],[317.25,917.25]);
 controls.sliceTrimToView.disabled=true;controls.sliceTrimToView.onclick();assert.equal(calls.length,2);
 assert.match(html,/\$\('sliceStep1'\)\.onclick=event=>\{[\s\S]*?closest\('button,input,label,select,textarea,details,\.slice-trim-slider'\)/);
});
test('manual cuts only auto-zoom on a committed change of included extent and ignore unchecked traces',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const make=(duration,checked=true)=>({state:'done',sliceReady:true,sliceIncluded:checked,data:{info:{raw_first:100,raw_last:100+duration}}});
 const long=make(5000),short=make(4000,false),batch={rows:[long,short]},zooms=[];
 const ctx=vm.createContext({batch,busy:false,sliceAutoZoomEnabled:true,sliceRezero:false,zoomToRetainedSlice:rows=>zooms.push(ctx.sliceRetainedExtent(rows,ctx.sliceRezero,ctx.sliceClockOrigin))});
 vm.runInContext(part('function sliceDisplayOrigin(', 'function sliceViewState(')+part('function sliceRetainedExtent(', 'function zoomToRetainedSlice('),ctx);
 vm.runInContext(js.slice(js.indexOf('function batchIncludedRows('),js.indexOf('function rowSliceWorkflow('))+js.slice(js.indexOf('function batchSliceExtentRecords('),js.indexOf('function finishBatchSliceEdit(')),ctx);
 const set=(row,intervals)=>row.data.info.slice={periods:intervals.map(([start_s,end_s])=>({start_s,end_s}))};
 ctx.requestBatchSliceAutoZoom([long],true);long.state='running';
 ctx.flushBatchSliceAutoZoom();assert.equal(zooms.length,0);assert.ok(batch.sliceAutoZoomPending);
 set(long,[[100,500],[700,5100]]);long.state='done';
 ctx.flushBatchSliceAutoZoom();assert.equal(zooms.length,0);assert.equal(batch.sliceAutoZoomPending,null);
 ctx.requestBatchSliceAutoZoom([short],true);set(short,[[100,3000]]);
 ctx.flushBatchSliceAutoZoom();assert.equal(zooms.length,0); // shorter trace endpoint
 set(short,[[100,4100]]);
 ctx.requestBatchSliceAutoZoom([long],true);set(long,[[100,3900]]);
 ctx.flushBatchSliceAutoZoom();assert.deepEqual(JSON.parse(JSON.stringify(zooms.at(-1))),{start:0,end:3800}); // unchecked trace does not set max
 ctx.requestBatchSliceAutoZoom([long],true);set(long,[[100,5100]]);
 ctx.flushBatchSliceAutoZoom();assert.deepEqual(JSON.parse(JSON.stringify(zooms.at(-1))),{start:0,end:5000});
 ctx.sliceAutoZoomEnabled=false;ctx.requestBatchSliceAutoZoom([long],true);set(long,[[100,2900]]);
 ctx.flushBatchSliceAutoZoom();assert.equal(zooms.length,2);
});

test('analysis inclusion is independent of filename focus and applies to every downstream stage',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const first={sliceIncluded:true},second={sliceIncluded:true},third={sliceIncluded:false};
 const batch={rows:[first,second,third]};const nodes={sliceSelectAll:{},sliceEditScope:{}};
 const ctx=vm.createContext({batch,stage:'slice',busy:false,structuredClone,sliceAutoZoomEnabled:false,$:id=>nodes[id],requestBatchSliceAutoZoom(){},syncBatchSliceFields(){},updateBatchAutoSliceControls(){}});
 vm.runInContext(js.slice(js.indexOf('function batchSliceTargets('),js.indexOf('function rowSliceWorkflow('))+js.slice(js.indexOf('function refreshSliceSelectionAppearance('),js.indexOf('function queueSliceWorkflow(')),ctx);
 const members=value=>Array.from(value);
 assert.deepEqual(members(ctx.batchSliceTargets()),[first,second]);
 ctx.editSliceRecording(third);
 assert.deepEqual(members(ctx.batchSliceTargets()),[third]);
 assert.deepEqual(members(ctx.batchIncludedRows()),[first,second]);
 ctx.editSliceRecording(third);
 assert.deepEqual(members(ctx.batchSliceTargets()),[first,second]);
 for(const stage of ['load','slice','quality','tracking','processing','peaks','events','perievent','export']){
   ctx.stage=stage;
   assert.deepEqual(members(ctx.batchStageRows()),['load','slice'].includes(stage)?batch.rows:[first,second]);
   assert.equal(ctx.batchRowVisible(third),['load','slice'].includes(stage));
 }
 ctx.editSliceRecording(first);ctx.selectSliceTargets([]);
 assert.equal(batch.sliceEditRow,null);
 assert.deepEqual(members(ctx.batchIncludedRows()),[]);
 assert.deepEqual(members(ctx.batchStageRows()),[]);
 ctx.selectSliceTargets(batch.rows);
 assert.deepEqual(members(ctx.batchStageRows()),batch.rows);
 assert.match(js,/FPVizBatch.summaryCSV\(batchIncludedRows\(\)\)/);
 assert.match(js,/const rows = batchIncludedRows\(\);\s*if\(!rows.length\)return;/);
 assert.match(js,/batchStageRows\(\)\.slice\(\)/);
});

test('changing inclusion refits to current included bounds without waiting on excluded workers',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const make=duration=>({sliceIncluded:true,sliceReady:true,state:'done',data:{info:{raw_first:0,raw_last:duration}}});
 const long=make(6000),short=make(1200),batch={rows:[long,short]},zooms=[],nodes={sliceSelectAll:{},sliceEditScope:{}};
 const ctx=vm.createContext({batch,busy:false,sliceAutoZoomEnabled:true,sliceRezero:false,$:id=>nodes[id],
   syncBatchSliceFields(){},updateBatchAutoSliceControls:()=>ctx.flushBatchSliceAutoZoom(),
   zoomToRetainedSlice:infos=>zooms.push(ctx.sliceRetainedExtent(infos,ctx.sliceRezero,ctx.sliceClockOrigin).end)});
 vm.runInContext(part('function sliceDisplayOrigin(', 'function sliceViewState(')+part('function sliceRetainedExtent(', 'function zoomToRetainedSlice('),ctx);
 vm.runInContext(js.slice(js.indexOf('function batchSliceTargets('),js.indexOf('function rowSliceWorkflow('))+js.slice(js.indexOf('function refreshSliceSelectionAppearance('),js.indexOf('function queueSliceWorkflow('))+js.slice(js.indexOf('function batchSliceExtentRecords('),js.indexOf('function finishBatchSliceEdit(')),ctx);
 long.state='running';long.sliceDesired={};
 ctx.selectSliceTargets([short]);assert.deepEqual(zooms,[1200]);assert.equal(batch.sliceAutoZoomPending,null);
 ctx.selectSliceTargets([]);assert.deepEqual(zooms,[1200]);assert.equal(batch.sliceAutoZoomPending,null);
 ctx.selectSliceTargets([long,short]);assert.deepEqual(zooms,[1200]);assert.ok(batch.sliceAutoZoomPending);
 long.state='done';long.sliceDesired=null;ctx.flushBatchSliceAutoZoom();assert.deepEqual(zooms,[1200,6000]);
 ctx.sliceAutoZoomEnabled=false;ctx.selectSliceTargets([short]);assert.deepEqual(zooms,[1200,6000]);
});

test('left and right arrow keys pan all traces without interfering with form controls or other pages',()=>{
 const pans=[],listeners={},doc={querySelector:()=>null,addEventListener:(type,fn)=>listeners[type]=fn};
 const ctx=vm.createContext({document:doc,stage:'slice',busy:false,panSliceByPixels:(...args)=>{pans.push(args);return true;}});
 vm.runInContext(part('function handleSliceArrowKey(', '// Horizontal scroll navigates'),ctx);
 let prevented=0;
 const key=(key,extra={})=>listeners.keydown({key,target:{closest:()=>null},preventDefault(){prevented++;},...extra});
 key('ArrowRight');key('ArrowLeft');
 assert.deepEqual(pans,[[20,100],[-20,100]]);
 for(const extra of [{ctrlKey:true},{shiftKey:true},{target:{closest:()=>({})}},{defaultPrevented:true}])key('ArrowRight',extra);
 key('ArrowUp');ctx.stage='tracking';key('ArrowRight');ctx.stage='slice';ctx.busy=true;key('ArrowRight');
 ctx.busy=false;doc.querySelector=()=>({});key('ArrowRight');
 assert.equal(pans.length,2);assert.equal(prevented,2);
});
test('excluded rows replace QC badges with an explicit label without removing their data',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8'),css=fs.readFileSync(require.resolve('../batch.css'),'utf8');
 assert.match(js,/el\('span','slice-excluded-label','Excluded'\)/);
 assert.match(css,/\.slice-recording\.slice-unchecked \.slice-recording-scores>:not\(\.slice-excluded-label\)\{display:none\}/);
 assert.match(css,/\.slice-recording\.slice-unchecked \.slice-excluded-label\{display:block\}/);
 assert.match(css,/\.slice-recording\.slice-unchecked \.slice-recording-trace\{filter:grayscale\(1\);opacity:\.57\}/);
 assert.match(html,/class="slice-trim-fields"><input id="sliceTrimStart"/);
 assert.match(html,/aria-label="Retained start in minutes"/);
 assert.match(html,/aria-label="Retained end in minutes"/);
});

test('slice sorting uses displayed QC, retained percent and inclusion without altering recording identity or load order',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const make=(name,full,slice,kept,include=true)=>({record:{name},sliceIncluded:include,card:{name},
  data:{fullQuality:{reports:full==null?[]:[{score:{value:full}},{score:{value:full+1}}]},quality:slice==null?[]:[{score:{value:slice}}],
  info:{norm:true,n:kept,raw_n:100},slicePreview:{plots:[{}]}}});
 const a=make('Sample 10',100,60,40),b=make('Sample 2',80,96,80),c=make('Sample 1',99,99,99,false),d=make('Sample 3',null,null,20);
 const rows=[a,b,c,d],ctx=vm.createContext({recordingName:record=>record.name});
 vm.runInContext(js.slice(js.indexOf('function sliceLowestQuality('),js.indexOf('function orderSliceRows(')),ctx);
 const sorted=mode=>Array.from(ctx.sortedSliceRows(rows,mode));
 assert.deepEqual(sorted('input'),rows);
 assert.deepEqual(sorted('name'),[c,b,d,a]);
 assert.deepEqual(sorted('full-desc'),[a,b,c,d]);
 assert.deepEqual(sorted('full-asc'),[b,a,c,d]);
 assert.deepEqual(sorted('slice-desc'),[b,a,c,d]);
 assert.deepEqual(sorted('kept-asc'),[d,a,b,c]);
 assert.deepEqual(sorted('kept-desc'),[b,a,d,c]);
 assert.deepEqual(sorted('included'),[a,b,d,c]);
 assert.deepEqual(rows,[a,b,c,d]);
 assert.equal(ctx.sliceLowestQuality([{score:{value:87}},{score:{value:72}}]),72);
 b.sliceError='No eligible event data';assert.equal(ctx.sliceRetentionPercent(b),0);
 assert.deepEqual(sorted('slice-desc'),[a,b,c,d]);
});
test('sorting reorders only the trace cards and defers moves while a pointer gesture is active',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
 const a={sliceCard:{id:'a'},record:{name:'A'}},b={sliceCard:{id:'b'},record:{name:'B'}},rows=[b,a],moves=[];
 const pane={children:[b.sliceCard,a.sliceCard],insertBefore(card,before){moves.push(card);this.children.splice(this.children.indexOf(card),1);this.children.splice(before?this.children.indexOf(before):this.children.length,0,card);}};
 const batch={rows,sliceSort:'name'},ctx=vm.createContext({batch,stage:'slice',$:()=>pane,recordingName:r=>r.name});
 vm.runInContext(js.slice(js.indexOf('function sliceLowestQuality('),js.indexOf("$('sliceSort').onchange")),ctx);
 b.sliceDragCanvas={isConnected:true};ctx.orderSliceRows();assert.equal(moves.length,0);
 delete b.sliceDragCanvas;ctx.orderSliceRows();assert.deepEqual(pane.children,[a.sliceCard,b.sliceCard]);assert.deepEqual(moves,[a.sliceCard]);
 ctx.orderSliceRows();assert.equal(moves.length,1);assert.deepEqual(batch.rows,[b,a]);
});
test('the trace scroll pane alone contains the recording cards and the shared axis is outside it',()=>{
 const js=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8'),css=fs.readFileSync(require.resolve('../batch.css'),'utf8');
 const render=js.slice(js.indexOf('function renderBatchSliceList('),js.indexOf('function slicePreviewClock('));
 assert.match(render,/pane\.append\(row\.sliceCard\)/);
 assert.match(render,/list\.append\(pane\);[\s\S]*?axisWrap\.append\(axis\)[\s\S]*?list\.append\(axisWrap\)/);
 assert.match(css,/#sliceTraceScroll\{[^}]*overflow-y:auto[^}]*overscroll-behavior-y:contain[^}]*scrollbar-gutter:stable/);
 assert.match(css,/\.slice-axis-wrap\{[^}]*scrollbar-gutter:stable/);
 assert.match(css,/body:has\(main\.batch-mode #slice\.active\)\{height:100dvh;overflow:hidden/);
 assert.ok(html.indexOf('id="sliceSort"')<html.indexOf('id="sliceRezero"'));
 assert.doesNotMatch(html,/FPViz · Research preview/);
 assert.match(html,/\.workflow-tabs #guideOpen \{ margin-inline-start:auto; \}/);
});

test('the batch slice toolbar uses short labels and keeps all control groups on one desktop row',()=>{
 const css=fs.readFileSync(require.resolve('../batch.css'),'utf8');
 assert.match(html,/id="sliceSelectAll"[^>]*><span>Include<\/span>/);
 assert.match(html,/id="sliceSortLabel"[^>]*>Sort <select/);
 assert.match(css,/#sliceSelectAllLabel\{width:auto;[^}]*gap:5px/);
 assert.match(css,/main\.batch-mode #sliceViewControls\{flex-wrap:nowrap;[^}]*overflow-x:auto/);
 assert.match(css,/main\.batch-mode #sliceViewControls \.slice-window-buttons\{flex:0 0 auto;flex-wrap:nowrap;[^}]*margin-left:auto;justify-content:flex-end/);
 assert.match(css,/#sliceSelectAllLabel\{width:auto;padding:0 2px 0 calc\(2px \+ \(var\(--slice-check-col\) - 16px\)\/2\)/);
 assert.match(css,/main\.batch-mode #sliceViewControls \.slice-clock-controls\{[^}]*margin-left:0/);
 assert.match(css,/main\.batch-mode #sliceViewControls \.slice-history\{[^}]*margin-right:6px/);
 const options=html.match(/<select id="sliceSort"[^>]*>(.*?)<\/select>/)[1];
 assert.deepEqual([...options.matchAll(/value="([^"]+)"/g)].map(x=>x[1]),['input','name','full-desc','slice-desc','kept-desc']);
});
