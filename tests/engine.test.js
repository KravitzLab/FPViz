'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEngine } = require('../engine.js');
const { findPeaks, butterworth, zeroPhase } = require('../numerics.js');

function near(actual, expected, tolerance) {
  assert.ok(Math.abs(actual - expected) <= tolerance, `${actual} differs from ${expected} by more than ${tolerance}`);
}

function recording() {
  const photometry = ['RWD recording', 'TimeStamp,CH1-470,CH1-410,Events'];
  const tracking = ['TimeStamp,Position'];
  for (let i = 0; i < 1400; i++) {
    const t = i / 5;
    const noise = Math.sin(t * 1.9) + .2 * Math.cos(t * 5.8);
    const peak = 6 * Math.exp(-(((t - 95) / .8) ** 2));
    const uv = 50 + 13 * Math.exp(-t / 20) + 24 * Math.exp(-t / 160) + .32 * noise;
    const fl = 110 + 27 * Math.exp(-t / 25) + 42 * Math.exp(-t / 170) + .55 * noise + peak;
    photometry.push([i * 200, fl, uv, i === 475 ? '"Pellet, ""taken"""' : ''].join(','));
    if (i % 2 === 0 && i >= 30) tracking.push(`${i * 200},${300 + 35 * Math.sin(t / 5)};${250 + 23 * Math.cos(t / 7)}`);
  }
  return { photometry: photometry.join('\r\n'), tracking: tracking.join('\r\n') };
}

function loadFixture(call) {
  const { photometry, tracking } = recording();
  call('load', { text: photometry, name: 'fixture.csv', unit: 'ms' });
  call('load_tracking', { text: tracking, unit: 'same' });
}

test('range and cut operations retain sample IDs and reject invalid changes', () => {
  const call = createEngine();
  loadFixture(call);
  assert.equal(call('info').n, 1400);
  assert.throws(() => call('set_slice', { start: 20, end: 20.2 }), /six samples/);
  assert.equal(call('info').n, 1400);
  assert.ok(call('set_slice', { start: 20, end: 240 }));
  const cut = call('splice', { start: 118, end: 120 });
  assert.equal(cut.removed_samples, 10);
  assert.equal(call('info').n, 1091);
  assert.equal(call('info').events, 1);
  assert.equal(call('plots', { stage: 'slice' })[0].series[0].x[0], 0);
  assert.equal(call('plots', { stage: 'artifact' })[0].series[0].x[0], 20);
  call('reset');
  assert.equal(call('info').n, 1101);
  assert.equal(call('info').cuts, 0);
  assert.ok(call('set_slice'));
  assert.equal(call('info').n, 1400);
});

test('invalid replacement leaves the prior session intact', () => {
  const call = createEngine();
  loadFixture(call);
  assert.throws(() => call('load', { name: 'bad.csv', text: 'Time,CH1-470,CH1-410\n0,1,2\n0,1,2' }), /increasing/);
  assert.equal(call('info').name, 'fixture.csv');
  assert.throws(() => call('load_tracking', { text: 'TimeStamp,Position\n0,no position\n10,no position' }), /X;Y/);
  assert.ok(call('info').tracking);
});

test('processing and exports match the v0.2.0 Pyodide reference', () => {
  const call = createEngine();
  loadFixture(call);
  call('set_slice', { start: 20, end: 240 });
  const fit = call('fit', { start: 20, end: 220 });
  const motion = call('motion');
  const norm = call('norm', { start: 22, end: 90, percentile: 35 });
  const tracking = call('tracking', { order: 4 });
  const peaks = call('peaks', { prominence: 10, window: 1 });
  const expected = require('./python-reference.json');
  for (const key of ['Fluorescence', 'UV']) near(fit.quality[key].rmse, expected.fit.quality[key].rmse, 1e-5);
  near(motion.slope, expected.motion.slope, .0001);
  near(norm.sd, expected.norm.sd, .0001);
  near(tracking.coverage, expected.tracking.coverage, 1e-12);
  assert.deepEqual(peaks, expected.peaks);
  assert.deepEqual(call('peak_csv').trim().split('\n').slice(1).map(line => Number(line.split(',')[2])), expected.peakIds);
  const header = call('export').split('\n')[0];
  assert.equal(header, expected.header);
  assert.match(call('export'), /"Pellet, ""taken"""/);
  assert.equal(JSON.parse(call('audit')).settings.slice.samples, 1101);
});

