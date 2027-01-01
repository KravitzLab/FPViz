'use strict';

// A batch owns immutable input files, compact previews and per-file settings.
// Only the current detail view holds a full interactive engine on this page.
let nextRecording = 0;
const batchWorkers = new Set();
function stopBatchWorkers() {
  for (const worker of batchWorkers) worker.terminate();
  batchWorkers.clear();
}
function closeBatch() {
  batch?.qcPlotWait?.cancel();
  stopBatchWorkers();
  batchCharts.disconnect();
  $('batchRows').replaceChildren();
  resetSliceRecordingList();
  $('batchProcessingWorkflow').replaceChildren();
  delete $('batchProcessingWorkflow').dataset.workflowKey;
  $('batchOverview').hidden = $('batchDetail').hidden = true;
  document.querySelector('main').classList.remove('batch-mode');
  batch = null;
  analyticsPhoto = singleRecord = singleAppliedEvents = null;
  clearTimeout(peakRunTimer);
  peakRunPending = false;
  results = {};
  info = qualityUndo = pendingTracking = pendingEvents = eventSummary = null;
  eventDefs = [];
  derivedDefs = [];
  periTypesKey = '';
  $('eventsResult').replaceChildren();
  $('eventsSummary').replaceChildren();
  $('perieventResult').replaceChildren();
  $('eventPolarity').value = 'auto';
  refreshEventSummary();
  drawDerived();
  $('status').hidden = $('loadStatus').hidden = true;
}
function batchDefaultOptions(){
  return {percentile:number('percentile'),prominence:number('prominence'),fitMethod:preferredFitMethod,filter:{mode:'default'}};
}
function makeBatchRow(record,index,options){
  return {index,record:{...record,id:++nextRecording},state:'waiting',
    options:structuredClone(options),data:{},scales:new Map(),card:el('article','batch-card')};
}
function showBatchNotices(){
  const {warnings,ignored}=batch,notices=$('batchNotices');
  notices.hidden=!warnings.length&&!ignored;
  const hasDuplicates=warnings.some(w=>/^(Exact duplicate CSV|Duplicate fluorescence readings|Partial duplicate fluorescence readings):/.test(w));
  notices.open=hasDuplicates;
  notices.querySelector('summary').textContent=[
    hasDuplicates&&'Review possible duplicate recordings',warnings.length&&warnings.length+' import notes',ignored&&ignored+' other files skipped'
  ].filter(Boolean).join(' · ');
  notices.querySelector('div').replaceChildren(...warnings.map(w=>el('p','',w)));
}
async function startBatch(recordings,warnings,ignored,firstOptions=null,shared=null){
  const defaults={...batchDefaultOptions(),...(shared??{})};
  closeBatch();
  call=newEngine();
  const rows=recordings.map((record,index)=>makeBatchRow(record,index,index===0&&firstOptions?firstOptions:defaults));
  batch={rows,paused:false,workers:0,active:null,view:'norm',scroll:0,warnings:[...warnings],ignored};
  showBatchNotices();
  $('batchSort').value='input';
  showStage('load');
  await render();
  window.scrollTo(0,0);
  pumpBatch();
}
async function appendBatch(recordings,warnings,ignored){
  const owner=batch;
  const source=owner.active?detailOptions():(owner.rows.find(row=>row.data.info)??owner.rows[0])?.options??{};
  const defaults={...batchDefaultOptions(),...canonicalProcessing(source)};
  if(owner.active){
    saveDetail();
    info=qualityUndo=null;call=newEngine();results={};
  }
  const first=owner.rows.length;
  owner.rows.push(...recordings.map((record,index)=>makeBatchRow(record,first+index,defaults)));
  owner.warnings=[...(owner.warnings??[]),...warnings];owner.ignored=(owner.ignored??0)+ignored;
  showBatchNotices();
  showStage('load');
  await render();
  pumpBatch();
  updateBatchControls();
}

function rawPreviewKey(row) {
  // Raw plots depend on acquisition, tracking attachment and display
  // labels/colors, not on fit, filter, peak, baseline or exclusions.
  const channels = row.data.info?.channels;
  if (!channels) return null;
  return JSON.stringify(channels.map(c => {
    const edit = row.options.channels?.[c.id];
    return [c.id, edit?.label ?? c.id, edit?.colors?.signal ?? c.default_colors.signal,
      edit?.colors?.reference ?? c.default_colors.reference];
  }));
}
function batchRequest(row, exporting = false) {
  const cache = exporting && row.data.cache ? {key:row.data.cache.key, parameters:row.data.cache.parameters, solvers:row.data.cache.solvers} : row.data.cache;
  const key = rawPreviewKey(row);
  const reuseRaw = !exporting && !!row.data.raw && key !== null && row.rawPreviewKey === key &&
    row.rawTracking === row.record.tracking?.file && row.rawPhoto === row.record.photo.file;
  return {record: row.record, options:{...row.options,sliceWindowSeconds:row.sliceWorkflow?.autoQC?.windowSeconds??120}, cache, export: exporting, reuseRaw};
}

// Reuse one worker per lane. Browsers without worker support use the same
// engine on the page, yielding between files and using fit workers if available.
function batchLane() {
  let worker;
  if (window.Worker && location.protocol !== 'file:') {
    try {
      worker = new Worker('batch-worker.js?v=0.45.7');
      batchWorkers.add(worker);
    } catch { /* use the local engine */ }
  }
  function close() {
    if (!worker) return;
    worker.terminate();
    batchWorkers.delete(worker);
    worker = null;
  }
  function run(request, preview) {
    if (!worker) return FPVizBatch.process(request, preview, backgroundFit);
    return new Promise((resolve, reject) => {
      worker.onmessage = ({data}) => {
        if (data.preview) preview(data.preview);
        else if (data.error) reject(Error(data.error));
        else resolve(data.result);
      };
      worker.onerror = worker.onmessageerror = event => {
        event.preventDefault();
        close();
        resolve(FPVizBatch.process(request, preview, backgroundFit));
      };
      worker.postMessage(request);
    });
  }
  return {run, close};
}

async function processLane(owner) {
  const lane = batchLane();
  owner.workers++;
  try {
    while (batch === owner && !owner.paused) {
      const row = owner.rows.find(item => item.state === 'waiting');
      if (!row) break;
      row.state = 'running';
      refreshBatchRow(row);
      try {
        const data = await lane.run(batchRequest(row), preview => {
          if (batch !== owner) return;
          Object.assign(row.data, preview);
          if (preview.raw) {
            row.rawPreviewKey = rawPreviewKey(row);
            row.rawTracking = row.record.tracking?.file;
            row.rawPhoto = row.record.photo.file;
          }
          fpAnalytics.record('import',row.record.photo,preview.info);
          refreshBatchRow(row);
        });
        if (batch !== owner) return;
        row.data = {...data, raw: row.data.raw};
        if(data.sliceUpdate){
          delete row.options.pendingSliceWorkflow;
          if(!data.sliceUpdate.skipped){
            const {workflow,ranges,startStep,endStep}=data.sliceUpdate;
            row.options={...row.options,ranges,startStep,endStep};
            row.sliceWorkflow=structuredClone(workflow);
            row.sliceUndo=null;
          }
        }
        fpAnalytics.record('import',row.record.photo,data.info);
        if(data.info?.norm || data.quality?.length)fpAnalytics.record('analysis',row.record.photo,data.info);
      } catch (error) {
        delete row.options.pendingSliceWorkflow;
        row.data = {errors: [error.message], warnings: []};
      }
      row.state = 'done';
      if (batch !== owner) return;
      refreshBatchRow(row);
      updateBatchControls();
      if (!batch.active && stage!=='slice' && ($('batchSort').value !== 'input' || stage === 'quality')) orderBatchRows();
      if(stage==='slice')maybeAutoOpenSlice();
      await new Promise(resolve => setTimeout(resolve, 0));
    }
  } finally {
    owner.workers--;
    lane.close();
    if (batch === owner) updateBatchControls();
  }
}
function pumpBatch() {
  if (!batch || batch.paused) return;
  const lanes = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
  while (batch.workers < lanes && batch.rows.some(row => row.state === 'waiting')) processLane(batch);
}
$('batchPause').onclick = () => {
  batch.paused = !batch.paused;
  updateBatchControls();
  pumpBatch();
};

