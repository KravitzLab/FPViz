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
  const wave=initial.quality[0].plots.meanCorrectedPeak;
  assert.ok(wave.n>0);
  assert.equal(wave.n,initial.quality[0].plots.amplitudeCount);
  assert.equal(wave.x.length,121);
  assert.equal(wave.x[60],0);
  assert.ok(wave.y.every(Number.isFinite));
  assert.ok(wave.y[60]>wave.y[0]);
  // Re-run with a different baseline and peak threshold. A cache hit
  // must preserve the cached numerical diagnostic and rebuild the new trace.
  const updated={...options,percentile:50,prominence:3};
  const fresh=await batch.process({record,options:updated},null,fit);
  const data=await batch.open({record,options:updated,cache:initial.cache},null,fit);
  assert.ok(data.cache.quality);
  assert.deepEqual(data.cache.qualityKey,initial.cache.qualityKey);
  const reused=batch.summarize(data);
  assert.deepEqual(withoutCache(reused),withoutCache(fresh));
  reused.quality[0].score.value=-1;
  assert.deepEqual(reused.cache.quality,initial.cache.quality);
  assert.equal(reused.cache.quality[0].score.value,initial.quality[0].score.value);
  for(const change of [{filter:{enabled:true,low:.1,high:4}},{motionMethod:'lowess'}]){
    const modified={...updated,...change};
    const warm=await batch.open({record,options:modified,cache:initial.cache},null,fit);
    assert.equal(warm.cache.quality,undefined);
    const cold=await batch.process({record,options:modified},null,fit);
    assert.deepEqual(batch.summarize(warm).quality,cold.quality);
  }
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

test('sparse raw artifact screening survives cuts and fitting changes, never another source', async()=>{
  const record=fixture(19,24000);
  const text=await record.photo.file.text();
  const rows=text.split('\n');
  for(const i of [300,1800,9000,17000]){
    const parts=rows[i+1].split(',');
    parts[1]=String(Number(parts[1])+2000);
    parts[2]=String(Number(parts[2])+1000);
    rows[i+1]=parts.join(',');
  }
  record.photo.file.text=async()=>rows.join('\n');
  const initial=await batch.process({record,options},null,fit);
  assert.ok(initial.cache.artifacts[0].sources.some(s=>s.hits.size>0));
  assert.ok(initial.cache.quality[0].suggestions.length>0);
  const opts={...options,ranges:[{start:100,end:140,mode:'exclude'}],startStep:1};
  const fresh=await batch.process({record,options:opts},null,fit);
  const reopened=await batch.open({record,options:opts,cache:initial.cache},null,fit);
  // Inspect the raw artifact cache BEFORE requesting any plots or QC.
  assert.deepEqual(reopened.run('raw_artifact_cache'),initial.cache.artifacts);
  assert.equal(reopened.cache.quality,undefined);
  assert.deepEqual(withoutCache(batch.summarize(reopened)),withoutCache(fresh));
  assert.notDeepEqual(fresh.cache.quality[0].suggestions,initial.cache.quality[0].suggestions);
  const other=await batch.open({record:fixture(20),options,cache:initial.cache},null,fit);
  assert.deepEqual(other.run('raw_artifact_cache'),[]);
  // Caller changes cannot mutate cached hits in the session.
  const copied=reopened.run('raw_artifact_cache');
  copied[0].sources[0].hits.clear();
  assert.deepEqual(reopened.run('raw_artifact_cache'),initial.cache.artifacts);
});

test('raw artifact caches keep two channels separate across recording gaps', async()=>{
  const rows=['TimeStamp,CH1-470,CH1-410,CH2-470,CH2-410'];
  for(let i=0;i<14000;i++){
    const t=i/15+(i>=7000?90:0);
    const a=i===2300?2500:0,b=i===10200?3000:0;
    rows.push([1000*t,800+80*Math.exp(-t/200)+Math.sin(t*7)+a,
      1000+60*Math.exp(-t/200)+Math.sin(t)+a,
      800+80*Math.exp(-t/200)+Math.cos(t*9)+b,
      1000+60*Math.exp(-t/200)+Math.cos(t*2)+b].join(','));
  }
  const record={id:21,photo:{name:'two.csv',type:'photometry',file:{text:async()=>rows.join('\n')}},warnings:[]};
  const first=await batch.process({record,options},null,fit);
  assert.deepEqual(first.errors,[]);
  assert.equal(first.cache.artifacts.length,2);
  assert.ok(first.cache.artifacts.every(c=>c.sources.some(s=>s.hits.size>0)));
  const update={...options,ranges:[{start:145,end:165,mode:'exclude'}]};
  const expected=await batch.process({record,options:update},null,fit);
  const actual=await batch.process({record,options:update,cache:first.cache},null,fit);
  assert.deepEqual(withoutCache(actual),withoutCache(expected));
  assert.deepEqual(actual.cache.artifacts,first.cache.artifacts);
});

test('restored QC excludes acquisition metadata and reflects the current event sidecar',async()=>{
  const generic=fixture(55,2400,10),csv=await generic.photo.file.text();
  const text=csv.replace('Time,Fluorescence,Isosbestic','TimeStamp,CH1-470,CH1-410').split('\n').map((line,i)=>{
    if(!i)return line;const [t,...rest]=line.split(',');return [Number(t)*1000,...rest].join(',');
  }).join('\n');
  const record={...generic,photo:{name:'Fluorescence.csv',type:'photometry',file:{text:async()=>text}}};
  const original=await batch.process({record,options},null,fit);
  assert.ok(original.quality[0].score.review.flags.some(f=>f.key==='missing_events'));
  assert.ok(!original.cache.quality[0].score.review.flags.some(f=>f.key==='missing_events'));
  const withEvents={...record,events:{name:'Events.csv',file:{text:async()=>'TimeStamp,Name,State\n'}}};
  const reopened=await batch.open({record:withEvents,options,cache:original.cache},null,fit);
  assert.ok(reopened.cache.quality);
  const after=batch.summarize(reopened);
  assert.equal(after.quality[0].score.peakRawValue,original.quality[0].score.peakRawValue);
  assert.ok(!after.quality[0].score.review.flags.some(f=>f.key==='missing_events'));
});
