'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createEngine: createTechnicalEngine } = require('../engine.js');
// Existing assertions test the retained historical integrated score and its
// diagnostics. The production technical score has its own separate test suite.
function createEngine(options) {
  const run=createTechnicalEngine(options);
  return (action,args)=>{
    const result=run(action,args);
    if(action!=='quality_data')return result;
    return result.map(r=>({...r,score:r.score.historicalScore,
      windows:r.windows.map(w=>({...w,score:w.score.historicalScore}))}));
  };
}
const { findPeaks, butterworth, zeroPhase, regression, median, quantile, quantileInPlace, selectInPlace, fitExponential } = require('../numerics.js');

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

function qualityFixture({ gap = 0, frozen = 0, shared = false, flatReference = false, samples = 1200, peaks = true } = {}) {
  const call = createEngine();
  const rows = ['TimeStamp,CH1-470,CH1-410'];
  for (let i = 0; i < samples; i++) {
    const pulse = peaks ? 10 * Math.exp(-(((i % 100 - 50) / 4) ** 2)) : 0;
    const signal = i < frozen ? 500 : 500 + Math.sin(i / 7) + .005 * Math.cos(i * 2) + pulse;
    const reference = flatReference ? 1500 : shared ? signal : 1500 + Math.cos(i / 11);
    rows.push([(i + (i >= 600 ? gap : 0)) * 100, signal, reference].join(','));
  }
  call('load', { text: rows.join('\n'), name: 'quality.csv', unit: 'ms' });
  return call;
}

test('QC reports dropped or frozen samples separately from points and manual exclusions', () => {
  const call = qualityFixture();
  call('set_slice', { ranges: [{ mode: 'exclude', start: 40, end: 60 }] });
  const [retained] = call('quality_data');
  assert.equal(retained.missing, 0);
  assert.equal(retained.metrics.continuity, 1);
  const [gap] = qualityFixture({ gap: 100 })('quality_data');
  assert.equal(gap.missing, 100);
  near(gap.metrics.continuity, 1200 / 1300, 1e-10);
  const [frozen] = qualityFixture({ frozen: 100 })('quality_data');
  assert.equal(frozen.frozen, 100);
  for (const { score } of [retained, gap, frozen]) {
    assert.equal(score.protocol, 'integrated-v1');
    assert.ok(Number.isFinite(score.value));
    assert.ok(!score.factors.some(f => f.key === 'continuity'));
    assert.equal(score.value, Math.min(Math.round(score.factors.reduce((sum, f) => sum + f.points, 0)),...score.caps.map(c=>c.limit)));
  }
  assert.ok(frozen.score.caps.some(c=>c.reason==='Raw integrity'));
  assert.ok(frozen.score.value<=59);
});

test('quality score flags a shared reference and distinguishes flat signals from insufficient data', () => {
  const [shared] = qualityFixture({ shared: true })('quality_data');
  near(shared.metrics.reference_r, 1, 1e-10);
  assert.equal(shared.score.factors.find(f => f.key === 'reference_r').points, 0);
  assert.ok(shared.score.value <= 49);
  assert.equal(qualityFixture({ frozen: 1200 })('quality_data')[0].score.value, 0);
  assert.equal(qualityFixture({ flatReference: true })('quality_data')[0].score.value, null);
  assert.equal(qualityFixture({ samples: 150 })('quality_data')[0].score.value, null);
});

function qualityRecording(count, modify = () => {}) {
  const rows = ['TimeStamp,CH1-470,CH1-410,CH2-470,CH2-410'];
  for (let i = 0; i < count; i++) {
    const transient = 5 * Math.exp(-(((i % 120 - 60) / 8) ** 2));
    const x = Math.sin(i / 7) + .15 * Math.cos(i * 1.7) + transient;
    const ref = 400 + Math.cos(i / 11);
    const row = [100 * i, 500 + x, ref, 500 - x, ref];
    modify(row, i);
    rows.push(row.join(','));
  }
  return { text: rows.join('\n'), name: 'quality.csv', unit: 'ms' };
}

test('peak dominance rewards only larger upward events and never spans a cut', () => {
  const call = createEngine();
  call('load', qualityRecording(9000));
  const [up, down] = call('quality_data');
  assert.equal(up.window_count, 3);
  assert.ok(up.metrics.skewness > 0 && down.metrics.skewness < 0);
  near(up.metrics.window_skew, -down.metrics.window_skew, 1e-8);
  near(up.metrics.peak_dominance, -down.metrics.peak_dominance, 1e-8);
  assert.equal(up.score.factors[0].points, 5);
  assert.equal(down.score.factors[0].points, 0);
  assert.ok(down.windows.every(w => w.score.factors[0].points === 0));
  assert.deepEqual(up.score.factors.map(f => [f.label,f.weight]),
    [['Peak dominance',5],['Power < 2 Hz',40],['Reference overlap',15],['Peak prominence (Z)',40]]);
  assert.equal(up.score.factors.reduce((sum, f) => sum + f.weight, 0), 100);
  assert.deepEqual(up.suggestions, []);
  call('set_slice', { ranges: [{mode: 'exclude', start: 400, end: 420}] });
  const [cut] = call('quality_data');
  assert.equal(cut.window_count, 2);
  assert.deepEqual(cut.windows.map(w => w.start), [0, 420.1]);
  assert.ok(cut.windows.every(w => w.newRun));
  assert.equal(cut.metrics.continuity, 1);
  call('set_slice', { ranges: [{mode: 'include', start: 0, end: 450}, {mode: 'exclude', start: 200, end: 205}] });
  const [short] = call('quality_data');
  assert.equal(short.window_count, 0);
  assert.equal(short.metrics.window_skew, null);
  assert.deepEqual(short.windows, []);
  assert.deepEqual(short.score.factors.map(f => f.weight), [5,40,15,40]);
  assert.equal(short.score.factors.reduce((sum, f) => sum + f.weight, 0), 100);
});

test('QC retains descriptive skewness and scores changes locally for each channel', () => {
  const call = createEngine();
  call('load', qualityRecording(9300, (row, i) => {
    if (i < 3000) row[1] = 500 + Math.sin(i / 7) + (i % 240 < 120 ? 9 : -9) * Math.exp(-(((i % 120 - 60) / 5) ** 2));
    if (i >= 6000) row[2] = row[1] - 100; // Match the signal without adding a baseline jump.
  }));
  const [first, second] = call('quality_data');
  const blocks = first.windows;
  assert.deepEqual(blocks.map(w => [w.start, w.end, w.newRun]), [[0,300,true],[300,600,false],[600,900,false]]);
  const skew = blocks.map(w => w.skewness).sort((a,b) => a-b);
  near(first.metrics.window_skew, skew[1], 1e-10);
  assert.ok(first.metrics.window_skew > Math.abs(blocks[0].skewness) + .5);
  assert.ok(Number.isFinite(blocks[0].score.value));
  assert.ok(blocks[0].score.value < blocks[1].score.value);
  assert.ok(blocks[2].score.value <= 49);
  assert.equal(blocks[2].score.factors.find(f => f.key === "reference_r").points, 0);
  assert.equal(second.windows[2].score.factors[0].points, 0);
  assert.equal(second.windows[2].score.value, null);
  assert.equal(first.score.protocol, "integrated-v1");
  assert.notEqual(first.score.value, Math.round(blocks.reduce((sum,w) => sum+w.score.value,0)/blocks.length));
  call('load', qualityRecording(9000, (row, i) => {
    if (i >= 3000) row[0] += 10000;
    if (i >= 3000 && i < 6000) row[2] = 400;
  }));
  const [gap] = call('quality_data');
  assert.deepEqual(gap.windows.map(w => [w.start, w.newRun, w.score.label]),
    [[0,true,'Strong'],[310,true,'Unscored'],[610,false,'Strong']]);
  assert.match(gap.windows[1].score.reason, /reference is flat/);
});

test('a return from a dip does not count as an upward peak for the badge or timeline', () => {
  const call = createEngine();
  call('load', qualityRecording(9000, (row, i) => {
    const pulse = 5 * Math.exp(-(((i % 120 - 60) / 8) ** 2));
    row[1] = 500 + pulse;
    row[3] = 500 - pulse;
  }));
  const [up,down] = call('quality_data');
  assert.equal(up.metrics.scored_peaks, 75);
  assert.equal(up.metrics.peak_dominance, 1);
  assert.equal(up.metrics.scored_dips, 0);
  assert.equal(up.transients.filtered[0].negative_total, 0);
  assert.equal(up.transients.filtered[0].positive_total, 75);
  // A symmetric peak can earn height points but no decay advantage.
  near(up.metrics.decay_rise, 1, 1e-8);
  assert.ok(up.score.value<=59);
  assert.ok(up.score.caps.some(c=>c.reason==="Raw integrity"));
  assert.equal(down.transients.filtered[0].negative_total, 75);
  assert.equal(down.metrics.scored_peaks, 0);
  assert.equal(down.metrics.peak_dominance, -1);
  for (const score of [down.score, ...down.windows.map(w => w.score)]) {
    assert.equal(score.factors[0].points, 0);
    assert.equal(score.value, null);
    assert.match(score.reason, /five upward peaks/);
  }
});

