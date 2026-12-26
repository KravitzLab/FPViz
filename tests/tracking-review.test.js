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
 assert.equal(rows(run)[100][7],'excluded_qc');
 run('apply_tracking_review',{...settings,repair:false});assert.equal(rows(run)[100][7],'excluded_qc');
 run('set_slice',{ranges:[]});assert.equal(rows(run)[100][7],'flagged');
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

test('spatial exclusion is reversible, survives calibration changes and never heals excluded frames',()=>{
 const run=load(), regions=[[29,29.05,11,13]], opts={...settings,regions};
 const a=run('preview_tracking_review',opts);
 assert.equal(a.summary.excluded,1);
 assert.equal(run('info').tracking_review,null);
 const b=run('preview_tracking_review',{...opts,box:2});
 assert.equal(a.summary.excluded,b.summary.excluded);
 assert.deepEqual(b.settings.regions,regions);
 run('apply_tracking_review',opts);
 let r=rows(run);
 assert.equal(r[190][7],'excluded_area');assert.equal(r[190][3],'');assert.equal(r[190][1],'29');
 assert.notEqual(r[189][8],r[191][8]);
 assert.deepEqual(JSON.parse(run('audit')).settings.tracking_review.regions,regions);
 run('reset_tracking_review');assert.equal(run('info').tracking_review,null);
 assert.equal(run('preview_tracking_review',settings).summary.excluded,0);
});
test('a spatial region blocks repair and breaks a straight segment even with no observed frame inside',()=>{
 const run=load();
 const opts={...settings,regions:[[10.045,10.055,11,13],[23.95,24.15,11,13]]};
 const a=run('preview_tracking_review',opts);
 assert.equal(a.summary.excluded,0);assert.equal(a.summary.regionBreaks,1);
 assert.equal(a.summary.healed,1);
 run('apply_tracking_review',opts);
 const r=rows(run);
 assert.notEqual(r[0][8],r[1][8]);assert.equal(r[140][7],'missing');assert.equal(r[141][7],'missing');
 assert.throws(()=>run('preview_tracking_review',{...settings,regions:[[3,1,0,1]]}),/Invalid spatial exclusion/);
});
test('scrubbing retains full recording density, counts, speed and bounds and limits only trajectory data',()=>{
 const run=load(),opts={...settings,regions:[[29,29.05,11,13]]};
 const a=run('preview_tracking_review',opts),b=run('preview_tracking_review',{...opts,start:0,end:2});
 assert.deepEqual(a.summary,b.summary);assert.deepEqual(a.bounds,b.bounds);assert.deepEqual(a.speed,b.speed);
 assert.deepEqual(a.histograms,b.histograms);assert.deepEqual(a.density,b.density);
 assert.ok(b.original[0].x.filter(Number.isFinite).every(x=>x>=10&&x<=14));
 assert.ok(a.original[0].x.length>b.original[0].x.length);
 assert.equal(a.histograms.coordinates.x.reduce((s,v)=>s+v,0),a.summary.frames-a.summary.missing);
 assert.equal(a.histograms.speed.counts.reduce((s,v)=>s+v,0),a.histograms.speed.n);
 assert.equal(a.histograms.speed.threshold,settings.maxSpeed);
 assert.equal(run('preview_tracking_review',{...opts,start:500,end:600}).original[0].x.length,0);
});
test('batch reopen and export preserve recording-specific spatial masks',async()=>{
 const {photo,track}=fixture();
 const record={id:1,photo:{name:'Fluorescence.csv',file:new File([photo],'Fluorescence.csv')},tracking:{name:'Track.csv',file:new File([track],'Track.csv')},warnings:[]};
 const regions=[[29,29.05,11,13]],options={trackingReview:{...settings,regions},percentile:25,prominence:2};
 const data=await Batch.open({record,options});assert.equal(data.errors.length,0,data.errors.join(';'));
 assert.deepEqual(data.run('info').tracking_review.regions,regions);
 const exported=await Batch.process({record,options,export:true});
 assert.match(exported.files['tracking.csv'],/excluded_area/);
 assert.deepEqual(JSON.parse(exported.files['audit.json']).settings.tracking_review.regions,regions);
});

