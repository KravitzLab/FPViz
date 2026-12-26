'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createEngine,positionDensity}=require('../engine.js');
test('density counts all observed pairs, excludes missing/sentinel and keeps square bins',()=>{
 const d=positionDensity([0,0,0,20,NaN,-1,9],[0,0,0,10,5,-1,NaN],4);
 assert.equal(d.total,4);assert.equal(d.counts.reduce((a,b)=>a+b,0),4);
 assert.equal(d.max,3);assert.equal(d.nx,4);assert.equal(d.ny,2);assert.equal(d.step,5);
 assert.equal(d.counts[0],3);assert.equal(d.counts.at(-1),1);
 assert.equal(positionDensity([NaN,-1],[0,-1]),null);
 const flat=positionDensity([3,3],[7,7]);assert.equal(flat.max,2);assert.equal(flat.nx,1);assert.equal(flat.ny,1);
});
test('load preview counts camera frames, not aligned or sampled path points',()=>{
 const run=createEngine(),photo=['TimeStamp,CH1-470,CH1-410'],track=['TimeStamp,Position'];
 for(let i=0;i<1000;i++)photo.push([i*100,500+Math.sin(i/8),200+Math.cos(i/10)].join(','));
 for(let i=0;i<9990;i++)track.push(i*10+','+(i%10===5?'-1;-1':(i%8)+';'+(i%17)));
 run('load',{text:photo.join('\n'),unit:'ms'});
 run('load_tracking',{text:track.join('\n'),unit:'ms'});
 const pos=run('plots',{stage:'load',limit:100})[1];
 assert.equal(pos.density.total,8991);assert.equal(pos.density.counts.reduce((a,b)=>a+b,0),8991);
 assert.ok(pos.series[0].x.length<8991);
 run('load',{text:photo.join('\n'),unit:'ms'});
 assert.equal(run('plots',{stage:'load'}).length,1);
});