test('QC scores and trends stay identical after fitting, motion correction, normalization and filtering', () => {
  const call = createEngine();
  call('load', qualityRecording(6600));
  const before = call('quality_data');
  call('fit');
  call('motion');
  call('norm');
  call('set_bandpass_filter', { low: .1, high: 3 });
  assert.equal(call('info').bandpass_applied, true);
  assert.deepEqual(call('quality_data'), before);
});

test('QC size cutoffs select signed peaks and dips independently of scoring and handle empty averages', () => {
  const call = createEngine();
  call('load', qualityRecording(9000));
  const [up, down] = call('quality_data');
  const { filtered, relative, positive_total } = up.transients;
  assert.deepEqual(filtered.map(t => t.minZ), [1,1.5,2,3]);
  assert.ok(filtered[0].positive_total < positive_total);
  for (const [i,t] of filtered.entries()) {
    const mirrored = down.transients.filtered[i];
    assert.equal(t.positive_total, mirrored.negative_total);
    assert.equal(t.negative_total, mirrored.positive_total);
    assert.equal(t.positive_n, t.positive_total);
    assert.equal(t.negative_n, t.negative_total);
    near(t.positive[relative.indexOf(0)], -mirrored.negative[relative.indexOf(0)], 1e-8);
    if (i) {
      assert.ok(t.positive_total <= filtered[i-1].positive_total);
      assert.ok(t.negative_total <= filtered[i-1].negative_total);
    }
  }
  assert.equal(filtered[2].negative_n, 0);
  assert.equal(filtered[2].asymmetry, 1);
  assert.equal(down.transients.filtered[2].asymmetry, -1);
  const [smooth] = qualityFixture({ peaks: false })('quality_data');
  const empty = smooth.transients.filtered.at(-1);
  assert.equal(empty.positive_n + empty.negative_n, 0);
  assert.equal(empty.asymmetry, null);
  assert.ok([...empty.positive,...empty.negative].every(v => v === null));
  assert.ok(smooth.transients.positive_n > 0);
  assert.ok(smooth.metrics.peak_dominance < .01);
  assert.equal(smooth.metrics.shape_peaks, 0);
  assert.equal(smooth.score.value, null);
});

// Seeded, paired signals. Change one feature at a time and pass the generated
// samples through the same CSV import and QC path as a recorded channel.
function simulatedRecording({
  rate = 15, seed = 1, rise = .15, decay = .65, amplitude = 8,
  noise = .15, share = 0, scale = 1, dips = 0, spike = false
} = {}) {
  let state = seed;
  function random() {
    state = (Math.imul(1664525, state) + 1013904223) >>> 0;
    return (state + .5) / 4294967296;
  }
  const gaussian = () => Math.sqrt(-2 * Math.log(random())) * Math.cos(2 * Math.PI * random());
  const pulse = t => Math.exp(-Math.abs(t) / (t < 0 ? rise : decay));
  const rows = ['TimeStamp,CH1-470,CH1-410'];
  for (let i = 0; i < 300 * rate; i++) {
    const t = i / rate;
    const event = amplitude * pulse(t % 10 - 5) - dips * pulse(t % 10 - 1.5);
    const signal = event + noise * gaussian() + (spike && i === 107 * rate ? 500 : 0);
    const reference = share * signal + (1 - Math.abs(share)) * gaussian();
    rows.push([t * 1000, 500 + scale * signal, 1400 + reference].join(','));
  }
  const call = createEngine();
  call('load', { text: rows.join('\n'), name: 'simulation.csv', unit: 'ms' });
  return call;
}

const simulatedQC = options => simulatedRecording(options)('quality_data')[0];

test('QC retains descriptive kinetics at different sample rates without weighting asymmetry', () => {
  for (const rate of [10, 15, 30]) {
    const clean = simulatedQC({ rate });
    const symmetric = simulatedQC({ rate, rise: .4, decay: .4 });
    const reverse = simulatedQC({ rate, rise: .65, decay: .15 });
    assert.equal(clean.metrics.shape_peaks, 30);
    assert.equal(clean.metrics.scored_dips, 0);
    assert.equal(clean.score.value, 100);
    near(symmetric.metrics.decay_rise, 1, .05);
    assert.ok(symmetric.score.value >= 80);
    assert.ok(!symmetric.score.factors.some(f=>f.key==="decay_rise"));
    assert.ok(clean.metrics.decay_rise > 3 && reverse.metrics.decay_rise < .4);
    assert.ok(!reverse.score.factors.some(f=>f.key==="decay_rise"));
    near(clean.metrics.low_fraction, reverse.metrics.low_fraction, .005);
    const scaled = simulatedQC({ rate, scale: 5 });
    // Nonlinear bleaching fits can converge at slightly different tolerances.
    for (const f of clean.score.factors) near(scaled.metrics[f.key], f.value, f.key === 'reference_r' ? 2e-6 : f.key === 'transient_z' ? .03 : 1e-8);
  }
});

test('corrected peak prominence rewards strong rather than weak transients', () => {
  for (const seed of [1, 2, 3]) {
    const high = simulatedQC({seed, amplitude: 8, noise: .3});
    const low = simulatedQC({seed, amplitude: .6, noise: .3});
    const part = score => score.factors.find(f => f.key === 'transient_z');
    assert.equal(part(high.score).points, 40);
    for (const report of [high, low]) {
      for (const score of [report.score, ...report.windows.map(w => w.score)]) {
        const factor = part(score);
        assert.equal(factor.weak, 1);
        assert.equal(factor.strong, 6);
        assert.equal(factor.points, 40 * Math.max(0, Math.min(1, (factor.value - 1) / 5)));
      }
    }
    assert.ok(part(low.score).points < part(high.score).points);
    assert.ok(high.metrics.transient_z > low.metrics.transient_z);
    assert.equal(high.plots.amplitudeCount, high.metrics.transient_z_count);
    assert.equal(part(high.windows[0].score).value, part(high.score).value);
  }
});

test('QC compares peak and dip sizes even when their counts match', () => {
  const similar = simulatedQC({ dips: 8 }), smaller = simulatedQC({ dips: 4 });
  assert.equal(smaller.metrics.scored_dips, similar.metrics.scored_dips);
  assert.equal(smaller.metrics.scored_peaks, similar.metrics.scored_peaks);
  assert.ok(smaller.metrics.peak_dominance > .25 && Math.abs(similar.metrics.peak_dominance) < .06);
  assert.ok(smaller.score.factors[0].points > similar.score.factors[0].points);
  const inverted = simulatedQC({ amplitude: -8 });
  assert.equal(inverted.metrics.peak_dominance, -1);
  assert.equal(inverted.score.factors[0].points, 0);
  assert.equal(inverted.score.value, null);
});

test('adding fast noise reduces low-frequency power and an isolated artifact cannot earn a high score', () => {
  for (const seed of [1, 2, 3]) {
    const noisy = simulatedQC({ seed, noise: 2.2 }), white = simulatedQC({ seed, amplitude: 0, noise: 1 });
    assert.ok(noisy.metrics.low_fraction < .55 && noisy.score.value < 80);
    assert.ok(white.metrics.low_fraction < .35 && white.score.value < 50);
    near(white.metrics.low_fraction + white.metrics.hf_fraction, 1, 1e-12);
  }
  const call = simulatedRecording({ spike: true });
  const [before] = call('quality_data');
  assert.equal(before.suggestions.length, 1);
  assert.equal(before.score.value, null);
  const { start, end } = before.suggestions[0];
  call('set_slice', { ranges: [{ mode: 'exclude', start, end }] });
  const [after] = call('quality_data');
  assert.equal(after.suggestions.length, 0);
  assert.ok(after.score.value >= 80);
});

test('reference overlap needs at most 0.05 for full points in the badge and the trend', () => {
  for (const [share, expected, points] of [[.030, .0484, 20], [.0313, .0504, 19], [.1262, .21, 16], [1, 1, 0], [-1, -1, 0]]) {
    const channel = simulatedQC({ share });
    near(channel.metrics.reference_r, expected, .001);
    for (const score of [channel.score, channel.windows[0].score]) {
      const part = score.factors.find(f => f.key === 'reference_r');
      near(part.points,15*Math.max(0,Math.min(1,(.85-Math.abs(part.value))/.8)),1e-10);
      assert.equal(part.points === part.weight, Math.abs(part.value) <= .05);
      if (Math.abs(share) === 1) {
        assert.ok(score.value <= 49);
        assert.equal(score.factors.find(f => f.key === "transient_z").points, 0);
      }
    }
  }
});

