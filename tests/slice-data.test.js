'use strict';
const {test}=require('node:test'),assert=require('node:assert/strict');
const {createEngine}=require('../engine.js');
const shared=require('../peak-qc-shared.js');
const eFixture=()=>{
 const run=createEngine(),rows=[];
 for(let i=0;i<7200;i++){
   const t=i/10, peak=.035*Math.exp(-((t%8-4)**2)), drift=.1*Math.exp(-t/180);
   rows.push([t,1+drift+.004*Math.sin(t*2.5)+(t<350?peak:.003*Math.sin(t*12)),.9+drift*.6+.004*Math.sin(t*2.5+.2)+.001*Math.cos(t*7)].join(','));
 }
 run('load',{name:'Test.csv',unit:'s',text:'TimeStamp,Fluorescence,UV\n'+rows.join('\n')});
 run('load_events',{name:'Events.csv',text:'TimeStamp,Name,State\n100,Input1,0\n100.1,Input1,1\n160,Input1,0\n160.1,Input1,1\n400,Input2,0\n400.1,Input2,1\n680,Input4,0\n680.1,Input4,1'});
 return run;
};
const process=run=>{run('fit',{fitMethod:'fast'});run('motion');run('norm',{defaultFilter:true});};
test('event keep unions overlaps, clips at recording edges, and filters by TTL channel',()=>{
 const e=eFixture(),out=e('slice_event_groups');
 assert.deepEqual(out.groups.map(g=>g.name),['Input1','Input2','Input4']);
 assert.equal(out.eventCount,4);
 assert.deepEqual(out.ranges.map(r=>[r.start,r.end]),[[40,220],[340,460],[620,719.9]]);
 assert.deepEqual(e('slice_event_groups',{channels:['Input2']}).ranges.map(r=>[r.start,r.end]),[[340,460]]);
 assert.equal(e('slice_event_groups',{channels:[]}).ranges.length,0);
 assert.throws(()=>e('slice_event_groups',{before:-1}),/positive/);
});
test('event QC is non-destructive; sliced QC weights separate runs, preserves clock, and excludes gaps',()=>{
 const e=eFixture();process(e);
 const before=e('info'),audit=e('audit');
 const {ranges}=e('slice_event_groups');
 const preview=e('slice_qc',{ranges})[0];
 assert.equal(preview.windows.length,3);
 assert.equal(preview.windows.every(w=>Number.isFinite(w.value)),true);
 assert.deepEqual(e('info'),before);assert.equal(e('audit'),audit);
 e('set_slice',{ranges});process(e);
 const after=e('quality_data')[0].score;
 assert.equal(after.scoredRuns,3);assert.equal(after.technicalCoverage,1);
 assert.equal(after.value,Math.round(after.factors.reduce((sum,c)=>sum+c.points,0)));
 const retained=e('slice_qc',{ranges})[0];
 assert.equal(retained.value,after.value);assert.equal(retained.windows.length,3);
 assert.deepEqual(e('info').slice.periods.map(r=>r.start_s),[40,340,620]);
 const windows=e('slice_qc',{windowSeconds:120})[0].windows;
 assert(windows.every(w=>w.end<72||w.start>=40));
 assert(windows.every(w=>!(w.start<220&&w.end>340)));
 assert(windows.some(w=>w.value===null)||windows.every(w=>w.duration>=59.5));
 // The selected event window can be fully outside the applied selection.
 assert.equal(e('slice_qc',{ranges:[{mode:'include',start:0,end:10}]})[0].duration,0);
});
test('unscorable fragments cannot silently earn points; partial coverage is explicit',()=>{
 const e=eFixture();e('set_slice',{ranges:[{mode:'include',start:40,end:160},{mode:'include',start:400,end:420}]});process(e);
 const q=e('quality_data')[0].score;
 assert.equal(q.scoredRuns,1);assert.equal(q.totalRuns,2);
 assert(q.technicalCoverage>.8&&q.technicalCoverage<.9);
 assert(q.technicalWarnings.some(w=>w.includes('unscored')));
 e('set_slice',{ranges:[{mode:'include',start:40,end:60},{mode:'include',start:400,end:420}]});process(e);
 assert.equal(e('quality_data')[0].score.value,null);
});
test('amplitude rejection uses full-resolution processed Z and is not a QC-score cutoff',()=>{
 const e=eFixture();process(e);
 const threshold=3,ranges=e('slice_amplitude_artifacts',{threshold});
 assert.ok(ranges.length>0);
 const line=e('plots',{stage:'slice-processed',limit:100000})[0].series[0];
 for(let i=0;i<line.x.length;i++){
   if(Number.isFinite(line.y[i])&&Math.abs(line.y[i])>=threshold)
      assert.ok(ranges.some(r=>r.start<=line.x[i]&&r.end>=line.x[i]));
 }
 assert.deepEqual(e('slice_amplitude_artifacts',{threshold:10000000}),[]);
 assert.throws(()=>e('slice_amplitude_artifacts',{threshold:0}),/positive/);
 assert.throws(()=>e('slice_amplitude_artifacts',{threshold:NaN}),/positive/);
});