test('preview filtered speed matches movement analysis on the full recording before and after cleanup',()=>{
 const run=load(),opts={...settings,cutoff:1,order:2,regions:[[29,29.05,11,13]]};
 const preview=run('preview_tracking_review',opts);
 run('define_movement',opts);
 const original=run('movement_speed');
 assert.deepEqual(preview.speed[0].x,original.x);assert.deepEqual(preview.speed[0].y,original.y);
 assert.equal(run('info').tracking_review,null);
 run('apply_tracking_review',opts);run('define_movement',opts);
 const cleaned=run('movement_speed');
 assert.deepEqual(preview.speed[1].x,cleaned.x);assert.deepEqual(preview.speed[1].y,cleaned.y);
 assert.notDeepEqual(preview.speed[0].y,preview.speed[1].y);
 assert.ok(preview.speed[1].y.some(v=>v===null));
 assert.equal(run('preview_tracking_review').settings.maxSpeed,50);
 assert.equal(run('preview_tracking_review',opts).histograms.speed.threshold,40);
});
test('an entirely excluded recording previews empty cleaned speed without applying',()=>{
 const run=load(),regions=[[0,1000,0,1000]],opts={...settings,regions};
 const a=run('preview_tracking_review',opts);
 assert.equal(a.summary.coverage,0);assert.ok(a.speed[1].y.every(v=>v===null));
 assert.equal(run('info').tracking_review,null);
 assert.throws(()=>run('apply_tracking_review',opts),/fewer than two/);
});

test('multiple calibration lines average independent cm per coordinate-unit ratios',()=>{
 const run=load(),regions=[[29,29.05,11,13]];
 const lines=[{x0:10,y0:12,x1:20,y1:12,cm:2},{x0:20,y0:12,x1:20,y1:32,cm:6}];
 const a=run('preview_tracking_review',{...settings,regions,calibrationLines:lines});
 assert.equal(a.settings.box/a.settings.height,.25);
 assert.deepEqual(a.settings.calibrationLines,lines);
 assert.equal(a.summary.excluded,1);assert.equal(run('info').tracking_review,null);
 const one=run('preview_tracking_review',{...settings,regions,calibrationLines:lines.slice(0,1)});
 assert.equal(one.settings.box/one.settings.height,.2);
 assert.deepEqual(one.density.counts,a.density.counts);
 assert.equal(run('preview_tracking_review',{...settings,regions,calibrationLines:lines,box:100,height:1}).settings.box,.25);
 run('apply_tracking_review',{...settings,regions,calibrationLines:lines});
 assert.deepEqual(run('info').tracking_review.calibrationLines,lines);
 assert.equal(run('info').tracking_review.protocol,'source-frame-v3');
 assert.equal(run('define_movement').box,.25);
 assert.deepEqual(JSON.parse(run('audit')).settings.tracking_review.calibrationLines,lines);
 const row=rows(run)[0];assert.equal(+row[5],+row[3]*.25);
 assert.throws(()=>run('apply_tracking_review',{calibrationLines:[{x0:1,y0:1,x1:1,y1:1,cm:10}]}),/nonzero/);
 assert.throws(()=>run('preview_tracking_review',{calibrationLines:[{...lines[0],cm:-1}]}),/positive/);
 assert.deepEqual(run('info').tracking_review.calibrationLines,lines);
});
test('recording-specific calibration lines replay in batch and remain in export audit',async()=>{
 const {photo,track}=fixture();
 const record={id:1,photo:{name:'Fluorescence.csv',file:new File([photo],'Fluorescence.csv')},tracking:{name:'Track.csv',file:new File([track],'Track.csv')},warnings:[]};
 const lines=[{x0:10,y0:12,x1:20,y1:12,cm:2},{x0:20,y0:12,x1:20,y1:32,cm:6}];
 const options={trackingReview:{...settings,calibrationLines:lines},percentile:25,prominence:2};
 const data=await Batch.open({record,options});assert.equal(data.errors.length,0,data.errors.join(';'));
 assert.equal(data.run('info').tracking_review.box,.25);
 const exported=await Batch.process({record,options,export:true});
 assert.deepEqual(JSON.parse(exported.files['audit.json']).settings.tracking_review.calibrationLines,lines);
});

