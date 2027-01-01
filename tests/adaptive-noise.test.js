'use strict';
const test=require('node:test'), assert=require('node:assert/strict');
const {adaptiveNoise,createEngine}=require('../engine.js');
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
test('local noise remains diagnostic; retired adaptive calls do not filter or change QC',()=>{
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
 const original=call('spectral_data'), unfiltered=call('quality_data');
 assert.equal(unfiltered[0].metrics.adaptive_noise_index,before[0].metrics.adaptive_noise_index);
 for(const options of [{adaptive:true},{adaptive:true,adaptiveCutoff:true},{adaptiveCutoff:true}]){
   const result=call('set_bandpass_filter',options);
   assert.equal(result.enabled,false);assert.equal(result.retired,true);
   assert.equal(call('info').bandpass_filter,null);
   assert.deepEqual(call('quality_data'),unfiltered);
   assert.deepEqual(call('spectral_data'),original);
   assert.doesNotMatch(call('export').split('\n')[0],/Adaptive_Corrected/);
 }
 call('peaks',{prominence:2});assert.ok(call('info').peaks);
 call('set_bandpass_filter',{low:null,high:2});assert.equal(call('info').peaks,false);
 assert.equal(call('info').bandpass_filter.high,2);
 assert.notDeepEqual(call('quality_data')[0].score.factors,unfiltered[0].score.factors);
 call('set_bandpass_filter',{adaptive:true});
 assert.equal(call('info').bandpass_filter,null);
 assert.deepEqual(call('spectral_data'),original);
});
