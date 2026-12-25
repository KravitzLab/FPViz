'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { File } = require('node:buffer');
const { createEngine } = require('../engine.js');
const Batch = require('../batch.js');

const settings = { box: 1, height: 1, cutoff: 4, order: 1, high: 3, low: 1, minMove: .5, minStop: .4, minStill: 2 };
const ttl = 'TimeStamp,Name,State\n5000,Input1,1\n5100,Input1,0\n17000,Input1,1\n17100,Input1,0';
const rules = { polarity: 1, types: [{ name: 'Cue', channel: 'Input1' }] };

// 20 Hz, coordinates in cm. The first movement slows into the dead band,
// then pauses for 150 ms. The brief dash at 14 s should not count.
function fixture({ embedded = true, missing = -1, pause = -1, sentinel = false, dual = false } = {}) {
  const rows = [embedded ? 'Time,Fluorescence,Isosbestic,X_position,Y_position' :
    'TimeStamp,CH1-470,CH1-410' + (dual ? ',CH2-470,CH2-410' : '')];
  const frames = ['TimeStamp,Position'];
  let x = 100;
  for (let i = 0; i < 800; i++) {
    const t = i / 20, ms = 50 * i + (i >= pause && pause >= 0 ? 5000 : 0);
    const v = t < 5 ? 0 : t < 6 ? 6 : t < 7 ? 2 : t < 7.15 ? 0 : t < 10 ? 6 :
      t < 14 ? 0 : t < 14.2 ? 5 : t < 18 ? 0 : t < 23 ? 6 : t < 35 ? 0 : 6;
    x += v / 20;
    const f = 600 + 23 * Math.exp(-t / 12) + Math.sin(t * 3), r = 200 + 15 * Math.exp(-t / 9) + Math.cos(t);
    const xy = i === missing ? (sentinel ? [-1, -1] : ['', 12]) : [x, 12];
    rows.push([embedded ? ms / 1000 : ms, f, r, ...(embedded ? xy : dual ? [f + Math.cos(t), r + Math.sin(t)] : [])].join(','));
    frames.push(ms + ',' + xy.join(';'));
  }
  return { photo: rows.join('\n'), track: frames.join('\n') };
}

function load(options = {}) {
  const run = createEngine();
  const { photo, track } = fixture(options);
  run('load', { text: photo, unit: options.embedded === false ? 'ms' : 's' });
  if (options.embedded === false) run('load_tracking', { text: track });
  return run;
}

function processSignal(run) {
  run('fit'); run('motion'); run('norm');
}

test('hysteresis, start and stop dwell, observed boundaries and sustained immobility', () => {
  const run = load();
  const result = run('define_movement', settings);
  assert.equal(result.movement_bouts, 2);
  assert.equal(result.immobility_bouts, 3);
  const [on, off, still] = run('event_overlay');
  assert.deepEqual(on.times, [5, 18]);
  assert.deepEqual(off.times, [10.05, 23.05]);
  assert.deepEqual(still.times, [10.05, 14.25, 23.05]);
  const { bouts } = run('movement_preview');
  assert.equal(bouts[0].start, 5);
  assert.equal(bouts[0].end, off.times[0]);
  assert.equal(bouts[0].duration, off.times[0] - 5);
  assert.ok(!bouts.some(b => b.start === 0 || b.end >= 39));
  assert.equal(run('define_movement', { ...settings, minStill: 6 }).immobility_bouts, 1);
  assert.equal(run('define_movement', { ...settings, height: 4 }).movement_bouts, 0);
  assert.equal(run('define_movement', { ...settings, minMove: 6 }).movement_bouts, 0);
});

test('both coordinate formats mask incomplete pairs and lost coordinates without manufacturing edges', () => {
  for (const embedded of [true, false]) for (const sentinel of [false, true]) {
    const run = load({ embedded, sentinel, missing: 160 });
    const result = run('define_movement', settings);
    assert.equal(result.calibration.runs, 2);
    assert.deepEqual(run('event_overlay')[0].times, [18]);
    assert.deepEqual(run('event_overlay')[1].times, [23.05]);
    const speed = run('movement_speed', { lo: 7.95, hi: 8.1 });
    assert.deepEqual(speed.y.slice(1, 3), [null, null]);
    assert.ok(Math.max(...run('movement_speed').y) < 9);
  }
});