test('prominence keeps the midpoint of plateaus and crosses equal-height peaks', () => {
  assert.deepEqual(findPeaks([0,4,4,2,4,4,0], 0, 7, 1), [[1,4],[4,4]]);
});

test('order-eight filtering remains stable at a low cutoff', () => {
  const values = Float64Array.from({ length: 2400 }, (_, i) => .4 + Math.sin(i / 20));
  const actual = zeroPhase(values, butterworth(8, .05, 20));
  const expected = require('./python-reference.json').lowCutoff;
  for (const [i, value] of expected) near(actual[i], value, 1e-9);
});

test('load previews show original photometry and uploaded tracking coordinates', () => {
  const call = createEngine();
  const { photometry, tracking } = recording();
  const load = { text: photometry, name: 'fixture.csv', unit: 'ms' };
  call('load', load);
  assert.equal(call('plots', { stage: 'load' }).length, 1);
  call('load_tracking', { text: tracking, unit: 'same' });
  const [photo, position] = call('plots', { stage: 'load' });
  assert.deepEqual(photo.series.map(series => series.name), ['470 nm', '410 nm']);
  assert.deepEqual([position.x, position.y, position.videoCoordinates], ['X (px)', 'Y (px)', true]);
  assert.equal(position.series[0].x.length, 685);
  assert.equal(position.series[0].x[0], 300 + 35 * Math.sin(6 / 5));
  call('set_slice', { start: 20, end: 240 });
  assert.equal(call('plots', { stage: 'load' })[0].series[0].x[0], 0);
  assert.equal(call('plots', { stage: 'artifact' })[0].series[0].x[0], 20);
  assert.deepEqual(call('plots', { stage: 'load' })[1], position);
  call('load', { ...load, name: 'replacement.csv' });
  assert.equal(call('plots', { stage: 'load' }).length, 1);
});


test('multiple kept ranges and exclusions retain original timing and mark gap boundaries', () => {
  const call = createEngine();
  loadFixture(call);
  const ranges = [
    { mode: 'include', start: 10, end: 40 },
    { mode: 'include', start: 70, end: 150 },
    { mode: 'exclude', start: 25, end: 30 },
    { mode: 'exclude', start: 90, end: 95 }
  ];
  assert.deepEqual(call('preview_slice', { ranges }), { samples: 500, periods: 4, changed: true });
  assert.equal(call('info').n, 1400);
  assert.equal(call('set_slice', { ranges }), true);
  assert.deepEqual(call('preview_slice', { ranges }), { samples: 500, periods: 4, changed: false });
  const info = call('info');
  assert.deepEqual(info.slice.ranges, ranges);
  assert.deepEqual(info.slice.periods, [
    { start_s: 10, end_s: 24.8 }, { start_s: 30.2, end_s: 40 },
    { start_s: 70, end_s: 89.8 }, { start_s: 95.2, end_s: 150 }
  ]);
  near(info.rate, 5, 1e-10);
  const original = call('plots', { stage: 'slice' })[0].series[0];
  const retained = call('plots', { stage: 'artifact' })[0].series[0];
  assert.equal(original.x.length, 1400);
  assert.equal(retained.x.filter(value => value === null).length, 3);
  assert.deepEqual(retained.x.filter(value => value !== null && value >= 24.8 && value < 30.3), [24.8, 30.2]);
  assert.equal(call('info').events, 0);
  assert.throws(() => call('splice', { start: 24, end: 32 }), /within one retained period/);

  // A QC cut adjusts only its own period's baseline and leaves later gaps intact.
  call('splice', { start: 17, end: 18 });
  const adjusted = call('plots', { stage: 'artifact' })[0].series[0];
  const laterSample = adjusted.x.indexOf(69);
  assert.equal(adjusted.y[laterSample], original.y[original.x.indexOf(70)]);
  assert.equal(adjusted.x.filter(value => value === null).length, 4);
  call('reset');
  assert.equal(call('info').n, 500);
  assert.equal(call('info').cuts, 0);
  call('tracking');
  const speed = call('plots', { stage: 'tracking' })[0].series[1];
  for (const start of [10,30.2,70,95.2]) assert.equal(speed.y[speed.x.indexOf(start)], null);
  assert.equal(call('set_slice'), true);
  assert.equal(call('info').n, 1400);
});

