'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {compute,values,logAxis,unlogAxis,medianShape,estimatedQC,plotAxes,decileGrid}=require('../qc-pca.js');
function entry(name,[peak,overlap],total=90,shape=.5) {
 return {name,score:{value:total,peakFeatures:{shape},factors:[{key:'peak_quality',value:peak},{key:'reference_overlap',value:overlap}]}};
}
const near=(a,b,tol=1e-9)=>assert.ok(Math.abs(a-b)<tol,a+' != '+b);
test('QC plot uses measured excess and absolute reference overlap, not bounded points',()=>{
 const rows=[entry('a',[8,-.2]),entry('b',[20,.2],30),entry('c',[-1,0])];
 const p=compute(rows);
 assert.equal(p.error,null);assert.equal(p.n,3);
 assert.deepEqual(p.points.map(x=>[x.overlap,x.peak,x.score]),[[.2,8,90],[.2,20,30],[0,-1,90]]);
 assert.deepEqual(values(rows[0].score),[.2,8]);
 assert.equal(compute([rows[0]]).n,1);
 assert.equal(compute([rows[0],rows[0]]).n,2);
});
test('missing or invalid scores are omitted while zero is measured',()=>{
 const a=entry('zero',[0,0],0);
 const p=compute([a,{name:'missing',score:null},{...a,score:{...a.score,reason:'flat'}},entry('bad',[NaN,0])]);
 assert.equal(p.skipped,3);assert.equal(p.points[0].entryIndex,0);
 assert.ok(compute([]).error);
});
test('log-like axes are reversible including zero and negative excess; contours follow 70/30 formula',()=>{
 for(const k of [.01,1])for(const x of [-20,-.3,0,.001,.4,50])near(unlogAxis(logAxis(x,k),k),x);
 const rows=[entry('a',[12,-.05],100,1),entry('b',[3,.45],50,0)];
 near(medianShape(rows),.5);
 near(estimatedQC(.05,6,1),100);
 near(estimatedQC(-.05,6,1),100);
 near(estimatedQC(.85,0,0),0);
 near(estimatedQC(.45,3,.5),46.5);
 const axes=plotAxes(compute(rows).points),g=decileGrid(axes,.5);
 assert.ok(axes.xTicks.ticktext.includes('0'));
 assert.equal(g.z.length,g.y.length);
 for(let i=0;i<g.y.length;i+=15)for(let j=0;j<g.x.length;j+=15){
  near(g.z[i][j],estimatedQC(Math.max(0,unlogAxis(g.x[j],.01)),unlogAxis(g.y[i],1),.5));
 }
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

test('QC plot shares the pooled first-15-minute Z range and ignores later samples',()=>{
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

test('QC plot hover and click update a fixed preview, even after unscored rows were omitted',async()=>{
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
    const rows=[entry('first',[1,.1],60),{name:'omitted',score:null},
      entry('second',[2,.1],75),entry('third',[3,.4],85),entry('fourth',[4,.3],95)];
    for(const r of rows)if(r.score)r.waveform={x:Array.from({length:121},(_,i)=>(i-60)/20),y:Array(121).fill(r.score.value/10),n:10};
    open(rows,'Test');
    await Promise.resolve();
    assert.equal(plotted[0].type,'contour');
    assert.equal(plotted[0].contours.size,10);
    assert.equal(plotted[1].hoverinfo,'none');
    assert.equal(plotted[1].x.length,4);
    assert.equal(node('qcPlotFilename').textContent,'first');
    node('qcPlotPlot').listeners.plotly_hover({points:[{curveNumber:1,pointNumber:1}]});
    assert.equal(node('qcPlotFilename').textContent,'second');
    node('qcPlotPlot').listeners.plotly_click({points:[{curveNumber:1,pointNumber:3}]});
    assert.equal(node('qcPlotFilename').textContent,'fourth');
  } finally { Object.assign(globalThis,old); }
});

test('batch QC plot waits for all recordings, including a paused queue and failed files',()=>{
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
    assert.equal(node('qcPlotPlot').hidden,true);
    assert.equal(node('qcPlotWait').hidden,false);
    assert.match(node('qcPlotNote').textContent,/all recordings/);
    assert.equal(node('qcPlotWaitProgress').value,1);
    assert.equal(opened,0);
    owner.rows[1].state='done';owner.paused=true;
    assert.equal(waiting.update(),true);
    assert.equal(node('qcPlotWaitCount').textContent,'Paused · 2 / 3 recordings processed');
    assert.equal(node('qcPlotResume').hidden,false);
    node('qcPlotResume').onclick();
    assert.equal(node('qcPlotResume').hidden,true);
    assert.equal(opened,0);
    owner.rows[2]={state:'done',data:{errors:['Invalid CSV']}};
    assert.equal(waiting.update(),false);
    assert.equal(node('qcPlotWait').hidden,true);
    assert.equal(opened,1);
    assert.equal(waiting.update(),false);
    assert.equal(opened,1);
  } finally {globalThis.document=old;}
});

test('closing the waiting QC plot dialog or replacing a batch cancels its pending plot',()=>{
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
    node('qcPlotDialog').close();
    owner.rows[0].state='done';
    assert.equal(first.update(),false);
    assert.equal(opened,0);
    owner.rows[0].state='waiting';
    const second=waitForBatch(owner,()=>opened++,()=>{});
    second.cancel();
    owner.rows[0].state='done';
    assert.equal(second.update(),false);
    assert.equal(node('qcPlotDialog').open,false);
    assert.equal(opened,0);
  } finally {globalThis.document=old;}
});

test('batch QC plot waits for a recording outside the search filter and then uses current results',()=>{
  const fs=require('node:fs'),vm=require('node:vm');
  const source=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
  const start=source.indexOf('function openBatchQCPlot('),end=source.indexOf("$('batchQCPlot').onclick",start);
  const row=(path,state)=>({record:{path},state,data:{quality:[]}});
  const matching=row('match.csv','done'),hidden=row('hidden.csv','running');
  const excluded={...row('excluded.csv','running'),sliceIncluded:false};
  const owner={rows:[matching,hidden,excluded]};
  let pending,opened=null,orderCalls=0;
  const ctx=vm.createContext({batch:owner,batchIncludedRows:()=>owner.rows.filter(r=>r.sliceIncluded!==false),batchOrder:()=>{orderCalls++;return [matching];},
    FPVizQCPlot:{waitForBatch:(batch,ready)=>{assert.deepEqual(batch.rows,[matching,hidden]);pending=ready;return {};},
      open:(entries,scope)=>{opened={entries,scope};},batchPreview:()=>null}
  });
  vm.runInContext(source.slice(start,end)+'\nopenBatchQCPlot();',ctx);
  assert.equal(orderCalls,0);assert.equal(opened,null);
  matching.data.quality=[{id:'CH1',score:{value:90}}];
  hidden.state='done';
  pending();
  assert.equal(orderCalls,1);
  assert.equal(opened.entries.length,1);
  assert.equal(opened.entries[0].score.value,90);
  assert.equal(opened.scope,'Included recordings');
});