test('QC and the motion scatter use the same signed r, including shared slow changes', () => {
  const call = createEngine();
  // Both channels share a slow wave. Their faster fluctuations are independent.
  const rows = ['TimeStamp,CH1-470,CH1-410'];
  for (let i = 0; i < 6000; i++) {
    const t = i / 10;
    const drift = 2 * Math.sin(2 * Math.PI * t / 80) + 20 * Math.exp(-t / 130) + 10 * Math.exp(-t / 20);
    rows.push([100 * i, 500 + drift + Math.sin(2 * t), 1200 + drift + Math.cos(3 * t)].join(','));
  }
  call('load', { text: rows.join('\n'), name: 'drift.csv', unit: 'ms' });
  const before = call('info'), audit = call('audit');
  const [preview] = call('quality_data');
  assert.deepEqual(call('info'), before);
  assert.equal(call('audit'), audit);
  assert.throws(() => call('export'), /Finish normalization/);
  call('fit');
  const fit = call('motion');
  assert.ok(fit.r > .75);
  assert.equal(preview.metrics.reference_r, fit.r);
  assert.deepEqual(call('quality_data')[0], preview);
  const plot = limit => call('plots', { stage: 'motion', limit }).find(p => p.panel === 'regression').series;
  const [samples, line] = plot(6000);
  const dots = plot(1500)[0];
  assert.deepEqual(preview.plots.reference, { x: dots.x, y: dots.y, slope: fit.slope, intercept: fit.intercept });
  assert.equal(samples.x.length, call('info').n);
  assert.equal(line.name, 'OLS fit · r = ' + fit.r.toFixed(3));
  assert.deepEqual(plot(60)[1], line);
  for (const [i, x] of line.x.entries()) near(line.y[i], fit.intercept + x * fit.slope, 1e-12);
});

test('reference preview follows each channel, custom fit bounds and new exclusions', () => {
  const call = createEngine();
  call('load', qualityRecording(6400, (row, i) => {
    row[1] += 30 * Math.exp(-i / 900);
    row[2] += 10 * Math.exp(-i / 500) + .6 * Math.sin(i / 7);
    row[4] = row[2];
  }));
  const original = call('quality_data');
  const bounds = { start: 60, end: 450 };
  const preview = call('quality_data', bounds);
  call('fit', bounds);
  const result = call('motion');
  const actual = call('quality_data');
  assert.deepEqual(actual, preview);
  for (const [i, channel] of actual.entries()) {
    assert.equal(channel.metrics.reference_r, result[channel.id].r);
    assert.notEqual(channel.metrics.reference_r, original[i].metrics.reference_r);
    const { series } = call('plots', { stage: 'debleach', limit: 6400 })[i];
    for (const [j, window] of channel.windows.entries()) {
      const [fl, uv] = series.map(s => s.y.slice(j * 3000, (j + 1) * 3000));
      near(window.score.factors.find(f => f.key === "reference_r").value, regression(uv, fl).r, 1e-12);
    }
  }
  assert.ok(result.CH1.r > 0 && result.CH2.r < 0);
  call('set_slice', { ranges: [{ mode: 'exclude', start: 90, end: 155 }] });
  const cut = call('quality_data');
  call('fit');
  const refit = call('motion');
  for (const channel of cut) assert.equal(channel.metrics.reference_r, refit[channel.id].r);
});

test('a failed bleaching fit affects only that channel and never substitutes a different correlation', () => {
  const call = createEngine();
  call('load', qualityRecording(3000, row => { row[4] -= 1000; }));
  const [ok, failed] = call('quality_data');
  assert.ok(Number.isFinite(ok.metrics.reference_r));
  assert.equal(failed.score.value, null);
  assert.match(failed.score.reason, /fit unavailable/);
  assert.equal(failed.plots.reference, null);
  assert.ok(failed.histogram.x.length);
});

test('the miniatures show the same input data as the three signal checks', () => {
  const { metrics, plots } = simulatedQC({ dips: 4 });
  const p = metrics.peak_height, d = metrics.dip_depth;
  near(metrics.peak_dominance, (p - d) / (p + d), 1e-12);
  const { frequency, power } = plots.spectrum;
  const linear = power.map(db => 10 ** (db / 10));
  const low = linear.reduce((sum, v, i) => sum + (i && frequency[i] < 2 ? v : 0), 0);
  near(metrics.low_fraction, low / linear.slice(1).reduce((a,b) => a+b), 1e-10);
  const { peaks, dips, meanPeak, meanDip } = plots.sizes;
  const median = a => (a[Math.floor((a.length - 1) / 2)] + a[Math.floor(a.length / 2)]) / 2;
  const mean = a => a.reduce((sum, v) => sum + v, 0) / a.length;
  assert.equal(peaks.length, 25);
  assert.equal(dips.length, 25);
  near(median(peaks), p, 1e-12);
  near(median(dips), d, 1e-12);
  near(mean(peaks), meanPeak, 1e-12);
  near(mean(dips), meanDip, 1e-12);
  assert.equal(plots.meanPeak.n, metrics.shape_peaks);
});

test('the average peak uses only timed upward events, with mean individual rise and decay durations', () => {
  // Alternating triangular peaks, with half-height crossings 0.1 or 0.2 s
  // before the apex and 0.4 or 0.6 s after. Tiny background keeps the noise estimate nonzero.
  const rows = ['TimeStamp,CH1-470,CH1-410'];
  for (let i = 0; i < 2000; i++) {
    const x = (i % 200 - 100) / 20;
    const odd = Math.floor(i / 200) % 2;
    const width = x < 0 ? (odd ? .4 : .2) : (odd ? 1.2 : .8);
    const v = Math.max(0, 1 - Math.abs(x) / width) * (odd ? 8 : 12);
    rows.push([50 * i, 100 + v + 1e-5 * Math.sin(i), 300 + Math.cos(i / 7)].join(','));
  }
  const call = createEngine();
  call('load', { name: 'ramps.csv', text: rows.join('\n'), unit: 'ms' });
  const { plots, metrics } = call('quality_data')[0];
  const { x, y, n, rise, decay } = plots.meanPeak;
  assert.equal(n, 10);
  near(y[x.indexOf(0)], 10, .0001);
  near(rise, .15, .0001);
  near(decay, .5, .0001);
  near(metrics.decay_rise, 3.5, .0001);
  assert.deepEqual(plots.sizes.dips, []);
  assert.equal(plots.sizes.meanDip, null);
  assert.equal(plots.sizes.peaks.length, 8);
});

test('an unmeasurable peak has no mean shape or fabricated data points', () => {
  const call = createEngine();
  call('load', qualityRecording(6000, row => { row[1] = 500; }));
  const [channel] = call('quality_data');
  assert.equal(channel.plots.meanPeak, null);
  assert.deepEqual(channel.plots.sizes, { peaks: [], dips: [], meanPeak: null, meanDip: null });
});

test('QC previews the default processed Z-score without advancing the workflow and follows the active filter', () => {
  const call = createEngine();
  call('load', qualityRecording(9800));
  call('set_slice', { ranges: [{ mode: 'exclude', start: 51, end: 73 }] });
  const bounds = { start: 40, end: 800 };
  const before = call('audit'), info = call('info');
  const preview = call('quality_data', { ...bounds, includeTrace: true, percentile: 40 });
  assert.deepEqual(call('info'), info);
  assert.equal(call('audit'), before);
  call('fit', bounds);
  call('motion');
  call('norm', { percentile: 40 });
  call('set_bandpass_filter', { low: .1, high: 3 });
  const after = call('quality_data', { includeTrace: true });
  const norm = call('plots', { stage: 'norm', limit: 20000, processed:true });
  for (const [i, channel] of after.entries()) {
    const { time, z, runs, percentile } = channel.corrected;
    assert.equal(percentile, 40);
    assert.notDeepEqual(channel.corrected.z, preview[i].corrected.z);
    assert.equal(time.length, info.n);
    assert.equal(z.length, time.length);
    assert.equal(runs.at(-1), 1);
    assert.ok(time[runs.indexOf(1)] > 73);
    assert.deepEqual([...time], norm[i].series[0].x.filter(Number.isFinite));
    assert.deepEqual([...z], norm[i].series[0].y.filter(Number.isFinite));
  }
  assert.notDeepEqual(preview[0].corrected.z, preview[1].corrected.z);
});

