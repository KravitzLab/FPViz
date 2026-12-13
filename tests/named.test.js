'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { File } = require('node:buffer');
const { createEngine } = require('../engine.js');
const Files = require('../batch-files.js');
const Batch = require('../batch.js');

// Deliberately start well above 60,000 seconds. Every other clock tick
// refreshes one sensor while the other holds its last measured value.
function alternating({ phase = 1, pauses = [], n = 2400, xy = false } = {}) {
  const rows = ['Time,Isosbestic,Fluorescence' + (xy ? ',Y_position,X_position' : '')];
  let fluorescence = -1, reference = -2;
  for (let i = 0; i < n; i++) {
    const t = i / 32;
    const clock = 70000 + t + pauses.reduce((sum, [at, gap]) => sum + (i >= at ? gap : 0), 0);
    if (i % 2 === phase) fluorescence = 150 + 6 * Math.exp(-t / 25) + Math.sin(t * 3) + 5 * Math.exp(-(((t % 6 - 1) / .18) ** 2));
    else reference = 90 + 8 * Math.exp(-t / 40) + Math.cos(t);
    // Only the reference row has a complete position.
    const position = i % 2 === phase ? ',NaN,99999' : ',' + (100 + i) + ',' + i;
    rows.push([clock, reference, fluorescence].join(',') + (xy ? position : ''));
  }
  return rows.join('\n');
}

function processTrace(call) {
  call('fit');
  call('motion');
  call('norm');
  return call('export').trim().split('\n').map(row => row.split(','));
}

test('named readings use seconds, preserve ordinary simultaneous samples and map Y,X by name', () => {
  const call = createEngine();
  const rows = ['\uFEFFexport metadata', ' y_position , FLUORESCENCE ,IsObEsTic,Time, X Position '];
  for (let i = 0; i < 100; i++) rows.push([100 - i, 40 + i, 10 + (i >> 1), 72200 + i / 8, i].join(','));
  const text = rows.join('\r\n');
  assert.equal(call('classify_csv', { text }), 'processed-photometry');
  const info = call('load', { text });
  assert.deepEqual([info.rate, info.unit, info.n, info.first, info.last], [8, 's', 100, 0, 99 / 8]);
  assert.equal(info.input.alternating, false);
  assert.equal(info.tracking_source, 'embedded');
  assert.equal(info.channels[0].wave, null);
  const [raw, track] = call('plots', { stage: 'load' });
  assert.deepEqual(raw.series.map(s => s.name), ['Fluorescence', 'Isosbestic']);
  assert.deepEqual(raw.series.map(s => s.y[9]), [49, 14]);
  assert.deepEqual([track.series[0].x[9], track.series[0].y[9]], [9, 91]);
  call('set_slice', {start: 1, end: 5});
  assert.equal(call('tracking').coverage, 100);
});

test('missing, incomplete and blank position pairs never create fictitious tracks or leak between files', () => {
  const call = createEngine();
  call('load', { text: alternating({ xy: true }) });
  for (const suffix of ['', ',X_position', ',Y_position,X_position']) {
    const rows = ['Time,Fluorescence,Isosbestic' + suffix];
    for (let i = 0; i < 10; i++) rows.push([i, i * 2, i + 10].join(',') + (suffix ? (suffix.includes('Y') ? ',NaN,' : ',5') : ''));
    const info = call('load', { text: rows.join('\n') });
    assert.equal(info.tracking, false);
    assert.equal(call('plots', {stage: 'load'}).length, 1);
  }
  assert.throws(() => call('load', {text: 'Time,Fluorescence,Isosbestic\n0,1,2\n1,,2\n2,4,5\n3,3,5\n4,5,6\n5,7,8'}), /missing/);
  assert.throws(() => call('classify_csv', {text: 'Time,Fluorescence,Isosbestic,isobestic'}), /Ambiguous/);
});

test('both acquisition phases use fresh pairs and preserve both clocks and complete positions', () => {
  for (const phase of [0, 1]) {
    const call = createEngine(), text = alternating({ phase, n: 2401, xy: true });
    const source = text.split('\n').slice(1).map(s => s.split(',').map(Number));
    const info = call('load', { text });
    assert.deepEqual([info.rate, info.n, info.input.source_rows, info.input.unmatched_rows], [16, 1200, 2401, 1]);
    assert.equal(info.input.alternating, true);
    assert.equal(info.input.positions, info.n);
    const [header, ...rows] = processTrace(call);
    const get = (i, key) => Number(rows[i][header.indexOf(key)]);
    for (let i = 0; i < rows.length; i++) {
      const fl = source[i * 2 + phase], ref = source[i * 2 + 1 - phase];
      assert.equal(get(i, 'TimeStamp_Sec'), i / 16);
      assert.equal(get(i, 'TimeStamp_Original'), fl[0]);
      assert.equal(get(i, 'ReferenceTime_Original'), ref[0]);
      assert.equal(get(i, 'Fluorescence'), fl[2]);
      assert.equal(get(i, 'Isosbestic'), ref[1]);
      assert.equal(get(i, 'X_position'), ref[4]);
      assert.equal(get(i, 'Y_position'), ref[3]);
    }
  }
});

