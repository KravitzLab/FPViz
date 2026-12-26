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
test('density color changes smoothly along the original segment, not at cell boundaries',()=>{
 const {trackingDensityBands}=require('../engine.js');
 const d={x0:0,y0:0,step:1,nx:12,ny:1,counts:[100,90,60,40,20,5,0,0,0,0,0,0],max:100};
 const groups=trackingDensityBands([{x:[.5,11.5],y:[.5,.5]}],d);
 const parts=groups.flatMap((g,level)=>Array.from({length:g.x.length/3},(_,j)=>({a:g.x[j*3],b:g.x[j*3+1],level,y:g.y[j*3]}))).sort((a,b)=>a.a-b.a);
 assert.equal(parts[0].a,.5);assert.equal(parts.at(-1).b,11.5);
 assert.ok(parts.length>5);
 assert.ok(parts[0].level>parts.at(-1).level);
 for(let i=0;i<parts.length;i++){
   assert.equal(parts[i].y,.5);
   if(i) {assert.ok(Math.abs(parts[i].a-parts[i-1].b)<1e-10);assert.ok(Math.abs(parts[i].level-parts[i-1].level)<=2);}
 }
 assert.ok(parts.slice(0,-1).some(p=>Math.abs(p.b-Math.round(p.b))>.01));
 const reverse=trackingDensityBands([{x:[11.5,.5],y:[.5,.5]}],d);
 assert.equal(reverse.reduce((n,g)=>n+g.x.reduce((sum,x,i)=>sum+(i%3===1?Math.abs(x-g.x[i-1]):0),0),0),11);
 assert.deepEqual(d.counts,[100,90,60,40,20,5,0,0,0,0,0,0]);
});
test('no lines bridge missing coordinates; sparse and stationary positions remain visible',()=>{
 const {trackingDensityBands}=require('../engine.js');
 const d={x0:0,y0:0,step:1,nx:3,ny:1,counts:[100,0,25],max:100};
 const b=trackingDensityBands([{x:[.5,null,2.5,2.5],y:[.5,null,.5,.5]}],d);
 assert.equal(b.reduce((n,c)=>n+c.x.length,0),0);
 const levels=b.flatMap((g,i)=>g.px.map(x=>[x,i])).sort((a,b)=>a[0]-b[0]);
 assert.equal(levels[0][0],.5);assert.equal(levels[1][0],2.5);assert.ok(levels[0][1]>levels[1][1]);
 const markers=trackingDensityBands([{x:[.5,2.5],y:[.5,.5],kind:'markers'}],d);
 assert.deepEqual(markers,b);
});
test('uniform occupancy and isolated positions have finite colors and intact geometry',()=>{
 const {trackingDensityBands}=require('../engine.js');
 const d={x0:0,y0:0,step:1,nx:2,ny:2,counts:[5,5,5,5],max:5};
 const b=trackingDensityBands([{x:[0,2],y:[0,2]}],d);
 assert.deepEqual(b.at(-1).x,[0,2,null]);assert.deepEqual(b.at(-1).y,[0,2,null]);
 const flat=positionDensity([3,3],[7,7]);
 assert.deepEqual(trackingDensityBands([{x:[3,3],y:[7,7]}],flat).at(-1).px,[3]);
});
