'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
const part=(a,b)=>html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
const plain=x=>JSON.parse(JSON.stringify(x));
function context(extra={}){
  const c=vm.createContext({structuredClone, ...extra});
  vm.runInContext(part('function canonicalProcessing(','function adjustProcessing(')+part('function validateProcessingChoice(','$(\'processingDialogForm\').onsubmit')+part('function applyProcessingSettings(','function qualityFactorLabel('),c);
  return c;
}
test('portable recipe round trips custom, default and disabled filters without private or file-specific fields',()=>{
  const c=context();
  for(const filter of [null,{mode:'default'},{low:null,high:1.5},{low:.05,high:2},{low:.1,high:null}]){
    const options={...c.defaultProcessingOptions(),motionMethod:'lowess',percentile:35,filter,startStep:2,endStep:12,ranges:[{start:0,end:10}],name:'subject.csv'};
    const json=c.serializeProcessingSettings(options);
    assert.deepEqual(plain(c.parseProcessingSettings(json)),{fitMethod:'fast',motionMethod:'lowess',percentile:35,filter});
    assert.doesNotMatch(json,/startStep|endStep|ranges|subject\.csv/);
  }
});
test('malformed, incompatible, and scientifically invalid recipe files are rejected before changes',()=>{
  const c=context(),v=JSON.parse(c.serializeProcessingSettings(c.defaultProcessingOptions()));
  for(const value of ['{broken','null','{}',JSON.stringify({...v,version:2})])
    assert.throws(()=>c.parseProcessingSettings(value),/JSON|compatible/);
  for(const change of [{fitMethod:'legacy'},{motionMethod:'bad'},{percentile:37},{percentile:105},{percentile:'25'},{filter:{}},{filter:{low:0,high:1}},{filter:{low:4,high:2}},{filter:{low:null,high:null}},{filter:{low:'1',high:2}}])
    assert.throws(()=>c.parseProcessingSettings(JSON.stringify({...v,processing:{...v.processing,...change}})),/fit|method|percentile|filter|cutoff|Cutoff/);
});
test('loading a recipe before data updates the real import defaults, and saving uses the visible recipe',async()=>{
  const nodes={loadProcessingWorkflow:{dataset:{},replaceChildren(v){this.flow=v}},saveProcessingSettings:{},loadProcessingSettings:{},restoreProcessingDefaults:{},loadWorkflowPanel:{},loadWorkflowPreview:{}};
  const messages=[],downloads=[],c=context({stage:'load',info:null,busy:false,batch:null,loadProcessingOptions:{fitMethod:'fast',motionMethod:'ols',percentile:25,filter:{mode:'default'}},
    processingDialog:{open:false},openQualityHelp:null,$:id=>nodes[id],
    processingSchematic:(s,options)=>options,status:(...args)=>messages.push(args),download:(...args)=>downloads.push(args)});
  c.updateLoadWorkflow();
  assert.equal(nodes.saveProcessingSettings.disabled,true);assert.equal(nodes.loadProcessingSettings.disabled,false);
  c.saveProcessingPreset();assert.equal(downloads.length,0);
  const json=c.serializeProcessingSettings({fitMethod:'fast',motionMethod:'lowess',percentile:40,filter:null});
  await c.loadProcessingPreset({size:json.length,text:async()=>json});
  assert.equal(c.loadProcessingOptions.motionMethod,'lowess');assert.equal(c.loadProcessingOptions.percentile,40);assert.equal(c.loadProcessingOptions.filter,null);
  assert.equal(nodes.loadProcessingWorkflow.flow.percentile,40);assert.equal(nodes.saveProcessingSettings.disabled,false);
  c.saveProcessingPreset();assert.equal(downloads[0][0],'FPViz-processing-settings.json');
  assert.equal(c.parseProcessingSettings(downloads[0][1]).percentile,40);
  await c.loadProcessingPreset({size:7,text:async()=>'{oops'});
  assert.equal(messages.at(-1)[1],'error');assert.equal(c.loadProcessingOptions.percentile,40);
  c.applyProcessingSettings(c.processingContext(),c.defaultProcessingOptions());
  assert.equal(nodes.saveProcessingSettings.disabled,true);
  c.saveProcessingPreset();assert.equal(downloads.length,1);
});
test('loading a recipe into a batch validates all included recordings first and preserves fit bounds, manual slices, and excluded rows',()=>{
  const rows=[0,1,2].map(i=>({state:'done',record:{path:i+'.csv'},data:{info:{first:0,last:3600,rate:i===1?4:10,duration:3600},spectra:[{jitter:.001}]},options:{startStep:i,endStep:8,fitMethod:'fast',motionMethod:'ols',percentile:25,filter:{mode:'default'},ranges:[{start:60,end:120}]},sliceIncluded:i!==2}));
  const changed=[],c=context({batch:{rows,active:null},info:null,loadProcessingOptions:{},processingDialog:{open:false},
    batchIncludedRows:()=>rows.filter(r=>r.sliceIncluded),FPVizBatch:require('../batch.js'),recordingName:r=>r.path,
    enqueueRecord:(row,opt)=>{changed.push(row);row.options=opt;},updateBatchControls(){},renderBatch(){},pumpBatch(){}});
  const edit={state:rows[0].data.info,row:rows[0],original:c.canonicalProcessing(rows[0].options)};
  const opt={...edit.original,percentile:35,filter:{low:null,high:3}};
  assert.throws(()=>c.applyProcessingSettings(edit,opt,{preserveFitWindow:true}),/1\.csv.*No settings changed/);
  assert.equal(changed.length,0);assert.equal(rows[0].options.percentile,25);
  c.applyProcessingSettings(edit,{...opt,filter:{low:null,high:1.5}},{preserveFitWindow:true});
  assert.deepEqual(changed,rows.slice(0,2));
  assert.deepEqual(rows.map(r=>r.options.startStep),[0,1,2]);assert.deepEqual(rows.map(r=>r.options.percentile),[35,35,25]);
  assert.deepEqual(plain(rows[1].options.ranges),[{start:60,end:120}]);
  assert.equal(c.loadProcessingOptions.startStep,0);assert.equal(c.loadProcessingOptions.endStep,null);
});
test('bleaching explanation is a fixed hover-only illustration rather than an editable solver selector; FPX is a separate tab',()=>{
  assert.match(html,/<div id="processingIllustrations" hidden>[\s\S]*?<svg role="img"[\s\S]*?Raw fluorescence[\s\S]*?After subtraction/);
  assert.doesNotMatch(html,/value="legacy"|fpviz-fit-method|adjustFitMethod/);
  assert.match(html,/const fixed=illustrated&&key==='fit'/);
  assert.doesNotMatch(html,/bleachingHelp/);
  assert.match(html,/href="https:\/\/kravitzlab\.github\.io\/FPX\/" target="_blank" rel="noopener noreferrer"/);
});
test('single load preview requests filtered data and the actual QC report, never the raw or tracking preview',()=>{
  const source=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8'),calls=[],children=[];
  const info={name:'test.csv',duration:900,rate:10,norm:true,event_file:'Events.csv',channels:[{id:'CH1'}]};
  const el=(tag,cls,text)=>({tag,cls,text,children:[],append(...nodes){this.children.push(...nodes)}});
  const holder=el('div'),plots=[{series:[{y:[1,2]}]}],reports=[{id:'CH1',score:{value:90},plots:{},suggestions:[],windows:[]}];
  const ctx=vm.createContext({info,stage:'load',el,$:()=>holder,formatPeakTime:()=>'',processingOptions:()=>({}),fitWindow:()=>({}),
    channelOverview:(row,channel,index,stage)=>{children.push({row,channel,index,stage});return el('div')},
    FPVizEngine:{artifactReviewRange:x=>x},call:(op,args)=>{calls.push([op,args]);return op==='plots'?plots:op==='quality_data'?reports:[];}});
  vm.runInContext(source.slice(source.indexOf('function renderSingleLoadPreview('),source.indexOf('function renderBatch()')),ctx);
  ctx.renderSingleLoadPreview();
  assert.equal(holder.hidden,false);assert.equal(calls[0][0],'plots');assert.equal(calls[0][1].stage,'norm');assert.equal(calls[0][1].processed,true);
  assert.equal(children[0].row.data.norm,plots);assert.equal(children[0].row.data.quality[0].score.value,90);assert.equal(children[0].stage,'load');
});