test('pauses restart pairing, survive plot reduction and slicing, and permit a separate fit', () => {
  const call = createEngine();
  const text = alternating({ pauses: [[401, .25], [408, 3600]] });
  const { input, n } = call('load', {text});
  assert.equal(input.unmatched_rows, 2);
  assert.equal(input.gaps, 2);
  assert.equal(input.periods.length, 2);
  assert.equal(input.periods[0].samples, 203);
  assert.equal(n, 1199);
  assert.equal(input.recorded_s, (2400 - 3) / 32);
  const series = call('plots', {stage: 'load', limit: 20})[0].series;
  for (const line of series) assert.equal(line.y.filter(v => v === null).length, 2);
  const [header, ...rows] = processTrace(call);
  const get = (i, key) => Number(rows[i][header.indexOf(key)]);
  assert.equal(get(200,'TimeStamp_Original'), 70000 + 401/32 + .25);
  assert.equal(get(200,'ReferenceTime_Original'), 70000 + 402/32 + .25);
  assert.equal(get(203,'TimeStamp_Original'), 73600 + 409/32 + .25);
  assert.equal(get(203,'ReferenceTime_Original'), 73600 + 408/32 + .25);
  call('set_slice', {start: 1, end: input.periods[1].end});
  processTrace(call);
  const [qc] = call('quality_data',{includeTrace:true});
  assert.equal(qc.corrected.runs.at(-1), 2);
  const period = input.periods[1];
  call('set_slice', period);
  assert.equal(call('info').n, period.samples);
  assert.equal(call('fit').origin_s, period.start);
  assert.equal(call('plots',{stage:'fit'})[0].series[0].x[0], period.start);
  assert.deepEqual(JSON.parse(call('audit')).settings.input, input);
});

test('a single row between dropouts has no fresh partner and cannot bridge the two runs', () => {
  const call = createEngine();
  const text = alternating({n: 201, pauses: [[100, .5], [101, 1]]});
  const info = call('load', {text});
  assert.equal(info.input.gaps, 2);
  assert.equal(info.input.unmatched_rows, 1);
  assert.equal(info.n, 100);
  const [signal, reference] = call('plots',{stage:'load'})[0].series;
  assert.equal(signal.x[50], null);
  assert.equal(reference.x[50], null);
  assert.equal(signal.y[51], Number(text.split('\n')[102].split(',')[2]));
  assert.equal(reference.y[51], Number(text.split('\n')[103].split(',')[1]));
});

test('sidecars can use the acquisition clock or elapsed time', () => {
  const call = createEngine();
  call('load', {text: alternating({phase:0, xy:true})});
  for (const origin of [70000, 0]) {
    const t = 1000 * origin;
    const track = 'TimeStamp,Position\n' + t + ',10;11\n' + (t + 80000) + ',20;21';
    assert.equal(call('load_tracking', {text:track, unit:'ms'}).coverage, 100);
    assert.equal(call('info').tracking_source, 'external');
    const events = 'TimeStamp,Name,State\n' + (t + 3000) + ',A,1\n' + (t + 3100) + ',A,0';
    call('load_events', {text:events});
    call('define_events', {polarity:1, types:[{name:'Event',channel:'A'}]});
    assert.deepEqual(call('event_overlay')[0].times, [3]);
  }
});

test('ZIP discovery, QC, peaks and exports match the single-file workflow for both named layouts', async () => {
  const source = [alternating({xy:true}), alternating({phase:0}).split('\n').map(line => {
    const [t, ref, signal] = line.split(',');
    return [t, signal, ref].join(',');
  }).join('\n')];
  const zip = Files.archive();
  for (let i = 0; i < source.length; i++) await zip.add('folder/' + i + '.csv', source[i]);
  const file = new File([zip.finish()], 'input.zip');
  const {recordings, warnings} = await Files.discover([{file, path:file.name}], createEngine());
  assert.deepEqual(warnings, []);
  assert.equal(recordings.length, 2);
  for (const [index, record] of recordings.entries()) {
    const options = {percentile:25, prominence:5}, request = {record, options};
    const data = await Batch.process(request);
    assert.deepEqual(data.errors, []);
    const call = createEngine();
    call('load', {text:source[index]});
    processTrace(call);
    assert.deepEqual(data.peaks, call('peaks'));
    assert.deepEqual(data.quality[0].score, call('quality_data')[0].score);
    assert.equal(data.info.tracking, index === 0);
    assert.equal(data.info.rate, 16);
    const csv = Batch.summaryCSV([{index, record, data, options}]);
    assert.equal(csv.includes('Embedded X/Y'), index === 0);
    const {files} = await Batch.process({...request, export:true, cache:data.cache});
    assert.equal(await files['processed.csv'].text(), call('export'));
  }
});
