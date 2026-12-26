'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {adaptiveNoise,adaptiveBandwidthSeries,createEngine}=require('../engine.js');
test('local index separates quiet and noisy periods, ignores short runs and does not cross gaps',()=>{
 const rate=15,n=rate*120,ids=new Uint32Array(n+30);ids.fill(1,n);
 let seed=7;const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32-.5);
 const y=Float64Array.from({length:n+30},(_,i)=>Math.sin(i/rate*2*Math.PI*.4)+(i>=n/2?8*rand():.01*rand()));
 const q=adaptiveNoise(y,ids,rate,true);
 assert.ok(q.index>0 && q.index<1);assert.ok(q.noisyFraction>.25 && q.noisyFraction<.75);
 assert.equal(q.coverage,n/(n+30));assert.equal(q.skipped,1);
 assert.ok(q.weights.slice(0,n/3).every(v=>v<.01));
 assert.ok(q.weights.slice(n*2/3,n).every(v=>v>.9));
 assert.ok(q.weights.slice(n).every(v=>v===0));
 const alone=adaptiveNoise(y.slice(0,n),ids.slice(0,n),rate,true);
 assert.deepEqual(q.weights.slice(0,n),alone.weights);
});
test('adaptive cleanup is optional, preserves original Z-score and QC, exports and switches modes',()=>{
 const call=createEngine(), rows=['TimeStamp,CH1-470,CH1-410'];
 let seed=3;
 for(let i=0;i<2400;i++){
   const t=i/10,ref=100+20*Math.exp(-t/25)+Math.cos(t*.4);
   const noise=(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32-.5;
   rows.push([100*i,200+2*ref+3*Math.sin(t*2)+(t>120?8*noise:.02*noise),ref].join(','));
 }
 call('load',{text:rows.join('\n'),unit:'ms'});
 const before=call('quality_data');assert.ok(before[0].metrics.adaptive_noise_index>0);
 call('fit');call('motion');call('norm');
 const original=call('spectral_data');
 const result=call('set_bandpass_filter',{adaptive:true});assert.equal(result.algorithm,'local-blend-v1');
 const after=call('spectral_data');assert.ok(after[0].preview_series||after[0].series);
 assert.equal(call('info').bandpass_filter.adaptive,true);
 assert.deepEqual(call('quality_data'),before);
 const adaptive=call('set_bandpass_filter',{adaptive:true,adaptiveCutoff:true});
 assert.equal(adaptive.algorithm,'local-bandwidth-v1');assert.equal(adaptive.adaptive_cutoff,true);
 assert.deepEqual(call('quality_data'),before);
 assert.equal(call('info').bandpass_filter.adaptive_cutoff,true);
 const csv=call('export');assert.match(csv.split('\n')[0],/Adaptive_Corrected_Fluorescence_Z_25/);
 const norm=call('plots',{stage:'norm'});assert.equal(norm[0].series.length,2);
 call('peaks',{prominence:2});assert.ok(call('info').peaks);
 call('set_bandpass_filter',{low:null,high:2});assert.equal(call('info').peaks,false);
 assert.doesNotMatch(call('export').split('\n')[0],/Adaptive_Corrected/);
 call('set_bandpass_filter',{enabled:false});assert.deepEqual(call('spectral_data'),original);
});

test('bandwidth estimates increase for faster signals without changing activation or crossing gaps',()=>{
 const rate=40,n=rate*60,ids=new Uint32Array(n*2+30);ids.fill(1,n,2*n);ids.fill(2,2*n);
 let seed=13;const noise=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32-.5);
 const y=Float64Array.from({length:ids.length},(_,i)=>Math.sin(2*Math.PI*(i<n?.4:5)*i/rate)+.5*noise());
 const q=adaptiveNoise(y,ids,rate,true,true),base=adaptiveNoise(y,ids,rate,true);
 assert.deepEqual(q.weights,base.weights);
 assert.ok(q.cutoffs.slice(0,n).every(v=>v>=2&&v<=12));
 assert.ok(q.cutoffs.slice(n,2*n).reduce((a,b)=>a+b,0)/n>5);
 const alone=adaptiveNoise(y.slice(n,2*n),ids.slice(n,2*n),rate,true,true);
 assert.deepEqual(q.cutoffs.slice(n,2*n),alone.cutoffs);
 const out=adaptiveBandwidthSeries(y,ids,rate,q.cutoffs);
 const outAlone=adaptiveBandwidthSeries(y.slice(n,2*n),ids.slice(n,2*n),rate,alone.cutoffs);
 assert.deepEqual(out.values.slice(n,2*n),outAlone.values);
 assert.ok(q.weights.slice(2*n).every(v=>v===0));
 assert.ok(out.values.every(Number.isFinite));
});