test('QC marks recording gaps and handles a channel with no usable reference', () => {
  const call = createEngine();
  call('load', qualityRecording(6400, (row, i) => {
    if (i >= 3100) row[0] += 5000;
    row[4] = 400;
  }));
  const [ok, bad] = call('quality_data', { includeTrace: true });
  assert.equal(ok.corrected.runs.indexOf(1), 3100);
  assert.equal(ok.corrected.time[3100], 315);
  assert.equal(bad.corrected, null);
  assert.equal(bad.score.value, null);
  assert.equal(bad.score.stability.deduction, 0);
  assert.equal(ok.score.stability.spread, null);
  assert.equal(ok.score.stability.deduction, 0);
});

test('QC stability leaves steady blocks alone and caps the penalty for alternating signals', () => {
  function measure(variable) {
    const rows = ['TimeStamp,CH1-470,CH1-410'];
    for (let i = 0; i < 15000; i++) {
      const t = i / 10, noisy = variable && Math.floor(i / 3000) % 2;
      const signal = noisy ? 500 + .25 * Math.sin(i * 1.7) + .3 * Math.cos(i * .87) + .25 * Math.sin(i * .835)
        : 500 + 10 * Math.exp(-Math.abs(t % 10 - 5) / (t % 10 < 5 ? .25 : .6)) + .1 * Math.sin(i * 2.3) + .03 * Math.cos(i * 2.45);
      const reference = noisy ? signal * .5 : 250 + Math.cos(i * .53);
      rows.push([t * 1000, signal, reference].join(','));
    }
    const call = createEngine();
    call('load', { text: rows.join('\n'), name: 'alternating.csv', unit: 'ms' });
    return call('quality_data')[0];
  }
  const steady = measure(false), changing = measure(true);
  assert.deepEqual(steady.score.stability, { valid: 5, total: 5, base: 100, spread: 0, deduction: 0 });
  const { spread, deduction, base } = changing.score.stability;
  const ordered = changing.windows.map(w => w.legacyScore).sort((a, b) => a - b);
  near(spread, .6 * (ordered[4] - ordered[0]) + .4 * (ordered[3] - ordered[1]), 1e-10);
  assert.equal(deduction, 10);
  assert.ok(changing.score.value<=49);
  assert.ok(changing.score.caps.some(c=>c.reason==="Local instability"));
  assert.ok(changing.windows.every(w => w.score.stability.total===0));
  assert.deepEqual(changing.windows.filter((_, i) => !(i % 2)).map(w => w.score.value), [100, 100, 100]);
});

test('QC stability ignores unscored and partial blocks and compares each channel separately', () => {
  const call = createEngine();
  call('load', qualityRecording(9300, (row, i) => {
    if (i >= 3000 && i < 6000) row[2] = 400;
    if (i >= 6000) row[2] = row[1] - 100;
  }));
  const [channel] = call('quality_data');
  assert.equal(channel.windows[1].score.value, null);
  assert.deepEqual(channel.score.stability, { valid: 2, total: 3, spread: null, deduction: 0, base: channel.score.stability.base });
});

test('QC suggestions are opt-in, channel-specific and reversible on the original time axis', () => {
  const call = createEngine();
  call('load', qualityRecording(7200, (row, i) => {
    if (i === 1300) row[1] += 800;
    if (i === 1320) row[1] -= 600;
    if (i === 5000) row[2] -= 180;
  }));
  const manual = [{ mode: 'exclude', start: 20, end: 30 }];
  call('set_slice', { ranges: manual });
  const before = call('info');
  const [first, second] = call('quality_data');
  assert.deepEqual(call('info'), before);
  assert.equal(first.suggestions.length, 2);
  assert.deepEqual(second.suggestions, []);
  // Scale on the retained samples using the original clock, even after the cut.
  call('fit'); call('motion'); call('norm');
  // Compare the report and plot after the same explicit unfiltered processing.
  const reports = call('quality_data', {includeTrace:true});
  const plots = call('plots',{stage:'norm',limit:80});
  for (const [i, report] of reports.entries()) {
    const {time,z} = report.corrected;
    const kept = z.filter((v,j) => !report.suggestions.some(r => time[j]>=r.start && time[j]<=r.end));
    const limits = plots[i].series[0].limits;
    assert.equal(limits.auto[1], Math.max(...kept));
    assert.equal(limits.full[1], Math.max(...z));
    assert.deepEqual(call('spectral_data')[i].preview_series[0].limits, limits);
  }
  const [a, b] = first.suggestions;
  assert.ok(a.fluorescence && !a.reference && a.start < 130 && a.end > 132);
  assert.ok(!b.fluorescence && b.reference && b.start < 500 && b.end > 500);
  assert.ok(a.strength > b.strength);
  const accepted = first.suggestions.map(({start, end}) => ({mode:'exclude', start, end, source:'quality', channel:'CH1'}));
  call('set_slice', { ranges: [...manual, accepted[0]] });
  assert.deepEqual(call('quality_data')[0].suggestions, [b]);
  call('set_slice', { ranges: [...manual, ...accepted] });
  const [after] = call('quality_data');
  assert.deepEqual(after.suggestions, []);
  assert.equal(after.missing, 0);
  assert.notEqual(after.metrics.hf_fraction, first.metrics.hf_fraction);
  assert.deepEqual(JSON.parse(call('audit')).settings.slice.ranges, [...manual, ...accepted]);
  call('set_slice', { ranges: manual });
  const [restored] = call('quality_data');
  assert.deepEqual(restored.suggestions, first.suggestions);
  assert.equal(restored.score.value, first.score.value);
  call('load', qualityRecording(7200));
  assert.deepEqual(call('quality_data')[0].suggestions, []);
});

test('QC groups a sustained step but separates nearby bursts across a timestamp gap', () => {
  const call = createEngine();
  call('load', qualityRecording(4000, (row, i) => {
    if (i >= 500 && i < 700) { row[1] += 200; row[2] += 200; }
    if (i >= 2000) row[0] += 1000;
    if (i === 1998 || i === 2002) row[1] -= 500;
  }));
  const [channel] = call('quality_data');
  assert.equal(channel.suggestions.length, 3);
  const [step, left, right] = channel.suggestions.sort((a,b) => a.start - b.start);
  assert.ok(step.start < 50 && step.end > 70 && step.fluorescence && step.reference);
  assert.ok(left.end < right.start && left.viewEnd < right.viewStart);
  assert.equal(channel.missing, 10);
});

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

test('median selection matches a full sort for ties, odd and even lengths and preserves its input', () => {
  for (const n of [1, 2, 63, 64, 65, 500, 1501, 10000]) {
    for (const value of [i => i, i => n - i, () => 2, i => i % 3, i => Math.sin(i * 11.7)]) {
      const data = Float64Array.from({ length: n }, (_, i) => value(i));
      const original = data.slice(), sorted = data.slice().sort();
      const a = sorted[Math.floor((n - 1) / 2)], b = sorted[Math.floor(n / 2)];
      assert.equal(median(data), a + (b - a) * .5);
      assert.deepEqual(data, original);
    }
  }
});

test('rank selection reproduces sorted heat limits and interpolated baseline percentiles', () => {
  for (const n of [1, 63, 64, 65, 7200]) {
    const values = Float64Array.from({ length: n }, (_, i) => (i * 29 % 73) - 36);
    const sorted = values.slice().sort();
    for (const fraction of [0, .02, .137, .25, .5, .98, 1]) {
      const k = Math.min(n - 1, Math.floor(n * fraction));
      assert.equal(selectInPlace(values, k), sorted[k]);
      assert.equal(quantileInPlace(values, fraction), quantile(sorted, fraction));
    }
  }
});

test('CSV column parsing retains quoted annotations, empty fields and embedded line breaks', () => {
  const call = createEngine();
  const text = '\uFEFFmetadata\r\n"TimeStamp","CH1-470",CH1-410,Events,Note\r\n\r\n' +
    '0,"2.5e2",500,"Pellet, ""taken""","first\nsecond"\r\n' +
    '100,202,501,,NA\r\n200,204,502\r\n300,205,503\r\n400,205,502\r\n500,206,501';
  assert.equal(call('classify_csv', { text }), 'photometry');
  assert.equal(call('load', { text, unit: 'ms' }).n, 6);
  assert.equal(call('info').events, 1);
  assert.equal(call('plots', { stage: 'load' })[0].series[0].y[0], 250);
  assert.throws(() => call('load', { text: text + '\n600,210,502,,,"bad"' }), /more fields/);
  assert.throws(() => call('load', { text: text + '\n600,210,502,"unfinished' }), /unterminated/);
  assert.equal(call('info').n, 6);
});

