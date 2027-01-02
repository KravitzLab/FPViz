'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict'), vm=require('node:vm'), fs=require('node:fs');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
const batchSource=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
const part=(source,start,end)=>source.slice(source.indexOf(start),source.indexOf(end,source.indexOf(start)));
function element(tag='div'){
  return {tag,children:[],dataset:{},style:{setProperty(){}},classList:{add(){},toggle(){}},
    append(...children){this.children.push(...children);},replaceChildren(...children){this.children=children;},
    setAttribute(key,value){this[key]=value;}};
}
const el=(tag,cls,text)=>Object.assign(element(tag),{cls,text});

test('Load Data has the processing workflow and no photometry or tracking preview panes',()=>{
  const load=part(html,'<section class="section active" id="load"','<section class="section" id="tracking">');
  assert.match(load,/id="loadProcessingWorkflow"/);
  assert.doesNotMatch(load,/id="(?:photoPreview|trackingPreview|openTrackingPreview)"/);
  assert.doesNotMatch(html,/function renderLoadPreviews/);
});
test('batch Load Data shows processed previews and attachment status without raw or tracking plots',()=>{
  const channel={id:'CH1',label:'CH1'},row={record:{path:'example/Fluorescence.csv',photo:{name:'Fluorescence.csv'}},index:0,card:element(),
    state:'done',data:{info:{norm:true,channels:[channel],raw_first:0,raw_last:100,rate:30,input:{periods:[]},tracking:true,event_file:'Events.csv'},raw:[{}, {series:[]}],norm:[{series:[{y:[1,2,3]}]}]}};
  const calls=[],ctx=vm.createContext({stage:'load',batch:{active:null},el,openQualityHelp:null,batchCharts:{remove(){}},
    formatPeakTime:()=>'',acquisitionNote:()=>'',channelOverview:(...args)=>{calls.push(args);return el('div','processed','Actual processed trace');},
    miniChart:()=>assert.fail('No raw/tracking preview'),inspectRecording:async(...args)=>calls.push(args)});
  vm.runInContext(part(batchSource,'function batchRowVisible(','function rowSliceWorkflow(')+part(batchSource,'function recordingName(','function clearSingleLoadPreview('),ctx);
  ctx.refreshBatchRow(row);
  const [meta,body]=row.card.children;
  assert.match(meta.children.at(-1).text,/Tracking attached · Events attached · Processed/);
  assert.equal(body.children[0].text,'Actual processed trace');
  assert.deepEqual(calls[0],[row,channel,0,'load']);
  assert.equal(row.card.onclick,null);
  const open=meta.children.find(e=>e.cls==='batch-open');open.onclick({stopPropagation(){}});assert.deepEqual(calls[1],[row]);
});
test('batch overview mounts in the right Load Data pane, then returns to shared analysis area',()=>{
  const original={},overview={parentElement:original,prepend(...nodes){for(const v of nodes)v.parentElement=this}},holder={append(v){v.parentElement=this}},plotArea={after(v){v.parentElement=original}};
  const loadTools={hidden:true,append(...nodes){for(const v of nodes)v.parentElement=this}},toolbar={parentElement:overview},meter={parentElement:overview};
  const ctx=vm.createContext({stage:'load',batch:{active:null},$:id=>({batchOverview:overview,loadPreviews:holder,plotArea,loadBatchTools:loadTools,batchToolbar:toolbar,batchMeter:meter})[id]});
  vm.runInContext(part(batchSource,'function mountBatchOverview(','function updateBatchControls('),ctx);
  ctx.mountBatchOverview();assert.equal(overview.parentElement,holder);assert.equal(toolbar.parentElement,loadTools);assert.equal(meter.parentElement,loadTools);assert.equal(loadTools.hidden,false);
  ctx.batch.active={};ctx.mountBatchOverview();assert.equal(toolbar.parentElement,overview);assert.equal(loadTools.hidden,true);
  ctx.batch.active=null;ctx.mountBatchOverview();assert.equal(toolbar.parentElement,loadTools);
  ctx.stage='slice';ctx.mountBatchOverview();assert.equal(overview.parentElement,original);assert.equal(toolbar.parentElement,overview);assert.equal(meter.parentElement,overview);assert.equal(loadTools.hidden,true);
  assert.match(html,/id="importAdd" type="checkbox" role="switch"/);
});
test('batch detail loads the selected recording before switching to its requested stage',async()=>{
  const row={state:'done',data:{info:{}},options:{},record:{path:'selected.csv'}};
  const batch={active:null},calls=[],info={event_types:[]};
  const ctx=vm.createContext({stage:'load',busy:false,batch,window:{scrollY:25,scrollTo(){}},
    $:()=>element(),task:async f=>f(),batchRequest:r=>r,backgroundFit:null,
    FPVizBatch:{open:async r=>{calls.push(['open',r]);return {run:()=>info,results:{},errors:[],warnings:[]};}},
    batchCharts:{disconnect(){}},structuredClone,resetMovementInputs(){},resetSliceFields(){},setInitialTimes(){},
    syncProcessingSliders(){},refreshEventSummary(){},drawDerived(){},update(){},detailOptions:()=>({}),status(){},
    showStage:k=>{assert.equal(batch.active,row);calls.push(['stage',k]);ctx.stage=k;},
    render:async()=>calls.push(['render',ctx.stage])});
  vm.runInContext(part(batchSource,'async function inspectRecording(','$(\'batchBack\').onclick'),ctx);
  await ctx.inspectRecording(row,'tracking');
  assert.deepEqual(calls,[['open',row],['stage','tracking'],['render','tracking']]);
  assert.equal(batch.active,row);
  ctx.stage='load';batch.active=null;calls.length=0;
  await ctx.inspectRecording(row);
  assert.deepEqual(calls,[['open',row],['render','load']]);
});

