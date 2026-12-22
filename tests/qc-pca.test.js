'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {compute,values,eigen}=require('../qc-pca.js');
const keys=['transient_z','decay_rise','peak_dominance','low_fraction','reference_r'];
function entry(name,x,total=90,stability=0,artifact=0) {
  return {name,score:{value:total,factors:keys.map((key,i)=>({key,value:x[i]})),
    stability:{deduction:stability},artifact:{deduction:artifact}}};
}
const near=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b);
const avg=x=>x.reduce((s,v)=>s+v,0)/x.length;
const covariance=(a,b)=>a.reduce((s,v,i)=>s+(v-avg(a))*(b[i]-avg(b)),0)/(a.length-1);
test('Jacobi eigensolver returns orthogonal eigenvectors and reconstructs covariance',()=>{
  const matrix=[[1,.5,.2],[.5,1,.3],[.2,.3,1]],e=eigen(matrix);
  near(e.reduce((s,x)=>s+x.value,0),3);
  for(let i=0;i<3;i++)for(let j=0;j<3;j++){
    near(e[i].vector.reduce((s,x,k)=>s+x*e[j].vector[k],0),+(i===j));
    near(e.reduce((s,x)=>s+x.value*x.vector[i]*x.vector[j],0),matrix[i][j]);
  }
});
test('PCA standardizes factors, drops constants, and returns explained variance and correlation loadings',()=>{
  const rows=[entry('a',[1,10,0,.8,-.1]),entry('b',[2,10,0,.8,.1]),entry('c',[3,40,0,.8,-.1]),entry('d',[4,30,0,.8,.1])];
  const p=compute(rows);
  assert.equal(p.error,undefined);assert.equal(p.n,4);assert.equal(p.dropped.length,5);
  near(p.variance[0]+p.variance[1],1);
  const pc1=p.points.map(x=>x.pc1),pc2=p.points.map(x=>x.pc2);
  near(avg(pc1),0);near(avg(pc2),0);near(covariance(pc1,pc2),0);
  near(covariance(pc1,pc1),p.variance[0]*2);
  near(covariance(pc2,pc2),p.variance[1]*2);
  for(const l of p.loadings){
    const raw=rows.map(r=>r.score.factors.find(f=>f.key===l.key).value);
    near(l.pc1,covariance(raw,pc1)/Math.sqrt(covariance(raw,raw)*covariance(pc1,pc1)));
    near(l.pc2,covariance(raw,pc2)/Math.sqrt(covariance(raw,raw)*covariance(pc2,pc2)));
  }
});
test('absolute reference overlap and penalty scores are used, but total only colors dots',()=>{
  const rows=Array.from({length:12},(_,i)=>entry('r'+i,[1+i%4,.5+i%3,i*.02,.5+(i%2)*.2,-.01*(i%5)],90,i%5,i%7));
  const p=compute(rows);
  assert.equal(p.loadings.length,7);
  assert.equal(values(rows[1].score)[4],.01);
  const q=compute(rows.map(r=>({...r,score:{...r.score,value:12}})));
  assert.deepEqual(q.loadings,p.loadings);
  assert.deepEqual(q.points.map(x=>[x.pc1,x.pc2]),p.points.map(x=>[x.pc1,x.pc2]));
});
test('missing and flat channels are omitted, and low rank does not fabricate PC2',()=>{
  const rows=[entry('a',[1,2,3,4,5]),entry('b',[2,4,6,8,10]),entry('c',[3,6,9,12,15])];
  const p=compute([...rows,{name:'missing',score:null},{name:'flat',score:{...rows[0].score,reason:'flat',value:0}}]);
  assert.equal(p.skipped,2);assert.match(p.error,/one independent direction/);
  assert.match(compute(rows.slice(0,2)).error,/three scored/);
  assert.match(compute(Array(3).fill(rows[0])).error,/two varying/);
});