test('automatic rejection derives once from refitted trimmed and manually cleaned data',async()=>{
 const e=eFixture();process(e);
 const workflow={trimStart:30,trimEnd:20,autoArtifact:{threshold:8},artifacts:[{start:150,end:160}]};
 const plans=e('slice_workflow_plans',workflow);
 const original=e('info'),audit=e('audit');
 const trim=await e('slice_stage_preview',{ranges:plans[2].ranges,fitMethod:'fast',forceRefit:true,artifactThreshold:8,filter:{mode:'default'}});
 const expected=trim.artifactRanges;
 const found=await e('find_slice_artifacts',{workflow:{...workflow,events:{before:60,after:60,channels:['missing']}},threshold:8,fitMethod:'fast',filter:{mode:'default'}});
 assert.deepEqual(found,expected);
 assert.deepEqual(e('info'),original);assert.equal(e('audit'),audit);
 const resolved=await e('resolve_slice_workflow',{workflow,fitMethod:'fast',filter:{mode:'default'}});
 assert.deepEqual(resolved.autoRanges,expected);
 assert.deepEqual(resolved.ranges,e('slice_workflow_plans',{...workflow,autoRanges:expected})[3].ranges);
 assert.deepEqual(e('info'),original);assert.equal(e('audit'),audit);
 await assert.rejects(e('resolve_slice_workflow',{workflow:{events:{before:60,after:60,channels:['missing']}}}),/No matching/);
 await assert.rejects(e('resolve_slice_workflow',{workflow:{trimStart:99999}}),/fewer than six/);
});

test('events outside trimmed window or inside artifacts cannot retain data around an excluded onset',async()=>{
 const e=eFixture();
 const events={before:60,after:60,channels:['Input1']};
 assert.equal(e('slice_workflow_plans',{trimStart:170,trimStop:220,events})[3].samples,0);
 assert.equal(e('slice_workflow_plans',{artifacts:[{start:95,end:105},{start:155,end:165}],events})[3].samples,0);
 const selected=e('slice_workflow_plans',{trimStart:120,trimStop:250,events})[3];
 assert.deepEqual(selected.intervals,[{start:120,end:220}]); // 160 s only
 await assert.rejects(e('resolve_slice_workflow',{workflow:{trimStart:170,trimStop:220,events}}),/No eligible event data/);
});

