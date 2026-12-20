'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const {applyArtifactDeduction}=require('../engine.js');
const keys=['transient_z','decay_rise','peak_dominance','low_fraction','reference_r'];
const score=(values=[20,20,20,20,20],stable=0,cap=false)=>{
  const sum=values.reduce((a,b)=>a+b,0), base=cap?69:sum;
  return {value:base-stable,label:'Strong',factors:keys.map((key,i)=>({key,weight:20,points:values[i]})),
    stability:{base,deduction:stable},capped:cap};
};
const time=Float64Array.from({length:1000},(_,i)=>i<500?i:i+1000);
const flags=(start,end,reference=false)=>({start,end,reference});
const events=indices=>indices.map(index=>({index,z:5}));
const lost=q=>q.losses.reduce((a,b)=>a+b.points,0);
test('artifact burden covers union of retained samples and not wall-clock gaps',()=>{
  const clean=applyArtifactDeduction(score(),time,[],events([10,20,30,40,50]));
  assert.equal(clean.artifact.deduction,0);assert.equal(clean.value,100);assert.deepEqual(clean.losses,[]);
  const free=applyArtifactDeduction(score(),time,[flags(0,4)],null);
  assert.equal(free.artifact.deduction,0);
  const mixed=applyArtifactDeduction(score(),time,[flags(480,1529),flags(490,1550)],null);
  assert.equal(mixed.artifact.flaggedFraction,.071); // 20 before gap and 51 after it
  assert.equal(mixed.artifact.deduction,10);
  assert.equal(mixed.value,90);
});
test('coincidence above chance is separate from burden, uses maximum not sum',()=>{
  const e=events([0,1,2,3,200,300,400,450,600,700]);
  const q=applyArtifactDeduction(score(),time,[flags(0,29,true)],e);
  assert.equal(q.artifact.flaggedFraction,.03);
  assert.equal(q.artifact.coincident,4);
  assert.equal(q.artifact.coincidence,.4);
  assert.equal(q.artifact.burdenPoints,6);
  assert.equal(q.artifact.coincidencePoints,9);
  assert.equal(q.artifact.deduction,9);
  assert.equal(q.losses[0].reason,'UV peak overlap');
  const noUV=applyArtifactDeduction(score(),time,[flags(0,29)],e);
  assert.equal(noUV.artifact.coincidence,0);
  assert.equal(noUV.artifact.deduction,6);
  const tooFew=applyArtifactDeduction(score(),time,[flags(0,29,true)],events([1,2]));
  assert.equal(tooFew.artifact.coincidence,null);
  assert.equal(tooFew.artifact.deduction,6);
});
test('point losses reconcile exactly with cap, stability, artifact and score floor',()=>{
  const q=applyArtifactDeduction(score([18,20,20,17,10],5,true),time,[flags(0,99)],null);
  assert.equal(q.value,54);
  assert.equal(lost(q),100-q.value);
  assert.ok(q.losses.some(x=>x.reason==='Reference cap'&&x.points===16));
  const low=applyArtifactDeduction(score([1,1,1,1,1],4),time,[flags(0,99)],null);
  assert.equal(low.value,0);
  assert.equal(low.artifact.deduction,1);
  assert.equal(lost(low),100);
  const none=applyArtifactDeduction({...score(),value:null,label:'Unscored',reason:'Too short'},time,[flags(0,99)],null);
  assert.equal(none.value,null);assert.equal(none.artifact.deduction,0);assert.deepEqual(none.losses,[]);
});

test('batch reports preserve artifact deduction and recompute after exclusion',async()=>{
  const batch=require('../batch.js');
  const rows=['Time,Fluorescence,Isosbestic'];
  for(let i=0;i<18000;i++){
    const t=i/15,p=t%4.31,artifact=i%900===300?1000:0;
    rows.push([t,800+80*Math.exp(-t/200)+24*(1-Math.exp(-p/.08))*Math.exp(-p/.6)+Math.sin(t*7)+artifact,
      1000+60*Math.exp(-t/200)+Math.sin(t)+artifact].join(','));
  }
  const record={id:92,path:'test.csv',photo:{name:'test.csv',type:'processed-photometry',file:{text:async()=>rows.join('\n')}},warnings:[]};
  const options={percentile:25,prominence:2};
  const fit=(t,y,max,signal,key)=>key.includes('UV')?[1000,0,60,200,1]:[800,0,80,200,1];
  const before=await batch.process({record,options},null,fit);
  const q=before.quality[0].score;
  assert.ok(q.artifact.flaggedFraction>0.005);
  assert.ok(q.artifact.burdenPoints>0);
  if(q.value!==null) assert.equal(lost(q),100-q.value);
  const ranges=before.quality[0].flagged.map(({start,end})=>({start,end,mode:'exclude'}));
  const after=await batch.process({record,options:{...options,ranges},cache:before.cache},null,fit);
  assert.equal(after.quality[0].score.artifact.flaggedFraction,0);
  assert.equal(after.quality[0].score.artifact.deduction,0);
  const csv=batch.summaryCSV([{index:0,record,data:before,options}]);
  assert.match(csv,/Artifact_deduction,Flagged_sample_fraction/);
  assert.match(csv,/QC_points_lost/);
});

test('artifact attribution identifies the largest burden intervals and UV intervals containing peaks',()=>{
  const a=applyArtifactDeduction(score(),time,[flags(0,3,true),flags(30,44),flags(50,85)],null).artifact;
  assert.equal(a.contributingCount,3);
  assert.deepEqual(a.contributors.map(x=>x.start),[50,30]);
  const b=applyArtifactDeduction(score(),time,[flags(0,4,true),flags(30,34,true),flags(50,54)],
    events([0,1,2,3,100,200,300,400,600,700])).artifact;
  assert.ok(b.coincidencePoints>b.burdenPoints);
  assert.equal(b.contributingCount,1);
  assert.equal(b.contributors[0].start,0);
  assert.equal(b.contributors[0].peaks,4);
});
