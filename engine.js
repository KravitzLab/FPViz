'use strict';

(function (root) {
  const N = typeof module !== 'undefined' ? require('./numerics.js') : root.FPVizNumerics;
  const channels = ['Fluorescence', 'UV'];
  const debleached = ['Debleached Fluorescence', 'Debleached UV'];
  const zColumns = ['CorrectedFluorescence_Z', 'Corrected_Fluorescence_Z_25'];
  const trackingColumns = [
    'Tracking_X_px', 'Tracking_Y_px', 'Tracking_X_cm', 'Tracking_Y_cm', 'Tracking_Speed_cm_s_1Hz'
  ];
  const preferred = [
    'TimeStamp', 'TimeStamp_Sec', 'Events', ...channels, ...debleached,
    'Estimated Motion', 'CorrectedFluorescence', ...zColumns, ...trackingColumns
  ];
  const finite = Number.isFinite;
  const csvMissing = new Set([
    '', '#N/A', '#N/A N/A', '#NA', '-1.#IND', '-1.#QNAN', '-NaN', '-nan',
    '1.#IND', '1.#QNAN', '<NA>', 'N/A', 'NA', 'NULL', 'NaN', 'None', 'n/a', 'nan', 'null'
  ]);

  function csvRecords(input, limit = Infinity) {
    const text = input.replace(/^\uFEFF/, '');
    const rows = [];
    let row = [], field = '', quoted = false, lineHasContent = false;
    function finishRow() {
      row.push(field);
      if (lineHasContent || field.trim() || row.length > 1) rows.push(row);
      row = [];
      field = '';
      lineHasContent = false;
    }
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch !== '"') field += ch;
        else if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else if (ch === '"' && field === '') {
        quoted = true;
        lineHasContent = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        finishRow();
        if (rows.length === limit) return rows;
      } else field += ch;
    }
    if (quoted) throw Error('CSV contains an unterminated quoted field.');
    finishRow();
    return rows;
  }

  function headerTypes(fields) {
    const columns = new Set(fields.map(field => field.trim()));
    const types = [];
    if ((columns.has('Time') || columns.has('TimeStamp'))
        && (columns.has('CH1-470') || columns.has('Fluorescence'))
        && (columns.has('CH1-410') || columns.has('UV'))) types.push('photometry');
    if (columns.has('time') && columns.has('fluorescence')
        && (columns.has('isobestic') || columns.has('isosbestic'))) types.push('processed-photometry');
    if (columns.has('TimeStamp') && columns.has('Position')) types.push('tracking');
    return types;
  }

  function classifyCSV({ text }) {
    for (const header of csvRecords(text, 2)) {
      const types = headerTypes(header);
      if (types.length > 1) throw Error('CSV mixes file formats. Use separate photometry and tracking files.');
      if (types.length) return types[0];
    }
    throw Error('CSV columns do not match an RWD photometry or tracking file.');
  }

  function readCSV(text, required, type) {
    const rows = csvRecords(text);
    const headers = rows.slice(0, 2);
    let header = headers.findIndex(row => headerTypes(row).some(candidate => candidate === type || (type === 'photometry' && candidate === 'processed-photometry')));
    if (header < 0) header = headers.findIndex(row => row.some(field => required.includes(field.trim())));
    if (header < 0) throw Error('CSV header not recognized: expected ' + required.join(', '));
    const data = Object.create(null), records = rows.slice(header + 1);
    if (records.some(row => row.length > rows[header].length)) throw Error('A CSV row has more fields than the header.');
    rows[header].forEach((field, j) => {
      const key = field.trim();
      if (!key || key.startsWith('Unnamed')) return;
      if (Object.hasOwn(data, key)) throw Error('Duplicate CSV column: ' + key);
      data[key] = records.map(row => {
        const value = row[j] ?? '';
        return csvMissing.has(value) ? '' : value;
      });
    });
    return data;
  }

  function number(value) {
    const trimmed = String(value ?? '').trim();
    return /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(trimmed) ? Number(trimmed) : NaN;
  }

  function writeCSV(data, names = Object.keys(data)) {
    function quote(value) {
      if (typeof value === 'number' && !finite(value)) return '';
      const text = String(value ?? '');
      return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
    }
    const rows = [names.map(quote).join(',')];
    for (let i = 0; i < data[names[0]].length; i++) rows.push(names.map(name => quote(data[name][i])).join(','));
    return rows.join('\n') + '\n';
  }

  function bound(values, target, after = false) {
    let lo = 0, hi = values.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (values[mid] < target || (after && values[mid] === target)) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function windowBounds(time, start, end) {
    return [start == null ? 0 : bound(time, start), end == null ? time.length : bound(time, end, true)];
  }

  function differences(values) {
    return Float64Array.from({ length: values.length - 1 }, (_, i) => values[i + 1] - values[i]);
  }

  const sampleRate = time => 1 / N.median(differences(time));

  function selectionBlocks(time, ranges) {
    const hasIncludes = ranges.some(range => range.mode === 'include');
    const changes = new Map([[0, [0, 0]], [time.length, [0, 0]]]);
    for (const { mode, start, end } of ranges) {
      if (!['include', 'exclude'].includes(mode) || ![start, end].every(finite)
          || !(time[0] <= start && start < end && end <= time.at(-1))) {
        throw Error('Choose a start and end within the original recording.');
      }
      const [first, stop] = windowBounds(time, start, end);
      const group = mode === 'include' ? 0 : 1;
      for (const [index, delta] of [[first, 1], [stop, -1]]) {
        if (!changes.has(index)) changes.set(index, [0, 0]);
        changes.get(index)[group] += delta;
      }
    }

    const blocks = [];
    let last = 0, include = 0, exclude = 0;
    for (const [index, delta] of [...changes.entries()].sort(([a], [b]) => a - b)) {
      if (last < index && (!hasIncludes || include > 0) && exclude === 0) {
        if (blocks.at(-1)?.[1] === last) blocks.at(-1)[1] = index;
        else blocks.push([last, index]);
      }
      [include, exclude] = [include + delta[0], exclude + delta[1]];
      last = index;
    }
    return blocks;
  }
  const pick = (values, rows) => ArrayBuffer.isView(values) ? Float64Array.from(rows, i => values[i]) : rows.map(i => values[i]);

  function* segments(ids) {
    let start = 0;
    for (let end = 1; end <= ids.length; end++) {
      if (end < ids.length && ids[end] === ids[start]) continue;
      yield [start, end];
      start = end;
    }
  }

  class Session {
    constructor() {
      this.raw = this.data = this.selection = this.trackRaw = this.track = this.trackPreview = null;
      this.fit = this.motion = this.norm = this.tracking = this.peaks = null;
      this.log = [];
      this.settings = {};
    }

    load({ text, name, unit = 'auto' }) {
      const parsed = readCSV(text, ['Time', 'TimeStamp'], 'photometry');
      const processed = headerTypes(Object.keys(parsed)).includes('processed-photometry');
      const names = processed
        ? { time: 'TimeStamp', fluorescence: 'Fluorescence', isobestic: 'UV', isosbestic: 'UV' }
        : { 'CH1-470': 'Fluorescence', 'CH1-410': 'UV' };
      if (!processed && !('TimeStamp' in parsed)) names.Time = 'TimeStamp';
      const raw = Object.create(null);
      for (const [key, values] of Object.entries(parsed)) {
        const target = Object.hasOwn(names, key) ? names[key] : key;
        if (Object.hasOwn(raw, target)) throw Error('Duplicate CSV column: ' + target);
        raw[target] = ['TimeStamp', ...channels].includes(target) ? Float64Array.from(values, number) : values;
      }
      for (const key of ['TimeStamp', 'UV', 'Fluorescence']) {
        if (!(key in raw)) throw Error('Missing column: ' + key);
      }
      const time = raw.TimeStamp;
      if (time.length < 6 || !time.every(finite) || !differences(time).every(dt => dt > 0)) {
        throw Error('Need at least six finite, strictly increasing timestamps.');
      }
      if (!channels.every(key => raw[key].every(finite))) {
        throw Error('Signals contain missing/non-numeric values. Clean the source CSV first.');
      }

      const scale = unit === 'ms' || (unit === 'auto' && !processed && time.at(-1) > 60000) ? 1000 : 1;
      raw.TimeStamp_Sec = time.map(value => value / scale);
      raw.TimeStamp_Original = time;
      raw.TimeStamp_Sec_Original = raw.TimeStamp_Sec;
      raw.OriginalSample = Float64Array.from(time, (_, i) => i);
      raw.SpliceSegment = new Float64Array(time.length);
      this.raw = raw;
      this.name = name;
      this.scale = scale;
      this.selection = this.trackRaw = this.trackPreview = null;
      this.settings = { time_unit: unit };
      this.rawInterval = N.median(differences(raw.TimeStamp_Sec));
      this.reset();
      return this.info();
    }

    info() {
      const d = this.data, time = d.TimeStamp_Sec, raw = this.raw.TimeStamp_Sec;
      return {
        name: this.name, n: time.length, duration: time.at(-1) - time[0], first: time[0], last: time.at(-1),
        rate: 1 / this.interval, unit: this.scale === 1000 ? 'ms' : 's', cuts: this.log.length,
        slice: this.settings.slice ?? null, raw_first: raw[0], raw_last: raw.at(-1), raw_n: raw.length,
        events: d.Events?.reduce((count, value) => count + +(value !== ''), 0) ?? 0,
        tracking: this.track !== null, fit: this.fit !== null, motion: this.motion !== null,
        norm: this.norm !== null, tracked: this.tracking !== null, peaks: this.peaks !== null
      };
    }

    clearProcessing(stage = 'fit') {
      const sections = {
        fit: debleached, motion: ['Estimated Motion', 'CorrectedFluorescence'], norm: zColumns, peaks: []
      };
      const entries = Object.entries(sections);
      for (const [key, columns] of entries.slice(entries.findIndex(([key]) => key === stage))) {
        this[key] = null;
        delete this.settings[key];
        for (const name of columns) delete this.data[name];
      }
    }

    clearTracking() {
      this.track = this.trackRaw?.map(values => pick(values, this.data.OriginalSample)) ?? null;
      this.tracking = null;
      delete this.settings.tracking;
      for (const name of Object.keys(this.data)) if (name.startsWith('Tracking_')) delete this.data[name];
    }

    loadTracking({ text, unit = 'same' }) {
      if (!this.raw) throw Error('Load photometry first.');
      const parsed = readCSV(text, ['TimeStamp'], 'tracking');
      if (!parsed.Position) throw Error('Tracking CSV must have Position (X;Y) column.');
      const scale = unit === 'same' ? this.scale : unit === 'ms' ? 1000 : 1;
      if (!parsed.Position.some(value => value.includes(';'))) throw Error('Position must be X;Y.');
      const rows = parsed.Position.map((value, i) => {
        const separator = value.indexOf(';');
        return separator < 0 ? [] : [number(parsed.TimeStamp[i]) / scale,
          number(value.slice(0, separator)), number(value.slice(separator + 1))];
      }).filter(row => row.length && row.every(finite)).sort((a, b) => a[0] - b[0])
        .filter((row, i, sorted) => i === 0 || row[0] !== sorted[i - 1][0]);
      if (rows.length < 2) throw Error('Need at least two valid tracking samples.');
      const time = rows.map(row => row[0]);
      const position = [1, 2].map(i => rows.map(row => row[i]));
      const track = position.map(values => N.interpolate(this.raw.TimeStamp_Sec, time, values, true));
      if (!track[0].some(finite)) throw Error('No overlap: check tracking and photometry timestamp units.');
      this.trackRaw = track;
      this.trackPreview = trace(...position, 'Position', '#659df0');
      this.clearTracking();
      return { rows: rows.length, rate: sampleRate(time), coverage: this.trackingCoverage() };
    }

    trackingCoverage() {
      return 100 * this.track[0].reduce((count, x, i) => count + +(finite(x) && finite(this.track[1][i])), 0)
        / this.track[0].length;
    }

    slicePlan({ ranges = [], start = null, end = null }) {
      const time = this.raw.TimeStamp_Sec;
      if (start !== null || end !== null) ranges = [{ mode: 'include', start, end }];
      const blocks = selectionBlocks(time, ranges);
      const samples = blocks.reduce((sum, [first, stop]) => sum + stop - first, 0);
      const selection = samples === time.length ? null : blocks;
      const unchanged = selection === this.selection || (selection && this.selection
        && selection.length === this.selection.length
        && selection.every(([first, stop], i) => first === this.selection[i][0] && stop === this.selection[i][1]));
      return { selection, samples, ranges, changed: !unchanged };
    }

    previewSlice(args) {
      const { selection, samples, changed } = this.slicePlan(args);
      return { samples, periods: selection?.length ?? 1, changed };
    }

    setSlice(args) {
      const { selection, samples, ranges, changed } = this.slicePlan(args);
      if (samples < 6) throw Error('The slice must keep at least six samples.');
      this.selection = selection;
      if (selection) {
        const time = this.raw.TimeStamp_Sec;
        const periods = selection.map(([first, stop]) => ({ start_s: time[first], end_s: time[stop - 1] }));
        this.settings.slice = {
          start_s: periods[0].start_s, end_s: periods.at(-1).end_s,
          samples, ranges: ranges.map(range => ({ ...range })), periods
        };
      } else delete this.settings.slice;
      if (changed) this.reset();
      return changed;
    }

    updateInterval() {
      const { TimeStamp_Sec: time, SpliceSegment: ids } = this.data;
      if (ids.at(-1) === 0) {
        this.interval = N.median(differences(time));
        return;
      }
      const intervals = new Float64Array(time.length - ids.at(-1) - 1);
      let next = 0;
      for (let i = 1; i < time.length; i++) {
        if (ids[i] === ids[i - 1]) intervals[next++] = time[i] - time[i - 1];
      }
      this.interval = intervals.length ? N.median(intervals) : this.rawInterval;
    }

    reset() {
      this.data = Object.assign(Object.create(null), this.raw);
      if (this.selection) {
        const rows = [], ids = [];
        for (const [segment, [first, stop]] of this.selection.entries()) {
          for (let i = first; i < stop; i++) {
            rows.push(i);
            ids.push(segment);
          }
        }
        for (const name of Object.keys(this.data)) this.data[name] = pick(this.data[name], rows);
        this.data.SpliceSegment = Float64Array.from(ids);
        this.updateInterval();
      } else this.interval = this.rawInterval;
      this.log = [];
      this.clearTracking();
      this.clearProcessing();
    }

    splice({ start, end, window = 5 }) {
      const old = this.data, time = old.TimeStamp_Sec;
      const first = bound(time, start), stop = bound(time, end);
      if (![start, end, window].every(finite) || !(time[0] <= start && start < end && end <= time.at(-1))
          || window <= 0 || first >= stop) {
        throw Error('Select a nonempty interval inside the current trace and positive baseline window.');
      }
      const segment = old.SpliceSegment[first];
      if (old.SpliceSegment[stop] !== segment) throw Error('Keep the artifact cut within one retained period.');
      const segmentStart = bound(old.SpliceSegment, segment);
      const segmentEnd = bound(old.SpliceSegment, segment, true);
      const pre = Math.max(segmentStart, bound(time, start - window));
      const post = Math.min(segmentEnd, bound(time, end + window));
      const removed = stop - first;
      if (Math.min(first - pre, post - stop) < 3 || time.length - removed < 6) {
        throw Error('Need at least three clean samples on each side and six remaining samples.');
      }

      const rows = Array.from({ length: time.length - removed }, (_, i) => i < first ? i : i + removed);
      const d = Object.create(null);
      for (const [name, values] of Object.entries(old)) d[name] = pick(values, rows);
      const removedTime = end - start;
      const record = {
        start_current_s: start, end_current_s: end, removed_s: removedTime,
        baseline_window_s: window, removed_samples: removed
      };
      for (const name of channels) {
        const offset = N.median(old[name].subarray(stop, post)) - N.median(old[name].subarray(pre, first));
        record[name + '_offset_subtracted'] = offset;
        for (let i = first; i < segmentEnd - removed; i++) d[name][i] -= offset;
      }
      for (let i = first; i < rows.length; i++) d.TimeStamp_Sec[i] -= removedTime;
      if (!differences(d.TimeStamp_Sec).every(dt => dt > 0)) throw Error('Cut would create non-increasing timestamps.');
      d.TimeStamp = d.TimeStamp_Sec.map(value => value * this.scale);
      d.SpliceSegment = new Float64Array(rows.length);
      for (let i = 1; i < rows.length; i++) {
        d.SpliceSegment[i] = d.SpliceSegment[i - 1] + +(d.OriginalSample[i] - d.OriginalSample[i - 1] > 1);
      }
      this.data = d;
      this.updateInterval();
      this.log.push(record);
      this.clearTracking();
      this.clearProcessing();
      return record;
    }

    debleach({ start = 0, end = null }) {
      const d = this.data, time = d.TimeStamp_Sec;
      const [lo, hi] = windowBounds(time, start, end);
      if (hi - lo < 6) throw Error('Fit window needs at least six samples.');
      const fit = {}, parameters = {}, quality = {};
      for (const key of channels) {
        const y = d[key].subarray(lo, hi);
        const maximum = y.reduce((largest, value) => Math.max(largest, value), -Infinity);
        if (maximum <= 0) throw Error(key + ' fit requires positive maximum signal.');
        const p = N.fitExponential(time.subarray(lo, hi), y, maximum);
        const fitted = time.map(t => N.doubleExponential(t, p));
        const total = N.ss(y, N.mean(y));
        const errors = y.reduce((sum, value, i) => sum + (value - fitted[lo + i]) ** 2, 0);
        fit[key] = fitted;
        parameters[key] = p;
        quality[key] = { r2: total > 0 ? 1 - errors / total : null, rmse: Math.sqrt(errors / y.length), warnings: [] };
      }
      this.clearProcessing();
      this.fit = fit;
      channels.forEach((name, j) => {
        d[debleached[j]] = d[name].map((value, i) => value - fit[name][i]);
      });
      return this.settings.fit = { start, end, parameters, quality };
    }

    correct() {
      if (!this.fit) throw Error('Run double-exponential fit first.');
      const d = this.data, fl = d[debleached[0]], uv = d[debleached[1]];
      const motion = N.regression(uv, fl);
      this.clearProcessing('motion');
      d['Estimated Motion'] = uv.map(value => motion.intercept + motion.slope * value);
      d.CorrectedFluorescence = fl.map((value, i) => value - d['Estimated Motion'][i]);
      this.motion = motion;
      return this.settings.motion = motion;
    }

    normalize({ start = 0, end = null, percentile = 25 }) {
      if (!this.motion) throw Error('Run motion correction first.');
      if (!(percentile > 0 && percentile <= 100)) throw Error('Percentile must be > 0 and <= 100.');
      const d = this.data, y = d.CorrectedFluorescence;
      const window = y.subarray(...windowBounds(d.TimeStamp_Sec, start, end));
      if (window.length < 2) throw Error('Z-score window needs more samples.');
      const threshold = N.quantile(window.slice().sort(), percentile / 100);
      const selected = window.filter(value => value <= threshold);
      const avg = N.mean(selected), sd = N.sampleSD(selected, avg);
      const fullMean = N.mean(y), fullSD = N.sampleSD(y, fullMean);
      if (!finite(sd) || sd <= 0 || !finite(fullSD) || fullSD <= 0) throw Error('Baseline or full trace SD is zero/undefined.');
      this.clearProcessing('norm');
      d[zColumns[0]] = y.map(value => (value - fullMean) / fullSD);
      d[zColumns[1]] = y.map(value => (value - avg) / sd);
      this.norm = { start, end, percentile, mean: avg, sd, n: selected.length, threshold };
      return this.settings.norm = this.norm;
    }

    speed({ box = 17.5, height = 720, cutoff = 1, order = 2 }) {
      if (!this.track) throw Error('Upload optional tracking CSV first.');
      if (![box, height, cutoff, order].every(finite) || Math.min(box, height, cutoff) <= 0
          || order < 1 || order > 8 || !Number.isInteger(order)) throw Error('Invalid calibration or filter parameters.');
      const rate = 1 / this.interval;
      if (cutoff >= rate / 2) throw Error('Cutoff must be below Nyquist frequency.');
      const d = this.data, time = d.TimeStamp_Sec;
      const xy = this.track.map(values => values.map(value => value * box / height));
      const raw = new Float64Array(time.length).fill(NaN), filtered = raw.slice();
      for (const [start, end] of segments(d.SpliceSegment)) {
        for (let i = start + 1; i < end; i++) {
          raw[i] = Math.hypot(xy[0][i] - xy[0][i - 1], xy[1][i] - xy[1][i - 1]) / (time[i] - time[i - 1]);
        }
      }
      let short = 0;
      const filter = N.butterworth(order, cutoff, rate);
      for (const [start, end] of segments(d.SpliceSegment)) {
        const valid = [];
        for (let i = start; i < end; i++) if (finite(raw[i])) valid.push(i);
        if (!valid.length) continue;
        const left = valid[0], length = valid.at(-1) - left + 1;
        if (length <= 3 * (order + 1)) {
          short++;
          continue;
        }
        const values = N.interpolate(Array.from({ length }, (_, i) => i + left), valid, valid.map(i => raw[i]));
        const result = N.zeroPhase(values, filter).map(value => Math.max(0, value));
        filtered.set(result, left);
      }
      const columns = [...this.track, ...xy, filtered];
      trackingColumns.forEach((name, i) => { d[name] = columns[i]; });
      this.tracking = { raw, filtered };
      return this.settings.tracking = {
        box, height, cutoff, order, rate, coverage: this.trackingCoverage(), short_segments: short
      };
    }

    detect({ prominence = 5, window = 3 }) {
      if (!this.norm) throw Error('Run normalization first.');
      if (![prominence, window].every(finite) || prominence < 0 || window <= 0) {
        throw Error('Use nonnegative prominence and positive window.');
      }
      const d = this.data, time = d.TimeStamp_Sec, y = d[zColumns[1]];
      const half = Math.floor(window / this.interval);
      if (half < 1 || half > 100000) throw Error('Peak window incompatible with sampling rate.');
      const relative = Array.from({ length: 2 * half + 1 }, (_, i) => i === 2 * half ? window : -window + i * (window / half));
      const indices = [], prominences = [], average = new Float64Array(relative.length);
      let complete = 0;
      for (const [start, end] of segments(d.SpliceSegment)) {
        const found = N.findPeaks(y, start, end, prominence);
        const tx = time.subarray(start, end), ty = y.subarray(start, end);
        for (const [i, value] of found) {
          indices.push(i);
          prominences.push(value);
          if (time[i] - window >= tx[0] && time[i] + window <= tx.at(-1)) {
            const kinetics = N.interpolate(relative.map(value => time[i] + value), tx, ty);
            complete++;
            for (let j = 0; j < average.length; j++) average[j] += kinetics[j];
          }
        }
      }
      this.peaks = { indices, prominences, relative, mean: average.map(value => value / complete), n: complete };
      return this.settings.peaks = { prominence, window, count: indices.length, complete };
    }

    exportCSV() {
      if (!this.norm) throw Error('Finish normalization before exporting.');
      const d = this.data, names = [...preferred.filter(key => key in d), ...Object.keys(d).filter(key => !preferred.includes(key))];
      return writeCSV(d, names);
    }

    peakCSV() {
      if (!this.peaks) throw Error('Run peak detection first.');
      const d = this.data, { indices, prominences } = this.peaks;
      return writeCSV({
        TimeStamp_Sec: pick(d.TimeStamp_Sec, indices), TimeStamp_Sec_Original: pick(d.TimeStamp_Sec_Original, indices),
        OriginalSample: pick(d.OriginalSample, indices), Zscore: pick(d[zColumns[1]], indices), Prominence: prominences
      });
    }

    audit() {
      return JSON.stringify({ source: this.name, time_scale: this.scale, settings: this.settings, splices: this.log }, null, 2);
    }
  }

  // Keep min/max values in each bucket so brief transients survive downsampling.
  function trace(x, y, name, color, kind = 'line', limit = 6000) {
    const n = x.length;
    let indices;
    if (n > limit && kind === 'markers') {
      indices = Array.from({ length: limit }, (_, i) => Math.floor(i * (n - 1) / (limit - 1)));
    } else if (n > limit) {
      const selected = new Set([0, n - 1]), edgeCount = limit / 2;
      for (let bucket = 0; bucket < edgeCount - 1; bucket++) {
        const first = Math.floor(bucket * n / (edgeCount - 1));
        const end = Math.floor((bucket + 1) * n / (edgeCount - 1));
        let min = -1, max = -1, gap = -1;
        for (let i = first; i < end; i++) {
          if (!finite(y[i])) {
            if (gap < 0) gap = i;
          } else {
            if (min < 0 || y[i] < y[min]) min = i;
            if (max < 0 || y[i] > y[max]) max = i;
          }
        }
        for (const i of [min, max, gap]) if (i >= 0) selected.add(i);
      }
      indices = [...selected].sort((a, b) => a - b);
    }
    const clean = values => Array.from(indices?.map(i => values[i]) ?? values, value => finite(value) ? value : null);
    return { x: clean(x), y: clean(y), name, color, kind };
  }

  function plots(session, { stage, lo = null, hi = null, limit = 6000 }) {
    const d = stage === 'slice' || stage === 'load' ? session.raw : session.data;
    const [first, stop] = windowBounds(d.TimeStamp_Sec, lo, hi);
    const time = d.TimeStamp_Sec.subarray(first, stop);
    const segments = d.SpliceSegment.subarray(first, stop);
    const gaps = segments.length ? segments.at(-1) - segments[0] : 0;
    const T = (values, name, color) => {
      const y = values.subarray(first, stop);
      if (!gaps) return trace(time, y, name, color, 'line', limit);
      const xs = new Float64Array(time.length + gaps), ys = new Float64Array(xs.length);
      let out = 0;
      for (let i = 0; i < time.length; i++) {
        if (i && segments[i] !== segments[i - 1]) {
          xs[out] = NaN;
          ys[out++] = NaN;
        }
        xs[out] = time[i];
        ys[out++] = y[i];
      }
      return trace(xs, ys, name, color, 'line', limit);
    };
    const P = (title, series, y = 'Signal (AU)', x = 'Time (s)') => ({ title, series, y, x });
    const [green, blue, red, purple, gray] = ['#38ad86', '#659df0', '#ef766f', '#b395e5', '#a0acba'];
    const colors = [green, blue];
    const fitted = suffix => channels.map((key, i) => P(key + suffix, [
      T(d[key], key, colors[i]), T(session.fit[key], 'Fit', red)
    ]));
    if (stage === 'load' || stage === 'slice' || stage === 'artifact') {
      const previews = [P('Raw fluorescence and isosbestic', [T(d.Fluorescence, '470 nm', green), T(d.UV, '410 nm', blue)])];
      if (stage === 'load' && session.trackPreview) {
        previews.push({ ...P('Tracking position', [session.trackPreview], 'Y (px)', 'X (px)'), videoCoordinates: true });
      }
      if (stage === 'slice' && session.trackRaw) {
        previews.push(P('Tracking coordinates', [
          T(session.trackRaw[0], 'X', green), T(session.trackRaw[1], 'Y', blue)
        ], 'Position (px)'));
      }
      return previews;
    }
    if (stage === 'fit' && session.fit) return fitted(' | double exponential');
    if (stage === 'debleach' && session.fit) return debleached.map((key, i) => P(key, [T(d[key], key, colors[i])]));
    if (stage === 'motion' && session.motion) {
      const uv = d[debleached[1]], fl = d[debleached[0]], { intercept, slope } = session.motion;
      const extent = uv.reduce(([min, max], v) => [Math.min(min, v), Math.max(max, v)], [Infinity, -Infinity]);
      const tenth = values => values.filter((_, i) => i % 10 === 0);
      return [
        P('Motion regression', [
          trace(tenth(uv), tenth(fl), 'Samples', gray, 'markers', limit),
          trace(extent, extent.map(value => intercept + slope * value), 'OLS fit', red)
        ], 'Debleached fluorescence', 'Debleached UV'),
        P('Motion correction', [
          T(fl, 'Debleached', green), T(d['Estimated Motion'], 'Estimated motion', purple),
          T(d.CorrectedFluorescence, 'Corrected', blue)
        ])
      ];
    }
    if (stage === 'norm' && session.norm) {
      return [P('Normalized fluorescence', [T(d[zColumns[1]], 'Z-score', red)], 'Z-score')];
    }
    if (stage === 'inspect' && session.norm) {
      return [...fitted(' | raw & fit'), P('Corrected fluorescence | Z-score', [T(d[zColumns[1]], 'Z-score', red)], 'Z-score')];
    }
    if (stage === 'tracking' && session.tracking) {
      return [
        P('Locomotor speed', [T(session.tracking.raw, 'Raw speed', gray), T(session.tracking.filtered, 'Filtered speed', green)], 'cm/s'),
        P('Position', [trace(d.Tracking_X_cm, d.Tracking_Y_cm, 'Position', blue)], 'Y (cm)', 'X (cm)')
      ];
    }
    if (stage === 'peaks' && session.peaks) {
      const y = d[zColumns[1]], { indices, n, relative, mean } = session.peaks;
      const shown = indices.filter(i => i >= first && i < stop);
      const charts = [P('Detected peaks', [
        T(y, 'Z-score', gray), trace(pick(d.TimeStamp_Sec, shown), pick(y, shown), 'Peaks', red, 'markers')
      ], 'Z-score')];
      if (n) charts.push(P('Mean peak-triggered kinetics (n=' + n + ')', [
        trace(relative, mean, 'Mean', blue)
      ], 'Mean Z-score', 'Time relative to peak (s)'));
      return charts;
    }
    return [];
  }

  function createEngine() {
    const session = new Session();
    const operations = {
      classify_csv: classifyCSV,
      load: args => session.load(args),
      load_tracking: args => session.loadTracking(args),
      preview_slice: args => session.previewSlice(args),
      set_slice: args => session.setSlice(args),
      splice: args => session.splice(args),
      reset: () => session.reset(),
      clear_processing: ({ stage }) => session.clearProcessing(stage),
      fit: args => session.debleach(args),
      motion: () => session.correct(),
      norm: args => session.normalize(args),
      tracking: args => session.speed(args),
      peaks: args => session.detect(args),
      plots: args => plots(session, args),
      info: () => session.info(),
      export: () => session.exportCSV(),
      peak_csv: () => session.peakCSV(),
      audit: () => session.audit(),
      log: () => session.log
    };
    return (action, args = {}) => operations[action](args);
  }

  root.FPVizEngine = { createEngine };
  if (typeof module !== 'undefined') module.exports = root.FPVizEngine;
})(globalThis);




