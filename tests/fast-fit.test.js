'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const N=require('../numerics.js');
const {createEngine}=require('../engine.js');
const batch=require('../batch.js');

function fixture(after=0,n=24001,rate=10) {
  const time=new Float64Array(n), signal=new Float64Array(n), uv=new Float64Array(n);
  const rows=['Time,Fluorescence,Isosbestic'];
  for(let i=0;i<n;i++) {
    const t=time[i]=i/rate;
    signal[i]=800+60*Math.exp(-t/40)+120*Math.exp(-t/500)+Math.sin(t*3)+(t>1800?after:0);
    uv[i]=1000+45*Math.exp(-t/25)+100*Math.exp(-t/300)+Math.sin(t*2);
    rows.push([t,signal[i],uv[i]].join(','));
  }
  return {time,signal,uv,file:{name:'synthetic.csv',text:rows.join('\n'),unit:'s'}};
}
function rms(t,y,params) {
  let ss=0;
  for(let i=0;i<t.length;i++)ss+=(N.doubleExponential(t[i],params)-y[i])**2;
  return Math.sqrt(ss/t.length);
}
const max=y=>y.reduce((m,v)=>Math.max(m,v),-Infinity);
test('fast refinement uses original samples and the same bounded model',()=>{
  const {time,signal}=fixture();
  const original=N.fitExponential(time,signal,max(signal));
  const fast=N.fitExponentialResult(time,signal,max(signal),'fast');
  assert.equal(fast.solver,'fast-v1');
  assert.ok(Math.abs(rms(time,signal,fast.parameters)-rms(time,signal,original))<1e-7);
  assert.deepEqual(N.fitExponentialResult(time,signal,max(signal),'legacy').parameters,original);
  // A short window uses the legacy calculation without approximation.
  const t=time.subarray(0,2000), y=signal.subarray(0,2000);
  assert.deepEqual(N.fitExponentialResult(t,y,max(y),'fast'),{
    solver:'legacy',parameters:N.fitExponential(t,y,max(y))
  });
});
test('prefix fit uses only the first 30 minutes and applies its curve to the entire recording',()=>{
  const clean=createEngine(), altered=createEngine();
  const data=fixture(), other=fixture(300);
  clean('load',data.file); altered('load',other.file);
  const args={start:0,end:1800,fitMethod:'fast'};
  const first=clean('fit',args), second=altered('fit',args);
  assert.deepEqual(first.parameters,second.parameters);
  assert.deepEqual(first.solvers,{Fluorescence:'fast-v1',UV:'fast-v1'});
  const t=data.time.subarray(0,18001), y=data.signal.subarray(0,18001);
  assert.deepEqual(first.parameters.Fluorescence,N.fitExponentialResult(t,y,max(y),'fast-prefix').parameters);
  assert.equal(first.end,1800);
  clean('motion'); clean('norm');
  assert.equal(clean('info').n,data.time.length);
  assert.equal(JSON.parse(clean('audit')).settings.fit.fitMethod,'fast');
  const legacy=clean('fit',{start:300,end:1800,fitMethod:'legacy'});
  const guarded=clean('fit',{start:300,end:1800,fitMethod:'fast'});
  assert.deepEqual(guarded.parameters,legacy.parameters);
  assert.ok(Object.values(guarded.solvers).every(m=>m==='legacy'));
});
test('unidentifiable prefix decays use the legacy solve',()=>{
  const t=Float64Array.from({length:15000},(_,i)=>i/20);
  const y=t.map(x=>1000+70*Math.exp(-x/120)+100*Math.exp(-x/4000)+Math.sin(x));
  const fit=N.fitExponentialResult(t,y,max(y),'fast-prefix');
  assert.equal(fit.solver,'legacy');
  assert.deepEqual(fit.parameters,N.fitExponential(t,y,max(y)));
});
test('background worker and synchronous fits use the same method and cache independently',async()=>{
  const {file}=fixture();
  const strategies=[];
  const call=createEngine({fitInBackground:async(t,y,m,signal,key,strategy)=>{
    strategies.push(strategy);
    return N.fitExponentialResult(t,y,m,strategy);
  }});
  const sync=createEngine();call('load',file);sync('load',file);
  const fast={fitMethod:'fast'},legacy={fitMethod:'legacy'};
  await call('prepare_fits',fast);
  assert.deepEqual(strategies,['fast','fast']);
  const actual=call('fit',fast);
  assert.deepEqual(actual,sync('fit',fast));
  call('clear_processing',{stage:'fit'});
  await call('prepare_fits',legacy);
  assert.deepEqual(strategies,['fast','fast','legacy','legacy']);
  assert.deepEqual(call('fit',legacy),sync('fit',legacy));
  call('clear_processing',{stage:'fit'});
  await call('prepare_fits',fast);
  assert.equal(strategies.length,4);
  assert.deepEqual(call('fit',fast),actual);
});
test('QC preview does not reuse diagnostics from another fit method',async()=>{
  const {file}=fixture();let jobs=0;
  const call=createEngine({fitInBackground:async(t,y,m,signal,key,strategy)=>{
    jobs++;return N.fitExponentialResult(t,y,m,strategy);
  }});
  call('load',file);
  const legacy={fitMethod:'legacy',includeTrace:true},fast={fitMethod:'fast',includeTrace:true};
  const prep=args=>call('prepare_fits',{...args,forQuality:true});
  await prep(legacy);const a=call('quality_data',legacy);
  await prep(fast);assert.equal(jobs,4);
  const b=call('quality_data',fast);
  assert.equal(call('info').fit,false);
  assert.notDeepEqual(a[0].corrected.z,b[0].corrected.z);
  await prep(fast);assert.equal(jobs,4);
  assert.deepEqual(call('quality_data',fast),b);
});
test('batch switching solver never restores the other solver cache',async()=>{
  const {file}=fixture();
  const record={id:1,photo:{name:file.name,type:'processed-photometry',file:{text:async()=>file.text}},warnings:[]};
  const options={percentile:25,prominence:2,fitMethod:'fast'};
  const fast=await batch.open({record,options});
  assert.deepEqual(fast.errors,[]);
  assert.equal(fast.results.fit.fitMethod,'fast');
  assert.deepEqual(Object.values(fast.cache.solvers),['fast-v1','fast-v1']);
  const legacy=await batch.open({record,options:{...options,fitMethod:'legacy'},cache:fast.cache});
  assert.deepEqual(legacy.errors,[]);
  assert.equal(legacy.results.fit.fitMethod,'legacy');
  assert.notEqual(fast.cache.key,legacy.cache.key);
  assert.deepEqual(Object.values(legacy.cache.solvers),['legacy','legacy']);
  const cached=await batch.open({record,options,cache:fast.cache});
  assert.deepEqual(cached.results.fit,fast.results.fit);
  assert.deepEqual(cached.cache.solvers,fast.cache.solvers);
  const {files}=await batch.process({record,options,cache:fast.cache,export:true});
  const audit=JSON.parse(files['audit.json']);
  assert.equal(audit.settings.fit.fitMethod,'fast');
  assert.deepEqual(audit.settings.fit.solvers,fast.cache.solvers);
});
test('fit worker forwards strategy and actual solver',()=>{
  const {time,signal}=fixture();
  const messages=[];
  const self={location:{search:'?v=test'},FPVizNumerics:N,postMessage:x=>messages.push(x)};
  vm.runInNewContext(fs.readFileSync(require.resolve('../fit-worker.js'),'utf8'),{self,importScripts(){}});
  self.onmessage({data:{time,values:signal,maximum:max(signal),strategy:'fast'}});
  assert.deepEqual(messages[0],N.fitExponentialResult(time,signal,max(signal),'fast'));
});

test('changing solver cancels an in-flight fit without using its results',async()=>{
  const {file}=fixture();
  let release,signal;
  const pending=new Promise(r=>{release=r});
  const call=createEngine({fitInBackground:async(t,y,m,s,key,strategy)=>{
    if(strategy==='fast'){signal=s;await pending;return {parameters:[1,2,3,400,.1],solver:'fast-v1'};}
    return N.fitExponentialResult(t,y,m,strategy);
  }});
  call('load',file);
  const job=call('prepare_fits',{fitMethod:'fast'});
  await call('prepare_fits',{fitMethod:'legacy'});
  assert.equal(signal.aborted,true);
  release();await job;
  const actual=call('fit',{fitMethod:'legacy'});
  assert.ok(Object.values(actual.solvers).every(s=>s==='legacy'));
  call('clear_processing',{stage:'fit'});
  const fast=call('fit',{fitMethod:'fast'});
  assert.ok(Object.values(fast.solvers).every(s=>s==='fast-v1'));
  assert.notEqual(fast.parameters.Fluorescence[0],1);
});