test('numeric import keeps text columns and event counts through slices, splices and reloads', () => {
  const call = createEngine();
  const { photometry } = recording();
  const rows = photometry.split('\r\n').map((line, i) =>
    line.startsWith('TimeStamp,') ? line + ',MouseID' : i > 1 ? line + ',0012' : line);
  const file = { text: rows.join('\r\n'), unit: 'ms' };
  call('load', file);
  const count = () => call('info').events;
  assert.equal(count(), 1);
  call('fit'); call('motion'); call('norm');
  const [header, first] = call('export').split('\n');
  assert.equal(first.split(',')[header.split(',').indexOf('MouseID')], '0012');
  call('set_slice', { start: 120, end: 240 });
  assert.equal(count(), 0);
  call('set_slice', { ranges: [] });
  assert.equal(count(), 1);
  call('splice', { start: 93, end: 97 });
  assert.equal(count(), 0);
  call('load', file);
  assert.equal(count(), 1);
  const invalid = 'Time,Fluorescence,UV\n0,2,3\n1,3,4\n2,NA,5\n3,4,6\n4,5,7\n5,6,8';
  assert.throws(() => call('load', { text: invalid }), /missing\/non-numeric/);
  assert.equal(count(), 1);
});

test('background fits share work, preserve the audit and fall back if a worker fails', async () => {
  const file = qualityRecording(8200);
  const sync = createEngine();
  sync('load', file);
  let calls = 0;
  const call = createEngine({ fitInBackground: async (time, y, max) => {
    if (++calls === 2) throw Error('Unavailable worker');
    return fitExponential(time, y, max);
  } });
  call('load', file);
  const before = call('audit');
  await Promise.all([call('prepare_fits'), call('prepare_fits')]);
  assert.equal(calls, 4);
  assert.equal(call('audit'), before);
  assert.equal(call('info').fit, false);
  assert.deepEqual(call('fit'), sync('fit'));
  assert.deepEqual(call('motion'), sync('motion'));
  assert.deepEqual(call('norm'), sync('norm'));
  assert.deepEqual(call('export'), sync('export'));
});

function singleFiberRecording(count) {
  const file = qualityRecording(count);
  file.text = file.text.split('\n').map(row => row.split(',').slice(0, 3).join(',')).join('\n');
  return file;
}

test('one signal and one reference reuse the exact fit window without changing the trace or audit', async () => {
  let jobs = 0;
  const call = createEngine({ fitInBackground: async (time, values, max) => {
    jobs++;
    return fitExponential(time, values, max);
  } });
  call('load', singleFiberRecording(8300));
  async function processWindow(bounds) {
    call('clear_processing', { stage: 'fit' });
    await call('prepare_fits', bounds);
    assert.equal(call('info').fit, false);
    const fit = call('fit', bounds);
    call('motion');
    call('norm');
    return { fit, csv: call('export'), audit: call('audit') };
  }
  const first = await processWindow({});
  assert.equal(jobs, 2);
  const original = structuredClone(first);
  first.fit.parameters.Fluorescence[0] = -1;
  first.fit.quality.UV.warnings.push('edited');
  const adjusted = await processWindow({ start: 10 });
  assert.equal(jobs, 4);
  assert.notEqual(adjusted.csv, original.csv);
  // Both times start at sample 100. Record the requested time in the audit.
  const same = await processWindow({ start: 9.99 });
  assert.equal(same.fit.start, 9.99);
  assert.equal(same.csv, adjusted.csv);
  assert.equal(jobs, 4);
  assert.deepEqual(await processWindow({}), original);
  assert.equal(jobs, 4);
  call('set_slice', { ranges: [{ mode: 'exclude', start: 10, end: 12 }] });
  await processWindow({});
  assert.equal(jobs, 6);
});

test('bleaching history keeps only the eight most recently used sample windows', async () => {
  let jobs = 0;
  const call = createEngine({ fitInBackground: async () => {
    jobs++;
    return [500, 1, 2, 300, .1];
  } });
  call('load', singleFiberRecording(8200));
  for (let start = 0; start < 8; start++) await call('prepare_fits', { start });
  assert.equal(jobs, 16);
  await call('prepare_fits', { start: 0 });
  await call('prepare_fits', { start: 8 });
  await call('prepare_fits', { start: 0 });
  assert.equal(jobs, 18);
  await call('prepare_fits', { start: 1 });
  assert.equal(jobs, 20);
});

test('returning to a known window cancels a pending fit for different samples', async () => {
  let release, pending;
  const wait = new Promise(resolve => { release = resolve; });
  const call = createEngine({ fitInBackground: async (time, values, max, signal) => {
    if (time[0] === 0) return [500, 1, 2, 300, .1];
    pending = signal;
    await wait;
    return [999, 1, 2, 300, .1];
  } });
  call('load', singleFiberRecording(8200));
  await call('prepare_fits');
  const job = call('prepare_fits', { start: 10 });
  await call('prepare_fits');
  assert.equal(pending.aborted, true);
  release();
  await job;
  assert.equal(call('fit').parameters.Fluorescence[0], 500);
  assert.notEqual(call('fit', { start: 10 }).parameters.Fluorescence[0], 999);
});

test('QC undo reuses only a matching report and still honors changed baselines and replacement files', async () => {
  let jobs = 0;
  const call = createEngine({ fitInBackground: async () => { jobs++; return null; } });
  const options = { includeTrace: true, percentile: 25 };
  const prepare = args => call('prepare_fits', { forQuality: true, ...options, ...args });
  const slice = ranges => call('set_slice', { ranges, keepQuality: true });
  call('load', qualityRecording(8200));
  const original = call('quality_data', options);
  const ranges = [{ mode: 'exclude', start: 10, end: 12 }];
  slice(ranges);
  await prepare();
  assert.equal(jobs, 4);
  assert.notDeepEqual(call('quality_data', options), original);
  slice([]);
  await prepare();
  assert.equal(jobs, 4);
  assert.deepEqual(call('quality_data', options), original);
  assert.equal(call('info').fit, false);
  // A new Z-score baseline needs the restored fit but no new bleaching solve.
  await prepare({ percentile: 35 });
  assert.equal(jobs, 4);
  assert.equal(call('info').fit, false);
  assert.notDeepEqual(call('quality_data', { ...options, percentile: 35 })[0].corrected, original[0].corrected);
  slice(ranges);
  call('load', qualityRecording(8200, row => { row[1] = row[3]; }));
  slice(ranges);
  slice([]);
  await prepare();
  assert.equal(jobs, 8);
  assert.notDeepEqual(call('quality_data', options)[0].score, original[0].score);
});

test('a late worker result cannot change a replacement recording with the same name and length', async () => {
  let release;
  const barrier = new Promise(resolve => { release = resolve; });
  let pending;
  const call = createEngine({ fitInBackground: async (time, y, max, signal) => {
    pending = signal;
    await barrier;
    return [1, 2, 3, 4, .5];
  } });
  call('load', qualityRecording(8100));
  const job = call('prepare_fits');
  const replacement = qualityRecording(8100, (row, i) => { row[1] += Math.sin(i / 3); });
  const clean = createEngine();
  clean('load', replacement);
  call('load', replacement);
  assert.equal(pending.aborted, true);
  release();
  await job;
  assert.deepEqual(call('fit'), clean('fit'));
});

test('reopening QC isolates report edits and follows the selected baseline and channel details', () => {
  const call = qualityFixture({ samples: 3300 });
  const read = () => call('quality_data', { includeTrace: true })[0];
  const before = read(), copy = read();
  copy.corrected.z[0] = -999;
  copy.windows[0].score.value = -1;
  assert.deepEqual(read(), before);
  assert.ok(!('corrected' in call('quality_data')[0]));
  call('set_channels', { channels: { CH1: { label: 'VP', colors: { signal: '#9933aa' } } } });
  assert.equal(read().label, 'VP');
  assert.equal(read().signal_color, '#9933aa');
  call('fit');
  call('motion');
  call('norm', { start: 20, end: 110, percentile: 40 });
  const adjusted = read();
  assert.equal(adjusted.corrected.percentile, 40);
  assert.notDeepEqual(adjusted.corrected.z, before.corrected.z);
  assert.deepEqual([...adjusted.corrected.z], call('plots', { stage: 'norm' })[0].series[0].y);
  assert.deepEqual(adjusted.score, before.score);
});

test('changing just the QC baseline matches a fresh two-channel report, including after cuts', () => {
  function load() {
    const call = createEngine();
    call('load', qualityRecording(3400));
    return call;
  }
  const call = load();
  call('quality_data');
  const read = (engine, percentile) => engine('quality_data', { includeTrace: true, percentile });
  const before = read(call, 25);
  const fresh = load();
  const adjusted = read(call, 35);
  assert.deepEqual(adjusted, read(fresh, 35));
  for (let i = 0; i < 2; i++) {
    assert.notDeepEqual(adjusted[i].corrected.z, before[i].corrected.z);
    assert.deepEqual(adjusted[i].score, before[i].score);
  }
  const range = { ranges: [{ mode: 'exclude', start: 10, end: 22 }] };
  call('set_slice', range);
  fresh('set_slice', range);
  read(call, 25);
  assert.deepEqual(read(call, 45), read(fresh, 45));
});