function batchOrder() {
  const rows = batch.rows.slice();
  const mode = $('batchSort').value;
  if (mode === 'name') rows.sort((a,b) => a.record.path.localeCompare(b.record.path, undefined, {numeric:true}));
  if (mode === 'flags') rows.sort((a,b) => flagCount(b) - flagCount(a));
  if (mode === 'low' || mode === 'high') {
    const sign = mode === 'low' ? 1 : -1;
    const rank = row => {
      const scores = (row.data.quality || []).map(c => c.score.value).filter(Number.isFinite);
      return scores.length ? sign * Math.min(...scores) : Infinity;
    };
    rows.sort((a,b) => rank(a) - rank(b));
  }
  return rows;
}
function flagCount(row) {
  return row.data.quality?.reduce((n,c) => n + c.flags, 0) ?? 0;
}
function orderBatchRows() {
  const rows = batchOrder();
  const container = $('batchRows');
  // Workers finish out of order. Do not detach every visible card when
  // another recording completed but neither the search nor sort changed.
  if (!rows.length || container.children.length !== rows.length ||
      rows.some((row,i) => container.children[i] !== row.card)) {
    container.replaceChildren(...rows.map(r => r.card));
    if (!rows.length) container.append(el('div','empty','No matching recordings.'));
  }
  batch.visible = rows;
  updateReportButton();
  $('batchHeading').textContent = (rows.length === batch.rows.length ? '' : rows.length+' of ')+batch.rows.length+' recordings';
}
$('batchSort').onchange = orderBatchRows;
function navigable() {
  return batch.visible.filter(r => r.state === 'done' && r.data.info);
}
const batchSettings = {
  load: ['channel names and colors', 'channels'],
  processing: ['preprocessing settings','startStep','endStep','fitMethod','motionMethod','percentile','filter'],
  peaks: ['prominence','prominence'],
  events: ['event rules','events','movement'],
  perievent: ['event rules and alignment','events','movement','peri']
};
function batchSettingsForStage() {
  return stage==='processing'&&processingView==='filtering'?['filter','filter']:batchSettings[stage];
}
const qcDurations=[['60','1m'],['300','5m'],['900','15m'],['1800','30m'],['all','All']];
function qcDurationKey(row,index) { return row.qcDurations?.[index]??'900'; }
function selectedQCDuration(row,index) {
  const key=qcDurationKey(row,index);
  return key==='all'?null:Number(key);
}
function updateReportButton() {
  const button = $("batchReport");
  $("batchReportTools").hidden = stage !== "quality";
  $("batchCSV").hidden = $("batchZIP").hidden = stage !== "export";
  button.disabled = busy || !batch.visible?.length || batch.rows.some(row => row.state !== "done");
  $("batchQCPlot").disabled = busy || !batch.visible?.length;
}
function updateBatchWorkflow() {
  const holder=$('batchProcessingWorkflow'),visible=stage==='quality'&&!batch.active;
  holder.hidden=!visible;
  if(!visible)return;
  // All loaded recordings use the same requested settings. Choose the
  // longest ready recording for the fit-window controls, but show the
  // requested filter rather than a recording-specific fallback.
  const ready=batch.rows.filter(row=>row.state==='done'&&row.data.info);
  const source=ready.reduce((a,row)=>!a||row.data.info.duration>a.data.info.duration?row:a,null);
  const options=canonicalProcessing((source??batch.rows[0])?.options??{});
  const key=JSON.stringify([source?.record.id,options]);
  if(holder.dataset.workflowKey===key)return;
  if(openQualityHelp&&holder.contains(openQualityHelp.button))hideQualityHelp();
  holder.dataset.workflowKey=key;
  holder.replaceChildren(processingSchematic(null,options,source?step=>adjustProcessing(source,step):null,true));
}
function updateBatchControls() {
  const {rows,active,paused} = batch;
  const finished = rows.filter(r => r.state === 'done');
  const done = finished.length === rows.length;
  const problems = finished.filter(row => row.data.errors?.length).length;
  if(done&&batch.sliceRuleBatch){
    const targets=batch.sliceRuleBatch;batch.sliceRuleBatch=null;
    const skipped=targets.filter(row=>row.data.sliceUpdate?.skipped||!row.data.sliceUpdate).length;
    batch.sliceBatchResult='Slice rules applied to '+(targets.length-skipped)+' / '+targets.length+' other recordings.'+(skipped?' '+skipped+' kept their previous selection or need review. See recording notes.':'');
    status(batch.sliceBatchResult,skipped?'warn':'ok');
  }
  const message = done ? (problems ? problems+' need review' : '') :
    (paused ? 'Paused · ' : '') + finished.length + ' / ' + rows.length + ' processed' + (problems ? ' · ' + problems + ' need review' : '');
  $('batchProgress').textContent = message;
  $('batchProgress').hidden = !message;
  $('batchMeter').max = rows.length;
  $('batchMeter').value = finished.length;
  $('batchMeter').hidden = done;
  $('batchPause').hidden = done;
  $('batchPause').textContent = paused ? 'Resume' : 'Pause';
  $('batchCSV').disabled = $('batchZIP').disabled = busy || !done;
  updateReportButton();
  const qcPlotWait=batch.qcPlotWait;
  if(qcPlotWait&&!qcPlotWait.update()&&batch.qcPlotWait===qcPlotWait)batch.qcPlotWait=null;
  $('batchZIP').title = 'All recordings';
  const stacked=stage==='slice';
  $('batchOverview').hidden = !!active||stacked;
  $('batchDetail').hidden = !active||stacked;
  $('sliceBatchHead').hidden=!stacked||(done&&!batch.sliceBatchResult);
  $('sliceBatchProgress').textContent=message||batch.sliceBatchResult||'';
  $('sliceBatchPause').hidden=done;
  $('sliceBatchPause').textContent=paused?'Resume':'Pause';
  document.querySelector('main').classList.toggle('batch-mode', !active);
  updateBatchWorkflow();
  if (!active) return;
  if(stacked){if(info)updateSliceControls();return;}
  const available = navigable(), pos = available.indexOf(active);
  $('batchCurrent').textContent = $('batchCurrent').title = active.record.path;
  $('batchPosition').textContent = (pos+1) + ' / ' + available.length;
  $('batchBack').disabled = busy;
  $('batchPrev').disabled = busy || pos <= 0;
  $('batchNext').disabled = busy || pos >= available.length-1;
  const copy = $('batchCopy'), settings = batchSettingsForStage();
  copy.hidden = !settings;
  if (settings) {
    copy.textContent = 'Apply '+settings[0]+' to all';
    copy.disabled = busy || !done || (stage === 'events' && !info?.event_types.length)
      || (stage === 'perievent' && !info?.perievent) || (['processing','peaks'].includes(stage) && !info?.norm);
    copy.title = done ? 'Keep individual artifact exclusions' : 'Available after processing finishes';
  }
}