test('only portable changes activate Save settings; explicit custom 2 Hz still differs from the adaptive-safe default',()=>{
  const c=context(),d=c.defaultProcessingOptions();
  assert.equal(c.hasCustomProcessingSettings(d),false);
  assert.equal(c.hasCustomProcessingSettings({...d,startStep:1,endStep:5}),false);
  for(const change of [{motionMethod:'lowess'},{percentile:35},{filter:null},{filter:{low:null,high:2}}])assert.equal(c.hasCustomProcessingSettings({...d,...change}),true);
});
test('illustrations live outside settings-only dialogs and all configurable controls remain available',()=>{
  const dialog=part('<dialog id="processingDialog"','<section class="section" id="processing">');
  const illustrations=part('<div id="processingIllustrations" hidden>','<dialog id="removeLoadedDialog"');
  assert.doesNotMatch(dialog,/<figure|<svg|processing-illustration/);
  assert.match(dialog,/<option value="off">Off<\/option>/);
  for(const step of ['motion','norm','filter']){
    const pattern=new RegExp('<figure class="bleaching-figure processing-illustration" data-processing-step="'+step+'" hidden>[\\s\\S]*?<svg role="img"[\\s\\S]*?<figcaption[\\s\\S]*?</figure>');
    assert.match(illustrations,pattern);
    assert.match(dialog,new RegExp('<label data-processing-step="'+step+'"'));
  }
  assert.doesNotMatch(part('function processingSchematic(','let processingEdit='),/qualityTooltip|qc-help|How FPViz processes the recording/);
  assert.match(part('<section id="loadWorkflowPanel" class="card load-processing"','<div id="loadPreviews">'),/class="fpx-link"[^>]*>Curious how these steps impact your data\?\s+<span>Check out the Fiber Photometry eXplorer!/);
  assert.doesNotMatch(part('<section id="loadWorkflowPanel" class="card load-processing"','<div id="loadPreviews">'),/fpx-intro/);
});

