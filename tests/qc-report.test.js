'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm'),path=require('node:path');

test('overview uses one 20 Z scale and channel height; flagged score boxes link to review pages and back',async()=>{
  const labels=[],clips=[],rects=[];
  const canvas={width:0,height:0,toBlob(cb,type){cb(new Blob(['jpeg'],{type}));}};
  const ctx={canvas,measureText(s){return {width:s.length*(parseFloat(this.font?.replace("bold ",""))||8)*.5};},fillText(s,...args){labels.push([s,...args]);},
    rect(...args){clips.push(args);},fillRect(...args){rects.push([this.fillStyle,...args]);}};
  for(const fn of ['scale','save','restore','beginPath','clip','moveTo','lineTo','stroke'])ctx[fn]=()=>{};
  canvas.getContext=()=>ctx;
  const scope={Blob,document:{createElement:()=>canvas},recordingName:r=>r.photo.name,formatPeakTime:t=>String(t),
    FPVizBatch:{reportPlots:d=>d.norm}};
  vm.createContext(scope);
  vm.runInContext(fs.readFileSync(path.join(__dirname,'../qc-report.js'),'utf8')+'\nthis.Report=FPVizReport;',scope);
  const row=(index,n,review=false)=>{
    const x=[0,10,20],y=[0,10+index*10,0],series={x,y,limits:{full:[0,y[1]]}};
    const flags=review?[{key:'high_frequency',label:'High-frequency noise',detail:'50% of raw power',value:.5},{key:'sharp_artifact',label:'Possible sharp artifacts',detail:'12 SD',time:10},{key:'motion',label:'Strong local signal/reference coupling',detail:'r .9',time:15}]:[];
    return {index,record:{path:'data.csv',photo:{name:'data.csv'}},options:{percentile:25},
      data:{info:{channels:Array.from({length:n},(_,i)=>({label:'CH'+(i+1)})),raw_first:0,raw_last:60,rate:10,duration:60},
        norm:Array.from({length:n},()=>({series:[series]})),quality:Array.from({length:n},(_,i)=>({score:{value:80,review:{flags:i===0?flags:[]}}}))}};
  };
  const rows=Array.from({length:11},(_,i)=>row(i,i===3?2:1,i===2||i===10));
  const pdf=await scope.Report.build(rows,'QC',11,()=>{},false,60),raw=await pdf.text();
  assert.equal(clips.length,12);
  assert.ok(clips.every(r=>r[3]===47));
  assert.equal(labels.filter(([s])=>s==='20 Z').length,12);
  for(const label of ['High-freq noise','Sharp artifacts','Ref. coupling','Review ›'])assert.equal(labels.filter(([s])=>s===label).length,2);
  assert.ok(rects.some(([color,x,y,w,h])=>color==='#995008'&&w===1.2&&h===1.2));
  assert.match(raw,/\/Type \/Pages \/Count 4/);
  assert.equal((raw.match(/\/Subtype \/Link/g)||[]).length,4);
  for(const dest of ['/D [9 0 R /Fit]','/D [12 0 R /Fit]','/D [3 0 R /XYZ null','/D [6 0 R /XYZ null'])assert.ok(raw.includes(dest),dest);
});
