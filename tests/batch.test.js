'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {File} = require('node:buffer');
const {createEngine, traceLimits} = require('../engine.js');
const Files = require('../batch-files.js');
const Batch = require('../batch.js');
const classify = createEngine();
const options = {percentile:25, prominence:5};
const raw = 'TimeStamp,CH1-470,CH1-410\n0,5,10\n100,6,11';
const track = 'TimeStamp,Position\n0,3;4\n500,6;7\n1000,8;9';
const events = 'TimeStamp,Name,State\n25000,Input1,1\n25100,Input1,0\n35000,Input1,1\n35100,Input1,0';

function input(path, text) {
  return {path, file: new File([text], path.split('/').pop())};
}
function recording(id, n=1500, dual=false) {
  const rows = ['TimeStamp,CH1-470,CH1-410' + (dual ? ',CH2-470,CH2-410' : '')];
  for (let i=0; i<n; i++) {
    const t=i/10, ref=210+8*Math.exp(-t/43)+Math.sin(t);
    const signal=400+7*Math.exp(-t/65)+.3*Math.sin(5*t)+6*Math.exp(-(((i%200-80)/6)**2));
    rows.push([i*100,signal,ref,...(dual ? [signal+Math.cos(t/3),ref+.12*Math.cos(t/5)] : [])].join(','));
  }
  const path = id+'/Fluorescence.csv';
  return {path,id,warnings:[],photo:{...input(path,rows.join('\n')),name:'Fluorescence.csv',type:'photometry'}};
}

test('folder discovery pairs by directory, handles duplicate names and preserves processed time units', async () => {
  const {recordings,warnings,skipped} = await Files.discover([
    input('A/Fluorescence.csv',raw), input('B/Fluorescence.csv',raw.replace('5,10','7,12')),
    input('A/Events.csv',events),input('B/Track.csv',track),
    input('B/Outputs.csv','TimeStamp,Output1\n100,1'),
    input('C/export.csv','time,fluorescence,isosbestic\n0,2,3')
  ],classify);
  assert.equal(recordings.length,3);
  assert.equal(recordings[0].events.path,'A/Events.csv');
  assert.equal(recordings[1].tracking.path,'B/Track.csv');
  assert.equal(recordings[1].events,undefined);
  assert.equal(recordings[0].tracking,undefined);
  assert.equal(recordings[2].photo.type,'processed-photometry');
  assert.equal(warnings.length,0);
  assert.equal(skipped,1);
});

test('loose CSVs match sidecars by stem and report ambiguous and orphaned files', async () => {
  const {recordings,warnings} = await Files.discover([
    input('A_photo.csv',raw),input('B.csv',raw.replace('5,10','7,12')),input('a.Events.csv',events),
    input('Track.csv',track),input('B_Track.csv',track),input('elsewhere/Events.csv',events)
  ],classify);
  assert.equal(recordings[0].events.name,'a.Events.csv');
  assert.equal(recordings[1].tracking.name,'B_Track.csv');
  assert.equal(recordings[0].tracking,undefined);
  assert.equal(recordings[1].events,undefined);
  assert.equal(warnings.length,2);
});

test('local ZIP import handles subfolders, UTF-8, ignored videos and unsafe or hidden paths', async () => {
  const zip = Files.archive();
  for (const [path,text] of [['μ/A.CSV',raw],['μ/Events.csv',events],['B/A.csv',raw.replace('5,10','7,12')],
    ['B/Movie.avi','video'],['__MACOSX/._A.csv',raw],['../extra.csv',raw],['.cache/C.csv',raw]]) await zip.add(path,text);
  const {recordings,warnings,skipped} = await Files.discover([input('run.zip',zip.finish())],classify);
  assert.deepEqual(recordings.map(r=>r.path),['run.zip/μ/A.CSV','run.zip/B/A.csv']);
  assert.equal(recordings[0].events.name,'Events.csv');
  assert.equal(recordings[1].events,undefined);
  assert.equal(skipped,4);
  assert.deepEqual(warnings,[]);
});