test('a missing camera frame between photometry samples interrupts differentiation and filtering', () => {
  const run = load();
  for (const bad of ['-1;-1', '', '3;NaN', 'omitted']) {
    const rows = ['TimeStamp,Position'];
    for (let i = 0; i < 1600; i++) {
      if (i === 321 && bad === 'omitted') continue;
      rows.push(i * 25 + ',' + (i === 321 ? bad : i < 321 ? '15;15' : '1015;1015'));
    }
    run('load_tracking', { text: rows.join('\n'), unit: 'ms' });
    const result = run('define_movement', settings);
    assert.equal(result.calibration.runs, 2);
    assert.equal(result.movement_bouts + result.immobility_bouts, 0);
    const speed = run('movement_speed');
    assert.equal(speed.y[161], null);
    assert.equal(Math.max(...speed.y), 0);
  }
});

test('no bridging a recording pause, tracking dropout, slice or splice, including trial windows', () => {
  for (const options of [{ missing: 300 }, { pause: 300 }, { pause: 300, embedded: false }, {}]) {
    const run = load(options);
    if (!Object.keys(options).length) run('set_slice', { ranges: [{ mode: 'exclude', start: 14.9, end: 15.1 }] });
    processSignal(run);
    run('define_movement', settings);
    const stats = run('perievent', { type: 'Movement onset', pre: 4, post: 2 });
    assert.equal(stats.events, 2);
    assert.equal(stats.complete, 1);
    assert.deepEqual(run('perievent_result').onsets, [5]);
    assert.equal(run('perievent', { type: 'Movement onset', pre: 1, post: 2 }).complete, 2);
    assert.ok(run('movement_preview').bouts.every(b => b.start > 15 || b.end < 15));
  }
  const run = load();
  run('define_movement', settings);
  run('splice', { start: 2, end: 3, window: 1 });
  assert.equal(run('info').movement, null);
  run('define_movement', settings);
  assert.deepEqual(run('event_overlay', { space: 'raw' })[0].times, [5, 18]);
  assert.deepEqual(run('event_overlay')[0].times, [4, 17]);
  assert.match(run('bouts_csv'), /Movement,4,9.05,.*?,5,10.05/);
});

test('TTL definitions and trials survive independent tracking edits, failed changes are atomic', () => {
  const run = load();
  run('load_events', { text: ttl });
  run('define_events', rules);
  processSignal(run);
  run('perievent', { type: 'Cue', pre: 1, post: 2 });
  const original = run('events_csv'), peri = run('perievent_csv');
  run('define_movement', settings);
  assert.equal(run('perievent_csv'), peri);
  const mixed = run('events_csv');
  assert.match(mixed, /PulseWidth_ms,BoutDuration_s/);
  assert.match(mixed, /Movement onset,Tracking,5,5,,5.05/);
  assert.equal(mixed.split('\n')[1], original.split('\n')[1] + ',');
  assert.match(run('export'), /Cue;Movement onset/);
  assert.match(run('export'), /Tracking_Speed_cm_s_4Hz/);
  assert.equal(JSON.parse(run('audit')).settings.movement.minStop, .4);
  for (const change of [{ high: 1 }, { low: -1 }, { minMove: 0 }, { minStop: NaN },
    { minStill: .1 }, { box: 0 }, { cutoff: 12 }, { order: 1.5 }]) {
    assert.throws(() => run('define_movement', { ...settings, ...change }));
    assert.equal(run('events_csv'), mixed);
  }
  assert.throws(() => run('define_events', { types: [{ name: 'Movement onset', channel: 'Input1' }] }), /unique/);
  run('clear_movement');
  assert.equal(run('events_csv'), original);
  assert.equal(run('perievent_csv'), peri);
  run('define_events', { types: [{ name: 'Immobility', channel: 'Input1' }] });
  assert.throws(() => run('define_movement', settings), /Rename/);
});

