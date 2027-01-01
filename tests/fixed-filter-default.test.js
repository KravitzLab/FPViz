'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs');
const {createEngine}=require('../engine.js'),Batch=require('../batch.js');
function fixture(rate=15,jitter=false) {
  const rows=['Time,Fluorescence,Isosbestic'];let t=0,seed=31;
  for(let i=0;i<rate*180;i++){
    const ref=100+20*Math.exp(-t/32)+Math.cos(t*.4);
    const noise=(seed=(Math.imul(seed,1664525)+1013904223)>>>0)/2**32-.5;
    rows.push([t,200+2*ref+3*Math.sin(t*2)+2*Math.pow(Math.sin(t*.45),16)+noise,ref].join(','));
    t+=(jitter?([.82,1,1.18][i%3]):1)/rate;
  }
  return rows.join('\n');
}
function engine(text=fixture()) {
  const run=createEngine();run('load',{text,unit:'s',name:'fixture.csv'});run('fit',{fitMethod:'fast'});run('motion');return run;
}
test('browser standard 2 Hz filter equals the fixed manual filter; QC follows active filtering and original Z is preserved',()=>{
  const a=engine(),b=engine(),qc=a('quality_data',{fitMethod:'fast'});
  a('norm',{defaultFilter:true});b('norm');b('set_bandpass_filter',{low:null,high:2});
  assert.deepEqual(a('info').bandpass_filter,b('info').bandpass_filter);
  assert.deepEqual(a('info').photometry_filter,{mode:'default',requested_high_hz:2,applied:true});
  assert.deepEqual(a('info').bandpass_filter,{low:null,high:2,order:2,phase:'zero-phase',skipped_short_segments:0});
  assert.equal(a('export'),b('export'));
  assert.deepEqual(a('peaks',{prominence:2}),b('peaks',{prominence:2}));
  assert.equal(a('peak_csv'),b('peak_csv'));
  const filtered=a('quality_data',{fitMethod:'fast'});
  assert.deepEqual(filtered,b('quality_data',{fitMethod:'fast'}));
  assert.deepEqual(filtered[0].score.factors,qc[0].score.factors);
  a('set_bandpass_filter',{enabled:false});
  const off=a('quality_data',{fitMethod:'fast'});
  assert.notDeepEqual(off[0].score.factors,filtered[0].score.factors);
  assert.deepEqual(off[0].score.review,filtered[0].score.review);
  assert.doesNotMatch(a('export').split('\n')[0],/Bandpass|Adaptive_Corrected/);
  a('norm',{percentile:30,defaultFilter:true});
  assert.equal(a('info').bandpass_applied,false);
  assert.equal(JSON.parse(a('audit')).settings.photometry_filter.mode,'off');
  a('set_bandpass_filter',{low:null,high:4});
  a('norm',{percentile:25,defaultFilter:true});
  assert.equal(a('info').bandpass_filter.high,4);
  assert.notDeepEqual(a('quality_data',{fitMethod:'fast'})[0].score.factors,filtered[0].score.factors);
});
test('incompatible clocks use original analysis with explicit default-filter reason',()=>{
  for(const [text,pattern] of [[fixture(4),/Nyquist/],[fixture(15,true),/uneven/]]){
    const run=engine(text);run('norm',{defaultFilter:true});
    const info=run('info');
    assert.equal(info.bandpass_filter,null);assert.equal(info.bandpass_applied,false);
    assert.equal(info.photometry_filter.mode,'default');
    assert.equal(info.photometry_filter.applied,false);
    assert.match(info.photometry_filter.reason,pattern);
    assert.deepEqual(JSON.parse(run('audit')).settings.photometry_filter,info.photometry_filter);
    assert.doesNotMatch(run('export').split('\n')[0],/Bandpass|Adaptive_Corrected/);
    assert.doesNotThrow(()=>run('peaks',{prominence:2}));
  }
});
test('batch preview, detail and export use the same default; explicit off stays off',async()=>{
  const text=fixture(),record={id:42,path:'fixture.csv',photo:{name:'fixture.csv',type:'processed-photometry',file:{text:async()=>text}},warnings:[]};
  const options={fitMethod:'fast',percentile:25,prominence:2,filter:{mode:'default'}};
  const d=await Batch.process({record,options});
  assert.equal(d.errors.length,0);assert.equal(d.info.photometry_filter.mode,'default');assert.equal(d.info.bandpass_filter.high,2);
  const detail=await Batch.open({record,options,cache:d.cache});
  assert.equal(detail.run('info').bandpass_filter.high,2);
  const single=engine(text);single('norm',{defaultFilter:true});single('peaks',{prominence:2});
  const {files}=await Batch.process({record,options,cache:d.cache,export:true});
  assert.equal(await files['processed.csv'].text(),single('export'));
  assert.equal(files['peaks.csv'],single('peak_csv'));
  assert.deepEqual(JSON.parse(files['audit.json']).settings.photometry_filter,d.info.photometry_filter);
  const off=await Batch.process({record,options:{...options,filter:null},cache:d.cache});
  assert.equal(off.info.photometry_filter.mode,'off');
  assert.equal(off.info.bandpass_filter,null);
  assert.notDeepEqual(off.quality[0].score.factors,d.quality[0].score.factors);
  const coldOff=await Batch.process({record,options:{...options,filter:null}});
  assert.deepEqual(off.quality,coldOff.quality);
  assert.deepEqual(off.quality[0].score.review,d.quality[0].score.review);
  const header=Batch.summaryCSV([{index:0,record,options,data:d}]).split('\r\n')[0];
  assert.match(header,/Local_noise_index/);assert.match(header,/Photometry_filter_mode/);assert.doesNotMatch(header,/Adaptive_cleanup|Adaptive_cutoff/);
});
test('batch default fallback generates an explicit warning and exports unfiltered analysis',async()=>{
  const text=fixture(4),record={id:45,path:'slow.csv',photo:{name:'slow.csv',type:'processed-photometry',file:{text:async()=>text}},warnings:[]};
  const options={filter:{mode:'default'},fitMethod:'fast',percentile:25,prominence:2};
  const d=await Batch.process({record,options});
  assert.equal(d.info.photometry_filter.applied,false);
  assert.match(d.warnings.join(' '),/Default 2 Hz filter unavailable.*Nyquist.*unfiltered/);
  assert.equal(d.errors.length,0);
  assert.ok(d.peaks);
});
test('single and batch browser entry points select the default and Help explains processed-signal QC',()=>{
  const html=fs.readFileSync(require.resolve('../index.html'),'utf8'),batchUI=fs.readFileSync(require.resolve('../batch-ui.js'),'utf8'),guide=fs.readFileSync(require.resolve('../guide.js'),'utf8');
  assert.match(html,/call\('norm',\{\s*start:info.first,end:null,percentile:number\('percentile'\),defaultFilter:selectedFilter\?\.mode==='default'/);
  assert.match(html,/function defaultProcessingOptions\(\)\{[^}]*filter:\{mode:'default'\}/);
  assert.match(batchUI,/return \{\.\.\.structuredClone\(loadProcessingOptions\),prominence:/);
  assert.match(guide,/actual processed signal/);
  assert.match(guide,/Changing it can change the score/);
  assert.doesNotMatch(html,/id="[^"]*[Aa]daptive[^"]*"/);
});
