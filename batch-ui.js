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
  $('batchOverview').hidden = $('batchDetail').hidden = $('loadBatchTools').hidden = true;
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
  return {...structuredClone(loadProcessingOptions),prominence:number('prominence')};
}
function makeBatchRow(record,index,options){
  return {index,record:{...record,id:++nextRecording},state:'waiting',
    options:structuredClone(options),data:{},sliceIncluded:true,scales:new Map(),card:el('article','batch-card')};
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
  resetSliceClock();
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
  return {record: row.record, options:{...row.options}, cache, fullQuality:row.data.fullQuality, includeFullQuality:!exporting, export: exporting, reuseRaw};
}

// Reuse one worker per lane. Browsers without worker support use the same
// engine on the page, yielding between files and using fit workers if available.
function batchLane() {
  let worker;
  if (window.Worker && location.protocol !== 'file:') {
    try {
      worker = new Worker('batch-worker.js?v=0.45.36');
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
      const job=row.sliceDesired&&row.sliceReady?row.sliceDesired:null;
      row.state = 'running';
      refreshBatchRow(row);
      try {
        const request=batchRequest(row);
        if(job){request.options.pendingSliceWorkflow=job.workflow;request.validateSlice=false;}
        const data = await lane.run(request, preview => {
          if (batch !== owner || job) return;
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
        // Only commit the latest requested revision. Other work can finish
        // in the background without replacing the visible, validated slice.
        if(job){
          if(row.sliceDesired===job){
            row.sliceDesired=null;
            if(data.sliceUpdate?.skipped||!data.sliceUpdate||!data.info?.norm){
              row.sliceError=data.sliceUpdate?.reason||(data.errors??[]).join(' · ')||'Could not process this slice.';
              row.sliceRejectedWorkflow=structuredClone(job.workflow);
            }else{
              const {workflow,ranges,startStep,endStep}=data.sliceUpdate;
              row.options={...row.options,ranges,startStep,endStep};
              row.sliceWorkflow=structuredClone(workflow);
              row.data={...data,raw:data.raw??row.data.raw};
              row.sliceUndo=null;row.sliceError=null;row.sliceRejectedWorkflow=null;
            }
          }
        }else{
          row.data={...data,raw:data.raw??row.data.raw};
          row.sliceReady=!!data.info?.norm;
          if(!row.sliceReady)row.sliceDesired=null;
          if(data.sliceUpdate){
            delete row.options.pendingSliceWorkflow;
            if(!data.sliceUpdate.skipped){
              const {workflow,ranges,startStep,endStep}=data.sliceUpdate;
              row.options={...row.options,ranges,startStep,endStep};
              row.sliceWorkflow=structuredClone(workflow);row.sliceUndo=null;row.sliceError=null;row.sliceRejectedWorkflow=null;
            }else{row.sliceError=data.sliceUpdate.reason??'Could not apply this slice.';row.sliceRejectedWorkflow=structuredClone(request.options.pendingSliceWorkflow);}
          }
        }
        if(row.data===data||row.data.info===data.info){
          if(data.fullQuality&&data.info?.norm&&qcFullWindow(row,data)&&qcScoresMatch(data.fullQuality.reports,data.quality))
            row.fullQCDetails={key:data.fullQuality.key,data:compactQCData(data)};
          else if(row.fullQCDetails?.key!==data.fullQuality?.key)delete row.fullQCDetails;
        }
        fpAnalytics.record('import',row.record.photo,data.info);
        if(data.info?.norm || data.quality?.length)fpAnalytics.record('analysis',row.record.photo,data.info);
      } catch (error) {
        if(job){
          if(row.sliceDesired===job){row.sliceDesired=null;row.sliceError=error.message;row.sliceRejectedWorkflow=structuredClone(job.workflow);}
        }else{
          delete row.options.pendingSliceWorkflow;
          row.sliceDesired=null;row.sliceReady=false;
          row.data = {errors: [error.message], warnings: []};
        }
      }
      if(job&&row.sliceDesired&&JSON.stringify(row.sliceDesired.workflow)===JSON.stringify(row.sliceWorkflow??workflowFromRanges(row.options.ranges))){
        row.sliceDesired=null;row.sliceError=null;row.sliceRejectedWorkflow=null;
      }
      row.state = row.sliceDesired&&row.sliceReady?'waiting':'done';
      if (batch !== owner) return;
      refreshBatchRow(row);
      if(stage==='slice'&&(job&&row===batchSliceTargets()[0])&&!batch.sliceSliderDragging)syncBatchSliceFields();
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
  const rows = batchStageRows().slice();
  const mode = $('batchSort').value;
  if (mode === 'name') rows.sort((a,b) => a.record.path.localeCompare(b.record.path, undefined, {numeric:true}));
  if (mode === 'flags') rows.sort((a,b) => flagCount(b) - flagCount(a));
  if (mode === 'low' || mode === 'high') {
    const sign = mode === 'low' ? 1 : -1;
    const rank = row => {
      if(row.sliceError)return Infinity;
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
    if (!rows.length) container.append(el('div','empty','No recordings included. Return to Slice Data to include recordings.'));
  }
  batch.visible = rows;
  updateReportButton();
  $('batchHeading').textContent = (rows.length === batch.rows.length ? '' : rows.length+' of ')+batch.rows.length+(batch.rows.length===1?' recording':' recordings')+(stage==='load'?' loaded':'');
}
$('batchSort').onchange = orderBatchRows;
function navigable() {
  return batch.visible.filter(r => batchRowVisible(r) && r.state === 'done' && r.data.info && !r.sliceError);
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
  $("batchReportTools").hidden = stage !== "export";
  $("batchCSV").hidden = $("batchZIP").hidden = stage !== "export";
  const included=batchIncludedRows();
  button.disabled = busy || !included.length || included.some(row => row.state !== "done");
  $("batchQCPlot").disabled = busy || !included.length;
}
function updateBatchWorkflow() {
  const holder=$('batchProcessingWorkflow'),visible=stage==='quality'&&!batch.active&&batchIncludedRows().length>0;
  holder.hidden=!visible;
  if(!visible)return;
  // All loaded recordings use the same requested settings. Choose the
  // longest ready recording for the fit-window controls, but show the
  // requested filter rather than a recording-specific fallback.
  const ready=batchIncludedRows().filter(row=>row.state==='done'&&row.data.info&&!row.sliceError);
  const source=ready.reduce((a,row)=>!a||row.data.info.duration>a.data.info.duration?row:a,null);
  const options=canonicalProcessing((source??batchIncludedRows()[0])?.options??{});
  const key=JSON.stringify([source?.record.id,options]);
  if(holder.dataset.workflowKey===key)return;
  if(openQualityHelp&&holder.contains(openQualityHelp.button))hideQualityHelp();
  holder.dataset.workflowKey=key;
  holder.replaceChildren(processingSchematic(null,options,source?step=>adjustProcessing(source,step):null,true));
}
function mountBatchOverview(){
  const overview=$('batchOverview'),loadTools=$('loadBatchTools'),toolbar=$('batchToolbar'),meter=$('batchMeter');
  const loadOverview=stage==='load'&&!batch.active;
  loadTools.hidden=!loadOverview;
  if(loadOverview){
    if(toolbar.parentElement!==loadTools)loadTools.append(toolbar,meter);
  }else if(toolbar.parentElement===loadTools)overview.prepend(toolbar,meter);
  if(stage==='load'){
    const holder=$('loadPreviews');
    if(overview.parentElement!==holder)holder.append(overview);
  }else if(overview.parentElement===$('loadPreviews'))$('plotArea').after(overview);
}
function updateBatchControls() {
  mountBatchOverview();
  const {active,paused} = batch, rows=batchStageRows();
  const finished = rows.filter(r => r.state === 'done');
  const done = finished.length === rows.length;
  const problems = finished.filter(row => row.data.errors?.length||row.sliceError).length;
  if(batch.rows.every(row=>row.state==='done')&&batch.sliceRuleBatch){
    const targets=batch.sliceRuleBatch;batch.sliceRuleBatch=null;
    const skipped=targets.filter(row=>row.data.sliceUpdate?.skipped||!row.data.sliceUpdate).length;
    batch.sliceBatchResult='Slice rules applied to '+(targets.length-skipped)+' / '+targets.length+' recordings.'+(skipped?' '+skipped+' kept their previous selection or need review. See recording notes.':'');
    if(stage!=='slice')status(batch.sliceBatchResult,skipped?'warn':'ok');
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
  const included=batchIncludedRows();
  $('batchCSV').disabled = $('batchZIP').disabled = busy || !included.length || included.some(row=>row.state!=='done');
  updateReportButton();
  const qcPlotWait=batch.qcPlotWait;
  if(qcPlotWait&&!qcPlotWait.update()&&batch.qcPlotWait===qcPlotWait)batch.qcPlotWait=null;
  $('batchZIP').title = 'Included recordings';
  const stacked=stage==='slice';
  $('batchOverview').hidden = !!active||stacked;
  $('batchDetail').hidden = !active||stacked;
  // Keep progress below the traces, out of the toolbar's layout. No completed-result banner.
  // Per-file warning markers retain any failed-slice details.
  $('sliceBatchHead').hidden=!stacked||done;
  $('sliceBatchProgress').textContent=done?'':message;
  $('sliceBatchPause').hidden=done;
  $('sliceBatchPause').textContent=paused?'Resume':'Pause';
  document.querySelector('main').classList.toggle('batch-mode', !active);
  updateBatchWorkflow();updateLoadWorkflow();
  if(stacked){refreshBatchSliceEventOptions();updateBatchSliceScale();updateBatchAutoSliceControls();return;}
  if (!active) return;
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
  if(row.attachmentsChanged)delete row.fullQCDetails;
  row.options = structuredClone(options);
  row.data = {cache:row.data.cache, info:row.data.info, raw:row.data.raw, fullQuality:row.data.fullQuality};
  row.sliceReady=false;row.state = 'waiting';
}
function saveDetail(processingSettings=null,startWorkers=true) {
  if (!batch.active) return;
  const row = batch.active, options = {...detailOptions(),...(processingSettings??{})};
  row.sliceUndo=qualityUndo;
  row.sliceWorkflow=structuredClone(appliedSliceWorkflow);
  if (JSON.stringify(options) !== batch.initial || row.attachmentsChanged) {
    enqueueRecord(row, options);
    row.attachmentsChanged = false;
  }
  batch.active = null;
  clearTimeout(peakRunTimer);
  peakRunPending = false;
  if(startWorkers)pumpBatch();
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
  window.scrollTo(0, stage==='slice'?0:batch.scroll);
}
// Shared sidebar, one full interactive engine, many compact previews.
const sliceColorsDark=['#66dabc','#8ab4ff','#f4bc70','#c3a5ff','#f48ea8','#8cda75','#79d5e9','#f0a0e9','#d5d68a','#f39b7f'];
const sliceColorsLight=['#137b62','#315fc2','#a96002','#7550b4','#b72f57','#477c27','#087c95','#9c3197','#757900','#a84c2c'];
function sliceTraceColor(index,light=document.documentElement.dataset.theme==='light'){
  const palette=light?sliceColorsLight:sliceColorsDark;
  return palette[index%palette.length];
}
function resetSliceRecordingList(){
  const list=$('sliceRecordingList');
  batchCharts.remove(list);list.replaceChildren();list.hidden=true;
  $('qcExclusions').hidden=false;$('sliceBatchHead').hidden=true;$('sliceSortLabel').hidden=true;
  $('sliceInspect').hidden=false;
  $('sliceInspectButton').textContent='Inspect selected trace';
}
function batchSliceDuration(){
  return Math.max(1,...batch.rows.map(r=>Math.max(0,(r.data.info?.raw_last??0)-sliceClockOrigin(r.data.info))));
}
function updateBatchSliceScale(){
  const list=$('sliceRecordingList');
  if(!batch||list.hidden)return;
  const duration=batchSliceDuration();
  const view=sliceOverviewView(duration,batch.sliceWindowSpan??null,batch.sliceWindowStart??0);
  batch.sliceWindowStart=view.start;
  const key=JSON.stringify([duration,view.start,view.end,sliceRezero]),durationChanged=list.dataset.duration!==String(duration);
  if(list.dataset.view===key)return;
  list.dataset.duration=duration;list.dataset.view=key;
  const axis=$('sliceBatchAxis');
  if(axis)axis.replaceChildren(...sliceTimeTicks(view).map(tick=>{
    const label=el('span','',tick.label);
    label.style.left=100*tick.fraction+'%';
    if(tick.fraction<.001)label.classList.add('first');
    if(tick.fraction>.999)label.classList.add('last');
    return label;
  }));
  const caption=$('sliceBatchAxisCaption');if(caption)caption.textContent=(sliceRezero?'Auto-zeroed time (':'Time (')+sliceAxisUnit(view).label+')';
  for(const row of batch.rows)if(!updateCompactSliceViewport(row,view))refreshSliceRecordingRow(row);
  if(durationChanged&&!batch.sliceSliderDragging)syncBatchSliceFields();
  refreshSliceViewToolbar();
}
// Sort the presentation only: source rows retain their identity, input
// order, editing focus, inclusion, and undo/redo history.
function sliceLowestQuality(quality){
  const values=(quality??[]).map(q=>q.score?.value).filter(Number.isFinite);
  return values.length?Math.min(...values):null;
}
function sliceRetentionPercent(row){
  if(row.sliceError)return /no (matching source events|eligible event data)/i.test(row.sliceError)?0:null;
  const data=row.data,info=data.info;
  return info?.norm&&data.slicePreview?.plots?.length&&info.raw_n>0?100*info.n/info.raw_n:null;
}
function sortedSliceRows(rows,mode='input'){
  if(mode==='input')return rows.slice();
  if(mode==='name')return rows.slice().sort((a,b)=>recordingName(a.record).localeCompare(recordingName(b.record),undefined,{numeric:true,sensitivity:'base'}));
  if(mode==='included')return rows.slice().sort((a,b)=>Number(a.sliceIncluded===false)-Number(b.sliceIncluded===false));
  const [metric,direction]=mode.split('-'),sign=direction==='asc'?1:-1;
  const value=row=>{
    if(row.sliceIncluded===false)return null;
    if(metric==='full')return sliceLowestQuality(row.data.fullQuality?.reports);
    if(metric==='slice')return row.sliceError?null:sliceLowestQuality(row.data.quality);
    if(metric==='kept')return sliceRetentionPercent(row);
    return null;
  };
  return rows.map(row=>({row,value:value(row)})).sort((a,b)=>{
    const av=Number.isFinite(a.value),bv=Number.isFinite(b.value);
    return av&&bv?sign*(a.value-b.value):Number(bv)-Number(av);
  }).map(entry=>entry.row);
}
function orderSliceRows(){
  if(!batch||stage!=='slice')return;
  const pane=$('sliceTraceScroll');
  if(!pane||batch.rows.some(row=>row.sliceDragCanvas?.isConnected||row.slicePanCanvas?.isConnected))return;
  const cards=sortedSliceRows(batch.rows,batch.sliceSort).map(row=>row.sliceCard);
  // Move existing rows only when necessary, never recreate a canvas when
  // a sort or background QC result changes its place.
  for(let i=0;i<cards.length;i++)if(pane.children[i]!==cards[i])pane.insertBefore(cards[i],pane.children[i]??null);
}
$('sliceSort').onchange=()=>{
  if(!batch)return;
  batch.sliceSort=$('sliceSort').value;
  orderSliceRows();
  const pane=$('sliceTraceScroll');if(pane)pane.scrollTop=0;
};
function renderBatchSliceList(){
  batchCharts.disconnect();
  const list=$('sliceRecordingList');
  list.replaceChildren();list.hidden=false;delete list.dataset.duration;delete list.dataset.view;
  list.style.setProperty('--slice-rows',Math.min(batch.rows.length,10));
  $('qcExclusions').hidden=false;
  $('sliceInspect').hidden=true;
  $('sliceSelectAllLabel').hidden=false;
  $('sliceSortLabel').hidden=false;$('sliceSort').value=batch.sliceSort??'input';
  syncBatchSliceFields();
  const columns=el('div','slice-score-columns');
  for(const label of ['Full','Slice','Kept'])columns.append(el('span','',label));
  list.append(columns);
  const pane=el('div','slice-trace-scroll');pane.id='sliceTraceScroll';pane.tabIndex=0;
  pane.setAttribute('role','region');pane.setAttribute('aria-label','Recording traces');
  for(const row of sortedSliceRows(batch.rows,batch.sliceSort)){
    row.sliceCard=el('div','slice-recording');
    pane.append(row.sliceCard);
  }
  list.append(pane);
  const axisWrap=el('div','slice-axis-wrap');
  const axis=el('div','slice-batch-axis');axis.id='sliceBatchAxis';axisWrap.append(axis);
  const caption=el('div','slice-overview-caption');caption.id='sliceBatchAxisCaption';axisWrap.append(caption);
  list.append(axisWrap);
  updateBatchSliceScale();updateBatchAutoSliceControls();
}
function slicePreviewClock(info,rezero=false,origin=rezero?sliceDisplayOrigin(info,true):info.raw_first){
  const first=info.raw_first,last=info.raw_last;
  const intervals=info.slice?.periods?.map(({start_s,end_s})=>({start:start_s,end:end_s}))??[{start:first,end:last}];
  const excluded=[];let end=first;
  for(const interval of intervals){
    if(interval.start>end)excluded.push({mode:'exclude',start:end,end:interval.start});
    end=interval.end;
  }
  if(end<last)excluded.push({mode:'exclude',start:end,end:last});
  return {first,last,origin,intervals,excluded};
}
function batchSliceTargets(){
  const focus=batch.sliceEditRow;
  return focus&&batch.rows.includes(focus)?[focus]:batchIncludedRows();
}
function batchIncludedRows(){return batch.rows.filter(row=>row.sliceIncluded!==false);}
function batchRowVisible(row){return stage==='load'||stage==='slice'||row.sliceIncluded!==false;}
function batchStageRows(){return stage==='load'||stage==='slice'?batch.rows:batchIncludedRows();}
function rowSliceWorkflow(row){return structuredClone(row.sliceDesired?.workflow??row.sliceRejectedWorkflow??row.sliceWorkflow??workflowFromRanges(row.options.ranges));}
function syncBatchSliceFields(){
  const row=batchSliceTargets()[0]??batch.rows[0];
  sliceWorkflow=row?{...emptySliceWorkflow(),...rowSliceWorkflow(row)}:emptySliceWorkflow();
  syncWorkflowFields();
}
function updateBatchAutoSliceControls(){
  if(!batch||stage!=='slice')return;
  const targets=batchSliceTargets(),included=batchIncludedRows(),enabled=targets.length>0&&sliceTrimDuration()>0&&!busy;
  $('qcExclusions').classList.add('auto-batch-slice');
  $('sliceSelectAllLabel').hidden=false;
  $('sliceSelectAll').disabled=busy||!batch.rows.length;
  $('sliceSelectAll').checked=included.length===batch.rows.length;
  $('sliceSelectAll').indeterminate=included.length>0&&included.length<batch.rows.length;
  const scope=$('sliceEditScope'),focus=batch.sliceEditRow;
  scope.hidden=!focus;scope.disabled=busy;
  if(focus){scope.textContent='Edit all included';scope.title='Editing '+focus.record.path+' only. Return to shared editing.';}
  $('sliceDraftStatus').textContent='';
  $('sliceCalc').textContent='';
  $('sliceBadgeContext').hidden=true;$('sliceManualActions').hidden=true;$('sliceEventResult').hidden=true;
  $('applySlice').hidden=$('applySliceAll').hidden=true;
  $('undoSlice').hidden=false;$('undoSlice').disabled=busy||!batch.sliceUndoStack?.length;
  $('undoSlice').textContent='↶ Undo';$('redoSlice').disabled=busy||!batch.sliceRedoStack?.length;
  for(const id of ['sliceAllData','sliceTrimStart','sliceTrimEnd','sliceTrimLow','sliceTrimHigh','sliceTrimEnabled','sliceTrimToView','sliceEventEnabled','sliceEventChannel','sliceEventWindow'])$(id).disabled=!enabled;
  const rules=targets.map(rowSliceWorkflow);
  function controlState(id,check){
    const yes=rules.some(check),all=rules.length>0&&rules.every(check);
    $(id).checked=all;$(id).indeterminate=yes&&!all;
    return {all,mixed:yes&&!all};
  }
  $('sliceAllData').disabled=!enabled||rules.every(sliceWorkflowIsFull)&&!targets.some(row=>row.sliceError);
  const states=[[0,{all:false,mixed:false}],[1,controlState('sliceTrimEnabled',sliceTrimActive)],[3,controlState('sliceEventEnabled',r=>!!r.events)]];
  states.forEach(([i,{all,mixed}])=>{
    $('sliceStep'+i).classList.toggle('active',all);
    $('sliceStep'+i).classList.toggle('mixed',mixed);
  });
  for(const i of [1,3])reflectSliceRuleCard(i);
  $('sliceAutoZoom').checked=sliceAutoZoomEnabled;$('sliceAutoZoom').disabled=!batch.rows.length;
  flushBatchSliceAutoZoom();
  orderSliceRows();
  refreshSliceViewToolbar();
}
function refreshSliceSelectionAppearance(){
  for(const row of batch.rows){
    const included=row.sliceIncluded!==false,focused=batch.sliceEditRow===row;
    const check=row.sliceCard?.querySelector('.slice-recording-check');
    if(check)check.checked=included;
    row.sliceCard?.classList.toggle('selected',focused);
    row.sliceCard?.classList.toggle('slice-unchecked',!included);
    row.sliceCard?.querySelector('.slice-recording-name')?.setAttribute('aria-pressed',String(focused));
  }
}
function selectSliceTargets(rows){
  const selected=new Set(rows),changed=batch.rows.some(row=>(row.sliceIncluded!==false)!==selected.has(row));
  for(const row of batch.rows)row.sliceIncluded=selected.has(row);
  batch.sliceEditRow=null;
  // Changing inclusion refits the included recordings only. With none
  // included, keep the current viewport and cancel any pending refit.
  if(changed){
    batch.sliceAutoZoomPending=null;
    requestBatchSliceAutoZoom(batchIncludedRows());
  }
  syncBatchSliceFields();updateBatchAutoSliceControls();refreshSliceSelectionAppearance();
}
$('sliceSelectAll').onchange=()=>selectSliceTargets($('sliceSelectAll').checked?batch.rows:[]);
function editSliceRecording(row){
  if(busy)return;
  batch.sliceEditRow=batch.sliceEditRow===row?null:row;
  syncBatchSliceFields();updateBatchAutoSliceControls();refreshSliceSelectionAppearance();
}
$('sliceEditScope').onclick=()=>editSliceRecording(batch.sliceEditRow);
function queueSliceWorkflow(row,workflow){
  const applied=row.sliceWorkflow??workflowFromRanges(row.options.ranges);
  if(row.sliceReady&&row.state!=='running'&&JSON.stringify(applied)===JSON.stringify(workflow)){
    row.sliceDesired=null;row.sliceError=null;row.sliceRejectedWorkflow=null;row.state='done';return;
  }
  row.sliceDesired={workflow:structuredClone(workflow)};
  if(row.state==='done'){if(!row.sliceReady){row.sliceDesired=null;return;}row.state='waiting';}
}
// Compare committed sample bounds of included recordings only. A drag
// removing an interior artifact keeps the viewport; a changed outer edge
// refits it only once all affected workers have completed.
function batchSliceExtentRecords(){
  return batchIncludedRows().filter(row=>row.sliceReady&&!row.sliceError).map(row=>row.data?.info).filter(Boolean);
}
function flushBatchSliceAutoZoom(){
  const pending=batch.sliceAutoZoomPending;
  if(!sliceAutoZoomEnabled||!pending||busy||!pending.every(row=>row.state==='done'&&!row.sliceDesired))return;
  batch.sliceAutoZoomPending=null;
  const records=batchSliceExtentRecords();
  if(records.length&&(pending.extentBefore===undefined||sliceExtentChanged(pending.extentBefore,sliceRetainedExtent(records,sliceRezero,sliceClockOrigin))))zoomToRetainedSlice(records);
}
function requestBatchSliceAutoZoom(rows,extentOnly=false){
  if(!sliceAutoZoomEnabled||!rows.some(row=>row.sliceIncluded!==false))return;
  if(extentOnly&&batch.sliceAutoZoomPending)return; // preserve earlier request/baseline
  const pending=batchIncludedRows();
  if(extentOnly)pending.extentBefore=sliceRetainedExtent(batchSliceExtentRecords(),sliceRezero,sliceClockOrigin);
  batch.sliceAutoZoomPending=pending;
}
function finishBatchSliceEdit(changes,zoomRows=null){
  if(!changes.length){syncBatchSliceFields();updateBatchAutoSliceControls();return;}
  for(const {row,after} of changes)queueSliceWorkflow(row,after);
  if(zoomRows)requestBatchSliceAutoZoom(zoomRows);
  else {changes.extentAutoZoom=true;requestBatchSliceAutoZoom(changes.map(change=>change.row),true);}
  (batch.sliceUndoStack??=[]).push(changes);
  if(batch.sliceUndoStack.length>30)batch.sliceUndoStack.shift();
  batch.sliceRedoStack=[];
  syncBatchSliceFields();
  for(const {row} of changes)refreshSliceRecordingRow(row);
  updateBatchControls();pumpBatch();
}
function editBatchSliceWorkflow(edit,kind,trimBounds=null){
  const targets=batchSliceTargets();
  if(!targets.length)return;
  const before=structuredClone(sliceWorkflow),trimDuration=trimBounds?sliceTrimDuration():null;edit();
  const fields=kind==='trim'?['trimStart','trimEnd','trimStop','legacyKeep','trimEnabled']:
    kind==='trimEnabled'?['trimEnabled']:
    kind==='autoArtifact'||kind==='events'||kind==='artifacts'?[kind]:
    Object.keys(sliceWorkflow).filter(key=>JSON.stringify(before[key])!==JSON.stringify(sliceWorkflow[key]));
  // Patch the changed rule only; other rules and individual artifacts
  // remain per recording even when a common operation is applied.
  const changes=targets.filter(row=>row.state!=='done'||row.sliceReady).map(row=>{
    const prior=rowSliceWorkflow(row),after=kind==='reset'?emptySliceWorkflow():{...prior};
    if(kind==='trim'&&trimBounds){
      const record=row.data?.info;
      return {row,before:prior,after:trimWorkflowForClock(prior,record,sliceClockOrigin(record),...trimBounds,trimDuration)};
    }
    if(kind!=='reset')for(const key of fields)after[key]=structuredClone(sliceWorkflow[key]);
    return {row,before:prior,after};
  }).filter(({before,after})=>JSON.stringify(before)!==JSON.stringify(after));
  finishBatchSliceEdit(changes,kind==='artifacts'?null:targets);
}
function batchSliceHistory(redo){
  const from=redo?batch.sliceRedoStack:batch.sliceUndoStack;
  if(!from?.length)return;
  const changes=from.pop();
  const to=redo?(batch.sliceUndoStack??=[]):(batch.sliceRedoStack??=[]);
  to.push(changes);
  for(const change of changes)queueSliceWorkflow(change.row,redo?change.after:change.before);
  requestBatchSliceAutoZoom(changes.map(change=>change.row),!!changes.extentAutoZoom);
  syncBatchSliceFields();
  for(const {row} of changes)refreshSliceRecordingRow(row);
  updateBatchControls();pumpBatch();
}
function addBatchSliceArtifact(row,start,end){
  // Manual rejection is local to the dragged row, not the sidebar's
  // shared selection. In particular, keep all checkbox states unchanged.
  if(!batch?.rows.includes(row)||!row.sliceReady||![start,end].every(Number.isFinite))return false;
  const {raw_first,raw_last}=row.data.info;
  start=Math.max(raw_first,start);end=Math.min(raw_last,end);
  if(!(end>start))return false;
  const before=rowSliceWorkflow(row);
  if(before.artifacts?.some(r=>r.start<=start&&r.end>=end))return false;
  const after={...before,artifacts:[...(before.artifacts??[]),{start,end}]};
  finishBatchSliceEdit([{row,before,after}]);
  return true;
}
function compactSliceTime(clientX,left,width,clock,view){
  if(!(width>0))return NaN;
  return Math.max(clock.first,Math.min(clock.last,(clock.origin??clock.first)+view.start+Math.max(0,Math.min(1,(clientX-left)/width))*view.span));
}
function compactSliceFraction(time,clock,view){
  return 100*Math.max(0,Math.min(1,(time-(clock.origin??clock.first)-view.start)/view.span));
}
function placeCompactSliceMark(mark,start,end,clock,view){
  const a=compactSliceFraction(Math.min(start,end),clock,view),b=compactSliceFraction(Math.max(start,end),clock,view);
  mark.style.left=a+'%';mark.style.width=(b-a)+'%';
  return b>a;
}
function refreshBatchSliceEventOptions(activeGroups=[]){
  const picker=$('sliceEventChannel'),names=new Set(activeGroups.map(g=>g.name));
  for(const row of batch.rows)for(const g of row.data.slicePreview?.events??[])names.add(g.name);
  const selected=sliceWorkflow.events?.channels?.[0]??picker.value;
  if(selected)names.add(selected);
  const options=['',...names];
  if(Array.from(picker.options,o=>o.value).join('|')===options.join('|'))return;
  picker.replaceChildren(new Option('All events',''),...Array.from(names,name=>new Option(name,name)));
  picker.value=selected;
}
function drawCompactSlice(canvas,preview,clock,view,color,eventChannels=null,showEvents=true){
  const w=canvas.clientWidth,h=canvas.clientHeight;
  if(w<20||h<8||!(view.span>0))return;
  const ratio=Math.min(2,window.devicePixelRatio||1);
  canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
  const ctx=canvas.getContext('2d');if(!ctx)return;
  ctx.scale(ratio,ratio);
  const origin=clock.origin??clock.first;
  const X=t=>w*(t-origin-view.start)/view.span;
  const visible=[origin+view.start,origin+view.end];
  // All lanes share the same grid, even when a recording ends earlier.
  ctx.strokeStyle=getComputedStyle(canvas).getPropertyValue('--border');ctx.globalAlpha=.42;
  for(const tick of sliceTimeTicks(view)){const x=tick.fraction*w;ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,h);ctx.stroke();}
  const left=Math.max(0,X(clock.first)),right=Math.min(w,X(clock.last));
  if(!(right>left))return;
  ctx.save();ctx.beginPath();ctx.rect(left,0,right-left,h);ctx.clip();
  ctx.fillStyle='#ef766f';ctx.globalAlpha=.16;
  for(const {start,end} of clock.excluded)ctx.fillRect(X(start),0,X(end)-X(start),h);
  if(showEvents){
    ctx.globalAlpha=.78;ctx.fillStyle='#ff9229';ctx.beginPath();
    for(const t of sliceRetainedEventTimes(preview.events,clock.intervals,eventChannels,visible))ctx.rect(X(t)-.65,0,1.3,h);
    ctx.fill();
  }
  const series=preview.plots.flatMap(p=>p.series);
  const [lo,hi]=FPVizEngine.traceRange(series,'auto')??[-5,15];
  canvas.sliceCursorSeries=series[0];
  const Y=v=>Math.max(1,Math.min(h-1,h-2-(h-4)*(v-lo)/(hi-lo)));
  ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=.8;
  series.forEach((s,index)=>{
    ctx.globalAlpha=index===0?.93:.52;
    const env=s.envelope;
    if(env){
      // The source's bounded envelope preserves spikes and run IDs. Do not
      // draw between bins separated by a cut or acquisition gap.
      const {low,high,first,last,firstRun,lastRun}=env,step=(env.end-env.start)/Math.max(1,low.length-1);
      let prev=null;ctx.beginPath();
      const firstBin=Math.max(0,Math.floor((visible[0]-env.start)/step)-1),lastBin=Math.min(low.length-1,Math.ceil((visible[1]-env.start)/step)+1);
      for(let i=firstBin;i<=lastBin;i++){
        if(!(low[i]<=high[i])){prev=null;continue;}
        const x=X(env.start+i*step);
        ctx.moveTo(x,Y(low[i]));ctx.lineTo(x,Y(high[i]));
        if(prev&&firstRun?.[i]===prev.run){ctx.moveTo(prev.x,Y(prev.y));ctx.lineTo(x,Y(first[i]));}
        prev=lastRun?.[i]?{x,y:last[i],run:lastRun[i]}:null;
      }
      ctx.stroke();
    }else{
      let open=false;ctx.beginPath();
      for(let i=0;i<s.x.length;i++){
        if(!Number.isFinite(s.x[i])||!Number.isFinite(s.y[i])){open=false;continue;}
        if(!open){ctx.moveTo(X(s.x[i]),Y(s.y[i]));open=true;}
        else ctx.lineTo(X(s.x[i]),Y(s.y[i]));
      }
      ctx.stroke();
    }
  });
  ctx.restore();
}
function compactSliceCoordinates(clientX,rect,clock,view,series){
  if(!(rect.width>0))return {x:null,y:null};
  const f=(clientX-rect.left)/rect.width;
  if(f<0||f>1)return {x:null,y:null};
  const origin=clock.origin??clock.first,visible=[origin+view.start,origin+view.end];
  const sample=nearestSliceSample(series,visible[0]+f*view.span,clock.intervals,visible);
  return sample?{x:sample.x-origin,y:sample.y}:{x:null,y:null};
}
function attachCompactSliceDrag(canvas,body,row,clock,view){
  let drag=null;
  const time=e=>{
    const rect=canvas.getBoundingClientRect();
    return compactSliceTime(e.clientX,rect.left,rect.width,clock,view);
  };
  function finish(e,commit){
    if(drag?.id!==e.pointerId)return;
    const {start,x,mark}=drag;drag=null;mark.remove();
    const needsRefresh=row.sliceDragRefresh;
    delete row.sliceDragCanvas;delete row.sliceDragRefresh;
    const moved=Math.abs(x-e.clientX)>=4,end=time(e);
    if(commit&&!busy&&row.sliceReady&&batch?.rows.includes(row)&&canvas.isConnected){
      if(moved){
        if(addBatchSliceArtifact(row,Math.min(start,end),Math.max(start,end)))return;
      }else editSliceRecording(row);
    }
    if(needsRefresh)refreshSliceRecordingRow(row);
    if(batch&&stage==='slice')orderSliceRows();
  }
  canvas.onpointerdown=e=>{
    if(busy||!row.sliceReady||e.pointerType==='touch'||e.button!==0||!e.isPrimary||drag)return;
    const rect=canvas.getBoundingClientRect();
    const original=(clock.origin??clock.first)+view.start+(e.clientX-rect.left)/rect.width*view.span;
    if(!Number.isFinite(original)||original<clock.first||original>clock.last)return;
    const mark=el('span','slice-compact-drag');body.append(mark);
    const start=time(e);
    placeCompactSliceMark(mark,start,start,clock,view);
    drag={id:e.pointerId,x:e.clientX,start,mark};
    row.sliceDragCanvas=canvas;canvas.setPointerCapture(e.pointerId);e.preventDefault();
  };
  canvas.onpointermove=e=>{
    if(e.pointerType!=='touch'&&canvas.sliceCursorSeries){const {x,y}=compactSliceCoordinates(e.clientX,canvas.getBoundingClientRect(),clock,view,canvas.sliceCursorSeries);updateSliceCursor(x,y,view,sliceTraceColor(row.index));}
    if(drag?.id!==e.pointerId)return;
    placeCompactSliceMark(drag.mark,drag.start,time(e),clock,view);
  };
  canvas.onpointerleave=()=>{if(!drag)updateSliceCursor();};
  canvas.onpointerup=e=>finish(e,true);
  canvas.onpointercancel=canvas.onlostpointercapture=e=>finish(e,false);
}
function updateCompactSliceViewport(row,view){
  const state=row.sliceViewport;
  if(!state?.canvas.isConnected)return false;
  if(row.sliceDragCanvas?.isConnected){row.sliceDragRefresh=true;return true;}
  if(!row.slicePanCanvas&&(state.data!==row.data||state.clock.origin!==sliceClockOrigin(row.data.info)))return false;
  Object.assign(state.view,view);
  for(const {mark,start,end} of state.marks)mark.hidden=!placeCompactSliceMark(mark,start,end,state.clock,state.view);
  if(state.canvas.width&&state.canvas.height)state.canvas.draw?.();
  return true;
}
function refreshSliceRecordingRow(row){
  const card=row.sliceCard;
  if(!card?.isConnected||stage!=='slice'||!batch)return;
  // A background worker must not replace the pointer-captured canvas
  // while a manual drag is in progress. Refresh after release instead.
  if(row.sliceDragCanvas?.isConnected||row.slicePanCanvas?.isConnected){row.sliceDragRefresh=true;return;}
  delete row.sliceViewport;
  const {data,state}=row,ready=!!data.info?.norm&&!!data.slicePreview?.plots?.length;
  const checked=row.sliceIncluded!==false,active=batch.sliceEditRow===row;
  const view=sliceOverviewView(batchSliceDuration(),batch.sliceWindowSpan??null,batch.sliceWindowStart??0),color=sliceTraceColor(row.index);
  batchCharts.remove(card);
  card.classList.toggle('selected',active);card.classList.toggle('slice-unchecked',!checked);
  card.style.setProperty('--slice-trace-color',color);
  const title=el('div','slice-recording-title');
  const head=el('div','slice-recording-head'),check=el('input','slice-recording-check');
  check.type='checkbox';check.checked=checked;check.setAttribute('aria-label','Include '+row.record.path+' in analysis');
  check.onchange=()=>selectSliceTargets(batch.rows.filter(r=>r===row?check.checked:r.sliceIncluded!==false));
  const name=el('button','slice-recording-name',recordingName(row.record));
  name.type='button';name.title=row.record.path+' · Click to edit only this recording; click again to edit all included.';name.disabled=!ready;
  name.setAttribute('aria-label','Edit only '+row.record.path);name.setAttribute('aria-pressed',String(active));
  name.onclick=()=>editSliceRecording(row);head.append(name);
  const scores=el('div','slice-recording-scores');
  const blocked=!!row.sliceError,emptyEvent=blocked&&/no (matching source events|eligible event data)/i.test(row.sliceError);
  for(const [label,quality] of [['Full',data.fullQuality?.reports],['Slice',blocked?null:data.quality]]){
    const value=sliceLowestQuality(quality);
    const detail=quality?.length>1?'Lowest channel · '+quality.map(q=>q.id+': '+(q.score?.value??'unscored')).join(' · '):'';
    scores.append(sliceQCBadge(label,value,detail,false,quality?.length?()=>openBatchSliceQC(row,label):null));
  }
  const percent=sliceRetentionPercent(row);
  scores.append(sliceRetention(percent));
  const excluded=el('span','slice-excluded-label','Excluded');excluded.title='Not included in analysis or exports';scores.append(excluded);
  const pending=!!row.sliceDesired;
  const notes=[...(data.errors??[]),...(data.warnings??[]),...(blocked?['Excluded from analysis: '+row.sliceError]:[])];
  if(pending||!ready||blocked||notes.length){
    const label=el('span','slice-recording-meta',pending?'Updating…':blocked?'⚠':ready?'⚠':state==='running'?'Processing…':state==='waiting'?'Queued':'Unavailable');
    if(notes.length)label.title=notes.join('\n');
    scores.append(label);
  }
  if(pending)scores.title='Showing the last completed QC while the new slice is processing.';
  title.append(check,scores);
  const body=el('div','slice-recording-body');
  if(blocked){
    body.classList.add('slice-blocked');
    const reason=el('span','slice-compact-empty',pending?'Updating…':emptyEvent?'No eligible events — excluded':'Slice not applied — excluded');
    reason.title=row.sliceError;body.append(reason);
  }else if(ready&&data.info.raw_last>data.info.raw_first){
    const clock=slicePreviewClock(data.info,sliceRezero,sliceClockOrigin(data.info)),canvas=el('canvas','slice-compact-canvas');
    canvas.setAttribute('role','img');
    canvas.setAttribute('aria-label','Processed Z-score and retained events: '+row.record.path);
    canvas.setAttribute('aria-description','Mouse drag removes data from this recording only. Swipe, scroll horizontally, or use the left and right arrow keys to pan all traces. Click to edit only this recording.');
    canvas.draw=()=>drawCompactSlice(canvas,data.slicePreview,clock,view,sliceTraceColor(row.index),row.sliceWorkflow?.events?.channels,sliceEventsVisible);
    attachCompactSliceDrag(canvas,body,row,clock,view);
    attachSliceNavigation(canvas,()=>canvas.getBoundingClientRect(),()=>{row.slicePanCanvas=canvas;},tap=>{
      delete row.slicePanCanvas;
      if(tap)editSliceRecording(row);
      if(row.sliceDragRefresh){delete row.sliceDragRefresh;refreshSliceRecordingRow(row);}
      orderSliceRows();
    });
    const state=row.sliceViewport={canvas,clock,view,data,marks:[]};
    const pendingMark=(start,end)=>{
      if(!(end>start))return;
      const mark=el('span','slice-compact-drag slice-compact-pending');
      mark.hidden=!placeCompactSliceMark(mark,start,end,clock,view);
      state.marks.push({mark,start,end});body.append(mark);
    };
    body.append(canvas);chartVisibility.observe(canvas);
    // Immediate local feedback while the replacement fit and QC run.
    const desired=row.sliceDesired?.workflow;
    const appliedTrim=row.sliceWorkflow??workflowFromRanges(row.options.ranges);
    if(desired&&sliceTrimActive(desired)&&['trimStart','trimStop','trimEnd','trimEnabled'].some(k=>desired[k]!==appliedTrim[k])){
      const a=clock.first+desired.trimStart,b=desired.trimStop==null?clock.last-desired.trimEnd:clock.first+desired.trimStop;
      for(const [lo,hi] of [[clock.first,a],[b,clock.last]]){
        pendingMark(lo,hi);
      }
    }
    const applied=row.sliceWorkflow??workflowFromRanges(row.options.ranges);
    for(const range of row.sliceDesired?.workflow.artifacts??[]){
      if(applied.artifacts?.some(r=>r.start<=range.start&&r.end>=range.end))continue;
      pendingMark(range.start,range.end);
    }
  }else body.append(el('div','slice-compact-empty',data.slicePreview?.error??''));
  const trace=el('div','slice-recording-trace');
  trace.append(head,body);
  card.replaceChildren(title,trace);
}
// The batch sidebar never opens a full engine. The first checked
// recording supplies its control values; every checked file is a target.
async function maybeAutoOpenSlice(){
  if(stage==='slice'&&batch&&!batch.active&&!busy)updateBatchAutoSliceControls();
  return false;
}
$('sliceBatchPause').onclick=()=>$('batchPause').onclick();

async function inspectRecording(row, targetStage=stage) {
  // Pre-Processing is an overview in batch mode, not a recording detail view.
  if (targetStage === 'quality'||(targetStage!=='load'&&targetStage!=='slice'&&row.sliceIncluded===false)) return;
  if (row.state !== 'done' || !row.data.info || row.sliceError || busy) return;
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
    $('fitMethod').value = opt.fitMethod ?? 'fast';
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
    // Per-file warnings stay with the compact recording row instead of
    // pushing the batch workspace down and duplicating its status.
    if(targetStage!=='slice')status([...data.errors,...data.warnings].join('\n'),data.errors.length?'error':'warn');
    else status('');
    await render();
    if(targetStage!=='slice')window.scrollTo(0,0);
  });
}

// Shared rules are durations, thresholds and event options, not timestamps.
// Manual exclusions already recorded on each target stay with that file.
function copySliceRules(source,target){
  return {...emptySliceWorkflow(),
    artifacts:structuredClone(target.artifacts??[]),
    trimStart:source.trimStart,trimEnd:source.trimEnd,...(source.trimStop!==undefined?{trimStop:source.trimStop}:{}),...(source.trimEnabled!==undefined?{trimEnabled:source.trimEnabled}:{}),
    autoArtifact:structuredClone(source.autoArtifact??null),events:structuredClone(source.events??null)};
}
$('applySliceAll').onclick=()=>task(async()=>{
  if(!batch?.active||batch.rows.some(row=>row.state!=='done'))return;
  // Apply the common rules independently to every file, including the
  // highlighted one. An invalid source preview (e.g. no matching events)
  // must not prevent valid targets from being sliced.
  const source=structuredClone(sliceWorkflow),current=batch.active;
  const targets=batchIncludedRows().filter(row=>row===current||row.data.info);
  const workflows=targets.map(row=>row===current?source:copySliceRules(source,row.sliceWorkflow??workflowFromRanges(row.options.ranges)));
  saveDetail(null,false);
  for(let i=0;i<targets.length;i++){
    const row=targets[i];
    enqueueRecord(row,{...row.options,pendingSliceWorkflow:workflows[i]});
  }
  batch.sliceRuleBatch=targets;batch.sliceAutoOpened=false;batch.sliceBatchResult=null;
  batch.sliceInspectOpen=false;
  await batchOverview();
  pumpBatch();
  if(batch.sliceRuleBatch)updateBatchControls();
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
  for (const row of batchStageRows()) {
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
  const skipped = batchStageRows().length - 1 - edits.length;
  if (!confirm('Apply '+label+' to '+edits.length+' other recordings?'+(skipped?' '+skipped+' incompatible recordings will be skipped.':'')+
    (keys.includes('movement') && source.movement ? ' This also copies the speed calibration. Check that the arenas and coordinate scales match.' : '')+
    (stage === 'events' ? ' Previous perievent results on those recordings will be cleared.' : '')+' Individual exclusions will be preserved.')) return;
  for (const {row, options} of edits) enqueueRecord(row, options);
  await batchOverview();
  pumpBatch();
});
$('batchCSV').onclick = () => download('FPViz_summary.csv',FPVizBatch.summaryCSV(batchIncludedRows()),'text/csv');
function openBatchQCPlot(currentChannels) {
  const owner=batch;
  if(!owner)return;
  // Wait for included recordings, not excluded ones.
  const included=batchIncludedRows();
  if(included.some(row=>row.state!=='done')){
    const includedOwner={rows:included,get paused(){return owner.paused;}};
    owner.qcPlotWait=FPVizQCPlot.waitForBatch(includedOwner,()=>{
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
  const rows=batchOrder().filter(row=>row.sliceIncluded!==false), entries=[];
  for(const row of rows) {
    const quality=row.sliceError?[]:row===batch.active&&currentChannels?currentChannels:row.data.quality??[];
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
  FPVizQCPlot.open(entries,rows.length===batch.rows.length?'All loaded recordings':'Included recordings');
}
$('batchQCPlot').onclick=()=>openBatchQCPlot();
$("batchReport").onclick = () => task(async () => {
  const rows = batchOrder().filter(row=>row.sliceIncluded!==false&&!row.sliceError);
  if (!rows.length) {status('No valid slices to report.','warn');return;}
  const sort = $("batchSort").selectedOptions[0].textContent;
  const pdf = await FPVizReport.build(rows, sort, batch.rows.length, (i,n) => status("Preparing QC report… "+i+" / "+n));
  download("FPViz_QC_report.pdf",pdf,"application/pdf");
  status("QC report ready for "+rows.length+(rows.length === 1 ? " recording." : " recordings."),"ok");
});
$('batchZIP').onclick = () => task(async () => {
  const archive = FPVizFiles.archive(), failed = [];
  const rows = batchIncludedRows();
  if(!rows.length)return;
  // Two lanes overlap the next recording's preprocessing with ZIP compression.
  // Use one on a small machine or when workers are unavailable.
  const count = window.Worker && location.protocol !== 'file:' && (navigator.hardwareConcurrency || 2) >= 4 ? 2 : 1;
  const lanes = Array.from({length:count},batchLane);
  status('Preparing ZIP… 0 / ' + rows.length);
  try {
    await FPVizFiles.orderedPipeline(rows, lanes, async (row,lane) => {
      if(row.sliceError)throw Error('Excluded from analysis: '+row.sliceError);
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
  const qcTrace = Boolean(options.qcPan);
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

function processedPreviewOptions(row,index){
  const d=row.data,channel=d.info.channels[index];
  return {overlay:d.eventPreview??d.overlay,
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
  };
}
function openLoadPreviewQC(row){
  const request=beginSliceQC(recordingName(row.record),row.data.info?.slice?'Slice':'Full');
  displaySliceQC(request,row.data);
}
function channelOverview(row, channel, index, reportStage=stage) {
  const {data:d,options:o} = row;
  const c = el('div','batch-channel'), name = el('span','batch-channel-name',channel.wave ? channel.label+' · '+signalLabel(channel) : channel.label);
  name.style.setProperty('--line',channel.colors.signal);
  c.append(name);
  const view = reportStage === 'processing' ? (batch.view === 'motion' ? 'regression' : batch.view) : reportStage;
  const key = reportStage === 'perievent' && d.info.channels.length === 1 ? 'perievent:mean' : view+':'+index;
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
  if (reportStage === 'load') {
    if(norm?.length){
      c.classList.add('load-processed-channel');
      c.replaceChildren(sliceQCBadge(d.info.slice?'Slice':'Full',q?.score?.value??null,'Processed recording',false,q?()=>openLoadPreviewQC(row):null));
      const trace=plot([{...norm[0],color:channel.colors.signal}], '', processedPreviewOptions(row,index));
      trace.querySelector('.batch-caption').prepend(name);
    }else note(row.state==='done'?'Processed signal unavailable.':'Processing…');
  } else if (reportStage === 'slice') {
    if (raw) plot(raw,'Raw signal (AU)',{legend:true,alignTime:true});
  } else if (reportStage === 'processing') {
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
  } else if (reportStage === 'quality' && q) {
    c.classList.add('batch-qc');
    c.replaceChildren(batchScore(channel,q));
    if (norm) {
      const trace = plot([{...norm[0],color:channel.colors.signal}],
        '', {
          ranges:[...(q.flagged??[]),...qualityReviewRanges(q.score)],
          ...processedPreviewOptions(row,index)
        });
      trace.querySelector('.batch-caption').prepend(name);
    } else {
      c.prepend(name);
      note('Corrected trace unavailable.');
    }
  } else if (reportStage === 'quality' && raw) {
    plot(raw,'Raw signal · QC pending',{legend:true,alignTime:true});
  } else if (reportStage === 'peaks' && d.peakPlots) {
    const {count} = d.peaks.channels?.[index] ?? d.peaks;
    const [line,markers] = d.peakPlots[index*2].series;
    plot([{...line,color:channel.colors.signal},markers],count+' peaks · prominence '+d.peaks.prominence+' Z',{peaks:true});
    plot(d.peakPlots[index*2+1].series,'Mean transient',{unit:'s',empty:'No complete peaks'});
    c.classList.add('with-small');
  } else if (reportStage === 'events') {
    const types = d.info.event_types;
    const counts = (types.length ? types : d.events || []).map(t => t.name+' × '+(t.count ?? t.pulses));
    if (norm && (d.events || types.length)) plot(d.spectra?.[index].traces.slice(-1) || norm,counts.join(' · ')||'No pulses',{overlay:d.overlay});
    else note(counts.join(' · ') || 'No events attached');
  } else if (reportStage === 'perievent') {
    if (d.means) plot([d.means[index]],d.peri.type+' · '+d.peri.complete+' / '+d.peri.events+' trials',{unit:'s'});
    else note(!d.events && !d.info.movement ? 'No events attached' : !d.info.event_types.length ? 'Define event types first' : 'Choose an event and run alignment');
  } else if (reportStage === 'export') {
    const items = [d.info.norm && 'Processed', d.peaks && 'Peaks', d.info.event_types.length && 'Events', d.peri && 'Perievent', 'Audit'];
    note(d.errors.length ? 'Review before exporting' : items.filter(Boolean).join('   ·   '));
  }
  if (c.children.length === 1) note(row.state === 'done' ? 'Unavailable' : 'Processing…');
  return c;
}

function qcScoresMatch(expected,actual){
  return !!expected?.length&&expected.length===actual?.length&&expected.every((q,i)=>q.id===actual[i].id&&Object.is(q.score?.value,actual[i].score?.value));
}
function qcFullWindow(row,data){
  return !data.info?.slice&&(row.options.startStep??0)===0&&row.options.endStep==null;
}
function compactQCData(data){
  const {info,quality,norm,eventPreview,overlay}=data;
  return {info,quality:quality?.map(({id,score,plots,flagged,times,trend,breaks})=>({id,score,plots,flagged,times,trend,breaks})),norm,eventPreview,overlay};
}
function relabelFullQC(data,row){
  const channels=row.data.info?.channels;
  return channels?.length===data.info?.channels?.length?{...data,info:{...data.info,channels}}:data;
}
let sliceQCRequest=0;
function closeSliceQCContent(){
  const body=$('sliceQCDialogBody');
  if(openQualityHelp&&body.contains(openQualityHelp.button))hideQualityHelp();
  batchCharts.remove(body);body.replaceChildren();
}
$('sliceQCDialog').addEventListener('close',()=>{sliceQCRequest++;closeSliceQCContent();});
function beginSliceQC(name,label){
  closeSliceQCContent();
  $('sliceQCDialogTitle').textContent=name+' · '+(label==='Full'?'Full recording QC':'Current slice QC');
  $('sliceQCDialogStatus').textContent='Loading quality report…';
  if(!$('sliceQCDialog').open)$('sliceQCDialog').showModal();
  return ++sliceQCRequest;
}
function displaySliceQC(request,data,expected=null){
  if(request!==sliceQCRequest||!$('sliceQCDialog').open)return;
  if(!data?.quality?.length||!data.info){$('sliceQCDialogStatus').textContent='QC details are not available yet.';return;}
  if(expected&&!qcScoresMatch(expected,data.quality)){
    $('sliceQCDialogStatus').textContent='The recalculated full report does not match the saved badge. Reset slicing or reprocess this recording to update its QC.';return;
  }
  const scope=$('sliceQCDialogBody'),view={data,options:{},scales:new Map()};
  $('sliceQCDialogStatus').textContent='Peak quality (70 points) + reference overlap (30 points). Flags are review only.';
  for(const [index,channel] of data.info.channels.entries()){
    const q=data.quality[index];if(!q)continue;
    const report=el('article','batch-card slice-qc-card'),meta=el('div','batch-meta batch-qc-meta'),body=el('div','batch-body');
    meta.append(el('h3','batch-filename',channel.label),batchScoreBadge(channel,q));
    body.append(channelOverview(view,channel,index,'quality'));
    report.append(meta,body);scope.append(report);
  }
  requestAnimationFrame(()=>{
    if(request!==sliceQCRequest||!$('sliceQCDialog').open)return;
    for(const f of scope.querySelectorAll('.batch-figure'))if(!f.firstChild)f.append(f.figure());
    for(const c of scope.querySelectorAll('canvas'))c.draw?.();
  });
}
function openSingleSliceQC(label){
  const snapshot=sliceSnapshots.get(slicePlanKey(slicePlans[label==='Full'?0:3]));
  const request=beginSliceQC(info?.name??'Recording',label);
  displaySliceQC(request,snapshot?.qc,snapshot?.reports);
}
async function openBatchSliceQC(row,label){
  const data=row.data,full=data.fullQuality,request=beginSliceQC(recordingName(row.record),label);
  if(label==='Slice'){displaySliceQC(request,row.sliceError?null:data);return;}
  if(!full?.reports?.length){displaySliceQC(request,null);return;}
  if(row.fullQCDetails?.key===full.key&&qcScoresMatch(full.reports,row.fullQCDetails.data.quality)){
    displaySliceQC(request,relabelFullQC(row.fullQCDetails.data,row),full.reports);return;
  }
  if(qcFullWindow(row,data)&&qcScoresMatch(full.reports,data.quality)){displaySliceQC(request,data,full.reports);return;}
  // The current slice is not the full recording. Reopen the immutable
  // original file in an isolated worker with the recipe belonging to its
  // saved Full badge. Never modify the current selection or its options.
  const lane=batchLane();
  try{
    const recipe=JSON.parse(full.key);
    const options={...canonicalProcessing(row.options),fitMethod:recipe.fitMethod,motionMethod:recipe.method,
      percentile:recipe.percentile,filter:recipe.filter,startStep:0,endStep:null,ranges:[],
      channels:row.options.channels,prominence:row.options.prominence};
    const report=await lane.run({record:row.record,options,includeFullQuality:false},()=>{});
    if(qcScoresMatch(full.reports,report.quality)&&row.data.fullQuality?.key===full.key)
      row.fullQCDetails={key:full.key,data:compactQCData(report)};
    displaySliceQC(request,report,full.reports);
  }catch(error){
    if(request===sliceQCRequest&&$('sliceQCDialog').open)$('sliceQCDialogStatus').textContent='Could not open the full QC report: '+error.message;
  }finally{lane.close();}
}

function recordingName(record) {
  const parts = record.path.split('/');
  const parent = parts.at(-2);
  const generic = /^(fluorescence|photometry|signal)\.csv$/i.test(record.photo.name);
  return generic && parent && !/\.zip$/i.test(parent) ? parent : record.photo.name;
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
    if(stage==='load')open.onclick=event=>{event.stopPropagation();inspectRecording(row);};
    meta.append(open);
  } else if(!ready)meta.append(el('span','batch-state',state==='running'?'Processing…':state==='waiting'?'Queued':'Could not load'));
  return meta;
}

function refreshBatchRow(row) {
  if(stage==='slice'&&batch){refreshSliceRecordingRow(row);updateBatchSliceScale();refreshBatchSliceEventOptions();return;}
  if (!batch || batch.active || !batchRowVisible(row)) return;
  const {card,record,index,data,state} = row;
  if(openQualityHelp&&card.contains(openQualityHelp.button))hideQualityHelp();
  batchCharts.remove(card);
  if(row.sliceError){
    card.classList.remove('is-ready');card.dataset.state=state;card.onclick=null;
    const meta=el('div','batch-meta');meta.append(el('strong','',recordingName(record)));
    const message=el('div','batch-error','Excluded from analysis: '+row.sliceError+' Change the slicing rules or Reset slicing to restore this recording.');
    card.replaceChildren(meta,message);return;
  }
  const ready = state === 'done' && !!data.info;
  const canOpen = ready && stage !== 'quality';
  card.classList.toggle('is-ready',canOpen&&stage!=='load');
  card.dataset.state = state;
  card.onclick = canOpen&&stage!=='load' ? () => inspectRecording(row) : null;
  const meta=batchRecordingMeta(row,ready);
  const body = el('div','batch-body');
  if(stage==='load'){
    if(ready&&data.info.norm&&data.norm?.length)body.append(...data.info.channels.map((channel,i)=>channelOverview(row,channel,i,'load')));
    else body.append(el('span','batch-note',ready?'Processed signal unavailable.':state==='running'?'Processing…':state==='waiting'?'Queued':'Could not load'));
    if(ready)meta.append(el('span','batch-note',(data.info.tracking?'Tracking attached · ':'')+(data.info.event_file?'Events attached · ':'')+(data.info.norm?'Processed':'Review processing')));
  }else if (data.info && (data.raw || state === 'done')) {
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
    } else body.append(...channels);
  }
  if (state !== 'done' && !body.children.length) body.append(el('div','batch-placeholder'));
  for (const message of data.errors || []) body.append(el('div','batch-error',message));
  for (const message of data.warnings || []) body.append(el('div','batch-warning',message));
  card.replaceChildren(meta,body);
}

function clearSingleLoadPreview(){
  const holder=$('singleLoadPreview');
  batchCharts.remove(holder);holder.replaceChildren();holder.hidden=true;
}
function renderSingleLoadPreview(){
  if(!info||stage!=='load')return;
  const holder=$('singleLoadPreview');holder.hidden=false;
  const card=el('article','batch-card single-load-card'),meta=el('div','batch-meta'),body=el('div','batch-body');
  meta.append(el('h3','',info.name),el('span','',formatPeakTime(info.duration)+' · '+Number(info.rate.toFixed(2))+' Hz'));
  meta.append(el('span','',(info.tracking?'Tracking attached · ':'')+(info.event_file?'Events attached · ':'')+(info.norm?'Processed':'Review processing')));
  card.append(meta,body);holder.append(card);
  if(!info.norm){body.append(el('span','batch-note','Processed signal unavailable.'));return;}
  const data={info,norm:call('plots',{stage:'norm',limit:1000,previewBins:4096,processed:true})};
  if(info.event_file||info.event_types?.length)data.eventPreview=call('event_preview');
  try{
    data.quality=call('quality_data',fitWindow()).map(({id,score,plots,suggestions,windows})=>({id,score,plots,
      flagged:suggestions.map(FPVizEngine.artifactReviewRange),
      times:windows.map(w=>w.start/60),trend:windows.map(w=>w.score.value),breaks:windows.map(w=>w.newRun)}));
  }catch(error){body.append(el('div','batch-warning','QC · '+error.message));}
  const row={record:{path:info.name,photo:{name:info.name}},options:processingOptions(info),data,state:'done',scales:new Map()};
  body.append(...info.channels.map((channel,i)=>channelOverview(row,channel,i,'load')));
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
    slice:'Include recordings in analysis, or click a filename to edit only that recording.',
    tracking: 'QC exclusions are carried into tracking. Open a recording to calibrate and clean it up.',
    processing: 'Open a recording to adjust preprocessing or set a filter for one or all.',
    peaks: 'Open a recording to adjust peak prominence for one or all.',
    events: 'Define events in one recording, then apply its rules to matching files.',
    perievent: 'Run an alignment in one recording, then apply it to matching files.',
    export: 'The ZIP contains separate results for each recording and a summary for all channels.'
  };
  if (hints[stage]) tools.append(el('span','',hints[stage]));
  for (const row of batchStageRows()) refreshBatchRow(row);
  orderBatchRows();
}

