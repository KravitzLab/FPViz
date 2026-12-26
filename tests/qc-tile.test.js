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
vm.runInContext(html.slice(html.indexOf('function qualityLossRows('),html.indexOf('function qualityScoreHelp('))+
  html.slice(html.indexOf('function qualityTrend('),html.indexOf('// Lightweight, static miniatures')),ctx);
test('tile lists every check in fixed order, including zero deductions',()=>{
  const rows=ctx.qualityLossRows({value:90,losses:[{reason:'Small peaks',points:10}]});
  assert.equal(rows.length,3);
  assert.deepEqual(Array.from(rows,x=>x.points),[10,0,0]);
  const list=ctx.qualityLosses({value:90,losses:[{reason:'Small peaks',points:10}]});
  assert.equal(list.children[0].dataset.severity,'high');
  assert.equal(list.children[1].children[1].textContent,'−0');
  assert.equal(list.children[1].dataset.severity,'none');
  assert.ok(ctx.qualityLossRows({value:null,losses:[]}).every(x=>x.points===null));
});
test('trend retains the numeric scale without a redundant axis label and handles short recordings',()=>{
  const empty=ctx.qualityTrend([]);
  assert.ok(!empty.children[0].children.some(x=>x.textContent==='QC'));
  assert.ok(empty.children[0].children.some(x=>x.textContent===100));
  assert.ok(empty.children[0].children.some(x=>x.textContent===0));
  assert.ok(empty.children[0].children.some(x=>x.textContent==='No 5-min window'));
  const single=ctx.qualityTrend([{start:0,end:300,score:{value:78}}]);
  const circle=single.children[0].children.find(x=>x.tag==='circle');
  assert.ok(Number.isFinite(Number(circle.attrs.cx)));
  assert.ok(Number.isFinite(Number(circle.attrs.cy)));
  assert.ok(single.children[0].children.some(x=>x.textContent==='300'));
});

test('overlapping caps have one concise clickable cap row',()=>{
  const score={value:49,base:90,losses:[{reason:'QC cap',points:41}],caps:[{reason:'Artifacts',limit:59},{reason:'Reference coupling',limit:49}]};
  const list=ctx.qualityLosses(score,()=>{},true);
  assert.equal(list.children.length,4);
  assert.equal(list.children[3].children[0].textContent,'QC cap');
  assert.equal(list.children[3].children[0].tag,'button');
  assert.equal(list.children[3].children[1].textContent,'−41');
});

test('three displayed criteria preserve all component points and combine peak losses',()=>{
  vm.runInContext(html.slice(html.indexOf('const qualityDisplayOrder='),html.indexOf('function qualityLossRows(')),ctx);
  const score={value:63,factors:[
    {key:'transient_z',value:2.5,weight:40,points:12},
    {key:'peak_dominance',value:0.12,weight:5,points:4},
    {key:'low_fraction',weight:40,points:34},
    {key:'reference_r',weight:15,points:13}
  ],losses:[{reason:'Small peaks',points:28},{reason:'Peak dominance',points:1},{reason:'Fast noise',points:6},{reason:'Reference overlap',points:2}]};
  const grouped=ctx.orderedQualityFactors(score);
  assert.deepEqual(Array.from(grouped,f=>f.label),['Peaks','Noise','Reference overlap']);
  assert.deepEqual(Array.from(grouped,f=>f.weight),[45,40,15]);
  assert.equal(grouped[0].points,16);assert.equal(grouped[0].value,2.5);
  assert.equal(grouped.reduce((n,f)=>n+f.points,0),63);
  assert.deepEqual(Array.from(ctx.qualityLossRows(score),f=>f.points),[29,6,2]);
  assert.equal(score.factors.length,4);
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
  const fig=ctx.qualityMini(factor,channel),svg=fig.children.find(x=>x.tag==='svg');
  const [positive,chart,negative]=fig.children;
  assert.equal(chart,svg);
  assert.match(positive.className,/qc-peak-label/);
  assert.equal(negative.tag,'figcaption');
  assert.equal(negative.className,'qc-peak-label');
  assert.equal(positive.children.length,1);
  assert.equal(negative.children.length,1);
  assert.equal(positive.children[0].children[0].textContent,'↑ 3 · 2.0 Z');
  assert.equal(negative.children[0].children[0].textContent,'↓ 3 · 3.0 Z');
  assert.equal(positive.children[0].style.color,'#38ad86');
  assert.equal(negative.children[0].style.color,'var(--danger)');
  assert.ok(Number(positive.style['--peak-anchor'])<Number(negative.style['--peak-anchor']));
  assert.match(fig.title,/outside the visible range/);
  assert.match(fig.title,/0–8 Z/);
  const paths=svg.children.filter(x=>x.tag==='path');
  assert.equal(paths.length,2);
  for(const [i,p] of paths.entries()) {
    assert.match(p.attrs.d,/^M2\.00,/);
    assert.match(p.attrs.d,/L198\.00,[0-9.]+$/);
    const points=Array.from(p.attrs.d.matchAll(/[ML]([0-9.]+),([0-9.]+)/g),m=>[+m[1],+m[2]]);
    assert.ok(points.every(([x,y])=>x>=2&&x<=198&&(i===0?y<=28:y>=28)));
  }
  assert.match(fig.attrs['aria-label'],/Mirrored histograms and kernel density/);
  const bars=svg.children.filter(x=>x.tag==='rect');
  assert.equal(bars.length,6);
  assert.equal(bars.filter(b=>+b.attrs.y<28).length,3);
  assert.equal(bars.filter(b=>+b.attrs.y===28).length,3);
  assert.ok(bars.every(b=>+b.attrs.height>0));
  assert.match(fig.attrs['aria-label'],/median 2.0 Z; 3 downward dips, median 3.0 Z/);
  const empty=ctx.qualityMini(factor,{...channel,plots:{prominenceDistribution:{peaks:{values:[],count:0,median:null,max:0},dips}}});
  assert.match(empty.attrs['aria-label'],/0 upward peaks/);
  assert.equal(empty.children.find(x=>x.tag==='svg').children.filter(x=>x.tag==='path').length,1);
  const legacy=ctx.qualityMini(factor,{...channel,plots:{amplitude:[1,2,4],amplitudeCount:3}});
  assert.match(legacy.attrs['aria-label'],/negative dip distribution unavailable/);
  assert.match(legacy.attrs['aria-label'],/sampled legacy event subset/);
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
  const channel={plots:{prominenceDistribution:{peaks:{values:up,count:100,median:3},dips:{values:down,count:100,median:2.2},display:d}},signal_color:'#38ad86'};
  const fig=ctx.qualityMini({key:'peaks',value:3},channel),svg=fig.children.find(x=>x.tag==='svg');
  assert.equal(svg.children.filter(x=>x.tag==='line'&&x.attrs['stroke-dasharray']==='3 3').length,0);
  const bars=svg.children.filter(x=>x.tag==='rect');
  assert.ok(bars.every(b=>+b.attrs.y>=1.5&&+b.attrs.y+ +b.attrs.height<=54.5+1e-8));
  assert.ok(bars.some(b=>Math.abs(+b.attrs.height-26.5)<1e-8));
});
