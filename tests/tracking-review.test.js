'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createEngine}=require('../engine.js');
const Batch=require('../batch.js'),{File}=require('node:buffer');
const settings={box:1,height:1,cutoff:2,order:1,maxSpeed:40,maxGap:.2,removeSpikes:true,repair:true};
function fixture(embedded=false){
 const photo=[embedded?'Time,Fluorescence,Isosbestic,X_position,Y_position':'TimeStamp,CH1-470,CH1-410'],track=['TimeStamp,Position'];
 for(let i=0;i<600;i++){
  let x=10+i*.1+(i>=350?20:0),y=12;
  if(i===100)x+=100;
  if(i===140||i===141||i>=200&&i<210){x=-1;y=-1;}
  const ms=i*50+(i>=450?5000:0);
  photo.push([embedded?ms/1000:ms,600+23*Math.exp(-i/100)+Math.sin(i*.2),200+15*Math.exp(-i/90)+Math.cos(i*.1),...(embedded?[x,y]:[])].join(','));
  track.push(ms+','+x+';'+y);
 }
 return {photo:photo.join('\n'),track:track.join('\n')};
}
function load(embedded=false){const run=createEngine(),f=fixture(embedded);run('load',{text:f.photo,unit:embedded?'s':'ms'});if(!embedded)run('load_tracking',{text:f.track});return run;}
function rows(run){return run('tracking_review_csv').trim().split('\n').slice(1).map(s=>s.split(','));}
for(const embedded of [false,true])test('source-frame review, calibration, gaps, jumps and reset ('+embedded+')',()=>{
 const run=load(embedded);const a=run('preview_tracking_review',settings);
 assert.equal(a.summary.spikes,1);assert.equal(a.summary.missing,12);assert.equal(a.summary.healed,3);assert.equal(a.summary.jumps,1);
 assert.equal(run('info').tracking_review,null);
 run('apply_tracking_review',settings);
 const r=rows(run);
 assert.equal(r[100][7],'interpolated_spike');assert.ok(Math.abs(+r[100][3]-20)<1e-9);
 assert.equal(r[140][7],'interpolated_missing');assert.equal(r[200][7],'missing');
 assert.equal(r[350][7],'observed');assert.notEqual(r[350][8],r[349][8]);assert.notEqual(r[450][8],r[449][8]);
 assert.equal(r[100][1],'120');
 const result=run('define_movement',{box:50,height:1});assert.equal(result.box,1);
 run('set_slice',{ranges:[{mode:'exclude',start:5,end:7}]});assert.ok(run('info').tracking_review);assert.equal(run('info').movement,null);
 assert.equal(rows(run)[100][7],'interpolated_spike');
 run('apply_tracking_review',{...settings,repair:false});assert.equal(rows(run)[100][7],'flagged');
 run('reset_tracking_review');assert.equal(run('info').tracking_review,null);assert.throws(()=>run('tracking_review_csv'));
});
test('tracking changes leave processed photometry untouched',()=>{
 const run=load();run('fit');run('motion');run('norm');
 const before=run('quality_data').map(x=>x.score.value);
 run('apply_tracking_review',settings);assert.deepEqual(run('quality_data').map(x=>x.score.value),before);
 run('reset_tracking_review');assert.deepEqual(run('quality_data').map(x=>x.score.value),before);
});
test('batch options replay tracking review and export its audit',async()=>{
 const {photo,track}=fixture();
 const record={id:1,photo:{name:'Fluorescence.csv',file:new File([photo],'Fluorescence.csv')},tracking:{name:'Track.csv',file:new File([track],'Track.csv')},warnings:[]};
 const options={trackingReview:settings,percentile:25,prominence:2};
 const data=await Batch.open({record,options});assert.equal(data.errors.length,0,data.errors.join(';'));assert.equal(data.run('info').tracking_review.spikes,1);
 const exported=await Batch.process({record,options,export:true});
 assert.ok(exported.files['tracking.csv'].includes('interpolated_spike'));assert.ok(JSON.parse(exported.files['audit.json']).settings.tracking_review);
});
test('preview uses the original observed-frame density for both calibration and cleanup',()=>{
 const run=load(),raw=run('plots',{stage:'load'})[1].density;
 const a=run('preview_tracking_review',{...settings,box:2,height:5});
 assert.deepEqual(a.density.counts,raw.counts);
 assert.equal(a.density.total,raw.total);
 assert.equal(a.density.step,raw.step*.4);
 assert.equal(a.density.x0,raw.x0*.4);
 assert.equal(a.density.y0,raw.y0*.4);
 run('apply_tracking_review',{...settings,box:2,height:5});
 assert.deepEqual(run('preview_tracking_review',{...settings,box:2,height:5,repair:false}).density,a.density);
});
