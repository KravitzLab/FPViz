'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createEngine} = require('../engine.js');
function load(){
  const run=createEngine();
  const rows=['Time,Fluorescence,Isosbestic'];
  for(let i=0;i<22000;i++){
    const t=i/15+(i>=11000?30:0),signal=1000+Math.sin(t)*50+Math.cos(t*5);
    rows.push([t,signal,1200+Math.cos(t*.3)*10].join(','));
  }
  run('load',{name:'test.csv',text:rows.join('\n'),unit:'s'});
  return run;
}
test('interactive trace cache preserves full and zoomed plots, gaps and metadata',()=>{
  const run=load(),args={stage:'load',limit:6000};
  const first=run('plots',args),expected=structuredClone(first);
  assert.ok(first[0].series[0].x.includes(null));
  first[0].series[0].x[0]=999999;
  first[0].series[0].limits.full[0]=999999;
  assert.deepEqual(run('plots',args),expected);
  const zoom={...args,lo:100,hi:850},zoomed=run('plots',zoom),saved=structuredClone(zoomed);
  assert.notDeepEqual(zoomed,expected);
  zoomed[0].series[0].y[0]=-999999;
  assert.deepEqual(run('plots',zoom),saved);
  const smaller=run('plots',{...args,limit:1500});
  assert.ok(smaller[0].series[0].x.length<expected[0].series[0].x.length);
  run('set_channels',{channels:{CH1:{label:'NAc',colors:{signal:'#ee7755',reference:'#659df0'}}}});
  const recolored=run('plots',args);
  assert.equal(recolored[0].series[0].color,'#ee7755');
  assert.deepEqual(recolored[0].series[0].y,expected[0].series[0].y);
  run('set_slice',{ranges:[{start:100,end:200,mode:'exclude'}]});
  assert.notDeepEqual(run('plots',{stage:'artifact'}),expected);
  assert.deepEqual(run('plots',args)[0].series[0].y,expected[0].series[0].y);
});

test('normalization and filter changes do not reuse stale interactive coordinates',()=>{
  const run=load();
  run('restore_fit_parameters',{parameters:{Fluorescence:[1000,0,0,200,1],UV:[1200,0,0,200,1]}});
  run('fit');run('motion');run('norm',{percentile:25});
  const args={stage:'norm',limit:6000},original=run('plots',args);
  assert.deepEqual(run('plots',args),original);
  run('norm',{percentile:50});
  const updated=run('plots',args);
  assert.notDeepEqual(updated,original);
  assert.deepEqual(run('plots',args),updated);
  const before=run('spectral_data',{start:0,end:800});
  assert.deepEqual(run('spectral_data',{start:0,end:800}),before);
  run('set_bandpass_filter',{enabled:true,low:.1,high:4});
  const filtered=run('spectral_data',{start:0,end:800});
  assert.equal(filtered[0].preview_series.length,2);
  assert.deepEqual(filtered[0].preview_series[0],before[0].preview_series[0]);
  assert.deepEqual(run('spectral_data',{start:0,end:800}),filtered);
});