function detailOptions() {
  const peri = JSON.parse(call('audit')).settings.perievent;
  return {
    channels: Object.fromEntries(info.channels.map(c => [c.id, {label:c.label, colors:c.colors}])),
    ranges: info.slice?.ranges ?? [],
    startStep: number('fitStart'),
    fitMethod: $('fitMethod').value, motionMethod: $('motionMethod').value,
    endStep: $('fitEnd').value === $('fitEnd').max ? null : number('fitEnd'),
    percentile: number('percentile'), prominence: number('prominence'),
    filter: filterChoice(info),
    events: batch?.active?batch.appliedEvents:singleAppliedEvents,
    trackingReview: info.tracking_review ? Object.fromEntries(['box','height','cutoff','order','maxSpeed','maxGap','removeSpikes','repair','regions','calibrationLines'].map(k=>[k,info.tracking_review[k]])) : null,
    movement: info.movement ? Object.fromEntries([...movementFields,'cutoff','order','show'].map(key=>[key,info.movement[key]])) : null,
    peri: peri ? {type:peri.type, pre:peri.pre, post:peri.post, column:peri.column, baseline:peri.baseline} : null
  };
}
function enqueueRecord(row, options) {
  row.options = structuredClone(options);
  row.data = {cache:row.data.cache, info:row.data.info, raw:row.data.raw};
  row.state = 'waiting';
}
function saveDetail(processingSettings=null) {
  if (!batch.active) return;
  const row = batch.active, options = {...detailOptions(),...(processingSettings??{})};
  row.sliceUndo=qualityUndo;
  row.sliceWorkflow=structuredClone(appliedSliceWorkflow);
  if (JSON.stringify(options) !== batch.initial || row.attachmentsChanged) {
    enqueueRecord(row, options);
    row.attachmentsChanged = false;
  }
  if(stage==='slice'){const editor=$('qcExclusions'),list=$('sliceRecordingList');if(editor.parentElement!==$('slice'))$('slice').insertBefore(editor,list);}
  batch.active = null;
  clearTimeout(peakRunTimer);
  peakRunPending = false;
  pumpBatch();
}
async function batchOverview(processingSettings=null) {
  saveDetail(processingSettings);
  if(stage==='processing')showStage('quality');
  info = qualityUndo = null;
  call = newEngine();
  results = {};
  $('status').hidden = $('loadStatus').hidden = true;
  update();
  await render();
  window.scrollTo(0, batch.scroll);
}
// One full interactive engine, many bounded previews. Keep the shared
// editor in the selected recording's slot, so the file order never changes.
function resetSliceRecordingList(){
  const list=$('sliceRecordingList'),editor=$('qcExclusions');
  if(editor.parentElement!==$('slice'))$('slice').insertBefore(editor,list);
  batchCharts.remove(list);list.replaceChildren();list.hidden=true;
  editor.hidden=false;$('sliceBatchHead').hidden=true;
}
function renderBatchSliceList(){
  batchCharts.disconnect();
  const list=$('sliceRecordingList'),editor=$('qcExclusions');
  if(editor.parentElement!==$('slice'))$('slice').insertBefore(editor,list);
  list.replaceChildren();list.hidden=false;
  editor.hidden=!batch.active;
  for(const row of batch.rows){
    row.sliceCard=el('article','slice-recording');
    list.append(row.sliceCard);
    refreshSliceRecordingRow(row);
  }
}
function slicePreviewClock(info){
  const first=info.raw_first,last=info.raw_last;
  const intervals=info.slice?.periods?.map(({start_s,end_s})=>({start:start_s,end:end_s}))??[{start:first,end:last}];
  const excluded=[];let end=first;
  for(const interval of intervals){
    if(interval.start>end)excluded.push({mode:'exclude',start:end,end:interval.start});
    end=interval.end;
  }
  if(end<last)excluded.push({mode:'exclude',start:end,end:last});
  return {first,last,intervals,excluded};
}
function editSliceRecording(row){
  if(busy||row===batch.active)return;
  if(batch.active&&hasSliceDraft()){
    status('Apply or cancel the current slicing draft before editing another recording.','warn');
    $('qcExclusions').scrollIntoView({block:'start'});
    return;
  }
  return inspectRecording(row,'slice');
}
function refreshSliceRecordingRow(row){
  const card=row.sliceCard;
  if(!card?.isConnected||stage!=='slice'||!batch)return;
  const active=batch.active===row,{data,state}=row,ready=state==='done'&&!!data.info;
  const editor=$('qcExclusions');
  if(!active&&editor&&card.contains(editor))$('slice').insertBefore(editor,$('sliceRecordingList'));
  batchCharts.remove(card);
  card.classList.toggle('editing',active);
  const head=el('div','slice-recording-header');
  const title=el(active||!ready?'h3':'button','slice-recording-title',recordingName(row.record));
  title.title=row.record.path;
  if(ready&&!active){title.type='button';title.onclick=()=>editSliceRecording(row);title.setAttribute('aria-label','Edit slice: '+row.record.path);}
  head.append(title);
  if(active)head.append(el('span','hint','Editing'));
  else if(data.info){
    const kept=Math.round(100*data.info.n/data.info.raw_n);
    head.append(el('span','hint',kept+'% retained'));
  }
  if(!active&&ready){
    const edit=el('button','slice-recording-edit','Edit slice');
    edit.type='button';edit.onclick=()=>editSliceRecording(row);edit.setAttribute('aria-label','Edit slicing for '+row.record.path);
    head.append(edit);
  }
  if(active){
    card.replaceChildren(head,$('qcExclusions'));
    return;
  }
  const body=el('div','slice-recording-body');
  if(ready&&data.slicePreview?.plots?.length&&data.info.raw_last>data.info.raw_first){
    const {first,last,intervals,excluded}=slicePreviewClock(data.info),preview=data.slicePreview;
    const timeline=el('div','slice-preview-timeline');
    timeline.setAttribute('aria-label','Retained and excluded intervals');
    for(const {start,end} of intervals){
      const span=el('span');span.style.left=100*(start-first)/(last-first)+'%';span.style.width=100*(end-start)/(last-first)+'%';
      timeline.append(span);
    }
    const plots=el('div','slice-recording-preview');
    const selected=row.sliceWorkflow?.events?.channels;
    const events=preview.events.filter(g=>!selected||selected.includes(g.name)).map(g=>({times:g.times,color:'#f4a340'}));
    const windowSeconds=preview.windowSeconds;
    preview.plots.forEach((plot,index)=>{
      const channel=data.info.channels[index],quality=data.quality?.[index];
      const legend=el('div','slice-preview-legend');
      legend.append(el('b','',channel.label+' · QC '+(quality?.score?.value??'—')+'/100'),el('span','slice-preview-qc','QC ('+windowSeconds/60+' min)'));
      const view=miniChart(plot.series,'Processed Z',{row,scaleKey:'slice:'+index,channel:channel.label,alignTime:true,
        fixedClock:[first,last],ranges:excluded,overlay:events,localQC:preview.local[index]?.windows??[],
        qcThreshold:row.sliceWorkflow?.autoQC?.threshold??60});
      plots.append(legend,view);
    });
    plots.onclick=()=>editSliceRecording(row);body.append(timeline,plots);
  }else{
    body.append(el('div','batch-note',state==='running'?'Processing…':state==='waiting'?'Queued':data.slicePreview?.error??'Processed trace unavailable.'));
  }
  for(const message of data.errors??[])body.append(el('div','batch-error',message));
  for(const message of data.warnings??[])body.append(el('div','batch-warning',message));
  card.replaceChildren(head,body);
}
async function maybeAutoOpenSlice(){
  if(stage!=='slice'||!batch||batch.active||busy||batch.sliceAutoOpened||batch.sliceRuleBatch)return false;
  // Wait for the first recording in file order, not whichever worker wins.
  const row=batch.rows.find(r=>r.state!=='done'||r.data.info);
  if(!row||row.state!=='done')return false;
  batch.sliceAutoOpened=true;
  await inspectRecording(row,'slice');
  return true;
}
$('sliceBatchPause').onclick=()=>$('batchPause').onclick();

async function inspectRecording(row, targetStage=stage) {
  // Pre-Processing is an overview in batch mode, not a recording detail view.
  if (targetStage === 'quality') return;
  if (row.state !== 'done' || !row.data.info || busy) return;
  await task(async () => {
    const previous = batch.active;
    if (!previous) {
      batch.scroll = window.scrollY;
      if(targetStage==='processing')processingView=batch.view;
    }
    const data = await FPVizBatch.open(batchRequest(row), null, backgroundFit);
    if (previous) saveDetail();
    batch.active = row;
    batchCharts.disconnect();
    $('batchRows').replaceChildren();
    call = data.run;
    info = call('info');
    resetMovementInputs();
    const opt = row.options;
    results = data.results;
    qualityUndo = row.sliceUndo??null;
    perieventTrial = 1;
    periTypesKey = '';
    sliceRanges = [];
    $('percentile').value = opt.percentile;
    $('fitMethod').value = opt.fitMethod ?? 'legacy';
    $('motionMethod').value = opt.motionMethod ?? 'ols';
    $('prominence').value = $('prominenceValue').textContent = opt.prominence;
    batch.appliedEvents = data.eventResult ? opt.events : null;
    eventDefs = structuredClone(opt.events?.eventDefs ?? []);
    derivedDefs = structuredClone(opt.events?.derivedDefs ?? []);
    $('eventPolarity').value = opt.events?.rules.polarity ?? 'auto';
    $('eventsResult').replaceChildren();
    $('eventsSummary').replaceChildren();
    $('perieventResult').replaceChildren();
    resetSliceFields(true);
    setInitialTimes();
    $('fitStart').value = opt.startStep || 0;
    if (opt.endStep != null) $('fitEnd').value = opt.endStep;
    syncProcessingSliders();
    refreshEventSummary();
    drawDerived();
    if (data.eventResult) drawEventResult(data.eventResult);
    update();
    const p = data.results.perievent;
    $('periType').value = p?.type ?? info.event_types[0]?.name ?? '';
    $('periPre').value = p?.pre ?? 5;
    $('periPost').value = p?.post ?? 10;
    $('periBaseline').value = p?.baseline ?? 'none';
    $('periSignal').value = p?.column ?? 'Corrected_Fluorescence_Z_25';
    if (p) $('perieventResult').replaceChildren(metric(p.events,'Events'),metric(p.complete,'Complete windows'),metric(p.excluded,'Excluded'));
    if (targetStage!==stage) showStage(targetStage);
    batch.initial = JSON.stringify(detailOptions());
    status([...data.errors,...data.warnings].join('\n'),data.errors.length?'error':'warn');
    await render();
    if(targetStage==='slice'&&row.sliceCard)row.sliceCard.scrollIntoView({block:'start'});
    else window.scrollTo(0,0);
  });
}

