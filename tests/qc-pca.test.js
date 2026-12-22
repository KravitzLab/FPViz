'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {compute,values,eigen}=require('../qc-pca.js');
const keys=['transient_z','decay_rise','peak_dominance','low_fraction','reference_r'];
function entry(name,x,total=90,stability=0,artifact=0) {
  return {name,score:{value:total,factors:keys.map((key,i)=>({key,value:x[i]})),
    stability:{deduction:stability},artifact:{deduction:artifact}}};
}
const near=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b);
const avg=x=>x.reduce((s,v)=>s+v,0)/x.length;
const covariance=(a,b)=>a.reduce((s,v,i)=>s+(v-avg(a))*(b[i]-avg(b)),0)/(a.length-1);
test('Jacobi eigensolver returns orthogonal eigenvectors and reconstructs covariance',()=>{
  const matrix=[[1,.5,.2],[.5,1,.3],[.2,.3,1]],e=eigen(matrix);
  near(e.reduce((s,x)=>s+x.value,0),3);
  for(let i=0;i<3;i++)for(let j=0;j<3;j++){
    near(e[i].vector.reduce((s,x,k)=>s+x*e[j].vector[k],0),+(i===j));
    near(e.reduce((s,x)=>s+x.value*x.vector[i]*x.vector[j],0),matrix[i][j]);
  }
});
test('PCA standardizes factors, drops constants, and returns explained variance and correlation loadings',()=>{
  const rows=[entry('a',[1,10,0,.8,-.1]),entry('b',[2,10,0,.8,.1]),entry('c',[3,40,0,.8,-.1]),entry('d',[4,30,0,.8,.1])];
  const p=compute(rows);
  assert.equal(p.error,undefined);assert.equal(p.n,4);assert.equal(p.dropped.length,5);
  near(p.variance[0]+p.variance[1],1);
  const pc1=p.points.map(x=>x.pc1),pc2=p.points.map(x=>x.pc2);
  near(avg(pc1),0);near(avg(pc2),0);near(covariance(pc1,pc2),0);
  near(covariance(pc1,pc1),p.variance[0]*2);
  near(covariance(pc2,pc2),p.variance[1]*2);
  for(const l of p.loadings){
    const raw=rows.map(r=>r.score.factors.find(f=>f.key===l.key).value);
    near(l.pc1,covariance(raw,pc1)/Math.sqrt(covariance(raw,raw)*covariance(pc1,pc1)));
    near(l.pc2,covariance(raw,pc2)/Math.sqrt(covariance(raw,raw)*covariance(pc2,pc2)));
  }
});
test('absolute reference overlap and penalty scores are used, but total only colors dots',()=>{
  const rows=Array.from({length:12},(_,i)=>entry('r'+i,[1+i%4,.5+i%3,i*.02,.5+(i%2)*.2,-.01*(i%5)],90,i%5,i%7));
  const p=compute(rows);
  assert.equal(p.loadings.length,7);
  assert.equal(values(rows[1].score)[4],.01);
  const q=compute(rows.map(r=>({...r,score:{...r.score,value:12}})));
  assert.deepEqual(q.loadings,p.loadings);
  assert.deepEqual(q.points.map(x=>[x.pc1,x.pc2]),p.points.map(x=>[x.pc1,x.pc2]));
});
test('missing and flat channels are omitted, and low rank does not fabricate PC2',()=>{
  const rows=[entry('a',[1,2,3,4,5]),entry('b',[2,4,6,8,10]),entry('c',[3,6,9,12,15])];
  const p=compute([...rows,{name:'missing',score:null},{name:'flat',score:{...rows[0].score,reason:'flat',value:0}}]);
  assert.equal(p.skipped,2);assert.match(p.error,/one independent direction/);
  assert.match(compute(rows.slice(0,2)).error,/three scored/);
  assert.match(compute(Array(3).fill(rows[0])).error,/two varying/);
});

