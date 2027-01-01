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
 vm.runInContext(html.slice(html.indexOf('function isLowQCWindow('),html.indexOf('function toggleSliceQCWindow(')),ctx);
 assert.deepEqual(Array.from(ctx.lowQCWindows(),r=>r.start),[120,520]);
 controls.sliceDropSuggestion.checked=false;
 assert.deepEqual(Array.from(ctx.lowQCWindows(),r=>r.start),[520]);
});