test('reused peak thresholds and spectra match fresh analyses after changes to filters and windows', () => {
  const setup = () => {
    const call = qualityFixture({ samples: 3200 });
    call('fit');
    call('motion');
    call('norm');
    return call;
  };
  const call = setup();
  const original = call('spectral_data');
  for (const settings of [null, { low: .05, high: 3 }, { low: null, high: 1.5 }, { enabled: false }]) {
    const fresh = setup();
    if (settings) {
      for (const engine of [call, fresh]) engine('set_bandpass_filter', settings);
      assert.equal(call('info').peaks, false);
    }
    const spectrum = call('spectral_data');
    assert.deepEqual(spectrum, fresh('spectral_data'));
    if (settings?.enabled === false) assert.deepEqual(spectrum, original);
    call('peaks', { prominence: 1, window: 3 });
    call('peaks', { prominence: 10, window: 3 });
    for (const window of [3, 1]) {
      const options = { prominence: 4, window };
      assert.deepEqual(call('peaks', options), fresh('peaks', options));
      assert.equal(call('peak_csv'), fresh('peak_csv'));
      assert.deepEqual(call('plots', { stage: 'peaks' }), fresh('plots', { stage: 'peaks' }));
      assert.deepEqual(call('peak_summary_plots'), fresh('peak_summary_plots'));
    }
  }
});

test('prominence keeps the midpoint of plateaus and crosses equal-height peaks', () => {
  assert.deepEqual(findPeaks([0,4,4,2,4,4,0], 0, 7, 1), [[1,4],[4,4]]);
});

test('spectrum tables match a direct Fourier transform as window length changes', () => {
  for (const samples of [128, 256, 64, 128]) {
    const call = qualityFixture({ samples });
    call('fit'); call('motion'); call('norm');
    const [{ rate, spectrum, preview_series: series }] = call('spectral_data');
    const y = series[0].y;
    const mean = y.reduce((s, v) => s + v, 0) / samples;
    const hann = y.map((_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / (samples - 1)));
    const energy = hann.reduce((s, v) => s + v * v, 0);
    assert.equal(spectrum.power.length, samples / 2 + 1);
    for (const k of [0, 1, 3, 7, samples / 2]) {
      let real = 0, imag = 0;
      for (let i = 0; i < samples; i++) {
        const angle = -2 * Math.PI * k * i / samples, v = (y[i] - mean) * hann[i];
        real += v * Math.cos(angle);
        imag += v * Math.sin(angle);
      }
      const sides = k === 0 || k === samples / 2 ? 1 : 2;
      const expected = sides * (real ** 2 + imag ** 2) / (rate * energy);
      near(10 ** (spectrum.power[k] / 10), expected, 1e-10 * Math.max(1, expected));
    }
  }
});