test('batch preview selects the corresponding channel and never substitutes a long recording envelope',()=>{
  const {batchPreview}=require('../qc-pca.js');
  const series=(y)=>({x:[10,11],y:[y,y]});
  const data={info:{raw_first:10,last:1000,channels:[{id:'CH1'},{id:'CH2'}]},
    norm:[{series:[series(100)]},{series:[series(200)]}],
    reportWindows:{900:[{series:[series(1)]},{series:[series(2)]}]},
    quality:[{id:'CH2',flagged:[{start:20,end:21}]}]};
  assert.equal(batchPreview(data,'CH2').series.y[0],2);
  assert.equal(batchPreview(data,'CH2').flags.length,1);
  delete data.reportWindows[900];
  assert.equal(batchPreview(data,'CH2').series,undefined);
  data.info.last=200;
  assert.equal(batchPreview(data,'CH2').series.y[0],200);
});

test('trace columns preserve positive and negative extrema, gaps, and the fixed 0–15 minute span',()=>{
  const {previewColumns}=require('../qc-pca.js');
  const p=previewColumns({start:100,series:{x:[100,100.1,101,NaN,250,1000,1001],y:[2,20,-8,NaN,9,4,1e6]}},900);
  assert.equal(p.high[0],20);assert.equal(p.low[0],2);assert.equal(p.low[1],-8);
  assert.equal(p.low[2],Infinity);assert.equal(p.high[150],9);
  assert.equal(p.high[899],4);assert.equal(p.max,20);
  const q=previewColumns({start:100,series:{envelope:{start:100,end:250,low:[-2,Infinity,5],high:[10,-Infinity,12]}}},900);
  assert.equal(q.high[0],10);assert.equal(q.low[75],Infinity);assert.equal(q.high[150],12);
  assert.equal(q.high[899],-Infinity);
});

test('source samples connect even across empty display pixels, but gaps and run changes do not',()=>{
  const {visitPreview}=require('../qc-pca.js');
  const collect=series=>{const out=[];visitPreview({start:100,series},(t,a,b,join)=>out.push([t,a,b,join]));return out;};
  assert.deepEqual(collect({x:[100,105,NaN,120,125,130,1001],y:[1,2,NaN,3,4,5,99],runs:[0,0,0,1,1,2,2]}),
    [[100,1,1,false],[105,2,2,true],[120,3,3,false],[125,4,4,true],[130,5,5,false]]);
  assert.deepEqual(collect({envelope:{start:100,end:500,low:[0,1,Infinity,3,4],high:[2,3,-Infinity,5,6]}}),
    [[100,0,2,false],[200,1,3,true],[400,3,5,false],[500,4,6,true]]);
});

test('PCA shares the pooled first-15-minute Z range and ignores later samples',()=>{
  const engine=require('../engine.js'),batch=require('../batch.js');
  const {correctedPreview,sharedPreviewRange}=require('../qc-pca.js');
  const time=Float64Array.from({length:1001},(_,i)=>i);
  const a=correctedPreview({corrected:{time,z:Float64Array.from(time,t=>t>900?1e6:Math.sin(t)),runs:new Uint32Array(1001)}},0);
  const b=correctedPreview({corrected:{time,z:Float64Array.from(time,t=>t>900?-1e6:5*Math.cos(t)),runs:new Uint32Array(1001)}},0);
  assert.equal(a.series.y.length,901);
  assert.equal(a.series.limits.distribution.count,901);
  const range=sharedPreviewRange([a,b]);
  assert.deepEqual(range,batch.sharedSeriesScale([a.series,b.series]));
  assert.ok(range[0]<-4&&range[1]>4&&range[0]>-6&&range[1]<6);
  assert.notDeepEqual(range,sharedPreviewRange([a]));
});