test('combined processed trace retains original clocks and plot gaps after slicing',()=>{
 const e=eFixture();process(e);
 const ranges=e('slice_event_groups',{channels:['Input1','Input4']}).ranges;
 const plan=e('preview_slice',{ranges,intervals:true});
 assert.deepEqual(plan.intervals,[{start:40,end:220},{start:620,end:719.9}]);
 e('set_slice',{ranges});process(e);
 const [plot]=e('plots',{stage:'slice-processed'});
 assert.equal(plot.y,'Z-score');assert.equal(plot.series.length,1);
 const {x,y}=plot.series[0];
 assert.equal(x[0],40);assert.equal(x.at(-1),719.9);
 assert(x.some(t=>!Number.isFinite(t)));
 assert(x.every(t=>!Number.isFinite(t)||t<=220||t>=620));
 assert(y.some(Number.isFinite));
 const crop=e('plots',{stage:'slice-processed',lo:630,hi:640})[0].series[0];
 assert(crop.x.every(t=>t>=630&&t<=640));
});
test('slice page does not compute or draw local QC, but keeps overall scores',()=>{
 const fs=require('node:fs'),html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 for(const file of ['../batch.js','../batch-ui.js']){
  const source=fs.readFileSync(require.resolve(file),'utf8');
  assert.doesNotMatch(source,/run\('slice_qc'|preview\.local|sliceWindowSeconds/);
 }
 assert.doesNotMatch(html,/sliceQCTraces|sliceTimelineReports/);
 assert.match(html,/sliceQCBadge\('Full',full,'',true,\(\)=>openSingleSliceQC\('Full'\)\)/);
 assert.match(html,/sliceQCBadge\('Slice',sliced,'',true,\(\)=>openSingleSliceQC\('Slice'\)\)/);
});

test('four stages intersect time and event filters, with no restoration of artifacts',()=>{
 const e=eFixture(),workflow={artifacts:[{start:100,end:110},{start:370,end:390}],trimStart:120,trimEnd:200,events:{before:60,after:60,channels:null}};
 const [all,trim,clean,event]=e('slice_workflow_plans',workflow);
 assert.equal(all.samples,7200);
 assert.ok(all.samples>trim.samples&&trim.samples>clean.samples&&clean.samples>event.samples);
 assert.deepEqual(event.intervals.map(r=>[r.start,r.end]),[[120,220],[340,369.9],[390.1,460]]);
 assert.equal(e('slice_workflow_plans',{trimStart:99999})[3].samples,0);
 assert.equal(e('slice_workflow_plans',{events:{before:60,after:60,channels:['missing']}})[3].samples,0);
 const noEvents=e('slice_workflow_plans',{artifacts:workflow.artifacts,trimStart:120,trimEnd:200});
 assert.equal(noEvents[2].samples,noEvents[3].samples);
});
test('stage previews refit independently and match the applied QC and clock',async()=>{
 const e=eFixture();process(e);
 // Populate the live session's raw-artifact caches (including WeakMaps).
 e('quality_data',{fitMethod:'fast'});e('raw_artifact_cache');
 const original=e('info'),audit=e('audit');
 const plans=e('slice_workflow_plans',{artifacts:[{start:230,end:250}],trimStart:30,trimEnd:30,events:{before:60,after:60,channels:['Input1','Input2']}});
 const snap=await e('slice_stage_preview',{ranges:plans[3].ranges,fitMethod:'fast'});
 assert.ok(snap.reports[0].score.value!==null);
 assert.equal(snap.local,undefined);
 assert.deepEqual(e('info'),original);assert.equal(e('audit'),audit);
 e('set_slice',{ranges:plans[3].ranges});process(e);
 assert.equal(e('quality_data',{fitMethod:'fast'})[0].score.value,snap.reports[0].score.value);
 assert.deepEqual(e('plots',{stage:'slice-processed',limit:8000})[0].series[0].x,snap.plots[0].series[0].x);
 assert.ok(snap.plots[0].series[0].x.some(x=>x===null));
});


test('sliced overall QC equals independently scored processed trace runs, not the concatenated clock',()=>{
 const e=eFixture();e('set_slice',{ranges:[{mode:'include',start:40,end:160},{mode:'include',start:390,end:570},{mode:'include',start:680,end:700}]});process(e);
 const report=e('quality_data',{includeTrace:true})[0];
 const {time,z,runs}=report.corrected;
 const rows=e('export').trim().split(/\r?\n/).map(r=>r.split(','));
 const h=rows.shift(),ix=h.indexOf('Fluorescence'),ir=Math.max(h.indexOf('UV'),h.indexOf('Isosbestic'));
 assert(ix>=0&&ir>=0);
 const y=Float64Array.from(rows,r=>Number(r[ix])),x=Float64Array.from(rows,r=>Number(r[ir]));
 const points=[0,0];let assessed=0;
 for(let a=0;a<time.length;){
  let b=a+1;while(b<time.length&&runs[b]===runs[a])b++;
  if(time[b-1]-time[a]>=59.5){
   const q=shared.score({t:time.subarray(a,b),y:y.subarray(a,b),x:x.subarray(a,b),rate:10},{y:z.subarray(a,b),qcGain:1},false,false);
   assert(Number.isFinite(q.value),q.reason);
   for(let k=0;k<2;k++)points[k]+=q.components[k].points*(b-a);
   assessed+=b-a;
  }
  a=b;
 }
 assert.equal(report.score.scoredRuns,2);assert.equal(report.score.totalRuns,3);
 assert.ok(Math.abs(report.score.technicalCoverage-assessed/time.length)<1e-9);
 for(let k=0;k<2;k++)assert.ok(Math.abs(report.score.factors[k].points-points[k]/assessed)<1e-6);
 assert.equal(report.score.value,Math.round((points[0]+points[1])/assessed));
});

test('batch rule transfer resolves against each target and cannot replace its selection with an empty event window',async()=>{
 const Batch=require('../batch.js'), rows=['Time,Fluorescence,Isosbestic'];
 for(let i=0;i<6000;i++){
   const t=i/10,phase=t%8,bleach=.1*Math.exp(-t/180),peak=.035*Math.exp(-((phase-4)**2));
   rows.push([t,1+bleach+.004*Math.sin(t*2.5)+(t<350?peak:.003*Math.sin(t*12)),.9+bleach*.6+.004*Math.sin(t*2.5+.2)+.001*Math.cos(t*7)].join(','));
 }
 const record=(id,eventTime)=>({id,warnings:[],photo:{name:'synthetic.csv',type:'processed-photometry',file:{text:async()=>rows.join('\n')}},
   events:{name:'Events.csv',file:{text:async()=>`TimeStamp,Name,State\n${eventTime},Input1,0\n${eventTime+.1},Input1,1`}}});
 const base={fitMethod:'fast',percentile:25,prominence:2,filter:{mode:'default'}};
 const workflow={trimStart:10,trimEnd:10,autoArtifact:{threshold:1000},events:{before:60,after:60,channels:['Input1']},artifacts:[{start:110,end:120}]};
 const found=await Batch.process({record:record(11,100),options:base,artifactSearch:{workflow,threshold:1000}});
 assert.deepEqual(found,{artifactRanges:[]});
 const a=await Batch.process({record:record(11,100),includeFullQuality:true,options:{...base,pendingSliceWorkflow:workflow}});
 const b=await Batch.process({record:record(12,250),includeFullQuality:true,options:{...base,pendingSliceWorkflow:workflow}});
 assert.deepEqual(a.errors,[]);assert.deepEqual(b.errors,[]);
 assert.ok(Number.isFinite(a.fullQuality.reports[0].score.value));
 assert.ok(Number.isFinite(b.fullQuality.reports[0].score.value));
 assert.deepEqual(a.info.slice.periods.map(p=>p.start_s),[40,120.1]);
 assert.deepEqual(b.info.slice.periods.map(p=>p.start_s),[190]);
 assert.deepEqual(a.sliceUpdate.workflow,workflow);
 // The compact recording list uses raw acquisition coordinates, including
 // the real gap caused by the manual exclusion, not a concatenated clock.
 const stacked=a.slicePreview;
 assert.ok(stacked.plots.length===1&&!stacked.error);
 assert.equal(stacked.windowSeconds,undefined);
 const line=stacked.plots[0].series[0];
 assert.equal(line.x[0],40);
 assert.ok(line.x.every(t=>!Number.isFinite(t)||t<=109.9||t>=120.1));
 assert.equal(stacked.local,undefined);
 assert.deepEqual(stacked.events[0].times,[100]);

 const previous=[{mode:'include',start:30,end:150}];
 const skipped=await Batch.process({record:record(13,250),options:{...base,ranges:previous,pendingSliceWorkflow:{...workflow,events:{...workflow.events,channels:['Input2']}}}});
 assert.equal(skipped.sliceUpdate.skipped,true);
 assert.deepEqual(skipped.info.slice.ranges,previous);
 assert.ok(skipped.warnings.some(w=>w.includes('Previous selection retained')));
 await assert.rejects(Batch.process({record:record(14,250),export:true,options:{...base,ranges:previous,pendingSliceWorkflow:{...workflow,events:{...workflow.events,channels:['Input2']}}}}),/Excluded from analysis/);
});

test('elapsed trim endpoints are relative to each raw start and clamp at the recording end',()=>{
 const e=eFixture();
 const plan=e('slice_workflow_plans',{trimStart:0,trimStop:300})[3];
 assert.equal(plan.samples,3001);
 assert.deepEqual(plan.intervals,[{start:0,end:300}]);
 assert.equal(e('slice_workflow_plans',{trimStop:1800})[3].samples,7200);
 assert.equal(e('slice_workflow_plans',{trimStart:300,trimStop:200})[3].samples,0);
});

test('disabled trim restores the full timing range without restoring manual artifacts or event filtering',()=>{
 const e=eFixture();
 const rule={trimStart:120,trimStop:500,trimEnabled:true,artifacts:[{start:170,end:180}],events:{before:60,after:60,channels:['Input1']}};
 const enabled=e('slice_workflow_plans',rule);
 const disabled=e('slice_workflow_plans',{...rule,trimEnabled:false});
 assert.equal(disabled[1].samples,7200);
 assert.ok(disabled[2].samples<disabled[1].samples);
 assert.deepEqual(disabled[3].intervals.map(r=>[r.start,r.end]),[[40,169.9],[180.1,220]]);
 assert.deepEqual(enabled[3].intervals.map(r=>[r.start,r.end]),[[120,169.9],[180.1,220]]);
 assert.deepEqual(e('slice_workflow_plans',rule),enabled);
});

test('single-recording detailed QC snapshot has matching scores and non-destructive processed previews',async()=>{
 const e=eFixture();process(e);
 const before=e('info'),audit=e('audit');
 const full=await e('slice_stage_preview',{fitMethod:'fast',filter:{mode:'default'},includeDetails:true});
 const {ranges}=e('slice_event_groups');
 const sliced=await e('slice_stage_preview',{ranges,fitMethod:'fast',filter:{mode:'default'},includeDetails:true,forceRefit:true});
 assert.equal(full.qc.quality[0].score.value,full.reports[0].score.value);
 assert.equal(sliced.qc.quality[0].score.value,sliced.reports[0].score.value);
 assert.equal(full.qc.info.n,7200);assert.ok(sliced.qc.info.n<7200);
 assert.ok(full.qc.norm[0].series[0]);assert.ok(sliced.qc.norm[0].series[0]);
 assert.ok(sliced.qc.quality[0].plots);assert.equal(sliced.qc.quality[0].times.length,sliced.qc.quality[0].trend.length);
 assert.ok(full.qc.eventPreview[0].times.length>=sliced.qc.eventPreview[0].times.length);
 assert.deepEqual(e('info'),before);assert.equal(e('audit'),audit);
});

test('active trim and event rules share the same blue highlight, and mixed rules have the same dashed highlight',()=>{
  const css=require('node:fs').readFileSync(require.resolve('../batch.css'),'utf8');
  assert.match(css,/#qcExclusions\{--slice-rule-accent:#8cb8e8\}/);
  assert.match(css,/#qcExclusions :is\(#sliceStep1,#sliceStep3\)\.active\{border-color:var\(--slice-rule-accent\);background:color-mix\(in srgb,var\(--slice-rule-accent\) 16%,var\(--panel\)\)\}/);
  assert.match(css,/#qcExclusions :is\(#sliceStep1,#sliceStep3\)\.mixed\{[^}]*border-style:dashed\}/);
  assert.doesNotMatch(css,/#sliceStep1\.active\{background/);
});