// Shared rules are durations, thresholds and event options, not timestamps.
// Manual exclusions already recorded on each target stay with that file.
function copySliceRules(source,target){
  return {...emptySliceWorkflow(),
    artifacts:structuredClone(target.artifacts??[]),
    trimStart:source.trimStart,trimEnd:source.trimEnd,
    autoQC:structuredClone(source.autoQC??null),events:structuredClone(source.events??null)};
}
$('applySliceAll').onclick=()=>task(async()=>{
  if(!batch?.active||batch.rows.some(row=>row.state!=='done'))return;
  if(hasSliceDraft())await commitSliceWorkflow();
  const source=structuredClone(appliedSliceWorkflow),current=batch.active;
  const targets=batch.rows.filter(row=>row!==current&&row.data.info);
  if(!targets.length){status('No other loaded recordings.','warn');return;}
  for(const row of targets){
    const target=row.sliceWorkflow??workflowFromRanges(row.options.ranges);
    enqueueRecord(row,{...row.options,pendingSliceWorkflow:copySliceRules(source,target)});
  }
  batch.sliceRuleBatch=targets;batch.sliceAutoOpened=false;batch.sliceBatchResult=null;
  await batchOverview();
  pumpBatch();
  if(batch.sliceRuleBatch)status('Applying slice rules to '+targets.length+' other recordings. Individual manual exclusions preserved.','ok');
});

$('batchBack').onclick = () => task(batchOverview);
for (const [id, delta] of [['batchNext',1],['batchPrev',-1]]) {
  $(id).onclick = () => {
    const rows = navigable();
    const row = rows[rows.indexOf(batch.active) + delta];
    if (row) inspectRecording(row);
  };
}
$('batchCopy').onclick = () => task(async () => {
  const [label,...keys] = batchSettingsForStage(), source = detailOptions();
  const edits = [];
  for (const row of batch.rows) {
    if (row === batch.active || !row.data.info) continue;
    if (keys.includes('events') && source.events && !row.data.info.event_file) continue;
    if (keys.includes('movement') && source.movement &&
        (!row.data.info.tracking || source.movement.cutoff >= row.data.info.rate/2)) continue;
    if (keys.includes('channels') && row.data.info.channels.map(c=>c.id).join() !== info.channels.map(c=>c.id).join()) continue;
    if (keys.includes('filter') && source.filter && source.filter.mode!=='default' && (row.data.spectra?.[0]?.jitter > .02 ||
        [source.filter.low,source.filter.high].some(hz => hz >= row.data.info.rate/2))) continue;
    const options = {...row.options};
    for (const key of keys) {
      // Copy only configured sources. Tracking-only edits preserve TTL rules.
      if ((key === 'events' || key === 'movement') && !source[key]) continue;
      options[key] = source[key];
    }
    if (stage === 'events') options.peri = null;
    if (stage === 'processing' && processingView!=='filtering') {
      try { FPVizBatch.bounds(row.data.info, options); } catch { continue; }
    }
    edits.push({row, options});
  }
  if (!edits.length) { status('No other compatible recordings.','warn'); return; }
  const skipped = batch.rows.length - 1 - edits.length;
  if (!confirm('Apply '+label+' to '+edits.length+' other recordings?'+(skipped?' '+skipped+' incompatible recordings will be skipped.':'')+
    (keys.includes('movement') && source.movement ? ' This also copies the speed calibration. Check that the arenas and coordinate scales match.' : '')+
    (stage === 'events' ? ' Previous perievent results on those recordings will be cleared.' : '')+' Individual exclusions will be preserved.')) return;
  for (const {row, options} of edits) enqueueRecord(row, options);
  await batchOverview();
  pumpBatch();
});
$('batchCSV').onclick = () => download('FPViz_summary.csv',FPVizBatch.summaryCSV(batch.rows),'text/csv');
function openBatchQCPlot(currentChannels) {
  const owner=batch;
  if(!owner)return;
  // Even with a search filter, wait for the entire loaded batch.
  if(owner.rows.some(row=>row.state!=='done')){
    owner.qcPlotWait=FPVizQCPlot.waitForBatch(owner,()=>{
      owner.qcPlotWait=null;
      if(batch===owner)openBatchQCPlot(currentChannels);
    },()=>{
      if(batch!==owner)return;
      owner.paused=false;
      updateBatchControls();
      pumpBatch();
    });
    return;
  }
  const rows=batchOrder(), entries=[];
  for(const row of rows) {
    const quality=row===batch.active&&currentChannels?currentChannels:row.data.quality??[];
    if(!quality.length) {
      for(const channel of row.data.info?.channels??[{id:""}])entries.push({name:row.record.path+" · "+(channel.label??channel.id),score:null});
      continue;
    }
    for(const channel of quality) {
      const label=channel.label??row.data.info?.channels?.find(c=>c.id===channel.id)?.label??channel.id;
      entries.push({name:row.record.path+' · '+label,score:channel.score,
        preview:row===batch.active&&currentChannels?FPVizQCPlot.correctedPreview(channel,info.raw_first):FPVizQCPlot.batchPreview(row.data,channel.id)});
    }
  }
  FPVizQCPlot.open(entries,rows.length===batch.rows.length?'All loaded recordings':'Matching recordings');
}
$('batchQCPlot').onclick=()=>openBatchQCPlot();
$("batchReport").onclick = () => task(async () => {
  const rows = batchOrder();
  if (!rows.length) return;
  const sort = $("batchSort").selectedOptions[0].textContent;
  const pdf = await FPVizReport.build(rows, sort, batch.rows.length, (i,n) => status("Preparing QC report… "+i+" / "+n));
  download("FPViz_QC_report.pdf",pdf,"application/pdf");
  status("QC report ready for "+rows.length+(rows.length === 1 ? " recording." : " recordings."),"ok");
});
$('batchZIP').onclick = () => task(async () => {
  const archive = FPVizFiles.archive(), failed = [];
  const rows = batch.rows;
  // Two lanes overlap the next recording's preprocessing with ZIP compression.
  // Use one on a small machine or when workers are unavailable.
  const count = window.Worker && location.protocol !== 'file:' && (navigator.hardwareConcurrency || 2) >= 4 ? 2 : 1;
  const lanes = Array.from({length:count},batchLane);
  status('Preparing ZIP… 0 / ' + rows.length);
  try {
    await FPVizFiles.orderedPipeline(rows, lanes, async (row,lane) => {
      if (row.data.errors.length) throw Error(row.data.errors.join(' · '));
      return lane.run(batchRequest(row,true));
    }, async (row,result) => {
      const {index,record} = row;
      status('Preparing ZIP… ' + (index + 1) + ' / ' + rows.length);
      if ('error' in result) {
        failed.push(record.path + ' · ' + (result.error?.message || String(result.error)));
        return;
      }
      const stem = recordingName(record).replace(/\.csv$/i,'').replace(/[^\p{L}\p{N}_-]+/gu,'_').slice(0,90);
      const directory = String(index+1).padStart(3,'0') + '_' + stem;
      for (const [file, value] of Object.entries(result.value.files)) await archive.add(directory+'/'+file,value);
    });
    await archive.add('summary.csv',FPVizBatch.summaryCSV(rows));
    if (failed.length) await archive.add('skipped.txt',failed.join('\n'));
    download('FPViz_results.zip', archive.finish(),'application/zip');
    status((rows.length-failed.length)+' recordings exported.'+(failed.length?' See skipped.txt for '+failed.length+' skipped recordings.':''),failed.length?'warn':'ok');
  } finally { for (const lane of lanes) lane.close(); }
});

