// Shared by the batch workers and the full, interactive recording view.
(function (root) {
  'use strict';
  const limit = 1000, previewBins = 4096;
  function bounds(info, options) {
    const start = info.first + (options.startStep ?? 0) * 300;
    const end = options.endStep == null ? null : Math.min(info.last, info.first + options.endStep * 300);
    if (start >= (end ?? info.last)) throw Error('Fit starts outside this recording. Choose an earlier start.');
    return {start, end, fitMethod: options.fitMethod === 'fast' ? 'fast' : 'legacy'};
  }

  // The source ID and retained samples/fit window must match, as must
  // all actual fitted coefficients. Peak QC is recomputed on the current
  // motion correction and filter; immutable fit parameters may be reused.
  function sameParameters(a, b) {
    if (!a || !b) return false;
    const keys = Object.keys(a);
    return keys.length === Object.keys(b).length && keys.every(key => {
      const x = a[key], y = b[key];
      return x && y && x.length === y.length && x.every((v,i) => Object.is(v,y[i]));
    });
  }

  async function open({record, options, cache, reuseRaw = false, validateSlice = true}, preview, fitInBackground) {
    const {photo, tracking, events} = record;
    const errors = [], warnings = [...record.warnings];
    // Each import gives each immutable source File a unique ID. Neither the
    // filename nor a shared settings template can identify a recording.
    const run = root.FPVizEngine.createEngine({fitInBackground});
    run('load', {name: photo.name, text: await photo.file.text(), unit: photo.type === 'processed-photometry' ? 's' : 'ms'});
    // Acquisition IDs are immutable for the lifetime of the batch. Raw
    // artifact candidates survive changes to exclusions or fitting windows.
    if (record.id != null && cache?.artifactSource === record.id) {
      run('restore_raw_artifacts', {reports: cache.artifacts});
    }
    if (options.channels) run('set_channels', {channels: options.channels});
    if (tracking) {
      try { run('load_tracking', {text: await tracking.file.text(), name: tracking.name, unit: 'ms'}); }
      catch (error) { warnings.push(tracking.name + ' · ' + error.message); }
    }
    let eventSummary, eventResult;
    if (events) {
      try { eventSummary = run('load_events', {text: await events.file.text(), name: events.name}); }
      catch (error) { warnings.push(events.name + ' · ' + error.message); }
    }
    const loaded = run('info');
    if (!eventSummary && loaded.event_source === 'embedded') eventSummary = run('event_summary');
    let sliceUpdate;
    if(options.pendingSliceWorkflow){
      const workflow=options.pendingSliceWorkflow;
      try{
        const processing={fitMethod:options.fitMethod??'legacy',method:options.motionMethod??'ols',percentile:options.percentile??25,filter:options.filter??null};
        const resolved=await run('resolve_slice_workflow',{workflow,...processing});
        // Validate the retained data can actually be normalized before
        // replacing an existing selection. Short or constant fragments may fail.
        if(validateSlice){
          const final=await run('slice_stage_preview',{...processing,ranges:resolved.ranges,forceRefit:true,validateOnly:true});
          if(final.error)throw Error(final.error);
        }
        // Auto-apply workers retain the old result on the main page until
        // the new fit normalizes successfully, so no duplicate refit is needed.
        options={...options,ranges:resolved.ranges,startStep:0,endStep:null};
        sliceUpdate={workflow,ranges:resolved.ranges,startStep:0,endStep:null};
      }catch(error){
        warnings.push('Slice rules not applied · '+error.message+' Previous selection retained.');
        sliceUpdate={skipped:true,reason:error.message};
      }
    }
    const key = JSON.stringify([record.id, options.ranges ?? [], options.startStep ?? 0, options.endStep ?? null, ...(options.fitMethod === 'fast' ? ['fast-v1'] : [])]);
    const reuse = record.id != null && cache?.key === key ? cache.parameters : null;
    if (options.ranges?.length) run('set_slice', {ranges: options.ranges});
    if (options.trackingReview) {
      try { run('apply_tracking_review',options.trackingReview); }
      catch (error) { errors.push('Tracking cleanup · '+error.message); }
    }
    if (eventSummary && options.events) {
      try {
        eventSummary = run('event_summary', {polarity: options.events.rules.polarity});
        eventResult = run('define_events', options.events.rules);
      } catch (error) { errors.push('Events · ' + error.message); }
    }
    if (options.movement) {
      try { run('define_movement', options.movement); }
      catch (error) { errors.push('Tracking events · ' + error.message); }
    }
    if (preview) preview({info: run('info'), ...(!reuseRaw ? {raw: run('plots', {stage: 'load', limit, previewBins})} : {})});
    const results = {};
    let fitCache = null, fitWindow;
    try {
      const current = run('info'), window = fitWindow = bounds(current, options);
      if (reuse) run('restore_fit_parameters', {...window, parameters:reuse, solvers:cache.solvers});
      if (fitInBackground) await run('prepare_fits', window);
      results.fit = run('fit', window);
      fitCache = {key, parameters: results.fit.parameters, solvers: results.fit.solvers, artifactSource: record.id};
      run('motion', {method:options.motionMethod});
      results.norm = run('norm', {start: current.first, end: null, percentile: options.percentile,
        defaultFilter: options.filter?.mode==='default'});
    } catch (error) { errors.push('Preprocessing · ' + error.message); }
    if (results.norm) {
      let valid = true;
      if (options.filter?.mode==='default') {
        const state=run('info').photometry_filter;
        if(state?.reason) warnings.push('Default 2 Hz filter unavailable · '+state.reason+' Using unfiltered analysis.');
      } else if (options.filter !== undefined) {
        try { if(run('set_bandpass_filter', options.filter ?? {enabled:false}).retired) warnings.push('Historical adaptive filter retired; using original corrected Z-score. Local noise remains a QC diagnostic.'); }
        catch (error) { valid = false; errors.push('Filter · ' + error.message); }
      }
      // Never label an unfiltered analysis as filtered.
      if (valid) {
        if (reuse && cache.quality && sameParameters(reuse, fitCache.parameters) &&
            run('restore_quality_reports', {reports:cache.quality,key:cache.qualityKey})) {
          fitCache.quality=cache.quality;fitCache.qualityKey=cache.qualityKey;
        }
        try { results.peaks = run('peaks', {prominence: options.prominence}); }
        catch (error) { errors.push('Peaks · ' + error.message); }
        if (options.peri && (eventResult || run('info').movement)) {
          try { results.perievent = run('perievent', options.peri); }
          catch (error) { errors.push('Perievent · ' + error.message); }
        }
      }
    }
    return {run, results, cache: fitCache, errors, warnings, eventSummary, eventResult, fitWindow,sliceUpdate};
  }

  // Only lightweight plot series and scalar metrics leave a worker. Full
  // raw, fitted, corrected and trial arrays are released between recordings.
  function summarize({run, results, cache, errors, warnings, eventSummary, fitWindow,sliceUpdate}, includeRaw = true) {
    const info = run('info'), plots = stage => run('plots', {stage, limit, previewBins});
    const out = {info, errors, warnings, cache, peaks: results.peaks, peri: results.perievent};
    if(sliceUpdate)out.sliceUpdate=sliceUpdate;
    if (includeRaw) out.raw = plots('load');
    if (info.slice&&info.tracking) out.trackingRetained=plots('tracking-retained')[0]??null;
    out.events = eventSummary?.channels.map(({name, pulses}) => ({name, pulses}));
    if (info.event_types.length) out.overlay = run('event_overlay');
    if (info.event_file || info.event_types.length) out.eventPreview = run('event_preview');
    if (info.fit) out.fit = plots('fit');
    if (info.motion) out.motion = run('plots', {stage:'motion', limit, previewBins, regressionOnly:true});
    try {
      // Keep the full diagnostics (but not the corrected sample arrays) so
      // both batch reruns and interactive inspection can restore them.
      // The compact overview uses the actual processed norm preview.
      const reports = run('quality_data', fitWindow ?? {});
      const quality = reports.map(({id, score, plots, suggestions, windows}) => ({
        id, score, plots, flags: suggestions.length, flagged: suggestions.map(root.FPVizEngine.artifactReviewRange).map(({start,end}) => ({start,end,mode:'flag'})),
        times: windows.map(w => w.start / 60), trend: windows.map(w => w.score.value),
        breaks: windows.map(w => w.newRun)
      }));
      out.quality = typeof structuredClone === 'function' ? structuredClone(quality) : quality;
      if (cache) {
        const saved=run('quality_cache');
        if(saved){cache.quality=saved.reports;cache.qualityKey=saved.key;}
      }
      // Preserve small, time-local review windows before the worker releases
      // the full acquisition. Flag clock is the original recording clock.
      out.quality.forEach((q,k) => {
        q.reviewViews=(q.score?.review?.flags??[]).filter(f=>Number.isFinite(f.time)).map(flag=>{
          const radius=flag.key==='motion'?10:6;
          const start=Math.max(info.first,flag.time-radius),end=Math.min(info.last,flag.time+radius);
          try {
            const raw=run('plots',{stage:'artifact',lo:start,hi:end,limit:1200})[0]?.series.slice(k*2,k*2+2)??[];
            const corrected=info.norm?run('plots',{stage:'norm',lo:start,hi:end,limit:1200,processed:true})[k]?.series[0]:null;
            return {key:flag.key,start,end,raw,corrected};
          } catch(error) { return {key:flag.key,start,end,error:error.message}; }
        });
      });
    } catch (error) { errors.push('QC · ' + error.message); }
    if (info.norm) {
      out.norm = run('plots',{stage:'norm',limit,previewBins,processed:true});
      // Slice Data lists every recording using bounded, original-clock
      // previews. The interactive editor still opens just one full session.
      try {
        out.slicePreview={plots:run('plots',{stage:'slice-processed',limit,previewBins}),
          events:run('slice_event_groups').groups};
      }catch(error){out.slicePreview={error:error.message};}

      // A bounded, higher-resolution envelope lets the browser pan any
      // part of the trace without refitting or retaining full sample arrays.
      const panBins=Math.min(16384,Math.max(previewBins,Math.ceil(info.duration*4)));
      if(panBins>previewBins)out.panNorm=run('plots',{stage:'norm',limit,previewBins:panBins,processed:true});
      // Summarize only windows shorter than the retained span. A fixed
      // bin count keeps the report previews small, even for long recordings.
      out.reportWindows = {};
      for (const seconds of [60,300,900,1800]) {
        const end = info.raw_first + seconds;
        if (info.last > end) {
          out.reportWindows[seconds] = info.first <= end
            ? run('plots', {stage:'norm', lo:info.raw_first, hi:end, limit, previewBins:2048,processed:true})
            : [];
        }
      }
      try {
        out.spectra = run('spectral_data', {limit, previewBins}).map(c => ({
          frequency: c.peaks[0]?.frequency, jitter: c.jitter,
          series: [c.spectrum, c.filtered_spectrum].filter(Boolean).map((s, i) => ({
            x: s.frequency, y: s.power, name: i ? 'Filtered' : 'Preprocessed',
            color: i ? c.reference_color : c.signal_color, dash: i ? 'dash' : null
          })),
          traces: c.preview_series
        }));
      } catch (error) { errors.push('Spectrum · ' + error.message); }
    }
    if (cache && info.fit) {
      // Run after all QC/preview requests so artifact screening has finished.
      cache.artifacts = run('raw_artifact_cache');
    }
    if (info.peaks) {
      out.peakPlots = run('plots', {stage:'peaks', limit, previewBins, selectedTransientOnly:true});
    }
    if (info.perievent) {
      const peri = run('perievent_result', {summaryOnly: true});
      out.means = peri.channels.map(c => ({
        x: peri.relative, y: c.mean, name: c.label, color: c.color, limits: root.FPVizEngine.traceLimits(c.mean)
      }));
    }
    return out;
  }

  async function process(request, preview, fitInBackground) {
    if(request.artifactSearch){
      const {record,options,artifactSearch}=request,{photo}=record;
      const run=root.FPVizEngine.createEngine({fitInBackground});
      run('load',{name:photo.name,text:await photo.file.text(),unit:photo.type==='processed-photometry'?'s':'ms'});
      if(options.channels)run('set_channels',{channels:options.channels});
      return {artifactRanges:await run('find_slice_artifacts',{...artifactSearch,fitMethod:options.fitMethod??'legacy',method:options.motionMethod??'ols',percentile:options.percentile??25,filter:options.filter??null})};
    }
    const data = await open(request, preview, fitInBackground);
    if (!request.export) {
      const out=summarize(data,!preview);
      // Preserve the whole-recording QC across slice changes; recompute when
      // the processing recipe changes, never substitute a sliced score.
      if(request.includeFullQuality&&out.info?.norm){
        const settings={fitMethod:request.options.fitMethod??'legacy',method:request.options.motionMethod??'ols',
          percentile:request.options.percentile??25,filter:request.options.filter??null};
        const key=JSON.stringify(settings);
        if(request.fullQuality?.key===key&&request.options.pendingSliceWorkflow)out.fullQuality=request.fullQuality;
        else if(!out.info.slice&&((request.options.startStep??0)===0&&request.options.endStep==null||request.options.pendingSliceWorkflow&&!out.sliceUpdate?.skipped))out.fullQuality={key,reports:(out.quality??[]).map(({id,score})=>({id,score}))};
        else if(request.fullQuality?.key===key)out.fullQuality=request.fullQuality;
        else {
          try{
            const full=await data.run('slice_stage_preview',{...settings,ranges:[],forceRefit:true});
            if(!full.error)out.fullQuality={key,reports:full.reports.map(({id,score})=>({id,score}))};
          }catch{/* A failed full fit must remain unscored. */}
        }
      }
      return out;
    }
    const {run, errors} = data, info = run('info');
    if(data.sliceUpdate?.skipped)throw Error('Excluded from analysis: '+data.sliceUpdate.reason);
    if (errors.length) throw Error(errors.join(' · '));
    const files = {
      'processed.csv': await run('export', {asBlob: true}),
      'peaks.csv': run('peak_csv'),
      'audit.json': run('audit')
    };
    if (info.event_types.length) files['events.csv'] = run('events_csv');
    if (info.tracking_review) files['tracking.csv'] = run('tracking_review_csv');
    if (info.movement) files['bouts.csv'] = run('bouts_csv');
    if (info.perievent) files['perievent.csv'] = await run('perievent_csv', {asBlob: true});
    return {files};
  }

  const columns = ['Recording', 'Source', 'Channel', 'Wavelength_nm', 'Samples', 'Duration_s', 'Rate_Hz',
    'QC', 'Flags', 'Peak_dominance', 'Power_below_2Hz_fraction', 'Decay_rise', 'Reference_r', 'Peak_prominence_Z',
    'Stability_deduction', 'Baseline_percentile', 'Low_Hz', 'High_Hz', 'Prominence', 'Peaks',
    'Tracking', 'Events', 'Perievent_type', 'Complete_trials', 'Notes',
    'Source_rows', 'Alternating', 'Source_recorded_s', 'Longest_pause_s', 'Unpaired_rows',
    'Artifact_deduction', 'Flagged_sample_fraction', 'UV_flagged_sample_fraction', 'Peaks_in_UV_flags',
    'UV_peak_coincidence_fraction', 'UV_peak_excess_fraction', 'QC_points_lost', 'Extreme_excursion_ratio', 'Extreme_excursion_points', 'QC_protocol', 'QC_base', 'QC_caps', 'Raw_repeat_or_rail_fraction', 'Lagged_reference_r', 'Squared_reference_r', 'Local_SD_ratio', 'Local_window_count', 'Raw_zero_lag_r', 'Local_lag_flag_fraction', 'Local_nonlinear_flag_fraction', 'Fluorescence_rail_fraction', 'Fluorescence_plateau_fraction', 'UV_rail_fraction', 'UV_plateau_fraction', 'Local_noise_index', 'Local_noisy_fraction', 'Local_noise_coverage', 'Photometry_filter_mode', 'Photometry_filter_note', 'Peak_QC_unrounded', 'Peak_positive_excursion_AU', 'Peak_negative_excursion_AU', 'Quiet_pair_noise_AU', 'Positive_excess_over_noise', 'Decay_rise_ratio', 'Peak_quality_points', 'Reference_overlap_points', 'Review_raw_high_frequency_fraction', 'Review_sharpness_ratio', 'Review_local_coupling', 'Review_flags', 'QC_retained_fraction', 'QC_duration_s', 'QC_warnings'];
  function summaryCSV(rows) {
    function escape(value) {
      let s = String(value ?? '');
      if (typeof value === 'string' && /^[\s]*[=+\-@]/.test(s)) s = "'" + s;
      return '"' + s.replaceAll('"', '""') + '"';
    }
    const withBouts = rows.some(row => row.data.info?.movement);
    const extra = withBouts ? ['Movement_bouts', 'Immobility_bouts', 'Speed_coverage_pct'] : [];
    const methods = rows.some(row=>row.options.motionMethod==='lowess');
    if (methods) extra.push('Motion_method');
    const lines = [[...columns, ...extra].join(',')];
    for (const {index, record, data:actual, options, sliceError} of rows) {
      // Invalid requested slices must not contribute stale scores or data
      // to the summary. Preserve channel identity and an explicit reason.
      const data=sliceError?{info:{channels:actual.info?.channels},warnings:['Excluded from analysis: '+sliceError]}:actual;
      const {info, quality, peaks, peri, warnings = [], errors = []} = data;
      for (const [i, channel] of (info?.channels ?? [{}]).entries()) {
        const q = quality?.[i], score = q?.score;
        const factors = Object.fromEntries((score?.diagnosticFactors ?? score?.factors ?? []).map(f => [f.key, f.value]));
        lines.push([index + 1, record.path, channel.label, channel.wave, info?.n, info?.duration, info?.rate,
          score?.value, q?.flags, factors.peak_dominance, factors.low_fraction, score?.decay_rise ?? factors.decay_rise, factors.reference_r, factors.transient_z,
          score?.stability?.deduction, options.percentile, info?.bandpass_filter?.low, info?.bandpass_filter?.high,
          options.prominence, (peaks?.channels?.[i] ?? peaks)?.count,
          info?.tracking_source === 'embedded' ? 'Embedded X/Y' : info?.tracking ? record.tracking?.name : '',
          info?.event_file, peri?.type, peri?.complete, [...errors, ...warnings, ...(score?.value === null && score.reason ? [score.reason] : [])].join(' · '),
          info?.input?.source_rows, info?.input?.alternating, info?.input?.recorded_s,
          info?.input?.longest_gap_s, info?.input?.unmatched_rows,
          score?.artifact?.deduction, score?.artifact?.flaggedFraction, score?.artifact?.referenceFraction,
          score?.artifact?.coincident, score?.artifact?.coincidence, score?.artifact?.excess,
          score?.losses?.map(l=>l.reason+': '+l.points).join(' · '), score?.artifact?.extremeRatio, score?.artifact?.extremePoints, score?.protocol, score?.base, score?.caps?.map(c=>c.reason+': '+c.limit).join(' · '), score?.diagnostics?.rawFraction, score?.diagnostics?.global?.lagged, score?.diagnostics?.global?.nonlinear, score?.diagnostics?.amplitudeRatio, score?.diagnostics?.windowCount, score?.diagnostics?.global?.zero, score?.diagnostics?.localLagFraction, score?.diagnostics?.localNonlinearFraction, score?.diagnostics?.fluorescence?.rail, score?.diagnostics?.fluorescence?.plateau, score?.diagnostics?.uv?.rail, score?.diagnostics?.uv?.plateau,
          q?.plots?.adaptiveNoise?.index, q?.plots?.adaptiveNoise?.noisyFraction, q?.plots?.adaptiveNoise?.coverage, info?.photometry_filter?.mode, info?.photometry_filter?.reason,
          score?.peakRawValue, score?.peakFeatures?.positive, score?.peakFeatures?.negative, score?.peakFeatures?.noise, score?.peakFeatures?.excess, score?.peakFeatures?.ratio,
          ...['peak_quality','reference_overlap'].map(key=>score?.factors?.find(f=>f.key===key)?.points),
          score?.review?.highFraction,score?.review?.sharpMax,score?.review?.motion,score?.review?.flags?.map(f=>f.label+' — '+f.detail).join(' · '),
          score?.technicalCoverage, score?.technicalDuration, score?.technicalWarnings?.join(' · '),
          ...(withBouts ? [info?.movement?.movement_bouts, info?.movement?.immobility_bouts, info?.movement?.speed_coverage] : []),
          ...(methods ? [info?.motion ? (info.motionMethod ?? 'ols') : ''] : [])
        ].map(escape).join(','));
      }
    }
    return lines.join('\r\n') + '\r\n';
  }

  // Shared limits represent the pooled middle 99% of retained finite samples
  // in matching channels and windows, not the union of their extrema.
  function reportPlots(data, seconds) {
    return data.reportWindows?.[seconds] ?? data.norm ?? [];
  }
  // Interactive QC windows are separate from the first-window PDF view.
  function qcWindow(info, seconds, requestedStart) {
    const first=info.first,last=info.last,duration=Math.max(0,last-first);
    const span=seconds==null?duration:Math.min(duration,Math.max(0,seconds));
    const start=Math.max(first,Math.min(last-span,Number.isFinite(requestedStart)?requestedStart:first));
    return {start,end:start+span,span,canPan:span<duration-1e-6};
  }
  function panTrace(data,index,seconds,start) {
    const window=qcWindow(data.info,seconds,start);
    const original=(data.panNorm??data.norm)?.[index]?.series[0];
    if(!original)return null;
    if(!window.canPan)return data.norm?.[index]?.series[0]??original;
    const {envelope,x,y}=original;
    if(envelope){
      const n=envelope.low.length,step=(envelope.end-envelope.start)/Math.max(1,n-1);
      const lo=Math.max(0,Math.min(n-1,Math.ceil((window.start-envelope.start)/step-1e-8)));
      const hi=Math.max(lo+1,Math.min(n,Math.floor((window.end-envelope.start)/step+1e-8)+1));
      // Subarray views avoid copying buffers on every animation frame.
      const clipped=Object.fromEntries(Object.entries(envelope).map(([k,v])=>
        [k,ArrayBuffer.isView(v)?v.subarray(lo,hi):v]));
      clipped.start=window.start;clipped.end=window.end;
      return {...original,envelope:clipped};
    }
    const xx=[],yy=[];
    for(let i=0;i<x.length;i++){
      if(!Number.isFinite(x[i])||!Number.isFinite(y[i])){
        if(xx.length&&xx.at(-1)!==null){xx.push(null);yy.push(null);}
        continue;
      }
      if(x[i]<window.start)continue;
      if(x[i]>window.end)break;
      xx.push(x[i]);yy.push(y[i]);
    }
    return {...original,x:xx,y:yy};
  }
  function sharedQCScale(rows, seconds = null) {
    const series = rows.flatMap(({data}) => reportPlots(data, seconds)
      .flatMap(plot => plot.series));
    return sharedSeriesScale(series);
  }
  function sharedSeriesScale(series) {
    const summaries = series.map(s => s.limits?.distribution).filter(s => s?.values.length && s.count > 0);
    const total = summaries.reduce((sum, s) => sum + s.count, 0);
    if (!total) return null;
    // Each sketch is already sorted. Merge only the outer 0.5% from
    // either end, using one heap entry per recording/channel instead of
    // allocating and sorting every weighted bucket in the batch.
    function tailRanks(first, last, descending) {
      const direction = descending ? -1 : 1;
      const heap = [];
      const before = (a, b) => {
        const x = a.values[a.index], y = b.values[b.index];
        return x === y ? direction * (a.order - b.order) < 0 : direction * (x - y) < 0;
      };
      for (const [order, {count, values}] of summaries.entries()) {
        const node = {order, count, values, index: descending ? values.length - 1 : 0};
        let i = heap.length;
        heap.push(node);
        while (i > 0) {
          const parent = (i - 1) >> 1;
          if (!before(node, heap[parent])) break;
          heap[i] = heap[parent];
          i = parent;
        }
        heap[i] = node;
      }
      let seen = 0, a;
      while (heap.length) {
        const node = heap[0], {count, values, index} = node;
        seen += Math.floor((index + 1) * count / values.length) - Math.floor(index * count / values.length);
        if (first < seen && a === undefined) a = values[index];
        if (last < seen) return [a, values[index]];
        node.index += direction;
        if (node.index < 0 || node.index >= values.length) {
          const final = heap.pop();
          if (!heap.length) break;
          heap[0] = final;
        }
        let i = 0;
        const top = heap[0];
        while (2 * i + 1 < heap.length) {
          let child = 2 * i + 1;
          if (child + 1 < heap.length && before(heap[child + 1], heap[child])) child++;
          if (!before(heap[child], top)) break;
          heap[i] = heap[child];
          i = child;
        }
        heap[i] = top;
      }
      return [a, a];
    }
    function quantile(p) {
      const rank = (total - 1) * p, lower = Math.floor(rank), upper = Math.ceil(rank);
      const [a, b] = p < .5 ? tailRanks(lower, upper, false) :
        tailRanks(total - 1 - upper, total - 1 - lower, true).reverse();
      return a + (b - a) * (rank - lower);
    }
    const lo = quantile(.005), hi = quantile(.995);
    const pad = (hi - lo) * .06 || Math.max(.05, Math.abs(lo) * .01);
    return [lo - pad, hi + pad];
  }

  root.FPVizBatch = {open, process, summarize, summaryCSV, bounds, sharedQCScale, sharedSeriesScale, reportPlots, qcWindow, panTrace};
  if (typeof module !== 'undefined') module.exports = root.FPVizBatch;
})(globalThis);