test('focused timeline responds to arrow keys, stops at the boundaries and supports Shift',()=>{
  const slider={disabled:false,value:0,focus(opts){this.focused=opts.preventScroll;}};
  const review={offset:0},scheduled=[];
  const ctx=vm.createContext({$:()=>slider,trackingReview:review,
    trackingWindow:()=>({offset:review.offset,span:5,maxOffset:12,all:false}),
    scheduleTrackingWindow:()=>scheduled.push(review.offset)});
  vm.runInContext(part(html,"$('tr-time').oninput=","$('tr-span').onchange="),ctx);
  slider.onpointerdown();assert.equal(slider.focused,true);
  const arrow=(key,shiftKey=false,other={})=>{
    let prevented=false;slider.onkeydown({key,shiftKey,preventDefault(){prevented=true;},...other});return prevented;
  };
  assert.equal(arrow('ArrowRight'),true);assert.equal(review.offset,1);
  assert.equal(arrow('ArrowRight',true),true);assert.equal(review.offset,6);
  arrow('ArrowUp',true);arrow('ArrowRight',true);assert.equal(review.offset,12);
  arrow('ArrowLeft');assert.equal(review.offset,11);
  arrow('ArrowDown',true);arrow('ArrowLeft',true);arrow('ArrowLeft',true);assert.equal(review.offset,0);
  assert.equal(arrow('Tab'),false);assert.equal(arrow('ArrowRight',false,{ctrlKey:true}),false);
  slider.disabled=true;assert.equal(arrow('ArrowRight'),false);
  assert.deepEqual(scheduled,[1,6,11,12,11,6,1,0]);
});

test('clicking anywhere on either static speed panel seeks its time and pauses playback',()=>{
  const FPVizTrackingView=require('../tracking-view');
  const span={value:'10'},slider={disabled:false,focus(opts){this.focused=opts.preventScroll;}};
  // A CSS-scaled chart, to exercise pointer-to-plot coordinate conversion.
  const chart={isConnected:true,clientWidth:500,_fullLayout:{xaxis:{range:[100,200],_offset:50,_length:400}},
    getBoundingClientRect:()=>({left:20,width:250})};
  const review={ready:true,pending:false,drawing:null,speedChart:chart,clock:[100,200],offset:0};
  const scheduled=[],ctx=vm.createContext({stage:'tracking',busy:false,trackingReview:review,FPVizTrackingView,
    $:id=>id==='tr-span'?span:slider,trackingWindow:()=>FPVizTrackingView.timeWindow(review.clock,span.value,review.offset),
    scheduleTrackingWindow(){review.offset=FPVizTrackingView.timeWindow(review.clock,span.value,review.offset).offset;scheduled.push(review.offset);}});
  vm.runInContext(part(html,'function trackingSpeedSeekable()','async function renderTrackingSpeed('),ctx);
  ctx.seekTrackingSpeed({clientX:145,clientY:30},chart);assert.equal(review.offset,50);assert.equal(span.value,'10');assert.equal(slider.focused,true);
  ctx.seekTrackingSpeed({clientX:245,clientY:220},chart);assert.equal(review.offset,90);
  span.value='all';ctx.seekTrackingSpeed({clientX:145,clientY:220},chart);assert.equal(span.value,'5');assert.equal(review.offset,50);
  review.drawing='calibration';ctx.seekTrackingSpeed({clientX:45,clientY:30},chart);assert.equal(review.offset,50);
  review.drawing=null;ctx.busy=true;ctx.seekTrackingSpeed({clientX:45,clientY:30},chart);assert.equal(review.offset,50);
  ctx.busy=false;ctx.seekTrackingSpeed({clientX:45,clientY:30},{...chart});assert.equal(review.offset,50);
  assert.deepEqual(scheduled,[50,90,50]);
  assert.match(html,/chart.onclick=event=>seekTrackingSpeed\(event,chart\)/);
});
test('calibration temporarily shows all data and restores the previous window on cancel and add',async()=>{
  const span={value:'10'},review={ready:true,chart:{},offset:12,drawing:null,calibrationWindow:null};
  const compare={mode:'compare',choose(v){this.mode=v;}};
  const draws=[],scheduled=[],ctx=vm.createContext({busy:false,trackingReview:review,trackingCompare:compare,
    trackingPlayback:{stop(){}},$:id=>id==='tr-span'?span:{},clearTimeout(){},
    refreshTrackingWindow:async()=>draws.push([span.value,review.offset,review.drawing,compare.mode]),
    scheduleTrackingPreview(){ctx.restoreTrackingCalibrationWindow();scheduled.push([span.value,review.offset,compare.mode]);}});
  vm.runInContext(part(html,'function restoreTrackingCalibrationWindow()','function clearTrackingPreview()')+
    part(html,'async function startTrackingDrawing(mode)',"$('tr-exclude').onclick"),ctx);
  await ctx.startTrackingDrawing('calibration');assert.deepEqual(draws,[['all',0,'calibration','original']]);
  assert.equal(review.calibrationWindow.span,'10');assert.equal(review.calibrationWindow.offset,12);
  await ctx.startTrackingDrawing('calibration');assert.deepEqual(scheduled,[['10',12,'compare']]);assert.equal(review.calibrationWindow,null);
  await ctx.startTrackingDrawing('calibration');ctx.restoreTrackingCalibrationWindow();
  assert.equal(span.value,'10');assert.equal(review.offset,12);
  review.drawing=null;await ctx.startTrackingDrawing('area');assert.deepEqual(draws.at(-1),['10',12,'area','original']);
});