test('workflow is shown before import and hidden for loaded single and batch recordings',()=>{
  const nodes={loadProcessingWorkflow:{dataset:{},replaceChildren(v){this.flow=v}},loadWorkflowPanel:{},loadWorkflowPreview:{},saveProcessingSettings:{},loadProcessingSettings:{},restoreProcessingDefaults:{}};
  const c=context({stage:'load',info:null,busy:false,batch:null,loadProcessingOptions:{fitMethod:'fast',motionMethod:'ols',percentile:25,filter:{mode:'default'}},
    openQualityHelp:null,$:id=>nodes[id],processingOptions:()=>c.loadProcessingOptions,batchIncludedRows:()=>c.batch.rows,
    processingSchematic:(s,options)=>options});
  c.updateLoadWorkflow();
  assert.equal(nodes.loadWorkflowPanel.hidden,false);
  c.info={duration:600};c.updateLoadWorkflow();
  assert.equal(nodes.loadWorkflowPanel.hidden,true);
  c.info=null;c.batch={rows:[{state:'done',data:{info:{duration:600}},record:{id:'a'},options:c.loadProcessingOptions}]};c.updateLoadWorkflow();
  assert.equal(nodes.loadWorkflowPanel.hidden,true);
  c.batch=null;c.updateLoadWorkflow();
  assert.equal(nodes.loadWorkflowPanel.hidden,false);
  assert.doesNotMatch(html,/loadSettingsToggle/);
});

test('load workflow puts all three preset actions in the header, removes the redundant note, and retains only four step buttons',()=>{
  const load=part('<section id="loadWorkflowPanel"','<div id="loadPreviews">');
  assert.match(load,/<div class="processing-preset-actions"[\s\S]*id="loadProcessingSettings"[\s\S]*id="saveProcessingSettings"[\s\S]*id="restoreProcessingDefaults"[\s\S]*?<\/div>/);
  assert.doesNotMatch(load,/loadProcessingNote|These settings will be applied automatically/);
  assert.match(part('function updateLoadWorkflow()','const processingPresetFormat'),/processingSchematic\(null,options,.*true,\{showReset:false,illustrated:true\}\)/);
  const nodes={restoreProcessingDefaults:{}},row={record:{id:'test'}},calls=[];
  const ctx=vm.createContext({$:id=>nodes[id],loadWorkflowContext:()=>({source:row,editable:true}),adjustProcessing:(...args)=>calls.push(args)});
  vm.runInContext(part("$('restoreProcessingDefaults').onclick=","$('processingSettingsFile').onchange="),ctx);
  nodes.restoreProcessingDefaults.onclick();
  assert.deepEqual(calls,[[row,'defaults']]);
  ctx.loadWorkflowContext=()=>({source:row,editable:false});nodes.restoreProcessingDefaults.onclick();
  assert.equal(calls.length,1);
});