test('exclude-only drafts use the full recording, combine overlaps and cannot clear all samples', () => {
  const call = createEngine();
  loadFixture(call);
  const ranges = [
    { mode: 'exclude', start: 10, end: 30 },
    { mode: 'exclude', start: 20, end: 40 }
  ];
  assert.deepEqual(call('preview_slice', { ranges }), { samples: 1249, periods: 2, changed: true });
  assert.equal(call('set_slice', { ranges }), true);
  const all = [{ mode: 'exclude', start: 0, end: call('info').raw_last }];
  assert.deepEqual(call('preview_slice', { ranges: all }), { samples: 0, periods: 0, changed: true });
  assert.throws(() => call('set_slice', { ranges: all }), /at least six samples/);
  assert.equal(call('info').n, 1249);
});


test('CSV type is determined from the first two header rows, independent of filename', () => {
  const call=createEngine();
  const { photometry, tracking }=recording();
  assert.equal(call('classify_csv',{text:'\uFEFF'+photometry}),'photometry');
  assert.equal(call('classify_csv',{text:tracking}),'tracking');
  assert.equal(call('classify_csv',{text:'RWD metadata\r\n"TimeStamp","Position"\r\n1000,"7;8"'}),'tracking');
  assert.equal(call('classify_csv',{text:'Time,Fluorescence,UV\n0,1,2'}),'photometry');
  assert.throws(()=>call('classify_csv',{text:'TimeStamp,CH1-470,CH1-410,Position\n0,2,1,7;8'}),/mixes file formats/);
  assert.throws(()=>call('classify_csv',{text:'TimeStamp,Other\n0,1'}),/do not match/);
});

test('processed RWD headers use seconds and preserve source annotations', () => {
  const call=createEngine();
  const {photometry}=recording();
  const rows=photometry.split('\r\n').slice(2);
  const source='time,zscore,fluorescence,isobestic,ToneStart,PelletGrab\n'+rows.map((row,i)=>{
    const [ms,fl,uv]=row.split(',');
    return [Number(ms)/1000,1.5,fl,uv,+(i===400),+(i===475)].join(',');
  }).join('\n');
  assert.equal(call('classify_csv',{text:source}),'processed-photometry');
  const info=call('load',{text:source,name:'processed.csv'});
  assert.equal(info.unit,'s');
  assert.equal(info.last,279.8);
  near(info.rate,5,1e-10);
  call('fit'); call('motion'); call('norm');
  const csv=call('export');
  assert.match(csv.split('\n')[0], /zscore,ToneStart,PelletGrab/);
  assert.equal(csv.split('\n')[401].split(',').slice(-7,-4)[0], '1.5');
});

test('Quality Control aligns tracking to the full photometry time axis', () => {
  const call = createEngine();
  const { photometry, tracking } = recording();
  call('load', { text: photometry, name: 'fixture.csv', unit: 'ms' });
  assert.equal(call('plots', { stage: 'slice' }).length, 1);
  call('load_tracking', { text: tracking, unit: 'same' });
  const [photo, position] = call('plots', { stage: 'slice' });
  assert.equal(position.x, 'Time (s)');
  assert.deepEqual(position.series.map(series => series.name), ['X', 'Y']);
  assert.deepEqual(position.series[0].x, photo.series[0].x);
  assert.equal(position.series[0].y[0], null);
  assert.ok(Number.isFinite(position.series[0].y[30]));
  call('set_slice', { ranges: [{ mode: 'exclude', start: 6, end: 10 }] });
  assert.equal(call('plots', { stage: 'slice' })[1].series[0].x.length, 1400);
});
