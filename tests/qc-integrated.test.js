'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict');
const {integratedDiagnostics, integratedQualityScore}=require('../engine.js');
const metrics={peak_dominance:.075,low_fraction:.7,reference_r:.45,transient_z:3.5,scored_peaks:10,shape_peaks:10};
const guards={rate:10,seconds:300,irregular:0,flat:false,flatReference:false};
const legacy={value:70,stability:{deduction:0},artifact:{deduction:0}};
const clean={rawFraction:0,global:{lagFlag:false,nonlinearFlag:false},amplitudeRatio:1,localLagFraction:0,localNonlinearFraction:0};
const ideal={...metrics,peak_dominance:.15,low_fraction:.9,reference_r:.05,transient_z:6};
const score=(m=ideal,d=clean,l=legacy)=>integratedQualityScore(m,guards,d,l);
test('integrated weights are linear, round only once, and retain legacy eligibility',()=>{
  assert.equal(score(metrics).base,50);
  assert.equal(score().value,100);
  assert.equal(score({...ideal,shape_peaks:0}).value,null);
  assert.equal(score({...ideal,reference_r:null}).value,null);
  assert.equal(score({...ideal,reference_r:-.05}).base,100);
  assert.equal(score({...ideal,transient_z:1}).base,60);
});
test('caps are thresholded and non-additive, and never raise the base',()=>{
  assert.equal(score(ideal,{...clean,rawFraction:.00999}).value,100);
  assert.equal(score(ideal,{...clean,rawFraction:.01}).value,59);
  assert.equal(score(ideal,{...clean,global:{lagFlag:true}}).value,49);
  assert.equal(score(ideal,{...clean,localNonlinearFraction:.2}).value,49);
  assert.equal(score(ideal,{...clean,amplitudeRatio:.15}).value,49);
  assert.equal(score(ideal,clean,{...legacy,stability:{deduction:5}}).value,49);
  assert.equal(score(ideal,clean,{...legacy,artifact:{deduction:5}}).value,59);
  const mixed=score(ideal,{...clean,rawFraction:.03,amplitudeRatio:.1,localLagFraction:.4},{...legacy,artifact:{deduction:8}});
  assert.equal(mixed.value,49);assert.equal(mixed.caps.length,4);
  assert.equal(score({...ideal,low_fraction:0,transient_z:0}, {...clean,rawFraction:.02}).value,20);
});
function fixture(kind){
  const rate=12,n=rate*600, t=Float64Array.from({length:n},(_,i)=>i/rate), ids=new Uint32Array(n);
  let state=123;
  const rng=()=>{state=(1664525*state+1013904223)>>>0;return state/4294967296-.5;};
  const u=t.map(x=>Math.sin(x*2)+.5*Math.cos(x*.8)+.1*rng());
  const f=t.map((x,i)=>kind==='lag'?u[Math.max(0,i-18)]+.02*rng():
    kind==='nonlinear'?u[i]**2+.02*rng():kind==='local'?(x>180&&x<400?.015:1)*(Math.sin(x*1.4)+.2*rng()):Math.cos(x*1.37)+.2*rng());
  if(kind==='clip')for(let i=0;i<n;i++)f[i]=Math.min(.8,f[i]);
  if(kind==='freeze')f.fill(f[500],500,800);
  return integratedDiagnostics(f,u,t,ids,rate);
}
test('diagnostics detect rails, freezes, lagged and squared coupling and localized signal loss',()=>{
  assert.ok(fixture('clip').rawFraction>=.01);
  assert.ok(fixture('freeze').fluorescence.plateau>=.01);
  assert.ok(fixture('lag').global.lagFlag);
  assert.ok(fixture('nonlinear').global.nonlinearFlag);
  assert.ok(fixture('local').amplitudeRatio<=.15);
  assert.ok(fixture('clean').rawFraction<.01);
  assert.equal(fixture('clean').global.lagFlag,false);
});
test('plateaus and local windows cannot span a recording gap',()=>{
  const rate=10,n=1000,t=Float64Array.from({length:n},(_,i)=>i/rate+(i>=500?100:0)),ids=Uint32Array.from(t,(_,i)=>+(i>=500));
  const f=t.map((v,i)=>i>=498&&i<=502?100:Math.sin(v)),u=t.map(v=>Math.cos(v));
  const d=integratedDiagnostics(f,u,t,ids,rate);
  assert.equal(d.fluorescence.plateau,0);
  assert.equal(d.windowCount,0);
  assert.equal(d.amplitudeRatio,null);
});