test('each load tile reuses its hover illustration without exposing duplicated labels or IDs',()=>{
  const sources=[],clones=[];
  const ctx=vm.createContext({document:{querySelector(selector){
    sources.push(selector);
    return {cloneNode(deep){
      assert.equal(deep,true);
      const attributes={role:'img','aria-labelledby':'originalTitle originalDesc'};
      const clone={attributes,removed:0,querySelectorAll(selector){
        assert.equal(selector,'title,desc,text,[data-illustration-legend]');
        return Array.from({length:4},()=>({remove(){clone.removed++}}));
      },removeAttribute(k){delete attributes[k]},setAttribute(k,v){attributes[k]=v}};
      clones.push(clone);return clone;
    }};
  }}});
  vm.runInContext(part('function processingTileIllustration(','function processingSchematic('),ctx);
  for(const key of ['fit','motion','norm','filter']){
    const illustration=ctx.processingTileIllustration(key);
    assert.equal(illustration.removed,4);
    assert.equal(illustration.attributes.role,undefined);
    assert.equal(illustration.attributes['aria-labelledby'],undefined);
    assert.equal(illustration.attributes['aria-hidden'],'true');
    assert.equal(illustration.attributes.focusable,'false');
    assert.equal(illustration.attributes.class,'processing-tile-illustration');
  }
  assert.equal(sources[0],'#processingIllustrations .processing-illustration[data-processing-step="fit"] svg');
  for(const [i,key] of ['motion','norm','filter'].entries())assert.ok(sources[i+1].includes('data-processing-step="'+key+'"'));
  assert.equal(clones.length,4);
  assert.match(part('function processingSchematic(','let processingEdit='),/button\.replaceChildren\(illustration,el\('span','processing-tile-label',label\)\)/);
});

test('inline workflow explanations fit the available viewport, hide on exit, and retain click settings',()=>{
  const classes=new Set(),attrs={},style={},nodes={};
  const panel=nodes.loadWorkflowPreview={hidden:true,dataset:{},classList:{
    toggle(k,on){if(on)classes.add(k);else classes.delete(k)},add(k){classes.add(k)}},
    style:{setProperty(k,v){style[k]=v}},replaceChildren(...children){this.children=children},
    getBoundingClientRect(){return {height:classes.has('text-only')?80:250}}};
  nodes.loadWorkflowPanel={hidden:false,parentElement:{getBoundingClientRect:()=>({bottom:360})}};
  const opened=[],makeNode=(tag,cls,label)=>({tag,cls,label,children:[],dataset:{},append(...a){this.children.push(...a)},replaceChildren(...a){this.children=a},setAttribute(k,v){this[k]=v},matches(){return true}});
  const ctx=vm.createContext({$:id=>nodes[id],window:{innerHeight:680,addEventListener(){}},el:makeNode,document:{querySelector(){return {cloneNode(){return {querySelectorAll:()=>[],removeAttribute(k){delete attrs[k]},setAttribute(k,v){attrs[k]=v}}}}}}});
  vm.runInContext(part('function processingTileIllustration(','// A settings-only modal'),ctx);
  const flow=ctx.processingSchematic(null,{percentile:25,filter:{mode:'default'}},step=>opened.push(step),true,{showReset:false,illustrated:true});
  const buttons=flow.children[0].children.map(item=>item.children[0]);
  for(const [i,key] of ['fit','motion','norm','filter'].entries()){
    const button=buttons[i];
    assert.equal(button.title,undefined);
    assert.ok(button['aria-description'].length>0);
    button.onpointerenter({pointerType:'mouse'});
    assert.equal(panel.hidden,false);
    assert.equal(panel.dataset.step,key);
    assert.equal(panel.children.length,2);
    button.onpointerleave();
    assert.equal(panel.hidden,true);
    assert.equal(panel.children.length,0);
    button.onfocus();
    assert.equal(panel.hidden,false);
    if(key==='fit'){
      assert.equal(button.tag,'div');
      assert.equal(button.onclick,undefined);
      assert.equal(button.tabIndex,0);
      button.onblur();
    }else{
      assert.equal(button.tag,'button');
      button.onclick();
    }
    assert.equal(panel.hidden,true);
  }
  assert.deepEqual(opened,['motion','norm','filter']);
  ctx.window.innerHeight=500;
  buttons[0].onpointerenter({pointerType:'mouse'});
  assert.equal(panel.hidden,false);
  assert.ok(classes.has('text-only'));
  ctx.window.innerHeight=405;
  buttons[0].onpointerenter({pointerType:'mouse'});
  assert.equal(panel.hidden,true);
  ctx.window.innerHeight=680;
  buttons[0].onpointerenter({pointerType:'touch'});
  assert.equal(panel.hidden,true);
  assert.match(ctx.processingPreviewCopy('norm',{percentile:35}),/lowest 35%.*25% as an example/);
  assert.match(ctx.processingPreviewCopy('filter',{band:null}),/Filtering is off/);
  assert.match(ctx.processingPreviewCopy('motion',{method:'LOWESS'}),/LOWESS fits a flexible curve/);
});

