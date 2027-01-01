'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
const part=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));
test('Slice Data follows Load, contains artifact selection and precedes Pre-Processing',()=>{
 const tabs=JSON.parse(html.match(/const tabs=(\[[^;]+\]);/)[1].replaceAll("'",'"'));
 assert.deepEqual(tabs.slice(0,3).map(x=>x[0]),['load','slice','quality']);
 assert.match(html,/<section[^>]+id="slice"/);
 const quality=part('<section class="section" id="slice">','<section class="section" id="events">');
 for(const id of ['slicePlot','sliceRanges','applySlice','resetSlice','qualityPanels','qcNextTracking'])assert.ok(quality.includes('id="'+id+'"'));
});
test('suggestions are unchecked by default and share the editable selection across channels',()=>{
 const manual={mode:'exclude',start:1,end:2};
 const range={start:5,end:6},channels=[{id:'green'},{id:'red'}];let changes=0;
 const ctx=vm.createContext({sliceRanges:[manual],busy:false,el:()=>({append(){}}),$:()=>({disabled:false}),drawSliceRanges(){changes++;},redrawSliceSelections(){}});
 vm.runInContext(part('function qualityExclusions(','function qualityArtifactReview('),ctx);
 const review=ctx.qualityExclusions(channels);
 assert.equal(review.selected(range,channels[0]),false);
 review.check([range],channels[0],true);review.check([range],channels[1],true);
 assert.equal(ctx.sliceRanges.length,3);assert.equal(review.selected(range,channels[1]),true);
 review.check([range],channels[0],false);
 assert.equal(ctx.sliceRanges.length,2);assert.equal(ctx.sliceRanges[0],manual);
 assert.equal(review.selected(range,channels[0]),false);assert.equal(review.selected(range,channels[1]),true);
 assert.equal(changes,3);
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
 vm.runInContext(part('async function applySlice(','$(\'sliceInclude\').onchange'),ctx);
 await ctx.applySlice([{mode:'exclude',start:1,end:2}]);
 assert.deepEqual(calls,['preview_slice','set_slice','reprocess']);
 ctx.call=()=>({samples:2});await assert.rejects(ctx.applySlice([]),/at least six/);
});
test('all artifact actions live in the single QC toolbar and share one preview',()=>{
 const toolbar=part('<div class="qc-toolbar"','<div class="qc-subline"');
 for(const id of ['qcBulkActions','applySlice','resetSlice','qcNextTracking','qcViewActions','addSliceRange'])assert.ok(toolbar.includes('id="'+id+'"'));
 assert.doesNotMatch(html,/qcApplySuggestions/);
 assert.match(html,/const artifact=reviewCount\?qualityArtifactReview\(channels,qualityExclusions\(channels\)\)/);
});

test('one shared artifact list selects every channel in one redraw and previews the selected channel',async()=>{
 const manual={mode:'exclude',start:1,end:2},channels=[{id:'A',label:'A',suggestions:[{start:5,end:6,reference:true}]},{id:'B',label:'B',suggestions:[{start:9,end:10,corrected:true}]}];
 const el=(tag,cls,text)=>({tag,cls,text,children:[],isConnected:true,append(...children){this.children.push(...children);},setAttribute(k,v){this[k]=v;}});
 const bulk=el('span');const previews=[],sync=[];let changes=0;
 const ctx=vm.createContext({sliceRanges:[manual],busy:false,el,$:()=>bulk,qualitySuggestionControls:sync,window:{Plotly:{}},previewDraws:new WeakMap(),formatPeakTime:String,sliceTime:String,signalLabel:()=>'',referenceLabel:()=>'Ref',
 drawSliceRanges(){changes++;sync.forEach(fn=>fn());},redrawSliceSelections(){},drawArtifactPreview:async(chart,range,index)=>previews.push(index)});
 vm.runInContext(part('function qualityExclusions(','// All channel views'),ctx);
 const shared=ctx.qualityArtifactReview(channels,ctx.qualityExclusions(channels));
 const [list]=shared.review.children[0].children;
 const all=bulk.children[0].children[0];assert.equal(all.checked,false);
 await shared.draw();assert.deepEqual(previews,[0]);
 all.checked=true;all.onchange();assert.equal(changes,1);assert.equal(ctx.sliceRanges.length,3);
 const [box,button]=list.children[1].children;
 await button.onclick();assert.deepEqual(previews,[0,1]);
 box.checked=false;box.onchange();assert.equal(ctx.sliceRanges.length,2);assert.equal(all.indeterminate,true);
 all.checked=false;all.onchange();assert.equal(ctx.sliceRanges.length,1);assert.equal(ctx.sliceRanges[0],manual);
});