// Resize only charts near the viewport. No Plotly instances or WebGL
// contexts are allocated for the scrollable summaries.
const chartSize = new ResizeObserver(entries => {
  for (const {target} of entries) if (target.isConnected) target.draw();
});
const chartVisibility = new IntersectionObserver(entries => {
  for (const {target, isIntersecting} of entries) {
    if (isIntersecting && target.isConnected) chartSize.observe(target);
    else {
      chartSize.unobserve(target);
      target.width = target.height = 0;
    }
  }
}, {rootMargin: '350px'});
// Keep only the visible diagnostic SVGs mounted, even for large folders.
const metricVisibility = new IntersectionObserver(entries => {
  for (const {target, isIntersecting} of entries) {
    if (isIntersecting && target.isConnected) {
      if (!target.firstChild) target.append(target.figure());
    } else target.replaceChildren();
  }
}, {rootMargin: '350px'});
const batchCharts = {
  disconnect() { chartVisibility.disconnect(); chartSize.disconnect(); metricVisibility.disconnect(); },
  remove(card) {
    for (const metric of card.querySelectorAll('.batch-figure')) metricVisibility.unobserve(metric);
    for (const canvas of card.querySelectorAll('canvas')) {
      chartVisibility.unobserve(canvas);
      chartSize.unobserve(canvas);
    }
  }
};

