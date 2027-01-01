'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { File } = require('node:buffer');
const { createEngine } = require('../engine.js');
const { lowess, regression } = require('../numerics.js');
const batch = require('../batch.js');

function input(n=6000, pause=false, dual=false) {
  const rows=['TimeStamp,CH1-470,CH1-410'+(dual?',CH2-470,CH2-410':'')];
  for(let i=0;i<n;i++){
    const t=i/10, x=Math.sin(2*t)+.2*Math.cos(3*t);
    const y=Math.sin(6*t)+(i<3000?2:-2)*x+1.3*x*x+4*Math.exp(-(((i%180-60)/8)**2));
    const u=300+25*Math.exp(-t/80)+x, f=550+30*Math.exp(-t/90)+y;
    rows.push([100*i+(pause&&i>=3800?30000:0),f,u,...(dual?[f+x,u+Math.sin(t)]:[])].join(','));
  }
  return {name:'Fluorescence.csv',text:rows.join('\n'),unit:'ms'};
}
function start(...args) {
  const run=createEngine();
  run('load',input(...args)); run('fit');
  return run;
}
test('Signed five-minute correlations use full pairs, independent of display thinning',()=>{
  const run=start();
  const q=run('quality_data')[0], clock=q.plots.referenceTiming;
  assert.equal(clock.windows.length,2);
  assert.ok(clock.windows[0].r>.5 && clock.windows[1].r<-.5);
  run('motion');
  const chart=limit=>run('plots',{stage:'motion',limit})[0];
  const full=chart(7000), small=chart(23);
  assert.deepEqual(clock.windows,small.referenceTiming.windows);
  const dots=full.series[0];
  clock.windows.forEach(({start,r,n})=>{
    assert.equal(n,3000);
    assert.equal(r===null,false);
    const i=start*10;
    assert.equal(r,regression(dots.x.slice(i,i+n),dots.y.slice(i,i+n)).r);
  });
  small.referenceTiming.times.forEach((t,i)=>assert.equal(small.series[0].x[i],dots.x[Math.round(t*10)]));
});
test('Local windows restart after a gap or exclusion and skip short runs',()=>{
  const run=start(9000,true);
  const clock=()=>run('quality_data')[0].plots.referenceTiming;
  assert.deepEqual(clock().windows.map(w=>w.start),[0,410]);
  run('set_slice',{ranges:[{mode:'exclude',start:425,end:432}]});
  const after=clock();
  assert.equal(after.windows.length,2);
  assert.ok(after.windows[1].start>=432);
  assert.ok(after.times.every(t=>t<380||t>=410));
  assert.equal(start(2999)('quality_data')[0].plots.referenceTiming.windows.length,0);
});
test('LOWESS preserves a line, captures curvature and resists isolated signal spikes',()=>{
  const x=Float64Array.from({length:2000},(_,i)=>((i*721)%2000)/500-2);
  const line=x.map(v=>2*v-1), truth=x.map(v=>v*v);
  assert.ok(lowess(x,line).estimated.every((v,i)=>Math.abs(v-line[i])<1e-8));
  const noise=truth.map((v,i)=>v+(i%100===1?40:0));
  const out=lowess(x,noise);
  assert.ok(Math.sqrt(out.estimated.reduce((s,v,i)=>s+(v-truth[i])**2,0)/x.length)<.25);
  assert.throws(()=>lowess(x.map(()=>0),line),/varying reference/);
  assert.ok(lowess(x.map(v=>Math.sign(v)),line).estimated.every(Number.isFinite));
});
test('Switching methods recomputes QC and refreshes the trace, fit line, peaks and exports',()=>{
  const run=start();run('motion');run('norm');
  const qc=()=>run('quality_data',{includeTrace:true})[0], base=qc(), csv=run('export'), audit=run('audit');
  run('peaks',{prominence:2});
  assert.throws(()=>run('motion',{method:'invalid'}),/Unknown/);
  const model=run('motion',{method:'lowess'});
  assert.equal(run('info').norm,false);assert.equal(run('info').peaks,false);
  run('norm');
  assert.equal(model.span,.4);
  const line=run('plots',{stage:'motion'})[0].series[1];
  assert.deepEqual(line.x,model.reference);assert.deepEqual(line.y,model.prediction);
  assert.deepEqual(JSON.parse(run('audit')).settings.motion,model);
  const alt=qc();
  assert.notDeepEqual(alt.corrected.z,base.corrected.z);
  assert.notEqual(run('export'),csv);
  assert.notDeepEqual(alt.score.factors,base.score.factors);
  assert.deepEqual(alt.score.review,base.score.review);
  assert.deepEqual(alt.score.historicalScore,base.score.historicalScore);
  const cold=start();cold('motion',{method:'lowess'});cold('norm');
  assert.deepEqual(cold('quality_data',{includeTrace:true})[0],alt);
  run('motion',{method:'ols'});run('norm');
  assert.deepEqual(qc(),base);assert.equal(run('export'),csv);assert.equal(run('audit'),audit);
});
test('Dual channel LOWESS matches batch export and recomputes processed QC when the correction changes',async()=>{
  const {name,text}=input(1900,false,true);
  const record={id:'test',path:name,warnings:[],photo:{file:new File([text],name),name,type:'photometry'}};
  const options={percentile:25,prominence:3};
  const original=await batch.process({record,options});
  const req={record,options:{...options,motionMethod:'lowess'},cache:original.cache};
  const alt=await batch.process(req);
  assert.deepEqual(alt.errors,[]);
  assert.notDeepEqual(alt.quality.map(q=>q.score.factors),original.quality.map(q=>q.score.factors));
  const cold=await batch.process({record,options:req.options});
  assert.deepEqual(alt.quality,cold.quality);
  assert.notDeepEqual(alt.norm,original.norm);
  const {files}=await batch.process({...req,export:true});
  const run=start(1900,false,true);run('motion',{method:'lowess'});run('norm');
  assert.equal(await files['processed.csv'].text(),run('export'));
  assert.equal(JSON.parse(files['audit.json']).settings.motion.CH2.method,'lowess');
  assert.match(batch.summaryCSV([{...req,index:0,data:alt}]),/Motion_method/);
  assert.doesNotMatch(batch.summaryCSV([{record,options,index:0,data:original}]),/Motion_method/);
});