test('batch export identifies the protocol, base, caps, and raw diagnostics',()=>{
  const {summaryCSV}=require('../batch.js');
  const q=score(ideal,{...clean,rawFraction:.02});
  const csv=summaryCSV([{index:0,record:{path:'sample.csv'},options:{percentile:25},data:{info:{channels:[{label:'CH1'}]},quality:[{score:q}]}}]);
  const [header,line]=csv.trim().split(/\r?\n/);
  const columns=header.split(','), values=line.split(',').map(s=>s.replace(/^"|"$/g,''));
  assert.equal(columns.length,values.length);
  const row=Object.fromEntries(columns.map((c,i)=>[c,values[i]]));
  assert.equal(row.QC,'59');assert.equal(row.QC_base,'100');
  assert.equal(row.QC_protocol,'integrated-v1');assert.equal(row.QC_caps,'Raw integrity: 59');
  assert.equal(row.Raw_repeat_or_rail_fraction,'0.02');
});

test('matched corrected peak and dip distributions preserve legacy diagnostics while current QC uses 70/30 components',()=>{
  const {createEngine}=require('../engine.js');
  const rows=['Time,Fluorescence,Isosbestic'];let seed=197;
  const rng=()=>{seed=(1664525*seed+1013904223)>>>0;return seed/4294967296-.5;};
  for(let i=0;i<9000;i++){
    const t=i/15,p=t%5.3,peak=(1-Math.exp(-p/.10))*Math.exp(-p/.55),sign=Math.floor(t/5.3)%2?1:-1;
    rows.push([t,1000+180*Math.exp(-t/220)+sign*35*peak+3*Math.sin(t*.71)+.8*rng(),
      600+70*Math.exp(-t/180)+1.8*Math.sin(t*.71)+.6*rng()].join(','));
  }
  const run=createEngine();run('load',{text:rows.join('\n'),unit:'s'});
  const report=run('quality_data')[0],{peaks,dips,display}=report.plots.prominenceDistribution;
  assert.equal(report.score.protocol,'peak-quality-workflow-70-30-v1');
  assert.equal(report.score.value,Math.round(report.score.factors.reduce((sum,f)=>sum+f.points,0)));
  assert.equal(report.score.peakFeatures.excess,Math.max(0,(report.score.peakFeatures.positive-report.score.peakFeatures.negative)/Math.max(report.score.peakFeatures.noise,1e-12)));
  assert.equal(peaks.count,56);assert.equal(dips.count,56);
  assert.equal(display.upCounts.reduce((s,v)=>s+v,0)+display.upOutside,peaks.count);
  assert.equal(display.downCounts.reduce((s,v)=>s+v,0)+display.downOutside,dips.count);
  assert.ok(display.max>=Math.max(peaks.median,dips.median)&&display.min<=Math.min(peaks.median,dips.median));
  assert.equal(peaks.count,report.plots.amplitudeCount);
  assert.equal(peaks.median,report.metrics.transient_z);
  assert.ok(Math.abs(peaks.median-dips.median)<.1);
  assert.deepEqual(report.score.factors.map(f=>f.weight),[70,30]);
  assert.equal(report.score.historicalScore.factors.length,4);
  assert.ok(peaks.max>=peaks.median&&dips.max>=dips.median);
});
