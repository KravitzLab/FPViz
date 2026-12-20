'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {archive,unzip,orderedPipeline} = require('../batch-files.js');

test('streamed ZIP compression preserves file bytes and CRC, including stored fallback',async()=>{
  const text='Time,Fluorescence,Isosbestic\r\n'+Array.from({length:20000},(_,i)=>[i,Math.sin(i),Math.cos(i)].join(',')).join('\r\n');
  const entries=[['first/signal.csv',text],['second/other.csv','µs,value\n0,1\n'],['empty.csv','']];
  const original=globalThis.CompressionStream;
  for(const compressed of [true,false]){
    try {
      if(!compressed)globalThis.CompressionStream=undefined;
      const zip=archive();
      for(const [path,data] of entries)await zip.add(path,new Blob([data]));
      const parsed=await unzip(zip.finish());
      assert.deepEqual(parsed.warnings,[]);
      assert.deepEqual(parsed.entries.map(e=>e.path),entries.map(e=>e[0]));
      for(const [i,entry] of parsed.entries.entries())assert.equal(await (await entry.extract()).text(),entries[i][1]);
    } finally { globalThis.CompressionStream=original; }
  }
});

test('bounded export pipeline overlaps work, retains order and catches early failures',async()=>{
  const items=[0,1,2,3,4,5],consumed=[],started=[],active=new Set();
  let maxActive=0,pending=0,maxPending=0;
  const delay=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  await orderedPipeline(items,[0,1],async(item,lane)=>{
    assert.ok(!active.has(lane));
    active.add(lane);started.push(item);pending++;
    maxActive=Math.max(maxActive,active.size);maxPending=Math.max(maxPending,pending);
    try {
      await delay(item===0?30:2);
      if(item===1)throw Error('bad recording');
      return item*10;
    } finally {active.delete(lane);}
  },async(item,result)=>{
    if(item===1)assert.equal(result.error.message,'bad recording');
    else assert.equal(result.value,item*10);
    consumed.push(item);
    await delay(2);
    pending--;
  });
  assert.deepEqual(started,items);
  assert.deepEqual(consumed,items);
  assert.equal(maxActive,2);
  assert.equal(maxPending,2);
});
