'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
const part=(start,end)=>html.slice(html.indexOf(start),html.indexOf(end,html.indexOf(start)));
test('QC follows Load, contains artifact selection and precedes Tracking',()=>{
 const tabs=JSON.parse(html.match(/const tabs=(\[[^;]+\]);/)[1].replaceAll("'",'"'));
 assert.deepEqual(tabs.slice(0,3).map(x=>x[0]),['load','quality','tracking']);
 assert.doesNotMatch(html,/<section[^>]+id="slice"/);
 const quality=part('<section class="section" id="quality">','<section class="section" id="events">');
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
test('moving from QC to Tracking applies only the explicit draft before changing stage',async()=>{
 const draft=[{mode:'exclude',start:3,end:5}],calls=[];
 const ctx=vm.createContext({stage:'quality',busy:false,sliceRanges:draft,hasSliceDraft:()=>true,qualityDraftChange:()=>({count:1}),
 task:async(fn)=>fn(),applySlice:async(...args)=>calls.push(args),showStage:()=>assert.fail('Must apply draft first')});
 vm.runInContext(part('async function go(k)','async function openTrackingPreview()'),ctx);
 await ctx.go('tracking');assert.equal(calls.length,1);assert.equal(calls[0][0],draft);assert.equal(calls[0][2],'tracking');
});
