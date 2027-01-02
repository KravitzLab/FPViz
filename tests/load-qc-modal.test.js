'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8'),batchJS=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
const part=(s,a,b)=>s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)));
test('analysis tabs are disabled before a valid recording import and programmatic navigation is guarded',async()=>{
 const calls=[],ctx=vm.createContext({busy:false,hasLoadedData:()=>false,batch:null,info:null,showStage:key=>calls.push(key),render:async()=>{}});
 vm.runInContext(part(html,'async function go(k)','function showStage(k)'),ctx);
 await ctx.go('slice');await ctx.go('tracking');assert.deepEqual(calls,[]);
 await ctx.go('load');assert.deepEqual(calls,['load']);
 ctx.hasLoadedData=()=>true;await ctx.go('quality');assert.deepEqual(calls,['load','slice']);
 assert.match(html,/button.disabled=busy\|\|\(bar===tabBar&&button.dataset.tab!=='load'&&!hasLoadedData\(\)\)/);
});
test('pre-load workflow is validated without a recording and applied as the batch default',()=>{
 const nodes={loadProcessingWorkflow:{dataset:{},replaceChildren(v){this.flow=v}},loadProcessingNote:{},saveProcessingSettings:{},loadProcessingSettings:{},loadWorkflowPanel:{},loadSettingsToggle:{expanded:false,setAttribute(k,v){this.expanded=v},getAttribute(){return this.expanded}}};
 const ctx=vm.createContext({stage:'load',busy:false,batch:null,info:null,processingDialog:{open:false},openQualityHelp:null,
  loadProcessingOptions:{startStep:0,endStep:null,fitMethod:'fast',motionMethod:'ols',percentile:25,filter:{mode:'default'}},
  $:id=>nodes[id],structuredClone,updateLoadWorkflow(){},processingOptions:()=>assert.fail('No recording'),FPVizBatch:{bounds(){assert.fail('No recording')}},
  processingSchematic:(state,options,action)=>({options,action}),number:()=>2});
 vm.runInContext(part(html,'function canonicalProcessing(','function adjustProcessing(')+part(html,'function validateProcessingChoice(','$(\'processingDialogForm\').onsubmit')+part(html,'function applyProcessingSettings(','function qualityFactorLabel(')+part(batchJS,'function batchDefaultOptions(','function makeBatchRow('),ctx);
 ctx.updateLoadWorkflow();
 assert.equal(nodes.loadProcessingWorkflow.flow.options.percentile,25);assert.equal(typeof nodes.loadProcessingWorkflow.flow.action,'function');
 const edit=ctx.processingContext();assert.equal(edit.preset,true);
 const opt={...edit.original,motionMethod:'lowess',percentile:35,filter:null};
 ctx.applyProcessingSettings(edit,opt);
 assert.equal(ctx.batchDefaultOptions().motionMethod,'lowess');assert.equal(ctx.batchDefaultOptions().percentile,35);assert.equal(ctx.batchDefaultOptions().filter,null);
 assert.throws(()=>ctx.validateProcessingChoice(null,{filter:{low:-1,high:2}}),/positive/);
 ctx.validateProcessingChoice(null,{filter:{low:null,high:2}});
});
test('slice report uses the committed slice; Full uses its cached details or an isolated whole-file request',async()=>{
 const full={reports:[{id:'CH1',score:{value:93}}],key:JSON.stringify({fitMethod:'fast',method:'lowess',percentile:35,filter:null})};
 const current={info:{slice:{},channels:[]},fullQuality:full,quality:[{id:'CH1',score:{value:72}}]};
 const whole={info:{slice:null},quality:[{id:'CH1',score:{value:93}}],norm:[]};
 const row={data:current,record:{path:'a.csv'},options:{ranges:[{start:30,end:60}],motionMethod:'ols',percentile:25,prominence:3}};
 const displays=[],requests=[],ctx=vm.createContext({recordingName:r=>r.path,beginSliceQC:(name,label)=>label,displaySliceQC:(...v)=>displays.push(v),
  canonicalProcessing:o=>o,batchLane:()=>({run:async req=>{requests.push(req);return whole},close(){}})});
 vm.runInContext(part(batchJS,'function qcScoresMatch(','let sliceQCRequest=')+part(batchJS,'async function openBatchSliceQC(','function recordingName('),ctx);
 await ctx.openBatchSliceQC(row,'Slice');assert.equal(displays[0][1],current);assert.equal(requests.length,0);
 await ctx.openBatchSliceQC(row,'Full');assert.equal(displays[1][1],whole);assert.equal(requests.length,1);
 assert.equal(requests[0].options.ranges.length,0);assert.equal(requests[0].options.motionMethod,'lowess');assert.equal(requests[0].options.percentile,35);assert.equal(requests[0].options.filter,null);
 assert.equal(row.data,current);assert.equal(row.options.ranges.length,1);
 await ctx.openBatchSliceQC(row,'Full');assert.equal(requests.length,1);assert.equal(displays[2][1].quality[0].score.value,93);
 assert.equal(ctx.qcScoresMatch(full.reports,current.quality),false);
});
