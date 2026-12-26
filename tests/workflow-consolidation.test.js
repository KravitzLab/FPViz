'use strict';
const {test}=require('node:test'), assert=require('node:assert/strict'), fs=require('node:fs'), vm=require('node:vm');
const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
const batch=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8');
const guide=fs.readFileSync(require.resolve('../guide.js'),'utf8');
test('top-level workflow removes Spectral Analysis but retains all filtering controls in Preprocessing',()=>{
  const nav=html.slice(html.indexOf('const tabs='),html.indexOf('const processingPlots='));
  assert.doesNotMatch(nav,/\['spectral',/);
  assert.match(nav,/\['filtering','Frequency filtering'\]/);
  const pane=html.slice(html.indexOf('<section class="section" id="processing">'),html.indexOf('<section class="section" id="quality">'));
  assert.match(pane,/<section id="filtering"/);
  for(const id of ['spectralLowOn','spectralLow','spectralLowValue','spectralHighOn','spectralHigh','spectralHighValue','spectralFilterState','spectralWarning','spectralZoomBar','spectralZoomRange','spectralPlots']){
    assert.equal(html.split('id="'+id+'"').length-1,1,id);
    assert.ok(pane.includes('id="'+id+'"'),id);
  }
  assert.doesNotMatch(html,/<section class="section" id="spectral"/);
  assert.doesNotMatch(html,/stage==='spectral'/);
  assert.match(html,/processingView==='filtering'\)return renderSpectral/);
  assert.match(html,/call\('set_bandpass_filter',\{low,high\}\)/);
  assert.match(guide,/Preprocessing → Frequency filtering/);
  assert.match(guide,/spectral:'Frequency filtering'/);
});
test('Noise details lazily plots exactly the unfiltered score spectrum and handles missing data',async()=>{
  const draws=[];
  class Node {
    constructor(tag,cls,text){Object.assign(this,{tag,cls,text,children:[],listeners:{},open:false,isConnected:true});}
    append(...items){this.children.push(...items);}
    addEventListener(name,cb){this.listeners[name]=cb;}
    replaceChildren(...items){this.children=items;}
  }
  const ctx=vm.createContext({el:(...args)=>new Node(...args),window:{Plotly:{}},draw:(chart,data,stage)=>draws.push({chart,data,stage})});
  vm.runInContext(html.slice(html.indexOf('function qualitySpectrumDetails('),html.indexOf('function qualityOverview(')),ctx);
  const spectrum={frequency:[0,1,2,3,4],power:[-8,-5,-10,-18,-25],cutoff:2};
  const report={plots:{spectrum},signal_color:'#38ad86'};
  const details=ctx.qualitySpectrumDetails(report);
  assert.equal(details.tag,'details');assert.equal(details.children[0].text,'Noise · Power spectrum');
  assert.equal(draws.length,0);
  details.open=true;details.listeners.toggle();await Promise.resolve();await Promise.resolve();
  assert.equal(draws.length,1);
  assert.equal(draws[0].stage,'quality-spectrum');assert.equal(draws[0].data.cutoff,2);
  assert.equal(draws[0].data.series[0].x,spectrum.frequency);
  assert.equal(draws[0].data.series[0].y,spectrum.power);
  details.open=false;details.listeners.toggle();details.open=true;details.listeners.toggle();await Promise.resolve();
  assert.equal(draws.length,1);
  assert.match(ctx.qualitySpectrumDetails({plots:{}}).children[1].text,/unavailable/);
});
test('batch settings still support copying only filters or the full preprocessing settings',()=>{
  const ctx=vm.createContext({stage:'processing',processingView:'filtering'});
  vm.runInContext(batch.slice(batch.indexOf('const batchSettings ='),batch.indexOf('function setReportDuration(')),ctx);
  assert.deepEqual(Array.from(ctx.batchSettingsForStage()),['filter','filter']);
  ctx.processingView='norm';
  assert.deepEqual(Array.from(ctx.batchSettingsForStage()),['preprocessing settings','startStep','endStep','fitMethod','motionMethod','percentile','filter']);
  assert.match(batch,/batch.view === 'filtering' && d.spectra/);
});
test('dark theme background is true black and light theme remains unchanged',()=>{
  assert.match(html,/:root\{color-scheme:dark;--bg:#000000;/);
  assert.match(html,/html\[data-theme=light\]\{color-scheme:light;--bg:#f5f8fc;--panel:#fff;/);
  assert.match(html,/html\[data-theme="dark"\] \.app-header \{ background: var\(--bg\); \}/);
});

test('header uses the FPViz wordmark alone, retaining the settings and source links',()=>{
  const brand=html.match(/<div class="brand">([\s\S]*?)<\/div>/)[1];
  assert.match(brand,/<h1>FP<span>Viz<\/span><\/h1>/);
  assert.doesNotMatch(brand,/<svg|<img/);
  assert.match(html,/<button id="settingsToggle"/);
  assert.match(html,/class="repo-link"/);
});

test('batch QC has one compact recording identity and hides duration and rate without losing status',()=>{
  class Node {
    constructor(tag,cls,text){Object.assign(this,{tag,cls,text,children:[],attrs:{}});}
    append(...items){this.children.push(...items);}
    setAttribute(k,v){this.attrs[k]=v;}
  }
  const ctx=vm.createContext({stage:'quality',el:(...args)=>new Node(...args),formatPeakTime:()=> '37:14',acquisitionNote:()=> 'Sampling information'});
  vm.runInContext(batch.slice(batch.indexOf('function recordingName('),batch.indexOf('function linkTrackingPreview('))+
    batch.slice(batch.indexOf('function batchRecordingMeta('),batch.indexOf('function refreshBatchRow(')),ctx);
  const info={raw_first:0,raw_last:2234,rate:15,event_file:true,input:{periods:[]}};
  const row={record:{path:'Sample 1.zip/Sample 1/Fluorescence.csv',photo:{name:'Fluorescence.csv'}},index:1,data:{info},state:'done'};
  const meta=ctx.batchRecordingMeta(row,true);
  assert.equal(meta.cls,'batch-meta batch-qc-meta');
  assert.deepEqual(Array.from(meta.children,n=>n.text),['02   ·   Sample 1.zip','Events','Open ›']);
  assert.match(meta.title,/37:14.*15 Hz/);
  assert.equal(meta.children[0].title,row.record.path);
  const distinct=ctx.batchRecordingMeta({...row,record:{path:'Samples.zip/Mouse 2/Fluorescence.csv',photo:{name:'Fluorescence.csv'}}},true);
  assert.match(distinct.children[0].text,/Samples.zip \/ Mouse 2/);
  const standalone=ctx.batchRecordingMeta({...row,record:{path:'Mouse 2.csv',photo:{name:'Mouse 2.csv'}}},true);
  assert.match(standalone.children[0].text,/Mouse 2.csv/);
  const gaps=ctx.batchRecordingMeta({...row,data:{info:{...info,input:{periods:[{},{}],recorded_s:2000,longest_gap_s:234}}}},true);
  assert.ok(gaps.children.some(n=>n.text==='2 periods'));
  ctx.stage='load';
  const load=ctx.batchRecordingMeta(row,true);
  assert.ok(load.children.some(n=>n.tag==='h3'&&n.text==='Sample 1'));
  assert.ok(load.children.some(n=>n.text.includes('15 Hz')));
  assert.match(html,/6 Z marker is the upward median prominence threshold for full credit/);
});
