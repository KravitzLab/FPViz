'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
class Node {
  constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.dataset={};this.style={setProperty(k,v){this[k]=v;}};this.namespaceURI='svg';}
  setAttribute(k,v){this.attrs[k]=String(v);}
  append(...items){this.children.push(...items);}
}
const el=(tag,cls,text)=>Object.assign(new Node(tag),{className:cls,textContent:text});
const FPVizEngine=require('../engine.js');
const ctx=vm.createContext({el,FPVizEngine,document:{createElementNS:(_,tag)=>new Node(tag)},formatPeakTime:t=>String(t)});
vm.runInContext(html.slice(html.indexOf('function rawQualityFactors('),html.indexOf('function qualityReviewColumn('))+
  html.slice(html.indexOf('function formatQCTime('),html.indexOf('// Lightweight, static miniatures')),ctx);
test('two scored components round together; review flags never create deductions',()=>{
 const factors=[{key:'peak_quality',label:'Peak quality',weight:70,value:4,quality:90,points:63.6},{key:'reference_overlap',label:'Residual reference overlap',weight:30,value:.25,quality:80,points:23.6}];
 const score={value:87,factors,review:{flags:[{key:'missing_events'}]}};
 assert.deepEqual(Array.from(ctx.orderedQualityFactors(score),f=>f.weight),[70,30]);
 const rounded=factors.map(f=>ctx.qualityRoundedPoints(score,f));
 assert.equal(rounded.reduce((a,b)=>a+b,0),87);
 const list=ctx.qualityLosses(score);
 assert.equal(list.children.length,2);
 assert.deepEqual(list.children.map(row=>row.children[0].textContent),['Peak quality','Reference overlap']);
 assert.equal(list.children.reduce((n,row)=>n+Number(row.children[1].textContent.replace('−','')),0),13);
 assert.equal(ctx.qualityLosses({value:null,reason:'Too short'}).children[0].textContent,'Too short');
 assert.equal(ctx.qualityRoundedPoints(score,{points:null}),null);
 assert.equal(ctx.qualityValue(4.123,'peak_quality'),'4.12×');
 assert.equal(ctx.qualityValue(-.1234,'reference_overlap'),'-0.123');
});
test('trend retains the QC scale and original clock; short recordings stay unscored',()=>{
 const empty=ctx.qualityTrend([]).children[0];
 assert.ok(empty.children.some(x=>x.textContent===100));
 assert.ok(empty.children.some(x=>x.textContent===0));
 assert.ok(empty.children.some(x=>x.textContent==='No 5-min window'));
 const one=ctx.qualityTrend([{start:0,end:300,score:{value:78}}]).children[0];
 assert.ok(one.children.some(x=>x.tag==='circle'&&Number.isFinite(parseFloat(x.attrs.cx))));
 assert.ok(one.children.some(x=>x.textContent==='00:05'));
});
test('mirrored corrected peak and dip densities use the same magnitude and density scale',()=>{
  vm.runInContext(html.slice(html.indexOf('function qualityPeakDensities('),html.indexOf('function qualityStability(')),ctx);
  const factor={key:'peaks',value:2,weight:45,points:20,strong:6};
  const peaks={values:[1,2,4],count:3,median:2,max:4},dips={values:[2,3,8],count:3,median:3,max:8};
  const display=FPVizEngine.qualityPeakDisplay(peaks.values,dips.values);
  const channel={plots:{prominenceDistribution:{peaks,dips,display}},signal_color:'#38ad86'};
  const density=ctx.qualityPeakDensities(peaks,dips,display);
  assert.equal(density.max,8);
  assert.ok(density.peak>0 && density.bandwidth>0);
  assert.equal(density.up.length,density.grid.length);
  assert.equal(density.down.length,density.grid.length);
  const area=values=>values.reduce((sum,v,i)=>sum+(i?(v+values[i-1])*.5*(density.grid[i]-density.grid[i-1]):0),0);
  assert.ok(Math.abs(area(density.up)-1)<.01);
  assert.ok(area(density.down)>.7 && area(density.down)<1);
  assert.equal(density.upCounts.reduce((a,b)=>a+b,0),3);
  assert.equal(density.downCounts.reduce((a,b)=>a+b,0),3);
  assert.equal(density.exact,true);
  const single={values:[0],count:1,median:0,max:0}, identical=ctx.qualityPeakDensities(single,single);
  assert.deepEqual(identical.up,identical.down);
  assert.ok(identical.up.every(Number.isFinite));
});
test('retired adaptive cleanup controls are absent; QC noise diagnostic remains',()=>{
  assert.doesNotMatch(html,/id="(?:adaptiveCleanup|adaptiveCutoff|spectralAdaptive|spectralAdaptiveCutoff)"/);
  assert.match(html,/plots\.adaptiveNoise/);
  assert.match(html,/id="spectralHighOn"/);
});

test('shared robust limit retains exact visible counts and reports off-scale tails',()=>{
  const a=[...Array(100).fill(3),1000], b=[...Array(100).fill(2),999];
  const d=FPVizEngine.qualityPeakDisplay(a,b);
  assert.equal(d.max,3);
  assert.ok(d.min<=2&&d.min>0);
  assert.equal(d.min+24*d.width,d.max);
  assert.equal(d.upOutside,1);assert.equal(d.downOutside,1);
  const up={count:a.length,values:[3]},down={count:b.length,values:[2]};
  const density=ctx.qualityPeakDensities(up,down,d);
  for(const bars of [density.upBars,density.downBars])assert.ok(Math.abs(bars.reduce((s,v)=>s+v,0)*d.width-100/101)<1e-10);
  assert.ok(d.up.every(Number.isFinite)&&d.down.every(Number.isFinite));
  const none=FPVizEngine.qualityPeakDisplay([],[]);
  assert.equal(none.max,1);
  assert.equal(none.min,0);assert.equal(none.up.length,0);assert.equal(none.down.length,0);
  assert.equal(none.upCounts.reduce((a,b)=>a+b,0),0);
});

test('zoom uses a shared magnitude window, marks both tails and does not clip density maxima',()=>{
  const up=[.1,...Array(98).fill(3),100],down=[.2,...Array(98).fill(2.2),120];
  const d=FPVizEngine.qualityPeakDisplay(up,down);
  assert.ok(d.min>0&&d.max<6);
  assert.equal(d.upBelow,1);assert.equal(d.downBelow,1);
  assert.equal(d.upAbove,1);assert.equal(d.downAbove,1);
  for(const [counts,n] of [[d.upCounts,d.upOutside],[d.downCounts,d.downOutside]])assert.equal(counts.reduce((a,b)=>a+b,0)+n,100);
});

test('current waveform uses the actual scored excursions, AU axis and quiet noise band',()=>{
 const f={noise:.5,positive:3,negative:1,ratio:1.5,excess:4,waveforms:{time:[-2,-1,0,1,2],positive:[0,1,3,2,0],negative:[0,-.2,-1,-.3,0]}};
 const factor={key:'peak_quality',value:4,weight:70,points:45};
 const fig=ctx.qualityMini(factor,{score:{peakFeatures:f},plots:{},signal_color:'#38ad86'});
 const svg=fig.children[0];
 assert.match(svg.attrs['aria-label'],/fluorescence units/);
 assert.ok(svg.children.some(n=>n.textContent==='Fluorescence (AU)'));
 assert.equal(svg.children.filter(n=>n.tag==='polyline'&&n.attrs['stroke-width']==='1.65').length,2);
 assert.ok(svg.children.some(n=>n.tag==='rect'&&+n.attrs.height>0));
 assert.match(fig.title,/Positive excess 4.00× noise/);
});
