'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
require('../engine.js');
const N = require('../numerics.js');
const batch = require('../batch.js');

function fixture(id=1,n=12000,rate=15) {
  const rows=['Time,Fluorescence,Isosbestic'];
  for(let i=0;i<n;i++){
    const t=i/rate,phase=t%4.31;
    rows.push([t,800+80*Math.exp(-t/200)+16*(1-Math.exp(-phase/.08))*Math.exp(-phase/.6)+Math.sin(t*7),1000+60*Math.exp(-t/200)+Math.sin(t)].join(','));
  }
  const csv=rows.join('\n');
  return {id, photo:{name:'synthetic.csv',type:'processed-photometry',file:{text:async()=>csv}},warnings:[]};
}
const fit=(t,y,max,signal,key)=>key.includes('UV')?[1000,0,60,200,1]:[800,0,80,200,1];
const options={percentile:25,prominence:2};
const withoutCache=({cache,...result})=>result;

test('QC cache is reused only for matching acquisition, cuts, fit and coefficients',async()=>{
  const record=fixture();
  const initial=await batch.process({record,options},null,fit);
  assert.deepEqual(initial.errors,[]);
  assert.ok(initial.cache.quality.length);
  // Re-run with a different baseline, filter and peak threshold. A cache hit
  // must bypass quality_data, with no changes to the new corrected traces.
  const updated={...options,percentile:50,prominence:3,filter:{enabled:true,low:.1,high:4}};
  const fresh=await batch.process({record,options:updated},null,fit);
  const data=await batch.open({record,options:updated,cache:initial.cache},null,fit);
  const run=data.run;
  data.run=(action,args)=>{if(action==='quality_data')throw Error('Unexpected QC recalculation');return run(action,args);};
  const reused=batch.summarize(data);
  assert.deepEqual(withoutCache(reused),withoutCache(fresh));
  reused.quality[0].score.value=-1;
  assert.deepEqual(reused.cache.quality,initial.cache.quality);
  assert.equal(reused.cache.quality[0].score.value,initial.quality[0].score.value);
  const changed=await batch.open({record,options:{...updated,ranges:[{start:20,end:30,mode:'exclude'}]},cache:initial.cache},null,fit);
  assert.equal(changed.cache?.quality,undefined);
  const other=await batch.open({record:fixture(2),options:updated,cache:initial.cache},null,fit);
  assert.equal(other.cache?.quality,undefined);
  const shifted=await batch.open({record,options:{...updated,startStep:1},cache:initial.cache},null,fit);
  assert.equal(shifted.cache?.quality,undefined);
});

test('restore cached bleaching parameters in short trials without re-fitting',async()=>{
  const record=fixture(3,1800);
  const key=JSON.stringify([record.id,[],0,null]);
  const parameters={Fluorescence:fit(null,null,null,null,'Fluorescence'),UV:fit(null,null,null,null,'UV')};
  const original=N.fitExponential;
  let refits=0;
  try {
    N.fitExponential=()=>{refits++;throw Error('Unexpected numerical refit');};
    const result=await batch.process({record,options,cache:{key,parameters}},null);
    assert.deepEqual(result.errors,[]);
    assert.equal(refits,0);
    assert.deepEqual(result.cache.parameters,parameters);
  } finally { N.fitExponential=original; }
});

test('reused raw preview sends only metadata while normal import still sends plots',async()=>{
  const record=fixture();
  const original=await batch.process({record,options},null,fit);
  let preview;
  const repeated=await batch.process({record,options,cache:original.cache,reuseRaw:true},value=>{preview=value;},fit);
  assert.ok(preview.info);
  assert.equal(preview.raw,undefined);
  assert.equal(repeated.raw,undefined);
  assert.deepEqual(repeated.quality,original.quality);
  await batch.process({record,options},value=>{preview=value;},fit);
  assert.ok(preview.raw.length);
});

test('opening batch detail restores full QC diagnostics and rebuilds the current trace',async()=>{
  const record=fixture();
  const initial=await batch.process({record,options},null,fit);
  const updated={...options,percentile:40,channels:{CH1:{label:'NAc',colors:{signal:'#123456'}}}};
  const fresh=await batch.open({record,options:updated},null,fit);
  const expected=fresh.run('quality_data',{includeTrace:true});
  const reused=await batch.open({record,options:updated,cache:initial.cache},null,fit);
  assert.ok(reused.cache.quality.every(r=>!r.corrected));
  // Full QC recomputation requires peak finding; restoring the diagnostics
  // must not call it when opening the QC detail.
  const original=N.findPeaks;
  try {
    N.findPeaks=()=>{throw Error('Unexpected QC recalculation');};
    const actual=reused.run('quality_data',{includeTrace:true});
    assert.deepEqual(actual,expected);
    actual[0].score.value=-1;
    assert.deepEqual(reused.run('quality_data',{includeTrace:true}),expected);
  } finally { N.findPeaks=original; }
  // Changing the retained samples must invalidate the restored diagnostics.
  const cut={...updated,ranges:[{start:20,end:30,mode:'exclude'}]};
  const changed=await batch.open({record,options:cut,cache:initial.cache},null,fit);
  assert.equal(changed.cache.quality,undefined);
  const independent=await batch.open({record,options:cut},null,fit);
  assert.deepEqual(changed.run('quality_data',{includeTrace:true}),independent.run('quality_data',{includeTrace:true}));
});