test('Remove loaded files clears either session type and restores the initial workflow without changing the recipe',async()=>{
  assert.match(html,/<button id="removeLoadedFiles"[^>]*hidden>Remove loaded files<\/button>/);
  assert.match(html,/<dialog id="removeLoadedDialog"[^>]*>[\s\S]*?original files and processing settings will not be changed/);
  const calls=[],nodes=Object.fromEntries(['csvFiles','csvFolder','importAdd','loadStatus','batchSort','removeLoadedFiles','removeLoadedDialog','confirmRemoveLoaded','demoBtn','importMode','singleLoadCount','guideOpen'].map(id=>[id,{value:'old',checked:true,dataset:{},showModal(){calls.push('confirm')},close(){calls.push('close')}}]));
  const recipe={motionMethod:'lowess',percentile:35,filter:null};
  const ctx=vm.createContext({
    $:id=>nodes[id],csvInput:nodes.csvFiles,uploadZone:{classList:{toggle(){}}},
    stage:'load',busy:false,info:{name:'one.csv'},batch:null,call:'old engine',
    loadProcessingOptions:recipe,pendingImports:[{}],channelPromptPending:true,singlePendingFilter:null,
    singleScales:new Map([[1,2]]),sliceSnapshots:new Map([[1,2]]),sliceSnapshotContext:'old',
    sliceRanges:[1],slicePlans:[1],sliceAutoRanges:[1],sliceEventReports:[1],sliceRuleError:'old',
    sliceWorkflow:{artifacts:[1]},appliedSliceWorkflow:{artifacts:[1]},singleSliceUndo:[1],singleSliceRedo:[1],
    sliceViewRange:[0,1],sliceWindowSpan:30,sliceWindowStart:1,sliceChartRequest:3,
    hasLoadedData:()=>!!(ctx.info||ctx.batch?.rows.length),task:fn=>fn(),
    closeBatch(){calls.push('closeBatch');ctx.batch=ctx.info=null},
    newEngine(){return 'fresh engine'},emptySliceWorkflow:()=>({artifacts:[]}),resetSliceClock(){calls.push('resetClock')},
    hideImportProgress(){calls.push('hideProgress')},resetMovementInputs(){calls.push('resetMovement')},
    showStage(stage){ctx.stage=stage;ctx.updateUploadControls()},render(){calls.push('render')},
    window:{scrollTo(){calls.push('scroll')}}
  });
  vm.runInContext(part('function updateWelcomeState(','function initializeRecording()'),ctx);
  for(const mode of ['single','batch']){
    ctx.info=mode==='single'?{name:'one.csv'}:null;
    ctx.batch=mode==='batch'?{rows:[{},{}]}:null;
    ctx.updateUploadControls();
    assert.equal(nodes.removeLoadedFiles.hidden,false);
    ctx.busy=true;ctx.updateUploadControls();assert.equal(nodes.removeLoadedFiles.disabled,true);
    nodes.removeLoadedFiles.onclick();assert.notEqual(calls.at(-1),'confirm');
    ctx.busy=false;ctx.updateUploadControls();nodes.removeLoadedFiles.onclick();
    assert.equal(calls.at(-1),'confirm');assert.ok(ctx.hasLoadedData());
    await ctx.removeLoadedFiles();
    assert.equal(ctx.hasLoadedData(),false);
    assert.equal(ctx.call,'fresh engine');assert.equal(ctx.stage,'load');
    assert.equal(nodes.removeLoadedFiles.hidden,true);assert.equal(nodes.importAdd.checked,false);
    assert.equal(nodes.guideOpen.textContent,'New to FPViz? Click here');
    assert.equal(ctx.singleScales.size,0);assert.equal(ctx.sliceSnapshots.size,0);
    assert.deepEqual(plain(ctx.loadProcessingOptions),recipe);
    assert.deepEqual(plain(ctx.singleSliceUndo),[]);
  }
});

test('workflow schematics omit decorative plot axes while retaining signals and baseline guides',()=>{
  const illustrations=part('<div id="processingIllustrations" hidden>','<dialog id="removeLoadedDialog"');
  assert.doesNotMatch(illustrations,/class="bleach-axis"/);
  assert.equal((illustrations.match(/<svg role="img"/g)||[]).length,4);
  assert.match(illustrations,/class="bleach-signal"/);
  assert.match(illustrations,/class="bleach-zero"/);
  assert.match(illustrations,/class="processing-baseline-band"/);
});
