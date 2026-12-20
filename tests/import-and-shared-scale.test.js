'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createEngine} = require('../engine.js');
const {sharedQCScale} = require('../batch.js');

test('plain CSV fast path matches quoted CSV and mixed newline fallback', () => {
  const header = ['Time','Fluorescence','Isosbestic','Annotation'];
  const rows = Array.from({length:12},(_,i)=>[String(i),i%2?' +1.25e2 ':'.5E+2',i%2?'2.':'003','00'+i]);
  function load(text) {
    const run = createEngine();
    const info = run('load',{name:'test.csv',text,unit:'s'});
    return {info,plots:run('plots',{stage:'load'})};
  }
  const plain = [header,...rows].map(row=>row.join(',')).join('\n');
  const quoted = [header,...rows].map(row=>row.map(v=>'"'+v+'"').join(',')).join('\n');
  const expected = load(plain);
  assert.deepEqual(load(quoted),expected);
  assert.deepEqual(load('\uFEFF'+plain.replaceAll('\n','\r\n')+'\r\n\r\n'),expected);
  assert.deepEqual(load(plain.replaceAll('\n','\r')),expected);
  for (const value of ['0x12','0b11','0o77','Infinity','-Infinity','+Infinity','1e','1_000','', 'NaN']) {
    const broken = [header,...rows.map((r,i)=>i===2?[r[0],value,r[2],r[3]]:r)].map(r=>r.join(',')).join('\n');
    assert.throws(()=>load(broken), /missing\/non-numeric/);
  }
});

function sortReference(summaries) {
  const buckets = [];
  let total = 0;
  for (const {count,values} of summaries) {
    for(let i=0;i<values.length;i++) buckets.push([values[i],Math.floor((i+1)*count/values.length)-Math.floor(i*count/values.length)]);
    total+=count;
  }
  if (!total) return null;
  buckets.sort((a,b)=>a[0]-b[0]);
  function at(rank){let n=0;for(const [value,weight] of buckets){n+=weight;if(n>rank)return value;}}
  function quantile(p){const rank=(total-1)*p,lo=Math.floor(rank),a=at(lo),b=at(Math.ceil(rank));return a+(b-a)*(rank-lo);}
  const lo=quantile(.005),hi=quantile(.995),pad=(hi-lo)*.06||Math.max(.05,Math.abs(lo)*.01);
  return [lo-pad,hi+pad];
}
const plot = distribution => ({series:[{limits:{distribution}}]});
function records(summaries) {return summaries.map(s=>({data:{norm:[plot(s)]}}));}
test('shared axes preserve exact weighted tail ranks on unequal recordings', () => {
  let seed=7;
  const random=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
  for (let j=1;j<=45;j++){
    const summaries=Array.from({length:j},()=> {
      const size=1+Math.floor(random()*200),count=size+Math.floor(random()*100000);
      const values=Float64Array.from({length:size},()=>Math.round(random()*10-5)).sort();
      return {count,values};
    });
    assert.deepEqual(sharedQCScale(records(summaries)),sortReference(summaries));
  }
  const summaries=[{count:10000000,values:Float64Array.of(5)},{count:1,values:Float64Array.of(-20)},{count:1,values:Float64Array.of(99)}];
  assert.deepEqual(sharedQCScale(records(summaries)),sortReference(summaries));
  assert.equal(sharedQCScale([]),null);
  const rows=records(summaries);
  rows[0].data.reportWindows={900:[plot({count:100,values:Float64Array.of(3)})]};
  assert.deepEqual(sharedQCScale(rows,900),sortReference([{count:100,values:Float64Array.of(3)},...summaries.slice(1)]));
});