function miniChart(series, title, options = {}) {
  const box = el('div',options.video?'batch-plot batch-position-plot':'batch-plot'), header = el('div','batch-caption');
  if(title)header.append(el('strong','',title));
  const canvas = el('canvas');
  const qcTrace = stage === 'quality' && Boolean(options.qcPan);
  if (qcTrace) canvas.dataset.qcTrace = '';
  const scale = !qcTrace && !options.video && series.some(s => s.limits)
    ? scaleMenu(header, options.scaleKey, options.channel+' · '+title, () => canvas.draw(), options.row) : null;
  if (options.legend) for (const line of series) {
    if (!line.name) continue;
    const key = el('span','batch-key',line.name);
    key.style.setProperty('--line',line.color);
    if (line.dash) key.classList.add('dashed');
    header.append(key);
  }
  const eventOverlay = options.overlay || [];
  const eventState = options.row && options.scaleKey ? (options.row.eventVisibility ??= {}) : {};
  const eventKey = options.scaleKey ?? 'events';
  if(eventOverlay.some(evt=>evt.times?.length)){
    const toggle=el('button','batch-key batch-events-toggle','Events');
    toggle.type='button';
    toggle.style.setProperty('--line',qcTrace?'#f4a340':eventOverlay[0].color);
    const reflect=()=>{
      const visible=eventState[eventKey]!==false;
      toggle.setAttribute('aria-pressed',String(visible));
      toggle.title=visible?'Hide event markers':'Show event markers';
    };
    reflect();
    toggle.onclick=event=>{
      event.stopPropagation();
      eventState[eventKey]=eventState[eventKey]===false;
      reflect();
      canvas.draw();
    };
    header.append(toggle);
  }
  if(options.qcPan){
    const group=el('div','batch-trace-duration');
    group.setAttribute('role','group');
    group.setAttribute('aria-label','Trace duration');
    for(const [value,label] of qcDurations){
      const button=el('button','',label);button.type='button';button.dataset.duration=value;
      button.setAttribute('aria-pressed',String(options.qcPan.durationKey()===value));
      button.onclick=event=>{
        event.stopPropagation();
        options.qcPan.setDuration(value);
        for(const item of group.children)item.setAttribute('aria-pressed',String(item.dataset.duration===value));
        canvas.draw();
      };
      group.append(button);
    }
    header.append(group);
  }
  canvas.setAttribute('role','img');
  if(options.density)canvas.title='Smoothed observed position density: lavender (low) to gold (high); trajectory only.';
  canvas.setAttribute('aria-label',(title||'Corrected Z-score')+' · '+series.map(s=>s.name).filter(Boolean).join(', ')+(options.qcPan?' · Swipe horizontally or use arrow keys to scroll':''));
  box.append(header, canvas);
  let densityBands=null;
  canvas.draw = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (w < 20 || h < 10) return;
    const visibleSeries = options.qcSeries ? options.qcSeries() : series;
    const ratio = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = w*ratio;
    canvas.height = h*ratio;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.scale(ratio,ratio);
    const styles = getComputedStyle(canvas);
    const color = name => styles.getPropertyValue('--'+name);
    let xmin = Infinity, xmax = -Infinity, ymin = Infinity, ymax = -Infinity;
    for (const {x,y,envelope} of visibleSeries) {
      if (envelope) {
        xmin = Math.min(xmin,envelope.start);
        xmax = Math.max(xmax,envelope.end);
        continue;
      }
      for (let i = 0; i < x.length; i++) {
        if (!Number.isFinite(x[i]) || !Number.isFinite(y[i])) continue;
        xmin = Math.min(xmin,x[i]); xmax = Math.max(xmax,x[i]);
        ymin = Math.min(ymin,y[i]); ymax = Math.max(ymax,y[i]);
      }
    }
    if(options.fixedClock){[xmin,xmax]=options.fixedClock;}
    if(options.qcPan){
      const view=options.qcPan.window();xmin=view.start;xmax=view.end;
      canvas.style.cursor=view.canPan?'grab':'default';
    }
    ctx.font = '10px system-ui';
    ctx.fillStyle = color('muted');
    if (!Number.isFinite(xmin)) {
      ctx.fillText(options.empty || 'No data',4,h/2);
      return;
    }
    if (options.trend) { ymin = 0; ymax = 100; }
    const range = qcTrace ? FPVizEngine.traceRange(series,'auto') : scale && FPVizEngine.traceRange(visibleSeries,scale.value);
    if (range) {
      [ymin,ymax] = range;
      canvas.title = qcTrace ? 'Independent Z-score range' : scale.value === 'full' ? 'Full range' :
        scale.selectedOptions[0].title + '. Choose Full range to inspect extremes.';
    }
    if(qcTrace&&Number.isFinite(ymin)&&Number.isFinite(ymax)){
      ymin=5*Math.floor(ymin/5);ymax=5*Math.ceil(ymax/5);
      if(ymax<=ymin)ymax=ymin+5;
    }
    if(range||qcTrace){canvas.dataset.ymin=ymin;canvas.dataset.ymax=ymax;}
    const digits = v => String(Number(v.toPrecision(3)));
    let left = options.video ? 3 : options.alignTime ? 44 : Math.max(24, ...[ymin,ymax].map(v=>ctx.measureText(digits(v)).width+6));
    let right = w-(options.localQC?30:4), top = 7, bottom = options.video ? h-4 : h-17;
    const density=options.density;
    if(options.video&&density?.max){
      xmin=density.x0;xmax=xmin+density.nx*density.step;
      ymin=density.y0;ymax=ymin+density.ny*density.step;
      const scale=Math.min((right-left)/(xmax-xmin),(bottom-top)/(ymax-ymin));
      const cx=(left+right)/2,cy=(top+bottom)/2;
      left=cx-(xmax-xmin)*scale/2;right=cx+(xmax-xmin)*scale/2;
      top=cy-(ymax-ymin)*scale/2;bottom=cy+(ymax-ymin)*scale/2;
    }
    const X = t => left+(right-left)*(xmax === xmin ? .5 : (t-xmin)/(xmax-xmin));
    const Y = v => {
      const f = ymax === ymin ? .5 : (v-ymin)/(ymax-ymin);
      return options.video ? top+(bottom-top)*f : bottom-(bottom-top)*f;
    };
    if (!options.video) {
      ctx.strokeStyle = color('border');
      ctx.lineWidth = .65;
      ctx.textAlign = 'right';
      for (const value of new Set([ymax,ymin])) {
        ctx.fillText(digits(value),left-5,Y(value)+3,left-5);
        if(!qcTrace){ctx.beginPath(); ctx.moveTo(left,Y(value)); ctx.lineTo(right,Y(value)); ctx.stroke();}
      }
      const tick = n => options.unit ? digits(n)+options.unit : formatPeakTime(n);
      ctx.fillText(tick(xmax),right,h-2);
      ctx.textAlign = 'left';
      if (xmin !== xmax) ctx.fillText(tick(xmin),left,h-2);
      if(options.localQC){
        ctx.textAlign='left';ctx.fillStyle='#83aaf0';
        ctx.fillText('100',right+3,top+3);ctx.fillText('0',right+3,bottom+3);
      }
      if (xmin < 0 && xmax > 0) {
        ctx.beginPath(); ctx.moveTo(X(0),top); ctx.lineTo(X(0),bottom); ctx.stroke();
      }
    }
    ctx.save();
    ctx.beginPath();ctx.rect(left-2,top-1,right-left+5,bottom-top+2);ctx.clip();
    for (const {start,end,mode} of options.ranges || []) {
      ctx.fillStyle = color(mode === 'include' ? 'accent' : mode === 'flag' ? 'warn' : 'danger');
      ctx.globalAlpha = .28;
      ctx.fillRect(X(start),top,Math.max(2,X(end)-X(start)),bottom-top);
    }
    if(eventState[eventKey]!==false){
      // Fill all QC markers in a single path so neighboring events do not
      // accumulate opacity where their vertical lines overlap.
      if(qcTrace && eventOverlay.length){
        ctx.fillStyle='#f4a340';
        ctx.globalAlpha=.30;
        ctx.beginPath();
        for(const evt of eventOverlay)for(const t of evt.times)
          if(t>=xmin&&t<=xmax)ctx.rect(X(t),top,1,bottom-top);
        ctx.fill();
      }else for(const evt of eventOverlay){
        ctx.fillStyle=evt.color;
        ctx.globalAlpha=.30;
        ctx.beginPath();
        for(const t of evt.times)if(t>=xmin&&t<=xmax)ctx.rect(X(t),top,1,bottom-top);
        ctx.fill();
      }
    }
    if(options.video && density?.max){
      densityBands??=FPVizEngine.trackingDensityBands(series,density);
      ctx.globalAlpha=1;ctx.lineWidth=.72;ctx.lineCap='butt';
      for(let i=0;i<densityBands.length;i++){
        const b=densityBands[i],shade=trackingHeatColor(i/(densityBands.length-1));
        ctx.strokeStyle=ctx.fillStyle=shade;ctx.beginPath();
        for(let j=0;j<b.x.length;j+=3){
          ctx.moveTo(X(b.x[j]),Y(b.y[j]));ctx.lineTo(X(b.x[j+1]),Y(b.y[j+1]));
        }
        ctx.stroke();ctx.beginPath();
        for(let j=0;j<b.px.length;j++){
          const x=X(b.px[j]),y=Y(b.py[j]);ctx.moveTo(x+.85,y);ctx.arc(x,y,.85,0,2*Math.PI);
        }
        ctx.fill();
      }
      ctx.restore();return;
    }
    // Combine the worker's time bins into actual canvas columns at the
    // current size. Never connect one column's high to the next one's low.
    const columns = Math.max(1,Math.round((right-left)*ratio));
    for (const {x,y,kind,color:stroke,dash,envelope,limits,clock} of visibleSeries) {
      const points = kind === 'markers';
      ctx.globalAlpha = options.video ? .38 : points && !options.peaks ? .38 : 1;
      ctx.strokeStyle = ctx.fillStyle = options.video ? color('tracking').trim() : stroke || color('accent2');
      if (envelope || (limits && !points && !options.video && x.length > columns)) {
        const compact = envelope || FPVizEngine.amplitudeEnvelope(x,y,columns);
        const {low,high,first,last,firstRun,lastRun}=compact;
        const bins=Math.min(columns,low.length), origin=options.fixedClock?X(compact.start):left, pixel=(options.fixedClock?X(compact.end)-origin:right-left)/bins;
        ctx.globalAlpha = dash ? .55 : .85;
        ctx.lineWidth=Math.max(.7,1/ratio);
        let previous=null;
        ctx.beginPath();
        for (let j=0; j<bins; j++) {
          const start = Math.floor(j*low.length/bins);
          const stop = Math.max(start+1,Math.floor((j+1)*low.length/bins));
          let a = Infinity, b = -Infinity, from=-1, to=-1;
          for (let i=start; i<stop; i++) {
            if(low[i]>high[i])continue;
            if(from<0)from=i;
            to=i;
            a = Math.min(a,low[i]);
            b = Math.max(b,high[i]);
          }
          if (a > b) continue;
          const x=origin+(j+.5)*pixel;
          const upper = Math.max(top,Y(b)), lower = Math.min(bottom,Y(a));
          if (lower >= upper) ctx.fillRect(x-.5/ratio,upper,1/ratio,Math.max(1,lower-upper));
          // Join the actual previous/next bin endpoints, never across a
          // different run. The min/max stroke still preserves transients.
          if(firstRun?.[from]&&previous?.run===firstRun[from]){
            ctx.moveTo(previous.x,Y(previous.value));
            ctx.lineTo(x,Y(first[from]));
          }
          previous=lastRun?.[to]?{x,value:last[to],run:lastRun[to]}:null;
        }
        ctx.stroke();
        continue;
      }
      ctx.lineWidth = options.video ? .65 : dash || options.trend ? 1.8 : 1.15;
      ctx.setLineDash(dash ? [5,3] : []);
      ctx.beginPath();
      let move = true;
      for (let i = 0; i < x.length; i++) {
        if (!Number.isFinite(x[i]) || !Number.isFinite(y[i])) { move = true; continue; }
        const u = X(x[i]), v = Y(y[i]);
        if (points || options.trend || x.length === 1) {
          ctx.beginPath();
          if (points && options.peaks && (v < top || v > bottom)) {
            const edge = v < top ? top : bottom, base = v < top ? top+4 : bottom-4;
            ctx.moveTo(u,edge); ctx.lineTo(u-2.5,base); ctx.lineTo(u+2.5,base);
          } else ctx.arc(u,v,options.trend?2.2:1.55,0,2*Math.PI);
          if (clock) ctx.fillStyle=timeColor(clock,clock.times[i]);
          ctx.fill();
          if (points) continue;
          ctx.beginPath();
          if (!move && !options.breaks?.[i]) ctx.moveTo(X(x[i-1]),Y(y[i-1]));
          ctx.lineTo(u,v); ctx.stroke();
        } else if (move) ctx.moveTo(u,v);
        else ctx.lineTo(u,v);
        move = false;
      }
      if (!points) ctx.stroke();
    }
    if(options.localQC){
      ctx.globalAlpha=1;ctx.setLineDash([]);ctx.lineWidth=1.7;
      for(const {start,end,value} of options.localQC){
        if(!Number.isFinite(value))continue;
        ctx.strokeStyle=value<(options.qcThreshold??60)?'#e8b45e':'#83aaf0';
        const y=bottom-(bottom-top)*value/100;
        ctx.beginPath();ctx.moveTo(X(start),y);ctx.lineTo(X(end),y);ctx.stroke();
      }
    }
    ctx.restore();
  };
  if(options.qcPan)attachQCTracePan(canvas,options.qcPan);
  chartVisibility.observe(canvas);
  return box;
}

