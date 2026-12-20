'use strict';
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {createEngine} = require('../engine.js');
const batch = require('../batch.js');

function fixture(n = 13000, rate = 15) {
  let state = 123;
  const random = () => ((state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 4294967296 - .5);
  const rows = ['Time,Fluorescence,Isosbestic'];
  for (let i = 0; i < n; i++) {
    const t = i / rate, phase = t % 4.31;
    const pulse = 16 * (1 - Math.exp(-phase / .08)) * Math.exp(-phase / .6);
    rows.push([t, 800 + 80*Math.exp(-t/200) + pulse + 3*random() + 2*Math.sin(t), 1000 + 60*Math.exp(-t/200) + random() + 3*Math.sin(t)].join(','));
  }
  const file = {text: async () => rows.join('\n')};
  return {photo:{name:'synthetic.csv', type:'processed-photometry', file}, warnings:[], id:1};
}
const options = {percentile:25, prominence:2, filter:{enabled:true,low:.1,high:4}};
const fit = (t,y,max,signal,column) => column.includes('UV') ? [1000,0,60,200,1] : [800,0,80,200,1];
async function open(record = fixture(), opts = options) {
  return batch.open({record,options:opts}, null, fit);
}

test('compact batch plots exactly match their full-stage counterparts', async () => {
  const data = await open();
  assert.deepEqual(data.errors, []);
  const args = {limit:1000, previewBins:4096};
  const motion = data.run('plots',{stage:'motion',...args}).filter(p => p.panel === 'regression');
  const peaks = data.run('plots',{stage:'peaks',...args}).map(p => {
    if (p.transient) p.series = p.series.filter(s => s.name.endsWith(' selected'));
    return p;
  });
  const out = batch.summarize(data);
  assert.deepEqual(out.errors, []);
  assert.deepEqual(out.motion,motion);
  assert.deepEqual(out.peakPlots,peaks);
  const spectra = data.run('spectral_data',args);
  assert.deepEqual(out.spectra.map(s => s.traces),spectra.map(s => s.preview_series));
});

test('preview cache preserves plot values, ranges, and avoids shared mutable output', async () => {
  const {run,errors} = await open();
  assert.deepEqual(errors,[]);
  const args = {stage:'norm',previewBins:4096,limit:1000};
  const initial = run('plots',args), expected = structuredClone(initial);
  initial[0].series[0].envelope.high[0] = 999999;
  initial[0].series[0].limits.distribution.values[0] = 999999;
  assert.deepEqual(run('plots',args), expected);
  const zoom = run('plots',{...args,lo:100,hi:200});
  assert.notDeepEqual(zoom,expected);
  assert.deepEqual(run('plots',args),expected);
  run('norm',{percentile:50});
  assert.notDeepEqual(run('plots',args),expected);
});

module.exports = {fixture,options,fit};

test('range selection agrees with sorted percentiles across masks and ties', () => {
  const {traceLimits} = require('../engine.js');
  for (const n of [1,19,20,199,200,12345]) {
    const values = Float64Array.from({length:n}, (_,i) => i % 13 === 0 ? NaN : i % 27 === 0 ? -1000 : (i*37 % 63) - 31);
    const mask = Uint8Array.from({length:n}, (_,i) => Number(i % 5 === 0));
    for (const flags of [undefined,mask]) {
      const sorted = traceLimits(values,flags,true);
      if (!sorted) { assert.equal(traceLimits(values,flags),null); continue; }
      delete sorted.distribution;
      assert.deepEqual(traceLimits(values,flags),sorted);
    }
  }
});