test('both Play and Pause transfer arrow-key focus to the timeline',()=>{
 const controls={'tr-time':{focus(){this.focused=(this.focused??0)+1;},onkeydown:()=>{}},'tr-play':{},'tr-span':{value:'all'},'tr-rate':{}};
 const playback={playing:false,start(){this.playing=true;},stop(){this.playing=false;},setRate(){}};
 const ctx=vm.createContext({$:k=>controls[k],trackingPlayback:playback,trackingReview:{offset:10},trackingWindow:()=>({all:controls['tr-span'].value==='all'}),updateTrackingTime(){},scheduleTrackingWindow(){},refreshTrackingWindow:async()=>{}});
 vm.runInContext(part(html,"$('tr-span').onchange=",'async function startTrackingDrawing('),ctx);
 controls['tr-play'].onclick();assert.equal(controls['tr-span'].value,'5');assert.equal(controls['tr-time'].focused,1);assert.equal(playback.playing,true);
 controls['tr-play'].onclick();assert.equal(controls['tr-time'].focused,2);assert.equal(playback.playing,false);
 assert.equal(controls['tr-play'].onkeydown,controls['tr-time'].onkeydown);
});

test('held arrows update immediately and coalesce repeated input into the latest requested frame',async()=>{
 const review={ready:true,chart:{},revision:1,offset:0,scrubbing:false,scrubAgain:false};
 const slider={disabled:false},draws=[],resolvers=[];
 const ctx=vm.createContext({stage:'tracking',busy:false,trackingReview:review,
  trackingPlayback:{stop(){}},trackingCompare:{detach(){}},trackingArgs:()=>({}),
  trackingWindow:()=>({start:review.offset,end:review.offset+10,offset:review.offset,span:10,maxOffset:100,all:false}),
  updateTrackingTime(){},updateTrackingControls(){},$:()=>slider,
  call:(op,args)=>args,drawTrackingTrajectory:r=>{draws.push(r.start);return new Promise(resolve=>resolvers.push(()=>resolve(true)));}});
 vm.runInContext(part(html,'async function refreshTrackingWindow()',"$('tr-span').onchange="),ctx);
 const arrow=()=>slider.onkeydown({key:'ArrowRight',repeat:true,preventDefault(){}});
 arrow();assert.deepEqual(draws,[1]);
 arrow();arrow();assert.equal(review.offset,3);assert.deepEqual(draws,[1]);
 resolvers.shift()();await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(draws,[1,3]);
 arrow();arrow();resolvers.shift()();await new Promise(resolve=>setImmediate(resolve));
 assert.deepEqual(draws,[1,3,5]);resolvers.shift()();await new Promise(resolve=>setImmediate(resolve));
 assert.equal(review.scrubbing,false);assert.equal(review.offset,5);
});
test('tracking preview and Apply use the same fixed cleanup arguments',()=>{
 const {trackingCleanupDefaults}=require('../engine.js');
 const ctx=vm.createContext({trackingCleanup:trackingCleanupDefaults,trackingFilter:{cutoff:1,order:2},trackingReview:{baseCalibration:{box:1,height:1},calibrationLines:[],regions:[]}});
 vm.runInContext(part(html,'function trackingArgs()','function trackingWindow()'),ctx);
 const args=ctx.trackingArgs();for(const [k,v] of Object.entries(trackingCleanupDefaults))assert.equal(args[k],v);
 assert.match(html,/preview_tracking_review',\{\.\.\.trackingArgs\(\)/);
 assert.match(html,/apply_tracking_review',trackingArgs\(\)/);
});
