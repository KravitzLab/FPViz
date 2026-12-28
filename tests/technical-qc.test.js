'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {TechnicalQC:T,createEngine}=require('../engine.js');
const close=(a,b,tol=1e-8)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b);
function fixture(rate=10,seconds=180,noise=.003,biological=0){
 const t=Float64Array.from({length:Math.round(seconds*rate)},(_,i)=>i/rate),y=new Float64Array(t.length),x=y.slice();let state=42;
 const next=()=>{state=(Math.imul(1664525,state)+1013904223)>>>0;return state/4294967296-.5;};
 for(let i=0;i<t.length;i++){
  const v=t[i];
  y[i]=1.1+.012*Math.sin(2*Math.PI*.3*v)+.002*Math.cos(2*Math.PI*2.3*v)+noise*next()+biological*Math.exp(-((v%10-5)**2));
  x[i]=.9+.009*Math.sin(2*Math.PI*.3*v+.2)+.002*next();
 }
 return {t,y,x,rate};
}
function load(r){const e=createEngine();e('load',{name:'test.csv',unit:'s',text:'TimeStamp,Fluorescence,UV\n'+Array.from(r.t,(v,i)=>[v,r.y[i],r.x[i]].join(',')).join('\n')});return e;}
test('frozen feature parity, weighted RMS and gain invariance',()=>{
 const expected=[[5,0.0015563416800824421,0.010302968179499999,0.3028322440087146],[10,0.0013035404932932302,0.010178682936204813,0.3064091308165058],[20,0.0013581766339715335,0.01010522766321334,0.4427244582043343],[30,0.0012871003283786194,0.01010377942837321,0.4604157452454666],[19.7,0.0012043291152856789,0.010154776616893573,0.4029850746268656]];
 for(const [rate,...features] of expected){const r=fixture(rate),s=T.score(r);
  assert.deepEqual(s.components.map(c=>c.weight),[50,30,20]);
  s.components.forEach((c,i)=>close(c.value,features[i]));
  close(s.value,100*(1-Math.sqrt(s.components.reduce((v,c)=>v+c.weight/100*c.risk**2,0))));
  assert(s.value<=s.additiveValue+1e-9);
  close(T.score({...r,y:r.y.map(v=>v*100),x:r.x.map(v=>v*2)}).value,s.value,1e-7);
 }
});
test('technical score decreases with severe added noise, remains defined without upward peaks',()=>{
 const r=fixture(),noisy=fixture(10,180,.1);
 assert(T.score(r).value>T.score(noisy).value+15);
 const down={...r,y:r.y.map(v=>2.2-v)};
 assert(Number.isFinite(T.score(down).value));
 assert.equal(T.score({...r,y:r.y.map(()=>1)}).value,null);
 assert.equal(T.score(fixture(2)).value,null);
 assert.equal(T.score(fixture(10,30)).value,null);
});
test('production QC uses exact technical score for each channel; independent of preprocessing',()=>{
 const r=fixture(10,600),e=load(r),q=e('quality_data')[0];
 assert.equal(q.score.protocol,'technical-rms-v1');
 assert.equal(q.score.value,Math.round(T.score(r).value));
 assert.deepEqual(q.score.caps,[]);assert.deepEqual(q.score.losses,[]);
 assert.equal(q.windows.length,2);
 assert(q.windows.every(w=>w.score.protocol==='technical-rms-v1'));
 const historic=q.score.historicalScore;
 assert.equal(q.score.legacyIntegratedValue,historic.value);
 e('fit');e('motion');e('norm',{percentile:40});e('set_bandpass_filter',{low:.05,high:1});
 assert.equal(e('quality_data')[0].score.value,q.score.value);
 assert.equal(e('quality_data',{start:10,end:200})[0].score.value,q.score.value);
});
test('gaps/exclusions use longest uninterrupted run and warn, never bridge',()=>{
 const r=fixture(10,240);r.t=r.t.map((v,i)=>v+(i>=900?10:0));const e=load(r),q=e('quality_data')[0];
 close(q.score.technicalCoverage,1500/2400);
 assert(q.score.technicalWarnings.some(w=>w.includes('longest continuous segment')));
 assert.equal(q.score.value,Math.round(T.score({t:r.t.slice(900),y:r.y.slice(900),x:r.x.slice(900),rate:10}).value));
});
test('technical QC graphics use the exact score inputs without changing scoring',()=>{
 const r=fixture(10,600),a=T.score(r),b=T.score({...r,diagnostics:true});
 assert.equal(a.value,b.value);
 assert.deepEqual(a.components,b.components);
 const d=b.diagnostics;
 for(const key of ['quiet_noise','reference_activity']){
  const h=d[key];
  assert.equal(h.counts.reduce((s,v)=>s+v,0)+h.overflow,h.n);
  close(h.marker,b.components.find(c=>c.key===key).value);
  assert(h.max>=h.marker);
 }
 assert.equal(d.coincidence.lags.length,7);
 close(Math.max(...d.coincidence.lags.map(v=>v.excess)),b.components[2].value);
 const q=load(r)('quality_data')[0];
 assert.deepEqual(q.score.technicalDiagnostics,d);
 assert(q.windows.every(w=>w.score.technicalDiagnostics===null));
});
