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
test('local suggestion criteria detect a deterioration only within the same continuous run',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const controls={sliceQCThreshold:{value:'60'},sliceDropSuggestion:{checked:true}};
 const ctx=vm.createContext({$:id=>controls[id],sliceTimelineReports:[{windows:[
  {start:0,end:119.9,value:95,newRun:true},
  {start:120,end:239.9,value:74,newRun:false},
  {start:400,end:519.9,value:73,newRun:true},
  {start:520,end:639.9,value:52,newRun:false},
  {start:640,end:719.9,value:null,newRun:false}
 ]}]});
 vm.runInContext(html.slice(html.indexOf('function isLowQCWindow('),html.indexOf('function sliceSuggestions(')),ctx);
 assert.deepEqual(Array.from(ctx.lowQCWindows(),r=>r.start),[120,520]);
 controls.sliceDropSuggestion.checked=false;
 assert.deepEqual(Array.from(ctx.lowQCWindows(),r=>r.start),[520]);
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
test('local QC overlay does not turn missing scores into zero or connect gaps',()=>{
 const fs=require('node:fs'),vm=require('node:vm'),html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const ctx=vm.createContext({$:()=>({value:'120'}),document:{documentElement:{dataset:{theme:'dark'}}},isLowQCWindow:w=>w.value<60});
 vm.runInContext(html.slice(html.indexOf('function sliceQCTraces('),html.indexOf('async function drawSliceChart(')),ctx);
 const [regular,low]=ctx.sliceQCTraces({windows:[{start:0,end:119,value:90,duration:120},{start:120,end:139,value:null,duration:20},{start:600,end:719,value:55,duration:120}]});
 assert.deepEqual(Array.from(regular.x),[0,119,null]);assert.deepEqual(Array.from(regular.y),[90,90,null]);
 assert.deepEqual(Array.from(low.x),[600,719,null]);assert.equal(low.yaxis,'y2');assert.equal(low.connectgaps,false);
});

test('four stages intersect time and event filters, with no restoration of artifacts',()=>{
 const e=eFixture(),workflow={artifacts:[{start:100,end:110},{start:370,end:390}],trimStart:120,trimEnd:200,events:{before:60,after:60,channels:null}};
 const [all,clean,trim,event]=e('slice_workflow_plans',workflow);
 assert.equal(all.samples,7200);
 assert.ok(all.samples>clean.samples&&clean.samples>trim.samples&&trim.samples>event.samples);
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
