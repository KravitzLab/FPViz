'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
class Node {
  constructor(tag){this.tag=tag;this.children=[];this.attrs={};this.dataset={};this.namespaceURI='svg';}
  setAttribute(k,v){this.attrs[k]=String(v);}
  append(...items){this.children.push(...items);}
}
const el=(tag,cls,text)=>Object.assign(new Node(tag),{className:cls,textContent:text});
const ctx=vm.createContext({el,document:{createElementNS:(_,tag)=>new Node(tag)},formatPeakTime:t=>String(t)});
vm.runInContext(html.slice(html.indexOf('function qualityLossRows('),html.indexOf('function qualityScoreHelp('))+
  html.slice(html.indexOf('function qualityTrend('),html.indexOf('// Lightweight, static miniatures')),ctx);
test('tile lists every check in fixed order, including zero deductions',()=>{
  const rows=ctx.qualityLossRows({value:90,losses:[{reason:'Small peaks',points:10}]});
  assert.equal(rows.length,7);
  assert.deepEqual(Array.from(rows,x=>x.points),[10,0,0,0,0,0,0]);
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

test('all artifact deductions use one concise, clickable Artifacts row',()=>{
  for(const reason of ['Flagged artifacts','UV peak overlap','Extreme excursion']){
    const score={value:94,losses:[{reason,points:6}],artifact:{extremeRatio:9.7,coincident:5,peaks:20,flaggedFraction:.03}};
    const list=ctx.qualityLosses(score,()=>{},true);
    assert.equal(list.children.length,7);
    assert.equal(list.children[6].children[0].textContent,'Artifacts');
    assert.equal(list.children[6].children[0].tag,'button');
    assert.equal(list.children[6].children[1].textContent,'−6');
  }
});