test('QC time cuts remove camera observations, split cleanup, filter retained speed and preserve audit rows',()=>{
 const run=load(),opts={...settings,cutoff:1,order:2};
 const raw=run('preview_tracking_review',opts);
 run('set_slice',{ranges:[{mode:'exclude',start:4.95,end:5.05},{mode:'exclude',start:6.95,end:7.05}]});
 const a=run('preview_tracking_review',opts);
 assert.equal(a.summary.qcExcluded,6);assert.equal(a.summary.frames,594);
 assert.equal(a.summary.spikes,0);assert.equal(a.summary.healed,0);
 assert.equal(a.density.total,raw.density.total-4);
 assert.ok(a.original[0].x.includes(null));
 assert.ok(!a.original[0].x.includes(120));
 assert.equal(run('plots',{stage:'tracking-retained'})[0].density.total,a.density.total);
 for(const line of a.speed){
   assert.ok(line.x.includes(null));
   assert.ok(!line.x.some(t=>t!==null&&((t>=4.95&&t<=5.05)||(t>=6.95&&t<=7.05))));
 }
 run('apply_tracking_review',opts);
 const audit=rows(run);assert.equal(audit.length,600);
 assert.equal(audit[100][1],'120');assert.equal(audit[100][3],'');assert.equal(audit[100][7],'excluded_qc');
 assert.notEqual(audit[98][8],audit[102][8]);
 run('define_movement',opts);
 const movement=run('movement_speed');
 const actual=new Map(movement.x.map((t,i)=>[t,movement.y[i]]));
 for(let i=0;i<a.speed[1].x.length;i++)if(Number.isFinite(a.speed[1].x[i]))assert.equal(a.speed[1].y[i],actual.get(a.speed[1].x[i]));
 run('set_slice',{ranges:[]});assert.equal(run('preview_tracking_review',opts).density.total,raw.density.total);
 assert.equal(rows(run)[100][7],'interpolated_spike');
});

test('batch QC exports retained tracking preview separately from full Load preview',async()=>{
 const {photo,track}=fixture();
 const record={id:1,photo:{name:'Fluorescence.csv',file:new File([photo],'Fluorescence.csv')},tracking:{name:'Track.csv',file:new File([track],'Track.csv')},warnings:[]};
 const options={ranges:[{mode:'exclude',start:4.95,end:5.05}],percentile:25,prominence:2};
 const result=await Batch.process({record,options});
 assert.equal(result.errors.length,0,result.errors.join(';'));
 assert.ok(result.trackingRetained.density.total<result.raw[1].density.total);
 assert.ok(!result.trackingRetained.series[0].x.includes(120));
});

test('default tracking cleanup repairs isolated jumps and up to half-second gaps, without modifying saved settings until Apply',()=>{
 const run=load();
 run('apply_tracking_review',{...settings,repair:false});
 const before=run('info').tracking_review;
 const preview=run('preview_tracking_review',{box:1,height:1});
 assert.equal(preview.settings.maxSpeed,50);
 assert.equal(preview.settings.maxGap,.5);
 assert.equal(preview.settings.repair,true);
 assert.equal(preview.settings.removeSpikes,true);
 assert.deepEqual(run('info').tracking_review,before);
 assert.equal(preview.summary.healed,13);
 run('apply_tracking_review',{box:1,height:1});
 assert.equal(rows(run)[100][7],'interpolated_spike');
 assert.equal(rows(run)[200][7],'interpolated_missing');
 assert.equal(rows(run)[209][7],'interpolated_missing');
 const audit=JSON.parse(run('audit')).settings.tracking_review;
 assert.equal(audit.maxSpeed,50);assert.equal(audit.maxGap,.5);assert.equal(audit.repair,true);
});
