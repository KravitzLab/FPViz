// All illustrations are examples. Opening the guide never runs an analysis.
(() => {
  const byId = id => document.getElementById('guide'+id);
  const dialog = byId(''), page = byId('Page'), nav = byId('Topics');
  const search = byId('Search'), browse = byId('Browse'), back = byId('Back');
  const labels = {start:'Quick start', ...Object.fromEntries(tabs), batch:'Multiple recordings', slice:'Slice Data',
    plots:'Reading traces', fixes:'Troubleshooting', spectral:'Frequency filtering', methods:'Why simple QC and filtering?', qcref:'Reference overlap', qcreview:'Review flags'};
  const groups = [
    ['Getting started',['start','load','batch','plots']],
    ['Working with signals',['slice','quality','qcref','qcreview','methods','tracking','processing','spectral','peaks']],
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
  // Illustrative diagrams are fixed examples; actual recording values are in the QC card.
  const green='var(--accent2)', red='var(--danger)', refBlue='#72a4eb';
  const refLink=(url,label)=>'<a href="'+url+'" target="_blank" rel="noopener noreferrer">'+label+' ↗</a>';
  const scoreDiagram=diagram(
    '<rect x="10" y="21" width="252" height="26" rx="4" fill="'+green+'"/><rect x="264" y="21" width="106" height="26" rx="4" fill="'+refBlue+'"/>'+
    label(136,13,'Peak quality')+label(317,13,'Reference')+
    '<text x="136" y="39" font-size="15" text-anchor="middle" fill="#102820" font-weight="700">70</text><text x="317" y="39" font-size="15" text-anchor="middle" fill="#14243e" font-weight="700">30</text>'+
    label(190,70,'Total: 100 points')+line('M10 51v4h360v-4',muted),
    'Two scores are added. The review flags are separate and never subtract points.');
  const dominanceDiagram=diagram(
    line('M10 48H178 M202 48H370',muted,'3 3')+
    line('M10 48L30 46L37 12Q49 29 65 45L80 49L92 43L101 12Q113 33 130 47L144 51L154 46L161 19L178 46',green)+
    line('M202 48L222 46L229 12Q241 29 257 47L267 79L278 49L292 45L300 12Q313 32 329 48L339 82L350 50L358 19L370 46',red)+
    label(94,91,'Mostly upward peaks')+label(286,91,'Large peaks and dips'),
    'Both traces have tall upward peaks. The green trace has smaller downward dips, so it earns more peak-quality points, all else equal.');
  const noiseDiagram=diagram(
    '<rect x="59" y="44" width="51" height="8" fill="'+green+'" opacity=".18"/><rect x="251" y="35" width="51" height="26" fill="'+red+'" opacity=".18"/>'+
    line('M10 48L21 47L31 49L39 12Q49 35 58 47L67 46L77 49L86 47L96 49L110 48L120 47L130 12Q144 40 153 47L164 49L178 48',green)+
    line('M202 48L213 41L223 59L231 12Q242 35 250 47L259 37L267 59L276 41L285 61L295 37L302 48L312 45L322 12Q336 40 345 47L356 36L364 60L370 48',red)+
    line('M59 65v5h51v-5 M251 65v5h51v-5',muted)+
    label(94,88,'Quiet between peaks')+label(286,88,'Noisy between peaks'),
    'Same peak height, different background noise. Peaks are easier to distinguish when the baseline is quieter.');
  const referenceTraces=diagram(
    line('M10 35L27 35L36 10Q48 34 65 35L88 34L98 7Q108 34 124 35L144 33L154 14Q165 35 178 35',green)+
    line('M10 58L25 56L42 60L57 54L74 57L88 61L106 55L124 59L138 56L157 60L178 57',refBlue)+
    line('M202 35L219 35L228 10Q240 34 257 35L280 34L290 7Q300 34 316 35L336 33L346 14Q357 35 370 35',green)+
    line('M202 73L219 73L228 48Q240 72 257 73L280 72L290 45Q300 72 316 73L336 71L346 52Q357 73 370 73',refBlue)+
    label(94,90,'Different fluctuations')+label(286,90,'Shared fluctuations'),
    'Green: processed fluorescence. Blue: reference. When matching bumps or dips remain in both channels, some nonbiological variation may remain.');
  const advanced=(title,...parts)=>'<details class="guide-math"><summary>'+title+'</summary>'+parts.map(part=>Array.isArray(part)?'<p><strong>'+part[0]+'.</strong> '+part[1]+'</p>':part).join('')+'</details>';
  const quietDiagram=diagram(
    line('M22 30 L84 28 L146 36 L208 24 L270 31 L332 30',muted)+
    line('M22 30L84 28 M270 31L332 30',refBlue)+line('M146 36L208 24',green)+
    [22,84,146,208,270,332].map((x,i)=>'<circle cx="'+x+'" cy="'+[30,28,36,24,31,30][i]+'" r="3" fill="'+([2,3].includes(i)?green:muted)+'"/>').join('')+
    line('M22 45v5h62v-5 M146 45v5h62v-5 M270 45v5h62v-5',muted)+
    label(53,66,'Δ₀')+label(177,66,'Δ₂')+label(301,66,'Δ₄')+
    label(53,86,'Flank')+label(177,86,'Measure')+label(301,86,'Flank'),
    'Example of six consecutive samples: use the outer differences to decide whether the center difference is in a quiet neighborhood.');
  const peakDiagram=diagram(
    line('M14 51H366',muted,'3 4')+
    line('M18 51Q55 51 78 47L102 10Q128 36 151 48Q164 51 181 51',green)+
    line('M200 51Q223 48 241 53L267 77Q289 58 310 52L365 51',red)+
    line('M102 10V51 M267 51V77',muted,'3 3')+
    label(135,23,'P')+label(297,75,'D')+label(94,88,'Positive peak')+label(281,88,'Negative dip'),
    'The same excursion rule is applied to both signs. The typical positive height P should exceed the typical dip depth D.');
  const shapeDiagram=diagram(
    line('M12 73H368',muted,'4 3')+line('M20 73Q76 73 109 55L142 9Q177 38 210 47Q270 68 358 73',green)+
    line('M113 41H199 M113 37V45 M142 35V47 M199 37V45',muted)+
    line('M113 45V72 M142 9V72 M199 45V72',muted,'3 4')+
    label(83,35,'Rise')+label(241,35,'Fall')+label(190,88,'Half-height crossings'),
    'Measure the time up to the peak and back down to half height. A fall longer than the rise increases the shape bonus.');
  const peakCurve=diagram(
    line('M38 8V67H363',muted)+line('M38 67L241 18H363',green)+line('M38 67L241 27.8H363',muted,'3 3')+
    '<text x="30" y="20" font-size="10" text-anchor="end" fill="var(--muted)">70</text><text x="30" y="31" font-size="10" text-anchor="end" fill="var(--muted)">56</text>'+label(23,67,'0')+label(38,83,'0')+label(241,83,'6')+label(362,83,'9')+
    label(295,14,'Full shape bonus')+label(295,43,'No shape bonus'),
    'Peak points vs positive excess (noise units). Extra amplitude stops earning points above six; the shape factor sets the maximum.');
  const scatter=(ox,points)=>points.map(([x,y])=>'<circle cx="'+(ox+x)+'" cy="'+y+'" r="2.6" fill="'+green+'" opacity=".84"/>').join('');
  const referenceDiagram=diagram(
    line('M20 10V67H174 M206 10V67H360',muted)+
    scatter(20,[[18,24],[35,50],[45,15],[57,38],[68,58],[73,31],[80,20],[89,49],[101,28],[110,55],[126,35],[135,17]])+
    scatter(206,[[12,57],[26,53],[37,48],[49,46],[62,38],[73,34],[86,29],[99,26],[108,20],[122,18],[142,11]])+
    line('M25 36L168 37 M213 62L355 8',muted,'3 3')+
    label(97,88,'Low |r|')+label(283,88,'High |r|'),
    'Illustrative paired detrended samples: a diffuse cloud suggests little linear overlap; a clear slope suggests shared fluctuations.');
  const referenceCurve=diagram(
    line('M42 7V66H358',muted)+line('M42 9H58L310 66H358',green)+
    line('M58 9V66 M310 9V66',muted,'3 3')+
    label(24,14,'30')+label(28,66,'0')+label(58,85,'.05')+label(310,85,'.85')+label(358,85,'1')+
    label(185,85,'|r|'),
    'Reference points fall linearly as absolute correlation increases; both positive and negative correlations are treated equally.');
  const flagsDiagram=diagram(
    '<rect x="10" y="7" width="165" height="56" fill="'+green+'" opacity=".12"/><rect x="175" y="7" width="195" height="56" fill="'+red+'" opacity=".2"/>'+
    line('M10 7V63H370',muted)+line('M10 20Q60 11 110 28Q144 34 175 34Q225 38 270 47L370 58',green)+
    line('M175 7V63',muted,'3 3')+label(175,82,'2 Hz')+label(284,18,'High-frequency band'),
    'Raw power in the shaded high-frequency band is used for a review flag, not the score.');
  const artifactDiagram=diagram(
    line('M10 58L48 57L53 10L57 60L96 58L119 59L125 13L129 58L201 59L208 8L213 59L287 57L294 12L299 58L369 58',green)+
    [53,125,208,294].map(x=>'<rect x="'+(x-10)+'" y="4" width="20" height="58" rx="3" fill="'+red+'" opacity=".24"/>').join('')+
    label(53,83,'1')+label(125,83,'2')+label(208,83,'3')+label(294,83,'4'),
    'Four separate abrupt artifact episodes trigger manual review. Nearby candidates are merged so one artifact is not counted many times.');
  const topics = {
    start: ['Try a recording in three steps',
      flow(['Raw signal','Corrected','Peaks'],[raw,wave,marked],'Removing slow drift makes the peaks easier to compare.'),
      ['1. Load data','Choose Load sample data to open eight examples, then open a recording to explore it, or drop in your own CSV. Check that the duration looks right.'],
      ['2. Pre-Processing','Review scores and flags directly on the Pre-Processing cards. In Slice Data, use the four shared sidebar controls to edit the checked recordings automatically. Full and Slice QC are visible beside each trace. Click a step on the shared processing schematic at the top to adjust its options, or Restore defaults to reset all processing settings. Apply changes to all loaded recordings or dismiss with Escape or a click outside. Then open Tracking if available.'],
      ['3. Peak Detection','Choose 1m and look at the marked peaks. Adjust Minimum prominence, then open Export to save your results.'],
      'A fixed 2 Hz low-pass is used for analysis by default; you can skip the filter controls and event analysis on your first pass.',
      ['load','quality','batch']],
    load: ['Which files do I need?',
      ['Photometry','Drop a CSV on Load data. The signal is the light you want to measure. The reference helps estimate how much of it came from movement.'],
      ['RWD files','Use Time or TimeStamp in milliseconds, CH1-470 or CH1-560 for the signal and CH1-410 for the reference. Keep the headers on row 1 or 2.'],
      ['Other systems','Use Time in seconds, Fluorescence and Isosbestic. Include X_position and Y_position for tracking.'],
      ['Optional files','Add Track.csv for position or Events.csv for behavioral markers. FPViz prefers Events.csv; if it is missing or unusable, RWD fluorescence Events annotations are used with a timing warning.'],
      'If the duration looks 1,000 times too long or short, check the time units first.',
      ['batch','events','fixes']],
    batch: ['Compare several recordings',
      ['Load together','Choose Browse folder or CSV or ZIP. FPViz processes each recording separately. Keep each session’s fluorescence, tracking and events files in its own folder.'],
      ['Find a recording','Sort by QC score to review the lowest first. Review flags and scroll each processed trace directly on its card. For raw-trace exclusions, load that recording on its own.'],
      ['Reuse settings','Processing settings apply to all loaded recordings automatically. On other tabs, use Apply … to all where available. Each recording keeps its own exclusions.'],
      ['Save results','Download Report saves the current order, up to ten channel traces per page. Choose 1m, 5m, 15m, 30m or All on each trace and swipe horizontally to scroll. The PDF uses the currently displayed time window for each channel, including its scroll position, and shows event onsets. Every overview trace uses −10 to +30 Z and a 20 Z scale bar. Click a Review score box for linked flag plots, then Back to score. Each interactive trace uses its own stable Y scale. QC scores cover the full retained recording; Summary CSV gives one row per channel.'],
      'The PDF follows your sort order. ZIP and Summary CSV are available on the Export tab.',
      ['plots','quality','export']],
    plots: ['Where did that peak go?',
      ['Check the scale','Choose Y Auto beside the plot and switch to Full range. Auto can hide suspected artifacts and deep dips. All peaks restores the highest point.'],
      ['Look closer','Try 1m and move through the trace with the arrows. All returns to the full recording. Zoom changes only what you see.'],
      ['Read a batch preview','Each narrow column shows the range of values in that slice of time. Open the recording to inspect individual peaks. Blank stretches can mark pauses or exclusions.'],
      ['Why fewer samples?','Some devices update one wavelength at a time. FPViz can pair adjacent rows from these files, so 40 rows per second can give 20 paired readings per second.'],
      'Y scales can differ between recordings. Check the axis numbers before comparing heights.',
      ['slice','batch','peaks']],
    slice: ['Choose the relevant data',
      diagram(label(88,15,'Keep')+label(282,15,'Exclude')+
        '<rect x="13" y="30" width="167" height="18" fill="var(--accent)" opacity=".65"/><rect x="180" y="30" width="82" height="18" fill="var(--danger)" opacity=".5"/><rect x="262" y="30" width="106" height="18" fill="var(--accent)" opacity=".65"/>'+
        line('M13 79h42l6 -24 Q69 80 103 79h62 M210 79h49v-22h32v22h76'),
        'Selection above; processed trace and events below.'),
      ['Four steps','All loaded recordings are shown as compact, color-coded traces on one elapsed-time axis. Reset slicing → Trim data → Reject artifacts → Remove data between events are in the left sidebar. Each trace has its name above the plot and shared Full / Slice / Kept column headings; the QC badges are color-coded: green means 80–100, amber 50–79, red below 50, and gray unscored. The donut shows the percentage retained. All recordings are selected by default; use Select all or None; click a trace to select it alone. Drag the trim handles or click the track to move the nearer handle in five-minute increments; enter elapsed start and end minutes if preferred. Choose Trim data and drag the interval to keep on a single trace; choose Reject artifacts to drag away bad intervals. The blue outline indicates the drag tool, green tint indicates an applied rule. Trim on/off preserves endpoints; Re-zero aligns the displayed traces and events to each first retained sample without changing original timestamps or exports. Auto-zoom is on by default and fits the retained interval after processing shared slicing changes or individual trim drags. Turn it off to preserve the viewport; manual artifact drags keep the viewport. Use the shared time-window buttons and arrows to navigate; the time unit changes with zoom. Toggle Events to show or hide the orange markers; with Reject artifacts selected, drag directly across any trace to exclude missed artifacts only in that file, without changing which recordings are checked. Red shading appears immediately while that file is refitted and rescored. Removed intervals are shaded red and their events disappear.'],
      ['Keep event windows','Click Remove data between events. Settings lets you choose all events or a specific input and a symmetric window (default ±1 minute). Overlaps count once; only onsets surviving previous exclusions and time limits are eligible. Recordings without eligible events are excluded from batch analysis.'],
      ['Review artifacts','Under Reject artifacts, Auto-find identifies excursions at or above an absolute processed Z-score threshold (default 15), plus two seconds on either side, on trimmed, manually cleaned data before event slicing. Amber marks are candidates only; click Remove to apply or Restore to disable. Changing the selection or threshold clears the preview. Review the proposed exclusions; large biological signals can exceed this threshold. The Full and Slice badges summarize QC without a local QC overlay. Runs shorter than 60 seconds are unscored and a 60–180 s estimate is provisional. The overall score is duration-weighted across eligible continuous runs.'],
      ['Automatic edits','Checked recordings are updated automatically in background workers; unchecked recordings retain their selections. Changes to one rule preserve the other rules and individual artifacts. Undo and Redo restore changes for the original targets. In multi-channel data the compact badge shows the lowest channel score; hover for individual scores. Slices affect every channel and tracking. Check the reference signal in Pre-Processing before rejecting possible biological transients. A failed batch slice is excluded from the current analysis and exports; its previous valid selection is preserved for recovery with Undo, Reset slicing, or different rules.'],
      ['quality','plots']],
    processing: ['What changes in the trace?',
      flow(['Raw signal','Drift removed','Corrected'],[raw,wave,'M0 54 l12 -3 8 3 6 -33 Q32 56 57 52 l10 2 7 -3 25 2'],'Example of a fading baseline and a small bump shared with the reference.'),
      ['Bleaching correction','Fluorescence often fades with time. The fit should follow the slow drift and leave brief peaks alone. Check Fit start and Fit end if it misses the trend. Fast refines each fit on every selected sample; short or sensitive windows may use Legacy automatically. Choose Legacy to reproduce the original solver.'],
      ['Motion correction','Linear (OLS) is the default. LOWESS fits a curve against reference amplitude with a 40% span. Check whether real peaks shrink. The selected correction feeds analysis, exports and QC. Changing it can change the score.'],
      ['Z-score','This expresses height in units of baseline variation. At 25%, the lowest quarter of values sets the baseline. A very quiet baseline can give huge Z-scores.'],
      'Use the same baseline setting when you compare sessions.',
      ['quality','spectral','peaks']],
    spectral: ['Do I need a filter?',
      diagram('<rect x="104" y="14" width="162" height="52" fill="currentColor" opacity=".13"/>'+
        line('M10 61H64Q104 61 114 22H256Q268 61 307 61H370')+
        line('M104 12V67 M266 12V67',muted,'4 4')+label(51,85,'Slower')+label(185,52,'Keep')+label(320,85,'Faster'),
        'With both cutoffs on, frequencies between them pass through most strongly.'),
      ['Default: fixed 2 Hz low-pass','Click the filter step in the processing schematic to choose the analysis filter. FPViz uses a second-order Butterworth section forward and backward (zero phase), independently in each uninterrupted retained segment. No high-pass by default. If the clock is too slow or uneven, the default is unavailable and analysis remains unfiltered with a note. Segments shorter than 12 samples are not filtered.'],
      ['Low cutoff','Check it to reduce slow drift. Set it too high and you can lose long responses.'],
      ['High cutoff','The default is 2 Hz. For fast sensors or other scientifically justified analysis, choose a different fixed cutoff or turn both checkboxes off. Use the same predefined settings for all comparison groups. Filtering can flatten sharp peaks and acausal filtering can smear responses around events.'],
      'The local noise estimate and UV/reference diagnostics are for review, not for automatic smoothing. Filters affect peak detection and Z-scored perievent traces; FPViz QC uses the actual processed signal without an acquisition noise floor. Original corrected Z values are preserved in exports.',
      ['methods','peaks','quality','perievent']],
    quality: ['What does a good photometry recording look like?',
      ['1. Peak dominance','Do the upward peaks stand out more than the downward dips? If the two are equally large, the trace may be fluctuating in both directions rather than showing clear positive-going activity.'],
      dominanceDiagram,
      ['2. Peak shape','A typical positive transient rises quickly, then gradually returns toward baseline. FPViz measures the rise and fall times at half the peak’s height. A slower fall earns a small bonus, not a requirement that every peak have exactly this shape.'],
      shapeDiagram,
      ['3. Quiet noise between peaks','How much does the signal wiggle even when there is no large response? FPViz estimates this from short stretches where the signal is changing slowly. This is called quiet-pair noise. It helps distinguish clear peaks from peaks buried in noise.'],
      noiseDiagram,
      ['Peak quality · 70 points','Imagine the typical upward peak is 7 AU and the typical dip is 2 AU. The upward excess is 5 AU. If quiet noise is 1 AU, that excess is five times the noise. If the noise doubles to 2 AU, the excess is only 2.5 times the noise. The second recording earns fewer points even though its peaks have the same size. Shape can add a modest bonus.'],
      ['What you see in FPViz','The green curve is the typical positive peak and the red curve is the typical dip. Both are aligned at their extrema. The gray band represents one quiet-pair noise unit above and below zero, not uncertainty around the curves. The fall/rise label describes the timing of individual peaks.'],
      ['4. Reference overlap · 30 points','After correction, the fluorescence should not closely follow the reference channel. Shared fluctuations may reflect movement or other unwanted signals.'],
      scoreDiagram,
      ['How to use QC','The badge averages independently scored retained continuous runs by duration; the small trend shows five-minute blocks. Mini-plots show the longest scored run. High-frequency raw noise, four or more large abrupt artifacts, and missing RWD Events.csv are review flags that never subtract points.'],
      'The score is a guide, not a verdict. Some sensors or experiments genuinely produce little activity or downward signals. A high score does not prove peaks are biological; do not exclude recordings solely on QC.',
      advanced('Show the peak-quality calculation and math references',
        ['Prepare the trace','The final processed fluorescence is resampled to 5 Hz using anti-aliasing when downsampling. The common rate makes comparisons more consistent. Positive affine normalization alone leaves the score unchanged. '+refLink('https://docs.scipy.org/doc/scipy/reference/generated/scipy.signal.resample_poly.html','Learn about polyphase resampling')+'.'],
        ['Measure peak and dip sizes','Find local extrema on the centered processed signal. Each excursion is the smallest of its prominence, height above the overall median, and height above the median of each 3-second flanking window. Exclude candidates without both flanks. Apply the same rule to the sign-flipped trace for dips. '+refLink('https://docs.scipy.org/doc/scipy/reference/generated/scipy.signal.find_peaks.html','Learn about peak properties')+'.'],
        peakDiagram,
        ['Compare like with like','Rank each sign separately and take the median of the top K excursions. K = the number of 5 Hz samples divided by 90, rounded to the nearest integer (ties to even), minimum five. Missing ranks are filled with zero. Call the positive size P and dip depth D.'],
        ['Measure shape','Interpolate half-height crossing times within ±3 seconds around each ranked positive peak. R = exp(median(log(fall/rise))) over at least five timed ranked peaks. The displayed median waveform’s widths are illustrative; R comes from individual peaks. '+refLink('https://docs.scipy.org/doc/scipy/reference/generated/scipy.signal.peak_widths.html','Learn about measuring peak widths')+'.'],
        ['Estimate quiet noise','For each adjacent pair of samples, calculate their difference Δ. For five successive differences, rank the mean absolute size of the two outer differences (Δ₀ and Δ₄). Keep the central difference Δ₂ only when this flank statistic is in the quietest quarter.'],
        quietDiagram,
        ['Robust noise scale','N = 1.4826 × MAD(selected central differences) / √2. MAD is the median absolute deviation around the median, less sensitive to isolated outliers than ordinary SD. The √2 adjusts a difference of two independent equal-variance samples back to an estimated single-sample scale; temporal correlation makes this a robust noise proxy rather than a guaranteed noise SD. '+refLink('https://docs.scipy.org/doc/scipy/reference/generated/scipy.stats.median_abs_deviation.html','Learn about MAD')+'.'],
        ['Convert to points','Positive excess E = max(0, P − D) / max(N, 10⁻¹²). Shape S = clamp(ln(R) / ln(1.2)); use S = 0 if fewer than five timed peaks. Clamp limits a value to 0–1. Peak points = 70 × clamp(E / 6) × (0.8 + 0.2 × S). The amplitude term saturates at six noise units; full shape bonus needs R ≥ 1.2.'],
        peakCurve,
        ['Worked example','If P = 7, D = 2, N = 1 and R ≥ 1.2, E = 5 and peak points ≈ 58.3. If R ≤ 1, the shape factor is 0.8 and peak points ≈ 46.7. FPViz’s selection and scoring thresholds are custom heuristics. The links describe the mathematical concepts, not independent validation of this QC formula.']),
      ['qcref','qcreview','methods','slice']],
    qcref: ['Does the reference look too similar? · 30 points',
      ['Why use a reference?','A reference channel (often the isosbestic wavelength) can capture movement and other changes that are not the activity we want to measure. FPViz subtracts an estimate of these changes during processing.'],
      ['What is left after correction?','If the processed fluorescence still has similar bumps and dips to the reference, it may contain leftover shared noise. If the channels fluctuate independently, we have more confidence that the signal is not simply following the reference.'],
      referenceTraces,
      ['How to read the scatterplot','Each dot represents two measurements at the same time, one from the reference and one from the processed signal. A scattered cloud is usually better than a clear tilted line. The correlation number (r) is close to zero for little linear relationship and close to +1 or −1 for a strong relationship. Either direction can lose points.'],
      referenceDiagram,
      ['How it affects your score','Little overlap earns all 30 points. Increasing overlap gradually reduces the points, reaching zero when the absolute correlation is 0.85 or higher.'],
      advanced('Show the exact calculation and math references',
        ['Remove slow drift','Resample the processed signal and original reference to 5 Hz. Subtract a centered 151-sample (~30 s) moving average from each, using reflected edges.'],
        ['Compute Pearson correlation','Pearson r is the covariance of the detrended channels divided by the product of their standard deviations. The scatter shows paired samples, while the score uses all retained pairs. '+refLink('https://online.stat.psu.edu/stat501/Lesson01','Learn about Pearson correlation (section 1.6)')+'.'],
        ['Convert to points','Reference points = 30 × clamp((0.85 − |r|) / 0.80). A score of 30 occurs when |r| ≤ 0.05.'],
        referenceCurve,
        ['Worked example','If r = −0.25, reference points = 22.5. Adding 58.3 peak points gives 80.8, displayed as 81.']),
      'Low reference overlap does not prove that correction preserved biology; true biological activity in the reference can also reduce points.',
      ['quality','methods']],
    qcreview: ['When should I take a closer look?',
      ['High-frequency noise','Does the original recording contain a lot of very fast wiggles? Some can be removed by filtering, which is why this is only a review flag rather than a score penalty.'],
      flagsDiagram,
      ['Large artifacts','Sudden sharp spikes or dips may be caused by cable movement, a dropout or another recording disturbance. Four or more separate large episodes trigger a flag.'],
      artifactDiagram,
      ['What to do','Inspect the highlighted trace before excluding anything. A biological event may resemble an artifact. Reference overlap is already accounted for in the score.'],
      advanced('Show the exact thresholds',
        ['High-frequency power','Estimate the power spectrum after removing a local mean from raw fluorescence. Calculate the fraction of power at or above 2 Hz (or 40% of acquisition rate if lower). The bandwidth-adjusted threshold is 13.3% at 5 Hz and 40% at ≥10 Hz. The fraction uses linear power, although the display uses dB/Hz. '+refLink('https://docs.scipy.org/doc/scipy/reference/generated/scipy.signal.welch.html','Learn about Welch power spectra')+'.'],
        ['Abrupt artifact episodes','After resampling raw fluorescence to 5 Hz and detrending it, calculate the smaller of the absolute differences on either side of a reversing local extremum relative to robust difference SD. Flag candidates at ≥12 SD; merge overlapping ±1 s intervals. Four or more separate episodes trigger the flag.']),
      ['quality','methods','slice']],
    methods: ['Why choose simple, fixed metrics?',
      ['Post-processing quality','FPViz QC shares the exact FPX algorithm: 5 Hz anti-aliased peak analysis, positive-minus-negative excursions over post-processing quiet-pair noise and a modest kinetic shape bonus. Peak quality and residual reference overlap contribute 70 and 30 points; raw spectral power is review-only. Filtering and reference correction can change the score; positive affine normalization cannot. A low residual correlation does not prove that regression preserved biological activity.'],
      ['Why fixed filtering?','Earlier real-recording and simulated comparisons of conventional, adaptive, spectral, and kinetic filters did not establish a generally superior alternative to a fixed 2 Hz low-pass. Fast signals can be attenuated, so keep the unfiltered corrected trace and use a prespecified alternative when appropriate.'],
      ['Validation','Across 87 real three-minute windows and 2,088 paired injections, the proposed score showed greater loss under white noise, slow noise and mismatched movement without penalizing well-corrected movement. Rank correlation with the previous score was 0.98. Correlation with residual distortion improved from 0.35 to 0.41, excluding biological-looking injections. This is calibration, not independent validation.'],
      ['Review flags','Signal review flags are: elevated raw high-frequency power (bandwidth-adjusted threshold: 13.3% at 5 Hz, 40% at ≥10 Hz), or at least four separate abrupt artifact episodes ≥12 robust difference SD after resampling to 5 Hz (merge candidates within 2 s). Missing RWD Events.csv is a separate acquisition flag; embedded event times have limited precision. Reference overlap already contributes to FPViz QC and is not flagged separately. Clipping and timestamp warnings remain separate. Flags do not change the score or automatically reject samples. Thresholds are based on earlier calibration; the four-episode rule has not been independently validated.'],
      ['Why not optimize the score per dataset?','A tunable score can hide real group differences or favor a preferred result. Simple fixed thresholds make the score auditable, not universally correct. The FPViz QC protocol is experimental. Quiet or negative-going biology, very fast transients and shared biological activity in the reference may receive lower scores. Review raw traces, event responses, conditions and QC distributions before setting an exclusion policy.'],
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
      ['Load Events.csv','Look for TimeStamp, Name and State. The separate file preserves acquisition timestamps; the fluorescence Events column is only a sample-resolution fallback. Check Inputs in this file against your experiment notes. A pulse is a brief electrical signal from your equipment.'],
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
      ['Several recordings','On Export, choose Summary CSV for a quick comparison or Download ZIP for the individual files. Check for failed recordings.'],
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
    quality:'qc metrics noise stability correlation r math formula median absolute deviation quiet pair noise shape prominence peaks positive negative dip', qcref:'math formula Pearson correlation reference overlap regression detrend', qcreview:'review flags artifacts spectrum high frequency noise threshold', methods:'method validation reproducibility adaptive Wiener wavelet threshold noise sensor bandwidth deconvolution benchmark filter simple metrics', peaks:'threshold transients', tracking:'calibration repair position speed gaps jumping camera frames', events:'ttl triggers markers movement tracking onset offset immobility speed hysteresis',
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
        : (part.startsWith('<figure>')||part.startsWith('<details')) ? part : '<aside>'+part+'</aside>').join('');
    const footer = document.createElement('footer');
    footer.append(...related.map(link));
    page.append(footer);
    page.scrollTop = 0;
    nav.querySelector('[aria-current]')?.scrollIntoView({block:'nearest'});
    page.focus({preventScroll:true});
  }
  function open(id) {
    history.length = 0;
    if(!dialog.open)dialog.showModal();
    show(topics[id]?id:'quality',false);
  }
  window.FPVizGuide={open};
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