test('conflicting names and same-named ZIPs never cross-pair recordings', async () => {
  const one = Files.archive(), two = Files.archive();
  await one.add('Fluorescence.csv',raw);
  await two.add('Events.csv',events);
  const {recordings,warnings} = await Files.discover([
    input('session.zip',one.finish()),input('session.zip',two.finish()),
    input('M1_photo.csv',raw.replace('5,10','7,12')),input('M2_events.csv',events)
  ],classify);
  assert.equal(recordings.length,2);
  assert.ok(recordings.every(r => !r.events));
  assert.equal(warnings.length,2);
});

test('a malformed archive or bad CRC leaves other recordings available', async () => {
  const zip = Files.archive();
  await zip.add('bad.csv',raw);
  const buffer = await zip.finish().arrayBuffer();
  const data = new DataView(buffer);
  const directory = data.getUint32(data.byteLength-6,true);
  data.setUint32(directory+16,0,true);
  const {recordings,warnings} = await Files.discover([
    input('invalid.zip','oops'), input('crc.zip',buffer),input('good.csv',raw)
  ],classify);
  assert.equal(recordings.length,1);
  assert.equal(recordings[0].path,'good.csv');
  assert.ok(warnings.some(w=>w.includes('integrity')));
  assert.ok(warnings.some(w=>w.includes('invalid.zip')));
});

test('a two-fiber batch reproduces independent full-resolution processing, QC, peaks and exports', async () => {
  const record = recording('both',8300,true);
  const request = {record, options:{...options, filter:{low:.05,high:3}}};
  const summary = await Batch.process(request);
  assert.deepEqual(summary.errors,[]);
  assert.equal(summary.quality.length,2);
  assert.equal(summary.peakPlots.length,4);
  assert.equal(summary.fit.length,2);
  assert.equal(summary.motion.length,2);
  const run=createEngine();
  run('load',{text:await record.photo.file.text(),name:record.photo.name,unit:'ms'});
  run('fit');run('motion');run('norm');run('set_bandpass_filter',request.options.filter);
  assert.deepEqual(summary.peaks,run('peaks',options));
  const reports=run('quality_data');
  assert.deepEqual(summary.quality.map(q=>q.score),reports.map(q=>q.score));
  assert.deepEqual(summary.quality.map(q=>q.plots),reports.map(q=>q.plots));
  // QC shows the actual processed preview, including the selected spectral filter.
  assert.deepEqual(summary.norm,run('plots',{stage:'norm',limit:1000,previewBins:4096,processed:true}));
  assert.equal(summary.reportWindows[900], undefined); // Short recording needs no extra preview.
  for (const plot of summary.norm) assert.ok(plot.series[0].limits.central.length===2);
  for (const {series} of summary.norm) {
    const {envelope,limits} = series[0];
    assert.equal(envelope.low.length,4096);
    assert.deepEqual([Math.min(...envelope.low), Math.max(...envelope.high)],limits.full);
  }
  const {files}=await Batch.process({...request,cache:summary.cache,export:true});
  assert.equal(await files['processed.csv'].text(),run('export'));
  assert.equal(files['peaks.csv'],run('peak_csv'));
  assert.deepEqual(JSON.parse(files['audit.json']),JSON.parse(run('audit')));
  const csv=Batch.summaryCSV([{index:0,record,options,data:summary}]);
  assert.equal(csv.trim().split('\n').length,3);
  assert.match(csv,/"CH2"/);
});

test('cached fits cannot cross recordings, retained samples or fit windows', async () => {
  const record=recording('a',8300);
  const initial=await Batch.process({record,options});
  const cache=structuredClone(initial.cache);
  cache.parameters.Fluorescence[0] = -123;
  for (const request of [
    {record:recording('b',8300),options},
    {record,options:{...options,ranges:[{mode:'exclude',start:2,end:10}]}},
    {record,options:{...options,startStep:1}}
  ]) {
    const row=await Batch.process({...request,cache});
    assert.deepEqual(row.errors,[]);
    assert.notEqual(row.cache.key,cache.key);
    assert.notEqual(row.cache.parameters.Fluorescence[0],-123);
  }
});

