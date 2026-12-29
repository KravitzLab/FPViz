// All illustrations are examples. Opening the guide never runs an analysis.
(() => {
  const byId = id => document.getElementById('guide'+id);
  const dialog = byId(''), page = byId('Page'), nav = byId('Topics');
  const search = byId('Search'), browse = byId('Browse'), back = byId('Back');
  const labels = {start:'Quick start', ...Object.fromEntries(tabs), batch:'Multiple recordings', slice:'Review artifacts',
    plots:'Reading traces', fixes:'Troubleshooting', spectral:'Frequency filtering', methods:'Why simple QC and filtering?'};
  const groups = [
    ['Getting started',['start','load','batch','plots']],
    ['Working with signals',['quality','methods','tracking','processing','spectral','peaks']],
    ['Events & results',['events','perievent','export','fixes']]
  ];
  // Fixed, local copy only. Never interpolate file names or search text into markup.
  const line = (d,color='currentColor',dash='') =>
    `<path d="${d}" fill="none" stroke="${color}" stroke-width="2" stroke-linejoin="round" stroke-dasharray="${dash}"/>`;
  const label = (x,y,text) => `<text x="${x}" y="${y}" text-anchor="middle" fill="var(--text)" font-size="14">${text}</text>`;
  const diagram = (drawing,caption) => `<figure><svg aria-hidden="true" viewBox="0 0 380 94">${drawing}</svg><figcaption>${caption}</figcaption></figure>`;
  const muted='var(--muted)', alert='var(--warn)';
  const wave='M0 54 l12 -3 8 3 6 -33 Q32 56 57 52 l10 2 7 -13 Q80 55 99 53';
  const flow = (names,paths,caption) => diagram(paths.map((d,i)=>
    `<g transform="translate(${12+i*129} 0)">${line(d)}${label(49,83,names[i])}</g>`).join('')+
    line('M118 41h13m-5 -5 5 5 -5 5 M247 41h13m-5 -5 5 5 -5 5',muted),caption);
  const raw='M0 18 Q10 31 20 35 L25 6 Q30 42 58 46 L70 48 75 35 Q80 55 99 53';
  const marked=wave+' M23 21a3 3 0 1 0 6 0a3 3 0 1 0 -6 0 M71 41a3 3 0 1 0 6 0a3 3 0 1 0 -6 0';
  const topics = {
    start: ['Try a recording in three steps',
      flow(['Raw signal','Corrected','Peaks'],[raw,wave,marked],'Removing slow drift makes the peaks easier to compare.'),
      ['1. Load data','Choose Load sample data to open eight examples, then open a recording to explore it, or drop in your own CSV. Check that the duration looks right.'],
      ['2. Quality Control','Review the amber artifact suggestions in one compact panel or drag across raw traces to mark exclusions. Suggested cuts include an extra four seconds on either side where available. Apply updates the selection without a popup; undo or restore all if needed. Then open Tracking if available and Preprocessing.'],
      ['3. Peak Detection','Choose 1m and look at the marked peaks. Adjust Minimum prominence, then open Export to save your results.'],
      'A fixed 2 Hz low-pass is used for analysis by default; you can skip the filter controls and event analysis on your first pass.',
      ['load','quality','batch']],
    load: ['Which files do I need?',
      ['Photometry','Drop a CSV on Load data. The signal is the light you want to measure. The reference helps estimate how much of it came from movement.'],
      ['RWD files','Use Time or TimeStamp in milliseconds, CH1-470 or CH1-560 for the signal and CH1-410 for the reference. Keep the headers on row 1 or 2.'],
      ['Other systems','Use Time in seconds, Fluorescence and Isosbestic. Include X_position and Y_position for tracking.'],
      ['Optional files','Add Track.csv for position or Events.csv for behavioral markers. You can load them with the recording.'],
      'If the duration looks 1,000 times too long or short, check the time units first.',
      ['batch','events','fixes']],
    batch: ['Compare several recordings',
      ['Load together','Choose Browse folder or CSV or ZIP. FPViz processes each recording separately. Keep each session’s fluorescence, tracking and events files in its own folder.'],
      ['Find a recording','Sort by QC score to review the lowest first. Choose Open for a closer look, then All recordings to go back.'],
      ['Reuse settings','Adjust one recording, then use Apply … to all for that tab. Each recording keeps its own exclusions.'],
      ['Save results','Download Report saves the current order, up to ten channel traces per page. Choose 1m, 5m, 15m, 30m or All to zoom both the displayed QC traces and the PDF. Every overview trace uses −10 to +30 Z and a 20 Z scale bar. Click a Review score box for linked flag plots, then Back to score. Shared Y scale affects the interactive list only. QC scores cover the full retained recording; Summary CSV gives one row per channel.'],
      'The PDF follows your search. The ZIP and Summary CSV include all recordings.',
      ['plots','quality','export']],
    plots: ['Where did that peak go?',
      ['Check the scale','Choose Y Auto beside the plot and switch to Full range. Auto can hide suspected artifacts and deep dips. All peaks restores the highest point.'],
      ['Look closer','Try 1m and move through the trace with the arrows. All returns to the full recording. Zoom changes only what you see.'],
      ['Read a batch preview','Each narrow column shows the range of values in that slice of time. Open the recording to inspect individual peaks. Blank stretches can mark pauses or exclusions.'],
      ['Why fewer samples?','Some devices update one wavelength at a time. FPViz can pair adjacent rows from these files, so 40 rows per second can give 20 paired readings per second.'],
      'Y scales can differ between recordings. Check the axis numbers before comparing heights.',
      ['slice','batch','peaks']],
    slice: ['Should I exclude this?',
      diagram(label(88,15,'Possible peak')+label(282,15,'Check both lines')+
        line('M13 48h42l6 -24 Q69 49 103 48h62 M210 48h49v-22h32v22h76')+
        line('M13 79l33 -2 17 3 35 -2 32 2 35 -2 M210 79h49v-20h32v20h76',muted)+
        '<rect x="251" y="20" width="49" height="68" fill="var(--warn)" opacity=".14"/>',
        'Signal above, reference below. A jump in both at once is worth checking.'),
      ['Review a flag','In Quality Control, select a suggested time. Look for a sudden step, a dropout or a disturbance in both traces. Very unusual peaks or dips in the corrected trace also get flagged. A large peak with a quiet reference may be real, so review before cutting.'],
      ['Skip a bad interval','Check only intervals you want to remove, or drag across each raw trace and choose Apply exclusions & rescore. Cuts apply to every channel and tracking. Opening Tracking applies any pending selected intervals after confirmation.'],
      'Keep reverses the selection. Only the periods you mark will remain.',
      ['quality','plots']],
    processing: ['What changes in the trace?',
      flow(['Raw signal','Drift removed','Corrected'],[raw,wave,'M0 54 l12 -3 8 3 6 -33 Q32 56 57 52 l10 2 7 -3 25 2'],'Example of a fading baseline and a small bump shared with the reference.'),
      ['Bleaching correction','Fluorescence often fades with time. The fit should follow the slow drift and leave brief peaks alone. Check Fit start and Fit end if it misses the trend. Fast refines each fit on every selected sample; short or sensitive windows may use Legacy automatically. Choose Legacy to reproduce the original solver.'],
      ['Motion correction','Linear (OLS) is the default. LOWESS fits a curve against reference amplitude with a 40% span. Check whether real peaks shrink. The selected correction feeds analysis and exports. QC always uses OLS.'],
      ['Z-score','This expresses height in units of baseline variation. At 25%, the lowest quarter of values sets the baseline. A very quiet baseline can give huge Z-scores.'],
      'Use the same baseline setting when you compare sessions.',
      ['quality','spectral','peaks']],
    spectral: ['Do I need a filter?',
      diagram('<rect x="104" y="14" width="162" height="52" fill="currentColor" opacity=".13"/>'+
        line('M10 61H64Q104 61 114 22H256Q268 61 307 61H370')+
        line('M104 12V67 M266 12V67',muted,'4 4')+label(51,85,'Slower')+label(185,52,'Keep')+label(320,85,'Faster'),
        'With both cutoffs on, frequencies between them pass through most strongly.'),
      ['Default: fixed 2 Hz low-pass','Open Preprocessing → Frequency filtering to compare the original corrected trace and the filtered trace. FPViz uses a second-order Butterworth section forward and backward (zero phase), independently in each uninterrupted retained segment. No high-pass by default. If the clock is too slow or uneven, the default is unavailable and analysis remains unfiltered with a note. Segments shorter than 12 samples are not filtered.'],
      ['Low cutoff','Check it to reduce slow drift. Set it too high and you can lose long responses.'],
      ['High cutoff','The default is 2 Hz. For fast sensors or other scientifically justified analysis, choose a different fixed cutoff or turn both checkboxes off. Use the same predefined settings for all comparison groups. Filtering can flatten sharp peaks and acausal filtering can smear responses around events.'],
      'The local noise estimate and UV/reference diagnostics are for review, not for automatic smoothing. Filters affect peak detection and Z-scored perievent traces; Peak QC uses the actual processed signal without an acquisition noise floor. Original corrected Z values are preserved in exports.',
      ['methods','peaks','quality','perievent']],
    quality: ['Can I trust this recording?',
      ['Start with the trace','Review amber suggestions on the original and corrected traces. Check or manually select cuts before going to Tracking. Each channel gets its own score. Select a low point on the score line to inspect that part of the recording. The badge covers the longest retained continuous run, while the line shows five-minute blocks.'],
      ['Reference overlap','The scored scatter shows samples from the processed fluorescence and original reference after 30-second detrending. A strong positive or negative correlation earns fewer points. Inspect raw channels before excluding any span.'],
      ['Peak QC','Peak QC combines positive transient quality relative to processed quiet-pair noise (70%) and low residual reference overlap (30%). It rewards positive asymmetric biological-looking peaks, not symmetric fluctuations.'],
      ['Power spectrum','The raw detrended spectrum is an unscored review diagnostic. The high-frequency flag uses the measured bandwidth; the scored peak analysis instead uses the final processed trace resampled to 5 Hz.'],
      ['Integrity warnings','Inspect gaps, repeated samples, rails and artifacts. These are warnings, not automatic caps. Quiet or negative-going biology may score poorly; never exclude recordings solely on QC.'],
      'Peak QC explicitly rewards observable positive-going biological activity. Review bands are illustrative, and external validation remains necessary. Do not exclude data solely on the score.',
      ['methods','slice','processing','plots']],
    methods: ['Why choose simple, fixed metrics?',
      ['Post-processing quality','Peak QC shares the exact FPX algorithm: 5 Hz anti-aliased peak analysis, positive-minus-negative excursions over post-processing quiet-pair noise and a modest kinetic shape bonus. Peak quality and residual reference overlap contribute 70 and 30 points; raw spectral power is review-only. Filtering and reference correction can change the score; positive affine normalization cannot. A low residual correlation does not prove that regression preserved biological activity.'],
      ['Why fixed filtering?','Earlier real-recording and simulated comparisons of conventional, adaptive, spectral, and kinetic filters did not establish a generally superior alternative to a fixed 2 Hz low-pass. Fast signals can be attenuated, so keep the unfiltered corrected trace and use a prespecified alternative when appropriate.'],
      ['Validation','Across 87 real three-minute windows and 2,088 paired injections, the proposed score showed greater loss under white noise, slow noise and mismatched movement without penalizing well-corrected movement. Rank correlation with the previous score was 0.98. Correlation with residual distortion improved from 0.35 to 0.41, excluding biological-looking injections. This is calibration, not independent validation.'],
      ['Review flags','The raw spectrum, sharp extrema and local signal/reference coupling are acquisition review diagnostics, not score penalties. Fixed thresholds: raw power at or above 2 Hz exceeding a fixed bandwidth-adjusted threshold (13.3% at 5 Hz, 40% at ≥10 Hz); at least two separate episodes of abrupt extrema ≥12 robust difference SD at 5 Hz (merge candidates within 2 s); 90th percentile of maximum absolute lagged correlation in overlapping 10 s windows ≥0.85 and at least two separate above-threshold coupling periods (merge touching or overlapping windows). Clipping and timestamp warnings remain separate. Review does not automatically reject samples. In the original calibration, before requiring repeated episodes, 87 three-minute windows and 2,088 paired injections showed the flags detected 95% of strong white noise, 100% of strong glitches and 100% of strong matched or mismatched motion. 28% of unmodified windows had one or more flags; they were not verified artifact-free. In the same windows resampled to 5 Hz, the adapted spectral cutoff detected 93% of strong white noise.'],
      ['Why not optimize the score per dataset?','A tunable score can hide real group differences or favor a preferred result. Simple fixed thresholds make the score auditable, not universally correct. The Peak QC protocol is experimental. Quiet or negative-going biology, very fast transients and shared biological activity in the reference may receive lower scores. Review raw traces, event responses, conditions and QC distributions before setting an exclusion policy.'],
      'The documented choice is a fixed 2 Hz low-pass for downstream analysis, not proof that 2 Hz is ideal for every sensor. Keep the original corrected trace, use a prespecified alternative if appropriate, and export the settings and protocol together. Study sources: Tuna et al., Communications Biology (2025), DOI 10.1038/s42003-025-08580-0; Jeong et al., Science (2022), DOI 10.1126/science.abq6740.',
      ['quality','spectral','processing','export']],
    peaks: ['Which bumps count?',
      diagram(line('M9 75L35 73 51 51 62 72 89 74 117 11Q129 61 164 63L183 50 205 61 238 60 247 62H369')+
        line('M117 11H229M164 63H229',muted,'4 4')+
        line('M222 12V62 M217 18L222 12 227 18 M217 56L222 62 227 56',alert)+label(296,42,'Prominence'),
        'Prominence measures how far a peak stands above its surroundings.'),
      ['Choose 1m','Check the dots against the trace. A small bump on a tall wave can have a high Z-score but little prominence.'],
      ['Move Minimum prominence','Raise it if tiny bumps get dots. Lower it if clear peaks go unmarked. Look at both busy and quiet minutes.'],
      'Set a consistent rule before comparing groups. Changing filters or the baseline can change which peaks pass.',
      ['processing','spectral','export']],
    tracking: ['Calibrate and review position tracking',
      ['Calibrate','Choose Draw calibration line to show all retained original tracking, drag along a measured distance, and enter its length in cm. The prior time window returns when you finish or cancel. Draw more lines to average their cm/unit ratios, or choose Already cm if positions are already calibrated.'],
      ['Preview','The trajectory and filtered speed use the retained QC time periods. Cleanup previews always use a 50 cm/s maximum, 0.5 s maximum gap, isolated-jump removal and short-gap repair. Play or scrub time with the slider and window selector. Original and cleaned filtered speed are stacked with separate scales. Auto compare alternates original and cleaned positions in one view. Select Original or Cleaned to pause. Both use the same observed-frame density colors. Both speed panels show the full recording with the current trajectory window shaded.'],
      ['Repair','Draw an Exclude area rectangle on the original path; it applies to the entire recording. Undo or clear areas before applying. Excluded frames cannot be repaired. Short, bracketed missing frames can be interpolated automatically in the cleanup preview (up to 0.5 s). Long gaps and ambiguous jumps split speed runs.'],
      ['Apply or reset','Apply cleanup updates tracking only, invalidating existing tracking events; Restore original reverses it. Export the frame-level CSV for an audit.'],
      'Use Event Detection to label movement and immobility after calibration.',
      ['load','events','export']],
    events: ['Label behavioral events',
      diagram(line('M12 60H51V19H87V60H193V19H295V60H368')+
        label(70,84,'Short pulse')+label(244,84,'Long pulse'),
        'One input can carry several event types. The pulse length tells them apart.'),
      ['Tracking events','Load Track.csv or embedded X/Y positions. Check the known distance and coordinate scale under Calibrate speed. Use 1 cm per 1 unit for coordinates in cm.'],
      ['Preview bouts','Choose Apply tracking events. Green bands show complete movement bouts. Purple bands mark sustained immobility. Use the arrows to inspect boundaries against the filtered speed.'],
      ['Missing data','A gap resets the detector. Check usable speed coverage and the number of complete trials. Reapply tracking events after changing exclusions.'],
      ['Load Events.csv','Look for TimeStamp, Name and State. Check Inputs in this file against your experiment notes. A pulse is a brief electrical signal from your equipment.'],
      ['Name each type','Choose the input, width in milliseconds and how much that width can vary. Leave width blank to accept every pulse on that input. Choose Apply event types.'],
      ['Combine events','Use Add derived event to group nearby licks into a bout or find tones followed by a pellet. Choose which moment gets the marker.'],
      'Check a few known event times before averaging. A pulse width alone cannot tell you what the animal did.',
      ['perievent','load']],
    perievent: ['What happens around an event?',
      diagram(line('M155 5V72',muted,'4 4')+
        line('M15 45L63 42 115 47 155 45 176 18Q205 49 364 45 M15 61L63 55 118 58 155 55 179 23Q216 62 364 58',muted)+
        line('M15 53L63 49 116 53 155 50 177 20Q210 55 364 52')+
        label(55,88,'Before')+label(155,88,'Event · 0 s')+label(310,88,'After'),
        'Line up trials at the same event. Green shows their average.'),
      ['Align to event','Apply your event types first. Choose a signal and a window, such as 5 seconds before and 10 seconds after a pellet.'],
      ['Trial baseline','None keeps the selected signal. Subtract pre-event mean sets each trial’s starting average to zero. Z-scoring also scales by its pre-event variation.'],
      ['Run perievent analysis','Check the trial count. FPViz skips windows that cross a gap or extend beyond the recording.'],
      'The shaded error band (SEM) describes uncertainty across trials. Trials from one animal still represent one animal.',
      ['events','export']],
    export: ['What should I save?',
      ['Processed recording','Download the CSV for a sample-by-sample record of the signals, original timestamps and corrections.'],
      ['Peaks, events and trials','Download the tables for the analyses you ran. A gray button means that result isn’t ready yet.'],
      ['Audit log','Save the JSON alongside your CSVs. It records how you processed the data. Keep the original files too.'],
      ['Several recordings','Choose Summary CSV for a quick comparison or Download ZIP for the individual files. Check for failed recordings.'],
      'Download your results before refreshing the page or opening another dataset.',
      ['batch','fixes']],
    fixes: ['Something looks off',
      ['My CSV won’t load','Check the column names and time units under Load data in this guide. For a ZIP, try extracting it and choosing Browse folder.'],
      ['No tracking','Check for both X_position and Y_position on the same rows. A separate RWD Track.csv needs TimeStamp and Position, with X and Y separated by a semicolon.'],
      ['The trace is flat or clipped','Choose Full range to check for a large jump. Zoom in on a quiet stretch, then try Y Auto.'],
      ['No peaks','Lower Minimum prominence and compare with both filter boxes off. Check that the signal has visible upward peaks.'],
      ['Missing trials','Check the event count and try a shorter window. Watch for cuts, pauses and events near the ends.'],
      ['load','plots','perievent']]
  };

  let current;
  const history = [];
  function link(id) {
    const button = document.createElement('button');
    button.type = 'button';
    button.textContent = labels[id];
    button.onclick = () => show(id);
    if (id === current) button.setAttribute('aria-current','page');
    return button;
  }
  const words = text => text.toLowerCase().replace(/[^a-z0-9]+/g,' ').trim();
  const keywords = {
    start:'tutorial example beginner demo', load:'import file formats wavelengths 410 470 560 nm',
    batch:'bulk multiple files folders', slice:'remove trim delete cut spikes artifacts',
    processing:'bleaching drift movement baseline normalization fit', spectral:'frequency power noise smoothing bandpass',
    quality:'qc metrics noise stability correlation r', methods:'method validation reproducibility adaptive Wiener wavelet threshold noise sensor bandwidth deconvolution benchmark filter simple metrics', peaks:'threshold transients', tracking:'calibration repair position speed gaps jumping camera frames', events:'ttl triggers markers movement tracking onset offset immobility speed hysteresis',
    perievent:'peth psth alignment trials', export:'save results downloads', plots:'zoom scale y axis clipping sampling'
  };
  const index = {};
  for (const [id,parts] of Object.entries(topics)) {
    const tmp = document.createElement('div');
    tmp.innerHTML = parts.slice(0,-1).flat().join(' ');
    index[id] = words([labels[id],tmp.textContent,keywords[id]].join(' '));
  }
  function list() {
    const terms = words(search.value).split(' ');
    nav.replaceChildren();
    for (const [name,ids] of groups) {
      const matches = ids.filter(id => terms.every(term => index[id].includes(term)));
      if (!matches.length) continue;
      const title = document.createElement('small');
      title.textContent = name;
      nav.append(title,...matches.map(link));
    }
    if (!nav.childElementCount) nav.textContent = 'No matches. Try “peaks” or “tracking”.';
  }
  function expand(open) {
    browse.setAttribute('aria-expanded',String(open));
    browse.textContent = open ? 'Hide ▴' : 'Topics ▾';
  }
  function show(id, remember=true) {
    if (remember && current && current !== id) history.push(current);
    current = id;
    back.disabled = !history.length;
    search.value = '';
    list();
    expand(false);
    const [title,...parts] = topics[id];
    const related = parts.pop();
    page.innerHTML = '<small>'+labels[id]+'</small><h2 id="guideHeading">'+title+'</h2>'+
      parts.map(part => Array.isArray(part) ? '<p><strong>'+part[0]+(part[0].endsWith('?')?'':'.')+'</strong> '+part[1]+'</p>'
        : part.startsWith('<figure>') ? part : '<aside>'+part+'</aside>').join('');
    const footer = document.createElement('footer');
    footer.append(...related.map(link));
    page.append(footer);
    page.scrollTop = 0;
    nav.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});
    page.focus({preventScroll:true});
  }
  function open(id) {
    history.length = 0;
    dialog.showModal();
    show(id,false);
  }
  byId('Open').onclick = () => open(stage==='processing'&&processingView==='filtering'?'spectral':stage);
  byId('Start').onclick = () => open('start');
  byId('Close').onclick = () => dialog.close();
  browse.onclick = () => expand(browse.getAttribute('aria-expanded') !== 'true');
  back.onclick = () => show(history.pop(),false);
  search.oninput = () => { list(); expand(true); };
  search.onkeydown = event => {
    if (event.key === 'Enter') nav.querySelector('button')?.click();
  };
  dialog.onclick = event => {
    if (event.target !== dialog) return;
    const r = dialog.getBoundingClientRect();
    if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close();
  };
  document.addEventListener('keydown',event => {
    if (event.key !== '?' || event.ctrlKey || event.altKey || event.metaKey || event.repeat ||
        document.querySelector('dialog[open]') || event.target.isContentEditable ||
        event.target.closest('input,textarea,select')) return;
    event.preventDefault();
    open(stage==='processing'&&processingView==='filtering'?'spectral':stage);
  });
})();

