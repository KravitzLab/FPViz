// All illustrations are examples. Opening the guide never runs an analysis.
(() => {
  const byId = id => document.getElementById('guide'+id);
  const dialog = byId(''), page = byId('Page'), nav = byId('Topics');
  const search = byId('Search'), browse = byId('Browse'), back = byId('Back');
  const labels = {start:'Quick start',load:'Load data',batch:'Multiple recordings',plots:'Reading traces',
    slice:'Slice Data',quality:'Quality checks (QC)',qcref:'Reference channel',qcreview:'What flags mean',
    methods:'Can I trust QC?',tracking:'Tracking',processing:'Pre-Processing steps',spectral:'Frequency filtering',
    peaks:'Peak Detection',events:'Event Detection',perievent:'Perievent Analysis',export:'Export',fixes:'Troubleshooting'};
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
  // Friendly diagrams are illustrative, not recordings or results.
  const orange='#ff9229';
  const twoTraces=diagram(line('M12 25L45 25L55 8Q68 23 90 25L125 25L137 11Q150 25 180 25L245 25L256 7Q275 25 368 25',green)+
    line('M12 60L45 59L55 55L75 61L125 60L137 54L150 60L245 60L256 56L275 61L368 60',refBlue)+
    label(190,43,'Fluorescence · signal')+label(190,82,'Reference · unwanted changes'),
    'Fiber photometry records light over time. The reference helps estimate changes unrelated to the signal you want.');
  const filesDiagram=diagram(
    [12,137,262].map((x,i)=>'<rect x="'+x+'" y="8" width="105" height="57" rx="6" fill="var(--panel)" stroke="var(--border)"/>'+line('M'+(x+14)+' 23h76m-76 10h76m-76 10h76',muted)+label(x+52,82,['Photometry','Events','Tracking'][i])).join('')+
    [12,137,262].map((x,i)=>'<circle cx="'+(x+91)+'" cy="55" r="7" fill="'+[green,orange,refBlue][i]+'"/>').join(''),
    'The photometry CSV is required. Event and tracking files are optional; keep them together by recording.');
  const batchDiagram=diagram(
    ['M68 23l12 -2 9 -14 12 16 45 -1 10 -13 15 14 53 -1 10 -10 15 11 120 0','M68 49l45 0 9 -14 16 14 90 0 10 -9 20 10 120 -1','M68 75l36 -1 12 -10 13 11 45 -1 14 -15 16 15 165 0'].map((d,i)=>'<rect x="14" y="'+(9+i*26)+'" width="13" height="13" rx="2" fill="'+green+'"/>'+line('M17 '+(15+i*26)+'l3 3 5 -6','#102820')+line(d,[green,refBlue,'#e8b45e'][i])).join('')+
    label(43,19,'A')+label(43,45,'B')+label(43,71,'C'),
    'Each checked recording gets the same shared slicing change; its own data and QC stay separate.');
  const axisDiagram=diagram(line('M25 8V65H366',muted)+line('M28 58L75 57L94 20Q112 57 145 57L195 55L210 10Q232 55 265 57L365 57',green)+
    line('M210 10V65 M25 10H210',muted,'3 3')+ '<circle cx="210" cy="10" r="4" fill="'+green+'"/>'+label(190,85,'Time →')+label(290,25,'Z-score'),
    'X is the time. Y is the height of the trace. Zoom in to see more detail without changing the data.');
  const trimDiagram=diagram('<rect x="15" y="12" width="70" height="53" fill="'+red+'" opacity=".19"/><rect x="85" y="12" width="210" height="53" fill="'+green+'" opacity=".13"/><rect x="295" y="12" width="70" height="53" fill="'+red+'" opacity=".19"/>'+
    line('M15 46l25 -1 12 -15 12 16 40 -1 12 -20 15 21 50 0 12 -13 20 13 32 -1 9 -23 16 23 42 0 15 -11 17 11 22 0',green)+line('M85 12V65 M295 12V65',muted,'3 3')+label(48,83,'Trim')+label(190,83,'Keep')+label(330,83,'Trim'),
    'Keep a time range. The shaded ends are not included in processing or QC.');
  const eventWindows=diagram(
    '<rect x="52" y="13" width="148" height="50" rx="4" fill="'+green+'" opacity=".2"/><rect x="277" y="13" width="70" height="50" rx="4" fill="'+green+'" opacity=".2"/>'+
    line('M14 53H52L71 52L90 30Q105 53 125 53L145 29Q160 52 200 53M277 53L305 50L312 25Q326 52 347 53',green)+
    line('M90 9V65 M162 9V65 M312 9V65',orange)+label(126,84,'Overlapping windows merge')+label(313,84,'Keep'), 
    'Orange lines are events. Only their surrounding green windows remain; the time between them is not compressed.');
  const trackingDiagram=diagram('<rect x="20" y="8" width="154" height="62" rx="6" fill="var(--panel)" stroke="var(--border)"/>'+
    line('M33 56L52 30Q72 10 96 41T153 22',refBlue)+line('M33 60H153',green)+label(94,86,'Known distance')+
    line('M201 8V65H365',muted)+line('M203 57L224 56L229 17L232 57L254 51L277 40L293 52L316 26L337 55L365 56',red)+
    line('M203 57L224 56L232 57L254 51L277 40L293 52L316 26L337 55L365 56',green)+label(283,86,'Cleaned speed'),
    'Calibrate pixel distances into centimeters. Review sudden tracking jumps before applying cleanup.');
  const exportDiagram=diagram(
    ['Data CSV','Results tables','Settings JSON'].map((name,i)=>'<g transform="translate('+(14+i*125)+' 6)"><rect width="105" height="54" rx="5" fill="var(--panel)" stroke="var(--border)"/>'+line('M19 16H86 M19 26H86 M19 36H76',i===2?refBlue:green)+label(52,74,name)+'</g>').join(''),
    'Save the processed data, results, and settings together so the analysis can be repeated.');
  const filterDiagram=diagram(line('M12 28L19 24L25 32L32 23L39 31L46 19L54 30L61 5L67 31L74 23L81 34L88 22L95 30L102 24L109 33L116 25L123 32L130 22L137 26L144 19L151 8L158 28L166 23L173 31L180 24',muted)+
    line('M202 28L216 28L230 27L243 10Q256 27 274 28L304 27L327 12Q340 27 367 28',green)+
    line('M183 28h14m-6 -5 6 5 -6 5',muted)+label(96,63,'Before')+label(285,63,'After low-pass'),
    'A low-pass filter reduces fast wiggles, but it can also reduce real fast responses.');
  const topics = {
    start: ['First time here? Start with a sample',
      flow(['Load','Process','Find peaks'],[raw,wave,marked],'FPViz turns a recording into a processed trace and helps you investigate it.'),
      ['1. Load','Click Load Sample Data to try eight real recordings, or drop in your own CSV.'],
      ['2. Check and slice','Open Slice Data. See all traces, keep the relevant time, and remove obvious recording disturbances. Compare Full and Slice QC.'],
      ['3. Explore','Click a Full or Slice QC shield to see the measurements that make up its score. Try Peak Detection for spontaneous activity or Event Detection and Perievent Analysis for event-related activity.'],
      ['4. Save','Open Export. Download your results and processing settings.'],
      'Your data stay in your browser. FPViz is in beta; use its scores and suggestions as guides, not verdicts.',
      ['load','slice','quality','processing']],
    load: ['What files do I need?',
      filesDiagram,
      ['Start with a CSV','You need time, fluorescence (the light signal), and a reference channel. Drop the file or a folder into Load data.'],
      twoTraces,
      ['Processing settings','Choose the workflow on Load data. Each step is applied automatically after loading. Hover over a workflow step for a short illustrated explanation below it; click adjustable steps for settings only; bleaching fit is fixed. Save settings is enabled when you customize the recipe; Load settings lets you reuse a JSON file; no recordings, fit windows or slices are saved. Try the FPX link to compare published workflows. Choose the recipe before importing. Once data are loaded, the previews take the place of the workflow; the recording count and sort menu are in the import pane.'],
      ['Have behavior or tracking?','Drop Events.csv or Track.csv too. FPViz matches them to recordings in the same folder. Check the recording duration and attached-file status next to the processed previews. The Add/Replace switch lets you keep the current recordings and add more, or replace them. Remove loaded files clears the current session, not your original files or processing settings.'],
      advanced('Show supported column names and time units',
        ['RWD','Time or TimeStamp in milliseconds; CH1-470 or CH1-560 and CH1-410. Header on row 1 or 2. Optional Track.csv has TimeStamp and Position (X;Y); Events.csv has TimeStamp, Name and State.'],
        ['Other systems','Time in seconds, Fluorescence and Isosbestic. X_position and Y_position are optional.'],
        ['Event timing','FPViz prefers Events.csv. Embedded RWD Events are a less precise fallback. A duration 1,000× too long or short usually means seconds and milliseconds were confused.']),
      ['batch','events','fixes']],
    batch: ['Work with many recordings at once',
      batchDiagram,
      ['Load together','Drop a folder or ZIP with each recording in its own folder.'],
      ['Slice together','All recordings start included in analysis. Uncheck a recording to leave it out of later tabs and exports. It stays visible in gray with an Excluded label. Click its filename to work on just one without changing inclusion.'],
      ['Compare','Slice Data shows QC scores. Click either shield for the detailed score, flags and processed trace. Sort by score and look at the traces, rather than trusting the number alone.'],
      ['Save','Export a summary or ZIP, or save a QC report if you want to review traces later.'],
      advanced('Details about the QC report',['Scale','Every PDF overview trace uses −10 to +30 Z and a 20 Z scale bar. Interactive traces have individual scales. The PDF follows the current sort and displayed time windows; QC scores cover the full retained recording.']),
      ['slice','quality','export']],
    plots: ['Learn to read a trace',
      axisDiagram,
      ['Time','Move along the trace from left to right. In Slice Data, hover for the nearest plotted sample’s time and Z-score.'],
      ['Height','Bigger upward bumps mean larger changes in the processed signal, not necessarily more biological activity.'],
      ['Zoom','Use the time buttons and arrows. Swipe or scroll sideways to navigate; zoom never removes data. Blank areas can be gaps or removed periods.'],
      ['Different scales','Compare the axis or scale bar before comparing heights across animals.'],
      advanced('Why does the preview show fewer readings?',['Compact preview','FPViz keeps real points representing the minimum and maximum of small time bins in a long recording. The hover indicator uses real sample times and values from the displayed preview, rounded to one decimal and colored to match the trace; it is not a full-resolution measurement at every mouse position.']),
      ['slice','processing','peaks']],
    slice: ['Keep only the data you need',
      trimDiagram,
      ['Trim data','Move the two handles to set the start and end of analysis, e.g. 0–30 min. Click the Trim data card to switch trimming on or off. Trim to view keeps exactly the visible time window.'],
      ['Auto-zero','Auto-zero is on by default to keep the first remaining sample in each file at zero. If you cut more from the beginning, the clock moves again. Original timestamps stay the same.'],
      eventWindows,
      ['Filter non-event data','Click the card, pick events and a Retain window. By default, keep one minute before and after all events. Overlapping windows merge automatically.'],
      ['Remove a disturbance','Mouse-drag across the problem in the individual trace. The removed area turns red; there is no automatic artifact removal. Swipe on a phone to navigate, not delete.'],
      ['All recordings move together','Sort by load order, filename, Full QC, Slice QC or Kept (highest first for numbers) without affecting analysis inclusion. For long lists, scroll the traces while the controls and time axis remain visible. Use the time buttons, left/right arrow keys, horizontal scrolling or swiping. Auto-zoom beside Auto-zero fits the earliest and latest remaining datapoints across included recordings only, including when you change which files are included. Mouse-drag removal keeps the current zoom unless it changes the outermost retained time and Auto-zoom is on.'],
      ['Made a mistake?','Undo, Redo and Reset slicing make it easy to recover. The Include checkbox and each recording checkbox choose which files continue to analysis and receive shared edits. Click a filename to edit one file without changing inclusion; click it again or use Edit all included to return to shared editing. Full QC is before slicing; Slice QC and Kept describe what remains. Click either QC shield for its own detailed report.'],
      advanced('What happens to the data?',
        ['Processing','FPViz refits the retained periods and does not filter across gaps; all channels and tracking use the cuts. Trim uses five-minute increments (or exact end), on the current clock. Later trims use the current re-zeroed clock; to restore earlier data, undo, reset slicing or turn Auto-zero off.'],
        ['No eligible events','A batch file with no eligible events or a failed slice is omitted from analysis and exports until recovered. A single failed slice returns to the previous valid selection.'],
        ['QC','Runs under 60 seconds are unscored; 60–180 seconds is provisional. The overall score is duration-weighted across eligible continuous runs. For multiple channels, badges show the lowest score.']),
      ['plots','quality','processing']],
    processing: ['What happens to the raw signal?',
      flow(['Raw','Drift removed','Corrected'],[raw,wave,'M0 54 l12 -3 8 3 6 -33 Q32 56 57 52 l10 2 7 -3 25 2'],'The goal is to remove unwanted changes without destroying real responses.'),
      ['1. Remove slow fading','Fluorescence can fade over time (bleaching). FPViz fits a smooth curve to remove this drift.'],
      ['2. Remove shared changes','Movement can affect both fluorescence and the reference. FPViz uses the reference to estimate and remove this part.'],
      ['3. Put values on a common scale','Z-score expresses signal size relative to quiet baseline variation. A very quiet baseline can make Z-scores large.'],
      filterDiagram,
      ['4. Reduce fast noise','The default 2 Hz low-pass smooths very fast changes.'],
      'The default workflow is a reasonable starting point, not the right choice for every sensor or experiment.',
      advanced('Processing settings',['Fitting','FPViz fits the double-exponential bleaching trend automatically and subtracts it. The fast solver refines the fit on every selected sample; a conservative solver is used automatically when necessary.'],['Motion correction','Linear (OLS) is default; LOWESS uses a 40% span. Changing it can change the score.'],['Baseline','25% uses the lowest quarter to establish quiet baseline normalization. Use consistent settings across groups.']),
      ['spectral','quality','peaks']],
    spectral: ['Why smooth the signal?',
      filterDiagram,
      ['Start with the default','FPViz uses a fixed 2 Hz low-pass. It reduces faster changes, which often include noise.'],
      ['Want to change it?','Click the filter step in the processing schematic on Load data before importing. High cutoff (low-pass) reduces fast wiggles; low cutoff (high-pass) reduces slow drift.'],
      ['Be careful','Smoothing can reduce real fast signals or spread changes around events. Use consistent, scientifically justified settings across groups. QC uses the actual processed signal.'],
      advanced('Filter details',['Implementation','Second-order Butterworth section applied forward and backward independently in each retained run. No high-pass by default. Default unavailable for slow or uneven sampling; segments shorter than 12 samples are not filtered. Original corrected Z values are preserved in exports.']),
      ['processing','methods','quality']],
    quality: ['Is my signal easy to interpret?',
      scoreDiagram,
      ['70 points: peaks','Are upward peaks clear, larger than downward dips, and well above the background wiggles?'],
      dominanceDiagram,noiseDiagram,
      ['Peak shape','A quick rise and slower fall earns a small bonus. Shape is not a requirement for every real response.'],
      shapeDiagram,
      ['30 points: reference','Does the corrected signal still look like the reference? Less overlap earns more points.'],
      referenceTraces,
      ['Read the badge','Green is 80–100, amber 50–79, red below 50, gray unscored. Flags are separate reminders to take a closer look; they never subtract points.'],
      'This is experimental QC, not proof of biology. Quiet, negative-going, fast or otherwise unusual real signals may get low scores. Never reject a recording only because of its badge.',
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
    qcref: ['Does the signal still follow the reference?',
      referenceTraces,
      ['Why it matters','The reference often detects motion and other unwanted changes. If the processed signal closely follows it, some unwanted fluctuations may remain.'],
      referenceDiagram,
      ['Read the dots','Each dot is a pair of measurements from the same time. A cloud suggests less linear overlap; a tilted line suggests more. The number r is the correlation.'],
      ['30 points','Closer to zero correlation earns more points. Both positive and negative relationships can cost points.'],
      'A low correlation does not prove that all real signals survived correction.',
      advanced('Show the exact calculation and math references',
        ['Remove slow drift','Resample the processed signal and original reference to 5 Hz. Subtract a centered 151-sample (~30 s) moving average from each, using reflected edges.'],
        ['Compute Pearson correlation','Pearson r is the covariance of the detrended channels divided by the product of their standard deviations. The scatter shows paired samples, while the score uses all retained pairs. '+refLink('https://online.stat.psu.edu/stat501/Lesson01','Learn about Pearson correlation (section 1.6)')+'.'],
        ['Convert to points','Reference points = 30 × clamp((0.85 − |r|) / 0.80). A score of 30 occurs when |r| ≤ 0.05.'],
        referenceCurve,
        ['Worked example','If r = −0.25, reference points = 22.5. Adding 58.3 peak points gives 80.8, displayed as 81.']),
      ['quality','methods']],
    qcreview: ['What is a review flag?',
      flagsDiagram,
      ['Fast noise','The raw trace has lots of fast wiggles. Filtering may help; inspect the original recording.'],
      artifactDiagram,
      ['Large spikes','At least four abrupt disturbances were detected. Check for cable motion or a recording problem. Real activity can also look abrupt.'],
      ['Missing events','For RWD data the Events.csv file may be missing, so event times may be less precise.'],
      'A flag asks you to look, not to delete data. Flags do not change the score.',
      advanced('Show the exact thresholds',
        ['High-frequency power','Estimate the power spectrum after removing a local mean from raw fluorescence. Calculate the fraction of power at or above 2 Hz (or 40% of acquisition rate if lower). The bandwidth-adjusted threshold is 13.3% at 5 Hz and 40% at ≥10 Hz. The fraction uses linear power, although the display uses dB/Hz. '+refLink('https://docs.scipy.org/doc/scipy/reference/generated/scipy.signal.welch.html','Learn about Welch power spectra')+'.'],
        ['Abrupt artifact episodes','After resampling raw fluorescence to 5 Hz and detrending it, calculate the smaller of the absolute differences on either side of a reversing local extremum relative to robust difference SD. Flag candidates at ≥12 SD; merge overlapping ±1 s intervals. Four or more separate episodes trigger the flag.']),
      ['quality','slice','methods']],
    methods: ['How much should I trust the score?',
      scoreDiagram,
      ['Useful for checking','QC summarizes peak clarity and remaining reference overlap. It can help find recordings that need review.'],
      ['Not a universal test','Different sensors and experiments produce different signals. The score is still experimental; the defaults are not a proof of biological accuracy.'],
      ['Compare fairly','Use the same settings and exclusion rules for all groups. Keep original data, review raw signals and save the audit log.'],
      advanced('Calibration, technical rationale and sources',
      ['Post-processing quality','FPViz QC shares the exact FPX algorithm: 5 Hz anti-aliased peak analysis, positive-minus-negative excursions over post-processing quiet-pair noise and a modest kinetic shape bonus. Peak quality and residual reference overlap contribute 70 and 30 points; raw spectral power is review-only. Filtering and reference correction can change the score; positive affine normalization cannot. A low residual correlation does not prove that regression preserved biological activity.'],
      ['Why fixed filtering?','Earlier real-recording and simulated comparisons of conventional, adaptive, spectral, and kinetic filters did not establish a generally superior alternative to a fixed 2 Hz low-pass. Fast signals can be attenuated, so keep the unfiltered corrected trace and use a prespecified alternative when appropriate.'],
      ['Validation','Across 87 real three-minute windows and 2,088 paired injections, the proposed score showed greater loss under white noise, slow noise and mismatched movement without penalizing well-corrected movement. Rank correlation with the previous score was 0.98. Correlation with residual distortion improved from 0.35 to 0.41, excluding biological-looking injections. This is calibration, not independent validation.'],
      ['Review flags','Signal review flags are: elevated raw high-frequency power (bandwidth-adjusted threshold: 13.3% at 5 Hz, 40% at ≥10 Hz), or at least four separate abrupt artifact episodes ≥12 robust difference SD after resampling to 5 Hz (merge candidates within 2 s). Missing RWD Events.csv is a separate acquisition flag; embedded event times have limited precision. Reference overlap already contributes to FPViz QC and is not flagged separately. Clipping and timestamp warnings remain separate. Flags do not change the score or automatically reject samples. Thresholds are based on earlier calibration; the four-episode rule has not been independently validated.'],
      ['Why not optimize the score per dataset?','A tunable score can hide real group differences or favor a preferred result. Simple fixed thresholds make the score auditable, not universally correct. The FPViz QC protocol is experimental. Quiet or negative-going biology, very fast transients and shared biological activity in the reference may receive lower scores. Review raw traces, event responses, conditions and QC distributions before setting an exclusion policy.'],
      ['Sources and limitations','The documented choice is a fixed 2 Hz low-pass for downstream analysis, not proof that 2 Hz is ideal for every sensor. Keep the original corrected trace, use a prespecified alternative if appropriate, and export the settings and protocol together. Study sources: Tuna et al., Communications Biology (2025), DOI 10.1038/s42003-025-08580-0; Jeong et al., Science (2022), DOI 10.1126/science.abq6740.']),
      ['quality','spectral','processing','export']],
    peaks: ['Find spontaneous activity',
      diagram(line('M9 75L35 73 51 51 62 72 89 74 117 11Q129 61 164 63L183 50 205 61 238 60 247 62H369',green)+
        line('M117 11H229M164 63H229',muted,'4 4')+line('M222 12V62 M217 18L222 12 227 18 M217 56L222 62 227 56',alert)+label(296,42,'Prominence'),
        'Prominence is how far a peak sticks up above its surroundings.'),
      ['Zoom in','Choose 1m and check the marked peaks against the actual trace.'],
      ['Change Minimum prominence','Raise the threshold if small wiggles are counted. Lower it if clear peaks are missed.'],
      ['Compare','Use a consistent threshold to compare recordings. Filters and baseline settings can change which peaks pass.'],
      ['processing','spectral','export']],
    tracking: ['See where the animal went',
      trackingDiagram,
      ['Set the scale','If positions are in pixels, draw a calibration line over a known distance and enter centimeters. If already in cm, choose Already cm.'],
      ['Play the recording','Use the time controls to watch the path and speed. Compare Original and Cleaned.'],
      ['Remove tracking errors','Exclude an area that contains false positions. Short gaps can be repaired; long gaps remain.'],
      ['Apply cleanup','This changes tracking only, not photometry. Restore original if needed. Reapply tracking events afterward.'],
      advanced('Tracking cleanup details',['Defaults','50 cm/s maximum speed, isolated-jump removal and 0.5 s maximum repairable gap. Excluded frames cannot be repaired. Long gaps and ambiguous jumps split speed runs.']),
      ['load','events','export']],
    events: ['Tell FPViz what happened and when',
      diagram(line('M12 60H51V19H87V60H193V19H295V60H368',orange)+label(70,84,'Short pulse')+label(244,84,'Long pulse'),
        'The same input can carry different types of events. Pulse length can tell them apart.'),
      ['Load the event file','Events.csv contains signals from your equipment. An electrical pulse might mark a pellet, lick or cue.'],
      ['Name your events','Pick the input, pulse width and tolerance. Leave width blank to accept all pulses on that input. Click Apply event types.'],
      eventWindows,
      ['Check the markers','Compare a few event times with your experiment notes. The orange lines tell you when events occurred, not what the animal did.'],
      ['Make more events','Add derived event for things like a cue followed by a pellet, or use tracking to find movement and immobility.'],
      'A gap resets the tracking detector. Reapply movement events after changing tracking or slicing.',
      ['perievent','tracking','load']],
    perievent: ['Average the signal around an event',
      diagram(line('M155 5V72',orange,'4 4')+
        line('M15 45L63 42 115 47 155 45 176 18Q205 49 364 45 M15 61L63 55 118 58 155 55 179 23Q216 62 364 58',muted)+
        line('M15 53L63 49 116 53 155 50 177 20Q210 55 364 52',green)+label(55,88,'Before')+label(155,88,'Event · 0 s')+label(310,88,'After'),
        'Line up many trials at the same event, then average them to see a typical response.'),
      ['Choose an event','Apply event types first. Select a signal and a time window, such as 5 s before and 10 s after a pellet.'],
      ['Choose baseline','None keeps the signal as it is. Subtract pre-event mean sets the starting average to zero. Z-score also scales by pre-event variation.'],
      ['Run analysis','Check the average, trial count and individual trials. Windows crossing gaps or recording ends are skipped.'],
      'The shaded SEM describes uncertainty across trials. Several trials from one animal do not count as several animals.',
      ['events','export']],
    export: ['Save what you did',
      exportDiagram,
      ['Processed CSV','Save the sample-by-sample values, original timestamps and corrections.'],
      ['Results','Save event, peak, tracking and perievent tables for analyses you ran. Gray buttons mean results are not ready.'],
      ['Settings','Save the audit JSON with the original files and results. For multiple files, use Summary CSV or ZIP.'],
      'Download before refreshing or loading a new dataset.',
      ['batch','fixes']],
    fixes: ['Something not working?',
      filesDiagram,
      ['File will not load','Check the column names and time units. Try opening a ZIP with Browse folder.'],
      ['No tracking','Check for both X and Y, or a matching Track.csv with TimeStamp and Position.'],
      ['Trace looks flat','Try Full range to look for a large spike, then zoom in and check Y Auto.'],
      ['No peaks','Try a lower prominence threshold and review the processed trace.'],
      ['Missing trials','Check that event types are applied; try a shorter window and check for gaps or cuts.'],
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
  function currentPageTopic(){
    if(byId('Open').dataset.welcome==='true')return 'start';
    return stage==='processing'&&processingView==='filtering'?'spectral':stage;
  }
  byId('Open').onclick = () => open(currentPageTopic());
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
    open(currentPageTopic());
  });
})();

