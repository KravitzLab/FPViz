'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const {createEngine, traceLimits, traceRange} = require('../engine.js');

test('default Y scale keeps the middle 99% of amplitudes, independently of time order', () => {
  const values = Float64Array.from({length:1001}, (_,i) => i);
  values[0] = -50000;
  values[1000] = 80000;
  values.reverse();
  const input = values.slice();
  const limits = traceLimits(values);
  assert.deepEqual(limits.middle99,[5,995]);
  assert.deepEqual(limits.central,[50,950]);
  assert.deepEqual(limits.full,[-50000,80000]);
  assert.deepEqual(traceRange([{limits}]),[5-990*.06,995+990*.06]);
  assert.deepEqual(traceRange([{limits}], 'middle99'),traceRange([{limits}]));
  assert.deepEqual(values,input);
});

test('the middle 90% by amplitude ignores a large dip even halfway through a trace', () => {
  const z = Float64Array.from({length:101}, (_,i) => i);
  z[0] = -200;
  z[50] = -82.8;
  z[100] = 300;
  const original = z.slice();
  const limits = traceLimits(z);
  assert.deepEqual(limits.central, [4,95]);
  assert.deepEqual(limits.time, [-82.8,95]);
  assert.deepEqual(limits.full, [-200,300]);
  assert.deepEqual(z, original);
  assert.deepEqual(traceRange([{limits}], 'central'), [4-91*.06,95+91*.06]);
});

test('scaling combines separate signal and reference bounds and ignores overlays', () => {
  const signal = Array.from({length:101}, (_,i) => i);
  const ref = signal.map(y => y+500);
  signal[100] = 2000;
  ref[0] = -8000;
  const lines = [{limits:traceLimits(signal)}, {limits:traceLimits(ref)}, {y:[1e6],kind:'markers'}];
  assert.deepEqual(traceRange(lines, 'central'), [5-590*.06,595+590*.06]);
  assert.deepEqual(traceRange(lines, 'full'), [-8600,2600]);
  assert.equal(traceRange([{y:[2,3]}], 'central'), null);
});

test('short, flat and missing data do not produce a collapsed or invalid scale', () => {
  assert.equal(traceLimits([NaN,null,Infinity,-Infinity]), null);
  assert.deepEqual(traceLimits([NaN,null,3,5,Infinity,4]).central, [3,5]);
  assert.deepEqual(traceRange([{limits:traceLimits(new Array(60).fill(0))}]), [-.05,.05]);
  assert.deepEqual(traceLimits([NaN,null,3,5,Infinity,4]).middle99,[3,5]);
  assert.deepEqual(traceLimits([40,...new Array(500).fill(3)]).middle99,[3,40]);
  const sparse = traceLimits([40,...new Array(100).fill(3)]);
  assert.deepEqual(sparse.central,[3,40]);
  assert.deepEqual(sparse.time,[3,40]);
});

test('a compact preview uses all readings in its requested time window and keeps extreme samples', () => {
  const run = createEngine();
  const values = Array.from({length:1001}, (_,i) => 200+i%100);
  values[375] = 1;
  values[751] = 10000;
  const text = ['TimeStamp,CH1-470,CH1-410', ...values.map((v,i) => [i*100,v,80+i%7].join(','))].join('\n');
  run('load',{text,name:'test.csv',unit:'ms'});
  const preview = args => run('plots',{stage:'slice',limit:24,...args})[0].series[0];
  const compact = preview({});
  assert.ok(compact.y.length <= 24);
  assert.ok(compact.y.includes(1) && compact.y.includes(10000));
  assert.deepEqual(compact.limits,traceLimits(values));
  assert.deepEqual(compact.limits.middle99,[200,299]);
  assert.deepEqual(compact.limits,preview({limit:5000}).limits);
  assert.deepEqual(preview({lo:35,hi:40}).limits,traceLimits(values.slice(350,401)));
});