test('events, tracking and trial means remain tied to the source, including after exclusions', async () => {
  const record=recording('with events');
  record.events={...input('Events.csv',events),name:'Events.csv'};
  record.tracking={...input('Track.csv',track),name:'Track.csv'};
  const config={...options, events:{rules:{polarity:1,types:[{name:'Pulse',channel:'Input1'}]}},
    peri:{type:'Pulse',pre:1,post:2}, ranges:[{mode:'exclude',start:24,end:26}]};
  const request={record,options:config};
  const row=await Batch.process(request);
  assert.deepEqual(row.errors,[]);
  assert.equal(row.info.tracking,true);
  assert.equal(row.peri.events,2);
  assert.equal(row.peri.complete,1);
  const {run}=await Batch.open(request);
  assert.deepEqual(row.means[0].y,run('perievent_result').channels[0].mean);
  const {files}=await Batch.process({...request,export:true});
  assert.equal(await files['perievent.csv'].text(),run('perievent_csv'));
  assert.equal(files['events.csv'],run('events_csv'));
  const plain=await Batch.process({record:recording('without events'), options:config});
  assert.equal(plain.info.event_file,null);
  assert.equal(plain.info.tracking,false);
  assert.equal(plain.means,undefined);
});

test('invalid filter settings never silently export unfiltered peaks', async () => {
  const request={record:recording('short'),options:{...options,filter:{low:.1,high:8}}};
  const out=await Batch.process(request);
  assert.equal(out.info.peaks,false);
  assert.match(out.errors[0],/Nyquist/);
  await assert.rejects(Batch.process({...request,export:true}),/Nyquist/);
});


test('QC report preview uses only the first 900 seconds on the original clock', async () => {
  const record = recording('long',11000,true);
  const summary = await Batch.process({record, options});
  assert.deepEqual(summary.errors,[]);
  assert.equal(summary.reportWindows[900].length,2);
  for (let k=0;k<2;k++) {
    const full=summary.norm[k].series[0].envelope;
    const first=summary.reportWindows[900][k].series[0].envelope;
    assert.equal(full.end,1099.9);
    assert.equal(first.start,0);
    assert.equal(first.end,900);
  }
  for (const seconds of [60,300,900]) {
    const series=Batch.reportPlots(summary,seconds)[0].series[0];
    assert.equal(series.envelope?.end ?? series.x.at(-1),seconds);
  }
  assert.equal(Batch.reportPlots(summary,1800),summary.norm);
  assert.equal(Batch.reportPlots(summary,null),summary.norm);
  const clipped=await Batch.process({record,options:{...options,ranges:[{start:0,end:950,mode:'exclude'}]}});
  assert.ok(clipped.info.first>900);
  assert.deepEqual(clipped.reportWindows[900],[]);
});

test('shared QC pools finite samples and uses the selected report window across matching recordings', () => {
  const plot = values => ({series:[{limits:traceLimits(Float64Array.from(values),null,true)}]});
  const large=Array.from({length:1000}, (_,i)=>i/100);
  const first = {data:{norm:[plot([...large,1000])],reportWindows:{900:[plot(large.slice(0,500))]}}};
  const short = {data:{norm:[plot([-1000,2,2,2,2]),plot([3,3,3])]}};
  const cut = {data:{norm:[plot([-100,100])],reportWindows:{900:[]}}};
  const exact = values => {
    values.sort((a,b)=>a-b);
    const quantile=p=>{
      const r=(values.length-1)*p, i=Math.floor(r);
      return values[i]+(values[Math.ceil(r)]-values[i])*(r-i);
    };
    const lo=quantile(.005),hi=quantile(.995),pad=(hi-lo)*.06;
    return [lo-pad,hi+pad];
  };
  const all = Batch.sharedQCScale([first,short]);
  assert.deepEqual(all,exact([...large,1000,-1000,2,2,2,2,3,3,3]));
  assert.ok(all[0]>-1 && all[1]<12);
  assert.deepEqual(Batch.sharedQCScale([first,short,cut],900),exact([...large.slice(0,500),-1000,2,2,2,2,3,3,3]));
  assert.equal(Batch.sharedQCScale([cut],900),null);
  assert.deepEqual(Batch.sharedQCScale([{data:{norm:[plot([2,2,NaN])]}}]),[1.95,2.05]);
});