// Consume horizontal gestures only; ordinary vertical scrolling stays with
// the page. Touch, pen, mouse drag, trackpads and keyboard share one window.
function attachQCTracePan(canvas,pan){
  let frame=0, gesture=null;
  canvas.tabIndex=0;
  const redraw=()=>{
    if(!frame)frame=requestAnimationFrame(()=>{frame=0;if(canvas.isConnected)canvas.draw();});
  };
  function shift(pixels){
    const w=pan.window();
    if(!w.canPan||!pixels||!Number.isFinite(pixels))return false;
    const changed=pan.set(w.start+pixels*w.span/Math.max(1,canvas.clientWidth-30));
    if(changed)redraw();
    return changed;
  }
  canvas.addEventListener('wheel',event=>{
    const horizontal=event.shiftKey?event.deltaY||event.deltaX:event.deltaX;
    if(event.ctrlKey||!pan.window().canPan||!horizontal||(!event.shiftKey&&Math.abs(horizontal)<Math.abs(event.deltaY)))return;
    event.preventDefault();
    shift(horizontal*(event.deltaMode===1?16:event.deltaMode===2?canvas.clientWidth:1));
  },{passive:false});
  canvas.addEventListener('pointerdown',event=>{
    if(event.button!==0||!event.isPrimary||!pan.window().canPan)return;
    gesture={id:event.pointerId,x:event.clientX,y:event.clientY,last:event.clientX,horizontal:false};
  });
  canvas.addEventListener('pointermove',event=>{
    if(!gesture||gesture.id!==event.pointerId)return;
    if(!gesture.horizontal){
      const dx=event.clientX-gesture.x,dy=event.clientY-gesture.y;
      if(Math.abs(dy)>Math.abs(dx)&&Math.abs(dy)>6){gesture=null;return;}
      if(Math.abs(dx)<6||Math.abs(dx)<=Math.abs(dy))return;
      gesture.horizontal=true;
      canvas.setPointerCapture(event.pointerId);
      canvas.style.cursor='grabbing';
    }
    event.preventDefault();
    shift(gesture.last-event.clientX);
    gesture.last=event.clientX;
  });
  const end=event=>{if(gesture?.id===event.pointerId){gesture=null;canvas.style.cursor=pan.window().canPan?'grab':'default';}};
  for(const type of ['pointerup','pointercancel','lostpointercapture'])canvas.addEventListener(type,end);
  canvas.addEventListener('keydown',event=>{
    if(!pan.window().canPan||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
    event.preventDefault();
    if(event.key==='Home'||event.key==='End'){
      if(pan.set(event.key==='Home'?-Number.MAX_VALUE:Number.MAX_VALUE))redraw();
    }else shift((event.key==='ArrowRight'?1:-1)*canvas.clientWidth*.2);
  });
}

function batchScore(channel, quality) {
  const area = el('div','batch-score-row');
  const {score,plots} = quality;
  const report = {plots,score,wave:channel.wave,signal_color:channel.colors.signal};
  for (const factor of orderedQualityFactors(score)) {
    const item = el('div','batch-factor');
    const heading = el('div','batch-factor-head');
    heading.append(qualityFactorLabel(factor,report),el('strong','',qualityMetricValue(factor,report)));
    const figure = el('div','batch-figure');
    figure.figure = () => qualityMini(factor,report);
    metricVisibility.observe(figure);
    item.append(heading,figure,qualityPointMeter(factor,score,true));
    item.title = factor.points == null ? 'Unscored' : qualityRoundedPoints(score,factor)+' / '+factor.weight+' points';
    area.append(item);
  }
  area.append(qualityReviewColumn(report,factor=>{
    const figure=el('div','batch-figure');
    figure.figure=()=>qualityMini(factor,report);
    metricVisibility.observe(figure);
    return figure;
  }));
  return area;
}

function batchScoreBadge(channel, quality, multi=false) {
  const {score,trend,times} = quality;
  const badge = el('div','batch-score');
  badge.dataset.level = score.label;
  if(multi) badge.append(el('span','batch-score-channel',channel.label));
  const total = el('div','batch-total');
  total.append(qualityShield(score),qualityScoreHelp(score));
  const head=el('div','qc-score-head');
  head.append(total,qualityTrend(times.map((time,i)=>({start:time*60,end:time*60+300,
    score:{value:trend[i]},newRun:quality.breaks?.[i]}))));
  badge.append(head,qualityLosses(score));
  return badge;
}

function channelOverview(row, channel, index) {
  const {data:d,options:o} = row;
  const c = el('div','batch-channel'), name = el('span','batch-channel-name',channel.wave ? channel.label+' · '+signalLabel(channel) : channel.label);
  name.style.setProperty('--line',channel.colors.signal);
  c.append(name);
  const view = stage === 'processing' ? (batch.view === 'motion' ? 'regression' : batch.view) : stage;
  const key = stage === 'perievent' && d.info.channels.length === 1 ? 'perievent:mean' : view+':'+index;
  const plot = (series,title,options) => {
    const box = miniChart(series,title,{...options, row, scaleKey:options?.scaleKey??key, channel:channel.label});
    c.append(box);
    return box;
  };
  const note = message => c.append(el('span','batch-note',message));
  const norm = d.norm?.[index]?.series;
  const normLabel = d.info.motionMethod==='lowess'?'LOWESS Z-score · ':'Corrected Z-score · ';
  const raw = d.raw?.[0]?.series.slice(index*2,index*2+2);
  const q = d.quality?.[index];
  if (stage === 'load'||stage==='slice') {
    if (raw) plot(raw,'Raw signal (AU)',{legend:true,alignTime:true});
  } else if (stage === 'processing') {
    if (batch.view === 'fit' && d.fit) plot(d.fit[index].series, 'Bleaching (AU)', {legend:true});
    if (batch.view === 'motion' && d.motion) {
      const {series,referenceTiming}=d.motion[index];
      const lines = [{...series[0],clock:referenceTiming},series[1]];
      plot(lines,lines[1].name+' · '+(channel.wave ? 'UV' : 'Isosbestic')+' vs. fluorescence',{unit:' AU'});
    }
    if (batch.view === 'norm' && norm) {
      plot([{...norm[0],color:channel.colors.signal},...norm.slice(1)],normLabel+o.percentile+'% baseline · before filter',{legend:norm.length>1});
      const selected=d.info.bandpass_filter;
      if(d.info.photometry_filter?.reason)note('Default filter unavailable · '+d.info.photometry_filter.reason+' Analysis unfiltered.');
      else note(selected?'Analysis filter: '+[selected.low!==null?'≥ '+selected.low:null,selected.high!==null?'≤ '+selected.high:null].filter(Boolean).join(' · ')+' Hz':'Analysis unfiltered');
    }
    if (batch.view === 'filtering' && d.spectra) {
      const s = d.spectra[index], filter = d.info.bandpass_filter;
      const hz = s.frequency == null ? '' : ' · peak '+s.frequency.toFixed(3)+' Hz';
      plot(s.series,'Power (dB/Hz)'+hz,{unit:' Hz'});
      const band = filter ? [filter.low && '≥ '+filter.low,filter.high && '≤ '+filter.high].filter(Boolean).join(' · ')+' Hz' : 'Filter off';
      plot(s.traces,band,{legend:true});
    }
  } else if (stage === 'quality' && q) {
    c.classList.add('batch-qc');
    c.replaceChildren(batchScore(channel,q));
    if (norm) {
      const trace = plot([{...norm[0],color:channel.colors.signal}],
        '', {
          ranges:[...(q.flagged??[]),...qualityReviewRanges(q.score)],
          overlay:d.eventPreview??d.overlay,
          qcPan:{
            durationKey:()=>qcDurationKey(row,index),
            setDuration:value=>{(row.qcDurations??={})[index]=value;},
            window:()=>FPVizBatch.qcWindow(d.info,selectedQCDuration(row,index),row.qcPan?.[index]),
            set:start=>{
              const old=FPVizBatch.qcWindow(d.info,selectedQCDuration(row,index),row.qcPan?.[index]);
              const next=FPVizBatch.qcWindow(d.info,selectedQCDuration(row,index),start);
              if(Math.abs(old.start-next.start)<1e-8)return false;
              (row.qcPan??={})[index]=next.start;return true;
            }
          },
          qcSeries:()=>{const line=FPVizBatch.panTrace(d,index,selectedQCDuration(row,index),row.qcPan?.[index]);return line?[{...line,color:channel.colors.signal}]:[];}
        });
      trace.querySelector('.batch-caption').prepend(name);
    } else {
      c.prepend(name);
      note('Corrected trace unavailable.');
    }
  } else if (stage === 'quality' && raw) {
    plot(raw,'Raw signal · QC pending',{legend:true,alignTime:true});
  } else if (stage === 'peaks' && d.peakPlots) {
    const {count} = d.peaks.channels?.[index] ?? d.peaks;
    const [line,markers] = d.peakPlots[index*2].series;
    plot([{...line,color:channel.colors.signal},markers],count+' peaks · prominence '+d.peaks.prominence+' Z',{peaks:true});
    plot(d.peakPlots[index*2+1].series,'Mean transient',{unit:'s',empty:'No complete peaks'});
    c.classList.add('with-small');
  } else if (stage === 'events') {
    const types = d.info.event_types;
    const counts = (types.length ? types : d.events || []).map(t => t.name+' × '+(t.count ?? t.pulses));
    if (norm && (d.events || types.length)) plot(d.spectra?.[index].traces.slice(-1) || norm,counts.join(' · ')||'No pulses',{overlay:d.overlay});
    else note(counts.join(' · ') || 'No events attached');
  } else if (stage === 'perievent') {
    if (d.means) plot([d.means[index]],d.peri.type+' · '+d.peri.complete+' / '+d.peri.events+' trials',{unit:'s'});
    else note(!d.events && !d.info.movement ? 'No events attached' : !d.info.event_types.length ? 'Define event types first' : 'Choose an event and run alignment');
  } else if (stage === 'export') {
    const items = [d.info.norm && 'Processed', d.peaks && 'Peaks', d.info.event_types.length && 'Events', d.peri && 'Perievent', 'Audit'];
    note(d.errors.length ? 'Review before exporting' : items.filter(Boolean).join('   ·   '));
  }
  if (c.children.length === 1) note(row.state === 'done' ? 'Unavailable' : 'Processing…');
  return c;
}

function recordingName(record) {
  const parts = record.path.split('/');
  const parent = parts.at(-2);
  const generic = /^(fluorescence|photometry|signal)\.csv$/i.test(record.photo.name);
  return generic && parent && !/\.zip$/i.test(parent) ? parent : record.photo.name;
}

function linkTrackingPreview(preview,row) {
  preview.classList.add('tracking-preview-target');
  const button=el('button','tracking-preview-link','›');
  button.type='button';
  button.setAttribute('aria-label','Open tracking: '+row.record.path);
  button.onclick=event=>{
    event.stopPropagation();
    return inspectRecording(row,'tracking');
  };
  preview.append(button);
}
function batchRecordingMeta(row,ready) {
  const {record,index,data,state}=row;
  const qc=stage==='quality';
  const meta=el('div',qc?'batch-meta batch-qc-meta':'batch-meta');
  const path=record.path.split('/'), name=path.pop();
  const title=recordingName(record);
  if(title!==name)path.pop();
  const folder=path.join(' / ');
  const number=String(index+1).padStart(2,'0');
  if(qc) {
    // Archive and recording often share a name. Show one compact identity,
    // while retaining a distinct session name when an archive contains many.
    const stem=value=>value.replace(/\.(zip|csv)$/i,'').toLowerCase();
    const repeated=folder&&stem(path.at(-1))===stem(title);
    const identity=folder?(repeated?folder:folder+' / '+title):title;
    const heading=el('h3','batch-folder batch-filename',number+'   ·   '+identity);
    heading.title=record.path;
    meta.append(heading);
  } else {
    const heading=el('h3','',title);
    heading.title=record.path;
    meta.append(el('div','batch-folder',number+(folder?'   ·   '+folder:'')),heading);
  }
  if(data.info) {
    const duration=['load','quality'].includes(stage)?data.info.raw_last-data.info.raw_first:data.info.duration;
    const {input}=data.info;
    const sampling=formatPeakTime(duration)+'   ·   '+Number(data.info.rate.toFixed(2))+' Hz';
    if(qc) {
      meta.title=record.path+'\n'+sampling+(data.info.event_file?' · '+data.info.event_file:'');
      // The QC review flags and trace markers communicate event availability.
    } else {
      const time=el('span','',sampling+(data.info.event_warning?'   ·   Events ⚠':data.info.event_file?'   ·   Events':''));
      time.title=acquisitionNote(input);
      meta.append(time);
    }
    if(input?.periods.length>1&&['load','quality'].includes(stage)) {
      const periods=el('span','',input.periods.length+' periods'+(qc?'':' · '+formatPeakTime(input.recorded_s)+' recorded'));
      periods.title=(qc?formatPeakTime(input.recorded_s)+' recorded. ':'')+'Longest pause '+formatPeakTime(input.longest_gap_s)+'. Load this recording individually to keep one period.';
      meta.append(periods);
    }
  }
  if(qc&&data.quality?.some(Boolean)) {
    const scores=el('div','batch-score-group');
    data.info.channels.forEach((channel,i)=>{
      if(data.quality[i])scores.append(batchScoreBadge(channel,data.quality[i],data.info.channels.length>1));
    });
    meta.append(scores);
  }
  if(ready&&!qc) {
    const open=el('button','batch-open','Open ›');
    open.setAttribute('aria-label','Open '+record.path);
    meta.append(open);
  } else if(!ready)meta.append(el('span','batch-state',state==='running'?'Processing…':state==='waiting'?'Queued':'Could not load'));
  return meta;
}

function refreshBatchRow(row) {
  if(stage==='slice'&&batch){if(batch.active!==row)refreshSliceRecordingRow(row);return;}
  if (!batch || batch.active) return;
  const {card,record,index,data,state} = row;
  if(openQualityHelp&&card.contains(openQualityHelp.button))hideQualityHelp();
  batchCharts.remove(card);
  const ready = state === 'done' && !!data.info;
  const canOpen = ready && stage !== 'quality';
  card.classList.toggle('is-ready',canOpen);
  card.dataset.state = state;
  card.onclick = canOpen ? () => inspectRecording(row) : null;
  const meta=batchRecordingMeta(row,ready);
  const body = el('div','batch-body');
  if (data.info && (data.raw || state === 'done')) {
    const channels = data.info.channels.map((channel,i) => channelOverview(row,channel,i));
    if(stage==='tracking'){
      const review=data.info.tracking_review, position=data.info.slice?data.trackingRetained:data.raw?.[1];
      const panel=el('div','batch-tracking-review');
      panel.append(position ? miniChart(position.series,data.info.slice?'Retained trajectory':'Original trajectory',{video:true,density:position.density}) : el('div','batch-no-tracking',data.info.slice&&data.info.tracking?'No retained tracking':'No tracking'));
      const summary=el('div','batch-tracking-summary');
      summary.append(el('strong','',review?'Cleanup applied':data.info.tracking?'Ready for review':'No tracking data'));
      if(review)summary.append(el('span','',review.spikes+' flagged · '+review.healed+' healed'+(review.excluded?' · '+review.excluded+' area-excluded':'')),el('span','',review.coverage.toFixed(1)+'% position coverage'));
      else if(data.info.tracking)summary.append(el('span','','Open to calibrate and clean up tracking.'));
      panel.append(summary);body.append(panel);
    } else if (stage === 'load' && data.raw) {
      // Position belongs to the recording, including when it has several fibers.
      const preview = el('div','batch-preview'), signals = el('div','batch-signals');
      signals.append(...channels);
      const position = data.raw[1];
      const tracking = position
        ? miniChart(position.series,data.info.tracking_source === 'embedded' ? 'Position' : 'Tracking (px)',{video:true,density:position.density})
        : el('div','batch-no-tracking','No tracking');
      if(position && ready) linkTrackingPreview(tracking,row);
      preview.append(signals,tracking);
      body.append(preview);
    } else body.append(...channels);
  }
  if (state !== 'done' && !body.children.length) body.append(el('div','batch-placeholder'));
  for (const message of data.errors || []) body.append(el('div','batch-error',message));
  for (const message of data.warnings || []) body.append(el('div','batch-warning',message));
  card.replaceChildren(meta,body);
}

function renderBatch() {
  batchCharts.disconnect();
  updateBatchWorkflow();
  const tools = $('batchStage');
  tools.replaceChildren();
  if (stage === 'processing') {
    const back=el('button','','‹ Pre-Processing overview');back.onclick=()=>go('quality');tools.append(back);
    for (const [key,label] of processingViews) {
      const button = el('button','',label);
      button.setAttribute('aria-pressed',key === batch.view);
      button.onclick = () => { batch.view = key; renderBatch(); };
      tools.append(button);
    }
  }
  const hints = {
    slice:'Open a recording to trim, reject low QC, retain event windows or apply rules to all.',
    tracking: 'QC exclusions are carried into tracking. Open a recording to calibrate and clean it up.',
    processing: 'Open a recording to adjust preprocessing or set a filter for one or all.',
    peaks: 'Open a recording to adjust peak prominence for one or all.',
    events: 'Define events in one recording, then apply its rules to matching files.',
    perievent: 'Run an alignment in one recording, then apply it to matching files.',
    export: 'The ZIP contains separate results for each recording and a summary for all channels.'
  };
  if (hints[stage]) tools.append(el('span','',hints[stage]));
  for (const row of batch.rows) refreshBatchRow(row);
  orderBatchRows();
}