test('forward and reverse filter passes allow a shared output buffer without crossing boundaries', () => {
  const values = Float64Array.from({ length: 1000 }, (_, i) => Math.sin(i / 20) + 0.3 * Math.cos(i));
  for (const order of [1, 2, 3, 6, 8]) {
    const filter = butterworth(order, 2, 20);
    const dest = values.slice(), part = dest.subarray(100, 900);
    const expected = zeroPhase(part, filter);
    assert.equal(zeroPhase(part, filter, part), part);
    assert.deepEqual(part, expected);
    assert.deepEqual(dest.subarray(0, 100), values.subarray(0, 100));
    assert.deepEqual(dest.subarray(900), values.subarray(900));
  }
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

function eventsCSV() {
  const rows = ['TimeStamp,Name,State'];
  const pulses = [[20, 'Input1', 100], [40, 'Input1', 300], [60, 'Input1', 500], [80, 'Input1', 102], [50, 'Input2', 50], [150, 'Input1', 900]];
  for (const [seconds, name, width] of pulses) rows.push(`${seconds * 1000},${name},0`, `${seconds * 1000 + width},${name},1`);
  return rows.join('\n');
}

test('event overlays keep total counts and remap on cuts, reset and new definitions', () => {
  const call = createEngine();
  loadFixture(call);
  call('load_events', { text: eventsCSV() });
  const define = channel => call('define_events', { types: [{ name: 'Cue', channel }] });
  define('Input1');
  const window = () => call('event_overlay', { lo: 20, hi: 60 })[0];
  assert.deepEqual(window().times, [20, 40, 60]);
  assert.equal(window().total, 5);
  assert.deepEqual(call('event_overlay', { lo: 1, hi: 2 })[0].times, []);
  call('set_slice', { ranges: [{ mode: 'exclude', start: 39, end: 41 }] });
  assert.deepEqual(window().times, [20, 60]);
  assert.equal(window().total, 4);
  call('set_slice', { ranges: [] });
  assert.deepEqual(window().times, [20, 40, 60]);
  define('Input2');
  assert.deepEqual(window().times, [50]);
});

test('event comparisons include boundary matches and exclude only the current occurrence', () => {
  const call = createEngine();
  loadFixture(call);
  const pulses = [20, 30, 30, 40, 80].flatMap(t => [t * 1000 + ',A,0', t * 1000 + ',A,1']);
  call('load_events', { text: ['TimeStamp,Name,State', ...pulses].join('\n') });
  const measures = ['count_in', 'latency_first', 'latency_last'].map(id => ({ id, type: 'A', window: [-10, 10] }));
  call('define_events', { polarity: 0, types: [{ name: 'A', channel: 'A', measures }] });
  const rows = call('events_csv').trim().split('\n').slice(1);
  assert.deepEqual(rows.map(row => row.split(',').slice(5).join(',')),
    ['2,10,10', '3,-10,10', '3,-10,10', '2,-10,-10', '0,,']);
});

test('linked-event measures span the omitted source and preserve bout anchors', () => {
  const call = createEngine();
  loadFixture(call);
  const pulses = [20, 23, 27, 35, 39].flatMap(t => [t * 1000 + ',A,0', (t * 1000 + 5) + ',A,1']);
  call('load_events', { text: ['TimeStamp,Name,State', ...pulses].join('\n') });
  const measures = ['linked_count', 'span', 'mean_gap', 'median_gap', 'rate'].map(id => ({ id }));
  call('define_events', { types: [{ name: 'A', channel: 'A' }], derived: [
    { name: 'Near', rule: { op: 'context', source: 'A', other: 'A', window: [-15, 15] }, measures },
    { name: 'Together', rule: { op: 'bout', source: 'A', max_gap: 5, min_count: 2, anchor: 'all' }, measures }
  ] });
  const csv = call('events_csv').trim().split('\n');
  const values = name => csv.find(line => line.startsWith(name + ',A,27,')).split(',').slice(5).map(Number);
  // At 27 s the other events are at 20, 23, 35 and 39 s. Gaps are 3, 12 and 4 s.
  assert.deepEqual(values('Near'), [4, 19, 19 / 3, 4, 3 / 19]);
  assert.deepEqual(values('Together'), [3, 7, 3.5, 3.5, 2 / 7]);
});

test('perievent limits, mean and SEM handle zero, one and many trials across channels', async () => {
  const call = createEngine();
  call('load', qualityRecording(2200));
  call('load_events', { text: eventsCSV() });
  call('define_events', { types: [{ name: 'Many', channel: 'Input1' }, { name: 'One', channel: 'Input2' }] });
  call('fit'); call('motion'); call('norm');
  for (const [type, pre, n] of [['Many', 2, 5], ['One', 2, 1], ['One', 55, 0]]) {
    call('perievent', { type, pre, post: 1, baseline: 'subtract' });
    const result = call('perievent_result', { includeRange: true });
    assert.equal(result.onsets.length, n);
    assert.equal(result.channels.length, 2);
    const sorted = result.channels.flatMap(c => c.trials.flat()).filter(x => x !== null).sort((a, b) => a - b);
    const bounds = n ? [.02, .98].map(p => sorted[Math.floor(p * sorted.length)]) : [];
    assert.deepEqual(result.range, bounds);
    result.range.push(-1);
    assert.deepEqual(call('perievent_result', { includeRange: true }).range, bounds);
    for (const { trials, mean, sem } of result.channels) {
      if (!n) assert.ok(mean.every(x => x === null));
      if (n === 1) assert.deepEqual(mean, trials[0]);
      if (n < 2) assert.ok(sem.every(x => x === null));
    }
    assert.equal(await (await call('perievent_csv', { asBlob: true })).text(), call('perievent_csv'));
  }
});

test('tracking retains first valid duplicates and CSV downloads preserve quotes, gaps and row order', async () => {
  const call = createEngine();
  const { photometry } = recording();
  call('load', { text: photometry, unit: 'ms' });
  const text = 'TimeStamp,Position\n6000,1;2\n10000,3;4\n6000,99;99\n12500,NA;5\n8000,2;3\n8000,11;12';
  assert.equal(call('load_tracking', { text }).rows, 3);
  const position = call('plots', { stage: 'load' }).at(-1).series[0];
  assert.deepEqual(position.x, [1, 2, 3]);
  assert.deepEqual(position.y, [2, 3, 4]);
  call('set_slice', { ranges: [{ mode: 'exclude', start: 50, end: 53 }] });
  call('fit'); call('motion'); call('norm'); call('tracking');
  const csv = call('export');
  assert.match(csv, /"Pellet, ""taken"""/);
  const blob = await call('export', { asBlob: true });
  assert.equal(blob.type, 'text/csv');
  assert.equal(await blob.text(), csv);
});

test('event detection decodes inputs by pulse width and follows slices', () => {
  const call = createEngine();
  loadFixture(call);
  assert.equal(call('classify_csv', { text: eventsCSV() }), 'events');
  const summary = call('load_events', { text: eventsCSV(), name: 'Events.csv' });
  assert.deepEqual(summary.channels.map(channel => [channel.name, channel.active, channel.pulses]), [['Input1', 0, 5], ['Input2', 0, 1]]);
  const result = call('define_events', { types: [
    { name: 'Nose poke', channel: 'Input1', width: 100, tolerance: 30, color: '#f2a541' },
    { name: 'Pellet drop', channel: 'Input1', width: 300, tolerance: 60, color: '#d65db1' },
    { name: 'Pellet grab', channel: 'Input1', width: 500, tolerance: 100, color: '#2ec4d6' },
    { name: 'Lever', channel: 'Input2', width: null, color: '#9b7be0' }
  ] });
  assert.deepEqual(result.types.map(type => type.count), [2, 1, 1, 1]);
  assert.deepEqual(result.unmatched, [{ channel: 'Input1', count: 1 }]);
  assert.throws(() => call('define_events', { types: [{ name: 'A', channel: 'Input1' }, { name: 'A', channel: 'Input2' }] }), /unique/);
  call('set_slice', { ranges: [{ mode: 'exclude', start: 35, end: 45 }] });
  const overlay = call('event_overlay', { space: 'data' });
  assert.deepEqual(overlay.map(type => type.times.length), [2, 0, 1, 1]);
  near(overlay[0].times[0], 20, 1e-9);
  assert.equal(call('event_overlay', { space: 'raw' })[1].times.length, 1);
  call('fit'); call('motion'); call('norm');
  const peri = call('perievent', { type: 'Nose poke', pre: 2, post: 3, baseline: 'subtract' });
  assert.equal(peri.complete, 2);
  const curve = call('perievent_result');
  assert.equal(curve.relative.length, 26);
  near(curve.relative[10], 0, 1e-9);
  assert.equal(curve.channels[0].trials.length, 2);
  assert.match(call('export').split('\n')[0], /Events,DecodedEvents,/);
  assert.equal(call('export').split('\n').filter(line => line.includes('Nose poke')).length, 2);
  assert.equal(call('events_csv').trim().split('\n').length, 6);
});

// Tones on Input1, pellets on Input2, licks on Input3. The recording runs from 0 to 279.8 s.
function sequenceCSV() {
  const rows = ['TimeStamp,Name,State'];
  const pulses = [
    ...[20, 60, 100, 270].map(t => [t, 'Input1']),
    ...[23, 105.5].map(t => [t, 'Input2']),
    ...[150, 150.2, 150.4, 160, 200, 200.3, 279.7].map(t => [t, 'Input3'])
  ];
  for (const [seconds, name] of pulses) rows.push(`${Math.round(seconds * 1000)},${name},0`, `${Math.round(seconds * 1000) + 50},${name},1`);
  return rows.join('\n');
}

function sequenceTypes() {
  return [
    { name: 'Tone', channel: 'Input1', width: null, color: '#f2a541', measures: [
      { id: 'since_previous' }, { id: 'count_in', type: 'Lick', window: [0, 150] }, { id: 'latency_first', type: 'Pellet', window: [0, 10] }
    ] },
    { name: 'Pellet', channel: 'Input2', width: null, color: '#d65db1' },
    { name: 'Lick', channel: 'Input3', width: null, color: '#2ec4d6', show: false }
  ];
}

test('derived events follow sequences and leave outcomes past the recording unmatched', () => {
  const call = createEngine();
  loadFixture(call);
  call('load_events', { text: sequenceCSV(), name: 'Events.csv' });
  const context = (source, other, window, present = true, anchor = 'source') => ({ op: 'context', source, other, window, present, anchor });
  const result = call('define_events', { types: sequenceTypes(), derived: [
    { name: 'Success', rule: context('Tone', 'Pellet', [0, 10]), measures: [{ id: 'latency' }, { id: 'linked_count' }] },
    { name: 'Failure', rule: context('Tone', 'Pellet', [0, 10], false) },
    { name: 'Rewarded pellet', rule: context('Tone', 'Pellet', [0, 10], true, 'other'), measures: [{ id: 'latency' }] },
    { name: 'Isolated tone', rule: context('Tone', 'Tone', [-30, 0], false) },
    { name: 'Lick bout', rule: { op: 'bout', source: 'Lick', max_gap: 0.5, min_count: 2 },
      measures: [{ id: 'linked_count' }, { id: 'span' }, { id: 'mean_gap' }] },
    { name: 'Single lick', rule: { op: 'bout', source: 'Lick', max_gap: 0.5, min_count: 1, max_count: 1 } },
    { name: 'Bout end', rule: { op: 'bout', source: 'Lick', max_gap: 0.5, min_count: 2, anchor: 'end' } },
    { name: 'Bout without recent success', rule: context('Lick bout', 'Success', [-60, 0], false) }
  ] });
  const byName = Object.fromEntries(result.types.map(type => [type.name, type]));
  const counts = name => [byName[name].count, byName[name].unmatched];
  assert.deepEqual(counts('Success'), [2, 1]);
  assert.equal(byName.Success.of, 3);
  assert.equal(byName.Success.kind, 'context');
  assert.deepEqual(counts('Failure'), [1, 1]);
  assert.equal(byName.Failure.kind, 'absent');
  assert.deepEqual(counts('Rewarded pellet'), [2, 1]);
  assert.equal(byName['Rewarded pellet'].of, null);
  assert.deepEqual(counts('Isolated tone'), [3, 1]);
  assert.deepEqual(counts('Lick bout'), [2, 1]);
  assert.deepEqual(counts('Single lick'), [1, 1]);
  assert.deepEqual(counts('Bout without recent success'), [1, 0]);
  near(byName.Success.measures[0].median, 4.25, 1e-9);
  assert.equal(byName.Success.measures[1].median, 1);
  near(byName['Rewarded pellet'].measures[0].median, 4.25, 1e-9);
  assert.equal(byName['Lick bout'].measures[0].median, 2.5);
  near(byName['Lick bout'].measures[1].median, .35, 1e-9);
  const tone = byName.Tone.measures;
  assert.deepEqual(tone.map(measure => measure.column), ['SincePrevious_s', 'Count_Lick_0_to_150s', 'LatencyFirst_Pellet_0_to_10s']);
  assert.deepEqual([tone[0].n, tone[1].n, tone[1].median, tone[2].n], [3, 3, 6, 2]);

  const overlay = Object.fromEntries(call('event_overlay', { space: 'raw' }).map(type => [type.name, type.times]));
  assert.ok(!('Lick' in overlay));
  near(overlay.Failure[0], 60, 1e-9);
  assert.deepEqual(overlay['Rewarded pellet'].map(t => Math.round(t * 10) / 10), [23, 105.5]);
  assert.deepEqual(overlay['Bout end'].map(t => Math.round(t * 10) / 10), [150.4, 200.3]);
  assert.deepEqual(overlay['Bout without recent success'].map(t => Math.round(t)), [200]);
  assert.equal(call('info').event_types.find(type => type.name === 'Lick').show, false);

  const csv = call('events_csv').trim().split('\n');
  const header = csv[0].split(',');
  assert.deepEqual(header.slice(0, 5), ['EventType', 'Channel', 'TimeStamp_Sec_Original', 'TimeStamp_Sec', 'PulseWidth_ms']);
  for (const column of ['SincePrevious_s', 'Latency_s', 'LinkedCount', 'Span_s', 'MeanGap_s']) assert.ok(header.includes(column), column);
  const success = csv.find(line => line.startsWith('Success,'));
  const cells = success.split(',');
  assert.equal(cells[1], 'Tone');
  assert.equal(cells[4], '');
  near(Number(cells[header.indexOf('Latency_s')]), 3, 1e-9);
  assert.equal(cells[header.indexOf('Span_s')], '');
  const lastTone = csv.filter(line => line.startsWith('Tone,')).at(-1).split(',');
  assert.equal(lastTone[header.indexOf('Count_Lick_0_to_150s')], '');
  assert.equal(call('audit').includes('"derived"'), true);

  call('fit'); call('motion'); call('norm');
  assert.equal(call('perievent', { type: 'Success', pre: 2, post: 3 }).complete, 2);
});

test('derived event rules are checked before anything changes', () => {
  const call = createEngine();
  loadFixture(call);
  call('load_events', { text: sequenceCSV(), name: 'Events.csv' });
  const define = derived => call('define_events', { types: sequenceTypes(), derived });
  const bout = { op: 'bout', source: 'Lick', max_gap: 0.5 };
  assert.throws(() => define([{ name: 'A', rule: { op: 'context', source: 'B', other: 'Tone', window: [0, 1] } },
    { name: 'B', rule: bout }]), /listed above/);
  assert.throws(() => define([{ name: 'A', rule: { op: 'context', source: 'A', other: 'Tone', window: [0, 1] } }]), /listed above/);
  assert.throws(() => define([{ name: 'A', rule: { op: 'context', source: 'Tone', other: 'Pellet', window: [5, 1] } }]), /start is before/);
  assert.throws(() => define([{ name: 'A', rule: { op: 'context', source: 'Tone', other: 'Pellet', window: [0, 1], present: false, anchor: 'other' } }]), /absent/);
  assert.throws(() => define([{ name: 'A', rule: { ...bout, max_gap: 0 } }]), /gap must be positive/);
  assert.throws(() => define([{ name: 'A', rule: { ...bout, min_count: 3, max_count: 2 } }]), /maximum bout size/);
  assert.throws(() => define([{ name: 'Tone', rule: bout }]), /unique/);
  assert.throws(() => define([{ name: 'A', rule: bout, measures: [{ id: 'latency' }] }]), /not available/);
  assert.throws(() => define([{ name: 'A', rule: bout, measures: [{ id: 'count_in', type: 'Nope', window: [0, 1] }] }]), /unknown event type/);
  assert.throws(() => define([{ name: 'A', rule: { op: 'nope' } }]), /Choose a rule/);
  assert.equal(call('info').event_types.length, 0);
});

function twoChannelRecording() {
  const rows = ['RWD metadata', 'TimeStamp,Events,CH1-410,CH1-470,CH2-410,CH2-470,'];
  for (let i = 0; i < 1400; i++) {
    const t = i / 5;
    const noise = Math.sin(t * 1.9) + .2 * Math.cos(t * 5.8);
    const peak = 6 * Math.exp(-(((t - 95) / .8) ** 2));
    const uv = 50 + 13 * Math.exp(-t / 20) + 24 * Math.exp(-t / 160) + .32 * noise;
    const fl = 110 + 27 * Math.exp(-t / 25) + 42 * Math.exp(-t / 170) + .55 * noise;
    rows.push([i * 200, '', uv, fl + peak, uv * 1.1 + 3, fl * .9 + 5 - peak, ''].join(','));
  }
  return rows.join('\n');
}

test('multi-channel recordings run every step per channel and export with channel names', () => {
  const call = createEngine();
  const text = twoChannelRecording();
  assert.equal(call('classify_csv', { text }), 'photometry');
  const info = call('load', { text, name: 'two.csv', unit: 'ms' });
  assert.deepEqual(info.channels.map(channel => [channel.id, channel.signal, channel.reference]),
    [['CH1', 'CH1-470', 'CH1-410'], ['CH2', 'CH2-470', 'CH2-410']]);
  // Channel 1 keeps the single-channel green and blue; channel 2 uses purple and light purple.
  assert.deepEqual(call('plots', { stage: 'load' })[0].series.map(series => [series.name, series.color]), [
    ['CH1 470 nm', '#38ad86'], ['CH1 410 nm', '#659df0'], ['CH2 470 nm', '#a77be0'], ['CH2 410 nm', '#c5a8ef']
  ]);
  assert.throws(() => call('set_channels', { channels: { CH1: { label: 'NAc' }, CH2: { label: 'nac' } } }), /unique/);
  assert.throws(() => call('set_channels', { channels: { CH1: { label: ' ' } } }), /name/);
  assert.throws(() => call('set_channels', { channels: { CH2: { colors: { signal: 'green' } } } }), /hex/);
  call('set_channels', { channels: { CH1: { label: 'NAc' }, CH2: { label: 'VP', colors: { signal: '#E0A030' } } } });
  assert.deepEqual(call('info').channels.map(channel => [channel.label, channel.colors.signal, channel.colors.reference]),
    [['NAc', '#38ad86', '#659df0'], ['VP', '#e0a030', '#c5a8ef']]);
  assert.deepEqual(call('plots', { stage: 'load' })[0].series.map(series => series.color),
    ['#38ad86', '#659df0', '#e0a030', '#c5a8ef']);
  const fit = call('fit', {});
  assert.deepEqual(Object.keys(fit.quality), ['CH1_Fluorescence', 'CH1_UV', 'CH2_Fluorescence', 'CH2_UV']);
  assert.deepEqual(Object.keys(call('motion')), ['CH1', 'CH2']);
  assert.deepEqual(Object.keys(call('norm', {}).channels), ['CH1', 'CH2']);
  assert.equal(call('plots', { stage: 'fit' }).length, 2);
  assert.deepEqual(call('plots', { stage: 'motion' }).map(plot => plot.channel), ['NAc', 'NAc', 'VP', 'VP']);
  assert.deepEqual(call('plots', { stage: 'norm' }).map(plot => [plot.channel, plot.title]),
    [['NAc', 'NAc · Normalized fluorescence'], ['VP', 'VP · Normalized fluorescence']]);
  const peaks = call('peaks', { prominence: 3, window: 1 });
  assert.deepEqual(peaks.channels.map(channel => channel.label), ['NAc', 'VP']);
  assert.ok(call('peak_csv').startsWith('Channel,'));
  assert.deepEqual(call('plots', { stage: 'peaks' }).map(plot => plot.title),
    ['NAc · Detected peaks', 'NAc · Mean transient', 'VP · Detected peaks', 'VP · Mean transient']);
  const header = call('export').split('\n')[0].split(',');
  assert.deepEqual(header.slice(0, 4), ['TimeStamp', 'TimeStamp_Sec', 'Events', 'NAc_Fluorescence']);
  assert.ok(header.includes('VP_Corrected_Fluorescence_Z_25'));
  assert.ok(!header.some(name => /^CH\d/.test(name)));
  const rows = ['TimeStamp,Name,State', '95000,Input1,0', '95100,Input1,1', '150000,Input1,0', '150100,Input1,1'];
  call('load_events', { text: rows.join('\n') });
  call('define_events', { types: [{ name: 'Cue', channel: 'Input1', width: 100, tolerance: 30, color: '#f2a541' }] });
  assert.equal(call('perievent', { type: 'Cue', pre: 2, post: 2 }).complete, 2);
  const curve = call('perievent_result');
  assert.deepEqual(curve.channels.map(channel => [channel.label, channel.trials.length]), [['NAc', 2], ['VP', 2]]);
  // The VP signal dips where NAc peaks.
  assert.ok(curve.channels[0].mean[10] > curve.channels[0].mean[0]);
  assert.ok(curve.channels[1].mean[10] < curve.channels[1].mean[0]);
  assert.match(call('perievent_csv').split('\n')[0], /^Time_Relative_s,NAc_Mean,NAc_SEM,NAc_Trial_1/);
});

test('artifact review spares a large decaying transient but catches abrupt disruptions', () => {
  const call = createEngine();
  call('load', qualityRecording(4000, (row, i) => {
    if (i === 450) row[1] += 700;
    if (i === 950) row[1] -= 500;
    if (i >= 1500 && i < 1650) row[1] += 240;
    if (i >= 2250 && i < 2270) {
      row[1] += 300 * Math.exp(-(i-2250)/4);
      row[2] += 200 * Math.exp(-(i-2250)/4);
    }
    if (i === 2799) row[1] -= 600;
    if (i >= 2800) row[0] += 1000;
    if (i >= 3280 && i < 3310) row[1] += 300 * Math.exp(-(i-3280)/4);
  }));
  const ranges = call('quality_data')[0].suggestions;
  const at = t => ranges.find(r => r.start <= t && r.end >= t);
  for (const t of [45,95,150,225,279.9]) assert.ok(at(t)?.fluorescence, String(t));
  assert.ok(at(225).reference);
  assert.equal(at(280.5), undefined);
  assert.ok(ranges.every(r => r.end < 326 || r.start > 333));
});