test('bounded shared rank summaries weight long recordings by their sample count', () => {
  const plot = values => ({series:[{limits:traceLimits(values,null,true)}]});
  const long=Float64Array.from({length:100000},(_,i)=>i/10000);
  long[0]=-1000;long[long.length-1]=1000;
  const row={data:{norm:[plot(long)]}};
  const sketch=row.data.norm[0].series[0].limits.distribution;
  assert.equal(sketch.count,100000);
  assert.equal(sketch.values.length,2048);
  // A very short, extreme-valued file must not dominate the longer file.
  const short={data:{norm:[plot(Float64Array.of(100,200,300))]}};
  const range=Batch.sharedQCScale([row,short]);
  assert.ok(range[0]>-.6 && range[0]<-.4 && range[1]>10.4 && range[1]<10.6);
});

test('batch summaries retain raw and corrected views around timed review flags', async () => {
  const rows=['TimeStamp,CH1-470,CH1-410'];
  for(let i=0;i<3600;i++){
    const t=i/10,uv=200+3*Math.sin(t*2)+4*Math.exp(-t/50)+.13*Math.sin(i*1.9);
    const fl=400+8*Math.exp(-t/90)+3*Math.sin(t*2)+4*Math.sin(i*2.6)+5*Math.exp(-(((i%180-60)/7)**2))+([600,1200,1800,2400].includes(i)?2000:0);
    rows.push([i*100,fl,uv].join(','));
  }
  const photo={...input('review.csv',rows.join('\n')),name:'review.csv',type:'photometry'};
  const {quality,errors}=await Batch.process({record:{id:'review',path:'review.csv',warnings:[],photo},options});
  assert.deepEqual(errors,[]);
  const q=quality[0];
  assert.deepEqual(q.score.review.flags.map(f=>f.key),['high_frequency','sharp_artifact','missing_events']);
  assert.deepEqual(q.reviewViews.map(v=>v.key),['sharp_artifact']);
  for(const v of q.reviewViews){
    const f=q.score.review.flags.find(f=>f.key===v.key);
    assert.ok(v.start<f.time&&v.end>f.time);
    assert.equal(v.raw.length,2);
    for(const s of [...v.raw,v.corrected]){
      assert.ok(s.x.length>0&&s.x.length<=1200);
      assert.ok(s.x[0]>=v.start&&s.x.at(-1)<=v.end);
    }
  }
});

 test('review flags require four separate large artifacts, ignore local coupling, and retain high-frequency review',()=>{
  const QC=require('../peak-qc-shared.js');
  const rate=5,t=Float64Array.from({length:3000},(_,i)=>i/rate),x=t.map(v=>1000+Math.sin(v*2.1)+.08*Math.sin(v*8.3));
  for(let n=0;n<=4;n++){
    const y=t.map(v=>1000+Math.sin(v*3.7)+.12*Math.sin(v*7.3));
    for(let i=0;i<n;i++)y[205+i*225]+=80;
    const flags=QC.review({rate,t,y,x}).flags;
    assert.equal(flags.some(f=>f.key==='sharp_artifact'),n>=4);
  }
  const coupled=t.map((v,i)=>(v>=60&&v<150||v>=300&&v<400)?x[i]+.01*Math.sin(i):1000+Math.sin(v*3.7)+.12*Math.sin(v*7.3));
  assert.equal(QC.review({rate,t,y:coupled,x}).flags.length,0);
  const hf=t.map(v=>1000+Math.sin(v*Math.PI*2*2.3));
  assert.ok(QC.review({rate,t,y:hf,x}).flags.some(f=>f.key==='high_frequency'));
 });