test('PCA hover and click update a fixed preview, even after unscored rows were omitted',async()=>{
  const {open}=require('../qc-pca.js');
  class Node {
    constructor(){this.children=[];this.dataset={};this.listeners={};this.clientWidth=0;this.clientHeight=0;}
    append(...nodes){this.children.push(...nodes);}
    replaceChildren(){this.children=[];}
    addEventListener(key,fn){this.listeners[key]=fn;}
    showModal(){this.open=true;}
    on(key,fn){this.listeners[key]=fn;}
  }
  const nodes=new Map(), node=id=>{if(!nodes.has(id))nodes.set(id,new Node());return nodes.get(id);};
  const old={document:globalThis.document,Plotly:globalThis.Plotly,getComputedStyle:globalThis.getComputedStyle};
  let plotted;const plots=new Map();
  globalThis.document={getElementById:node,createElement:()=>new Node(),documentElement:{}};
  globalThis.getComputedStyle=()=>({getPropertyValue:()=> '#aaa'});
  globalThis.Plotly={purge:()=>{},newPlot:(chart,traces,layout)=>{plotted=traces;plots.set(chart,{traces,layout});return Promise.resolve();}};
  try {
    const rows=[entry('first',[1,10,0,.8,.1],60),{name:'omitted',score:null},
      entry('second',[2,10,0,.8,.1],75),entry('third',[3,40,0,.8,.1],85),entry('fourth',[4,30,0,.8,.1],95)];
    for(const r of rows)if(r.score)r.waveform={x:Array.from({length:121},(_,i)=>(i-60)/20),y:Array(121).fill(r.score.value/10),n:10};
    open(rows,'Test');
    await Promise.resolve();
    assert.equal(plots.get(node('qcPCAWaveforms')).traces.length,4);
    assert.ok(plots.get(node('qcPCAPlot')).layout.shapes.length>0);
    assert.equal(plotted[0].hoverinfo,'none');
    assert.equal(plotted[0].hovertemplate,undefined);
    assert.equal(node('qcPCAFilename').textContent,'first');
    node('qcPCAPlot').listeners.plotly_hover({points:[{curveNumber:0,pointNumber:1}]});
    assert.equal(node('qcPCAFilename').textContent,'second');
    node('qcPCAPlot').listeners.plotly_click({points:[{curveNumber:0,pointNumber:3}]});
    assert.equal(node('qcPCAFilename').textContent,'fourth');
  } finally { Object.assign(globalThis,old); }
});

test('batch PCA waits for all recordings, including a paused queue and failed files',()=>{
  const {waitForBatch}=require('../qc-pca.js');
  const nodes=new Map(),node=id=>{
    if(!nodes.has(id))nodes.set(id,{hidden:false,open:false,showModal(){this.open=true;},close(){this.open=false;}});
    return nodes.get(id);
  };
  const old=globalThis.document;
  globalThis.document={getElementById:node};
  try {
    const owner={paused:false,rows:[{state:'done'},{state:'running'},{state:'waiting'}]};
    let opened=0;
    const waiting=waitForBatch(owner,()=>opened++,()=>{owner.paused=false;waiting.update();});
    assert.equal(node('qcPCAPlot').hidden,true);
    assert.equal(node('qcPCAWait').hidden,false);
    assert.match(node('qcPCANote').textContent,/all recordings/);
    assert.equal(node('qcPCAWaitProgress').value,1);
    assert.equal(opened,0);
    owner.rows[1].state='done';owner.paused=true;
    assert.equal(waiting.update(),true);
    assert.equal(node('qcPCAWaitCount').textContent,'Paused · 2 / 3 recordings processed');
    assert.equal(node('qcPCAResume').hidden,false);
    node('qcPCAResume').onclick();
    assert.equal(node('qcPCAResume').hidden,true);
    assert.equal(opened,0);
    owner.rows[2]={state:'done',data:{errors:['Invalid CSV']}};
    assert.equal(waiting.update(),false);
    assert.equal(node('qcPCAWait').hidden,true);
    assert.equal(opened,1);
    assert.equal(waiting.update(),false);
    assert.equal(opened,1);
  } finally {globalThis.document=old;}
});