test('tracking-only events, two-channel trials, reapplication, replacement and cache invalidation', () => {
  const run = load({ embedded: false, dual: true });
  processSignal(run);
  run('define_movement', { ...settings, show: false });
  assert.deepEqual(run('event_overlay'), []);
  assert.equal(run('info').event_types.length, 3);
  for (const type of ['Movement onset', 'Movement offset', 'Immobility']) {
    const { complete } = run('perievent', { type, pre: 1, post: 1, baseline: 'subtract' });
    assert.equal(complete, type === 'Immobility' ? 3 : 2);
    assert.equal(run('perievent_result').channels.length, 2);
    assert.match(run('perievent_csv'), /CH2_Trial_2/);
  }
  run('load_events', { text: ttl });
  run('define_events', rules);
  assert.equal(run('info').perievent, true);
  run('define_movement', settings);
  assert.equal(run('info').perievent, false);
  assert.equal(run('info').event_types.length, 4);
  run('perievent', { type: 'Movement offset' });
  run('load_tracking', { text: fixture().track });
  assert.equal(run('info').perievent, false);
  assert.deepEqual(run('info').event_types.map(t => t.name), ['Cue']);
  run('define_movement', settings);
  run('set_slice', { start: 1, end: 30 });
  assert.equal(run('movement_preview'), null);
  assert.throws(() => run('bouts_csv'), /tracking events/);
  assert.equal(run('event_overlay')[0].name, 'Cue');
});

test('sparse tracking and short filter runs cannot generate immobility', () => {
  const run = load();
  const rows = ['TimeStamp,Position'];
  for (let i = 0; i < 800; i++) rows.push(i / 20 + ',' + (i % 5 ? '1;2' : ''));
  run('load_tracking', { text: rows.join('\n') });
  const result = run('define_movement', settings);
  assert.equal(result.calibration.speed_coverage, 0);
  assert.ok(result.calibration.short_segments > 0);
  assert.equal(result.movement_bouts + result.immobility_bouts, 0);
  assert.equal(run('bouts_csv').trim().split('\n').length, 1);
  run('load_tracking', { text: 'TimeStamp,Position\n0,10;12\n40,100;12' });
  assert.equal(run('define_movement', settings).calibration.speed_coverage, 0);
});

test('batch overview, reopen and ZIP entries reproduce single-recording tracking without a TTL file', async () => {
  const { photo } = fixture();
  const record = { id: 'mouse', warnings: [], photo: { name: 'mouse.csv', type: 'processed-photometry', file: new File([photo], 'mouse.csv') } };
  const options = { percentile: 25, prominence: 5, movement: settings, peri: { type: 'Movement offset', pre: 1, post: 2 } };
  const row = await Batch.process({ record, options });
  assert.deepEqual(row.errors, []);
  assert.equal(row.peri.complete, 2);
  assert.equal(row.overlay.length, 3);
  const summary = Batch.summaryCSV([{ index: 0, record, data: row, options }]);
  assert.match(summary, /Movement_bouts,Immobility_bouts,Speed_coverage_pct/);
  assert.match(summary, /"2","3","99.875"/);
  const { run } = await Batch.open({ record, options, cache: row.cache });
  const { files } = await Batch.process({ record, options, export: true });
  assert.equal(files['bouts.csv'], run('bouts_csv'));
  assert.equal(files['events.csv'], run('events_csv'));
  assert.equal(await files['perievent.csv'].text(), run('perievent_csv'));
});

// Public sample recordings cover both explicit lost-position markers and
// a camera ending partway through acquisition. Counts are regression checks,
// not ground truth about the animal's behavior.
test('bundled tracking sessions reproduce counts and complete windows at default settings', () => {
  const fs = require('node:fs'), path = require('node:path');
  for (const [folder, moves, still, complete] of [
    ['2026_12_02-14_29_18', 405, 87, [404, 403, 84]],
    ['2026_12_02-15_36_35', 416, 62, [412, 412, 61]],
    ['2026_12_09-09_54_09', 220, 14, [212, 208, 13]],
    ['2026_12_09-11_12_31', 419, 18, [419, 419, 18]]
  ]) {
    const read = name => fs.readFileSync(path.join(__dirname, '..', 'Sampledata', folder, name + '.csv'), 'utf8');
    const run = createEngine();
    run('load', { text: read('Fluorescence'), unit: 'ms' });
    run('load_tracking', { text: read('Track') });
    const { channels } = run('load_events', { text: read('Events') });
    run('define_events', { types: channels.map(c => ({ name: c.name, channel: c.name })) });
    const csv = run('events_csv'), overlays = run('event_overlay');
    run('fit', { fitMethod: 'fast' }); run('motion'); run('norm');
    const result = run('define_movement');
    assert.deepEqual([result.movement_bouts, result.immobility_bouts], [moves, still], folder);
    assert.deepEqual(run('event_overlay').slice(0, overlays.length), overlays);
    assert.deepEqual(['Movement onset', 'Movement offset', 'Immobility'].map(type =>
      run('perievent', { type }).complete), complete, folder);
    run('clear_movement');
    assert.equal(run('events_csv'), csv);
  }
});
