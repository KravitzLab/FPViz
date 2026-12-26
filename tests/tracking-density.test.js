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
test('trajectory is colored by each crossed local bin, not dense endpoints',()=>{
 const {trackingDensityBands}=require('../engine.js');
 const d={x0:0,y0:0,step:1,nx:3,ny:1,counts:[100,0,25],max:100};
 const b=trackingDensityBands([{x:[.5,2.5],y:[.5,.5]}],d);
 assert.deepEqual(b[8].x,[.5,1,null]);assert.deepEqual(b[0].x,[1,2,null]);assert.deepEqual(b[4].x,[2,2.5,null]);
 const reverse=trackingDensityBands([{x:[2.5,.5],y:[.5,.5]}],d);
 assert.deepEqual(reverse[0].x,[2,1,null]);
});
test('no lines bridge missing coordinates; sparse and stationary positions remain visible',()=>{
 const {trackingDensityBands}=require('../engine.js');
 const d={x0:0,y0:0,step:1,nx:3,ny:1,counts:[100,0,25],max:100};
 const b=trackingDensityBands([{x:[.5,null,2.5,2.5],y:[.5,null,.5,.5]}],d);
 assert.equal(b.reduce((n,c)=>n+c.x.length,0),0);assert.deepEqual(b[8].px,[.5]);assert.deepEqual(b[4].px,[2.5]);
 const markers=trackingDensityBands([{x:[.5,2.5],y:[.5,.5],kind:'markers'}],d);
 assert.deepEqual(markers[8].px,[.5]);assert.deepEqual(markers[4].px,[2.5]);
});