test('closing the waiting PCA dialog or replacing a batch cancels its pending plot',()=>{
  const {waitForBatch}=require('../qc-pca.js');
  const nodes=new Map(),node=id=>{
    if(!nodes.has(id))nodes.set(id,{open:false,showModal(){this.open=true;},close(){this.open=false;}});
    return nodes.get(id);
  };
  const old=globalThis.document;
  globalThis.document={getElementById:node};
  try {
    const owner={rows:[{state:'running'}]};
    let opened=0;
    const first=waitForBatch(owner,()=>opened++,()=>{});
    node('qcPCADialog').close();
    owner.rows[0].state='done';
    assert.equal(first.update(),false);
    assert.equal(opened,0);
    owner.rows[0].state='waiting';
    const second=waitForBatch(owner,()=>opened++,()=>{});
    second.cancel();
    owner.rows[0].state='done';
    assert.equal(second.update(),false);
    assert.equal(node('qcPCADialog').open,false);
    assert.equal(opened,0);
  } finally {globalThis.document=old;}
});

test('batch PCA waits for a recording outside the search filter and then uses current results',()=>{
  const fs=require('node:fs'),vm=require('node:vm');
  const source=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
  const start=source.indexOf('function openBatchPCA('),end=source.indexOf("$('batchPCA').onclick",start);
  const row=(path,state)=>({record:{path},state,data:{quality:[]}});
  const matching=row('match.csv','done'),hidden=row('hidden.csv','running');
  const owner={rows:[matching,hidden]};
  let pending,opened=null,orderCalls=0;
  const ctx=vm.createContext({batch:owner,batchOrder:()=>{orderCalls++;return [matching];},
    FPVizQCPCA:{waitForBatch:(batch,ready)=>{assert.equal(batch,owner);pending=ready;return {};},
      open:(entries,scope)=>{opened={entries,scope};},batchPreview:()=>null}
  });
  vm.runInContext(source.slice(start,end)+'\nopenBatchPCA();',ctx);
  assert.equal(orderCalls,0);assert.equal(opened,null);
  matching.data.quality=[{id:'CH1',score:{value:90}}];
  hidden.state='done';
  pending();
  assert.equal(orderCalls,1);
  assert.equal(opened.entries.length,1);
  assert.equal(opened.entries[0].score.value,90);
  assert.equal(opened.scope,'Matching recordings');
});

test('estimated score contours are fitted in PC coordinates and use only observed decade thresholds',()=>{
  const {scorePlane,scoreContours}=require('../qc-pca.js');
  const points=[[-2,-1],[-2,1],[2,-1],[2,1],[0,0]].map(([pc1,pc2])=>({pc1,pc2,score:75+8*pc1+4*pc2}));
  const fit=scorePlane(points);
  near(fit.a,8);near(fit.b,4);near(fit.c,75);near(fit.r2,1);
  const {lines}=scoreContours(points,[-3,3],[-2,2]);
  assert.deepEqual(lines.map(l=>l.level),[60,70,80,90]);
  for(const {level,from,to} of lines)for(const p of [from,to]){
    near(fit.a*p.x+fit.b*p.y+fit.c,level);
    assert.ok(p.x>=-3&&p.x<=3&&p.y>=-2&&p.y<=2);
  }
  assert.equal(scorePlane(points.map(p=>({...p,score:80}))),null);
});

test('score-bin transients use actual scores and equal channel weights rather than event counts',()=>{
  const {groupWaveforms}=require('../qc-pca.js');
  const wave=(amplitude,n)=>({x:Array.from({length:121},(_,i)=>(i-60)/20),y:Array(121).fill(amplitude),n});
  const entries=[{waveform:wave(2,1000)},{waveform:wave(8,5)},{waveform:wave(4,80)},{waveform:wave(1,12)},{}];
  const points=[{score:90,entryIndex:0},{score:100,entryIndex:1},{score:89,entryIndex:2},{score:60,entryIndex:3},{score:72,entryIndex:4}];
  const {groups,missing}=groupWaveforms(points,entries);
  assert.deepEqual(groups.map(g=>g.label),['90–100','80–89','60–69']);
  assert.equal(groups[0].channels,2);
  assert.equal(groups[0].peaks,1005);
  assert.equal(groups[0].y[60],5);
  assert.equal(groups[1].y[60],4);
  assert.equal(missing,1);
});
