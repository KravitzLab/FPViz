// Browser-only QC scatterplot of the measured factors. No traces or identifiers leave FPViz.
(function(root) {
  'use strict';
  const finite=Number.isFinite;
  const PREVIEW_SECONDS=900;
  // Use the actual measured values shown on the QC tiles, not the
  // bounded point contributions (which can saturate).
  function values(score) {
    if(!finite(score?.value)||score.reason)return null;
    const overlap=score.factors?.find(f=>f.key==='reference_overlap')?.value;
    const peak=score.factors?.find(f=>f.key==='peak_quality')?.value;
    return finite(overlap)&&finite(peak)?[Math.abs(overlap),peak]:null;
  }
  function compute(entries) {
    const points=entries.flatMap((entry,entryIndex)=>{
      const value=values(entry.score);
      return value?[{entryIndex,name:entry.name,score:entry.score.value,overlap:value[0],peak:value[1]}]:[];
    });
    return {points,n:points.length,skipped:entries.length-points.length,
      error:points.length?null:'No scored recording channels with both QC metrics.'};
  }

  // Show the first 15 minutes in the hover preview.
  function batchPreview(data,id) {
    const info=data?.info;
    const index=info?.channels?.findIndex(c=>c.id===id)??-1;
    if(index<0||!finite(info.raw_first))return null;
    const start=info.raw_first, end=start+PREVIEW_SECONDS;
    const plots=info.last>end?data.reportWindows?.[PREVIEW_SECONDS]:data.norm;
    const series=plots?.[index]?.series?.[0];
    return {start,series,flags:data.quality?.find(c=>c.id===id)?.flagged??[],color:info.channels[index].colors?.signal};
  }

  function correctedPreview(channel,start) {
    if(!finite(start)||!channel.corrected)return null;
    const {time,z,runs}=channel.corrected;
    let stop=0;
    while(stop<time.length&&time[stop]<=start+PREVIEW_SECONDS)stop++;
    const slice=a=>a?.subarray?a.subarray(0,stop):a?.slice(0,stop);
    const y=slice(z);
    return {start,series:{x:slice(time),y,runs:slice(runs),
      limits:root.FPVizEngine?.traceLimits(y,null,true)},
      flags:channel.suggestions??[],color:channel.signal_color};
  }

  // Connect adjacent source samples/bins, not adjacent screen pixels.
  // A missing bin, non-finite sample, or retained-run boundary breaks the line.
  function visitPreview(preview,visit) {
    const start=preview?.start,series=preview?.series;
    if(!finite(start)||!series)return;
    let prior=false;
    const add=(t,a,b,sameRun=true)=>{
      if(!finite(t)||!finite(a)||!finite(b)||t<start||t>start+PREVIEW_SECONDS||a>b){prior=false;return;}
      visit(t,a,b,prior&&sameRun);prior=true;
    };
    if(series.envelope) {
      const e=series.envelope;
      for(let j=0;j<e.low.length;j++)add(e.start+(e.end-e.start)*j/Math.max(1,e.low.length-1),e.low[j],e.high[j]);
    } else {
      const {x=[],y=[],runs}=series;
      for(let i=0;i<x.length;i++){
        if(finite(x[i])&&x[i]>start+PREVIEW_SECONDS)break;
        add(x[i],y[i],y[i],!runs||!i||runs[i]===runs[i-1]);
      }
    }
  }

  function previewColumns(preview,columns) {
    const low=new Float64Array(columns).fill(Infinity),high=new Float64Array(columns).fill(-Infinity);
    visitPreview(preview,(t,a,b)=>{
      const k=Math.min(columns-1,Math.floor((t-preview.start)/PREVIEW_SECONDS*columns));
      low[k]=Math.min(low[k],a);high[k]=Math.max(high[k],b);
    });
    let min=Infinity,max=-Infinity;
    for(let i=0;i<columns;i++){min=Math.min(min,low[i]);max=Math.max(max,high[i]);}
    return {low,high,min,max};
  }

  // Use a common preview scale for comparison as the hovered point changes.
  function sharedPreviewRange(previews) {
    const series=previews.map(p=>p?.series).filter(Boolean);
    const range=root.FPVizBatch?.sharedSeriesScale(series);
    if(range)return range;
    let min=Infinity,max=-Infinity;
    for(const p of previews)visitPreview(p,(_t,a,b)=>{min=Math.min(min,a);max=Math.max(max,b);});
    if(!finite(min)||!finite(max))return null;
    const pad=(max-min)*.06||Math.max(.05,Math.abs(min)*.01);
    return [min-pad,max+pad];
  }

  function drawPreview(canvas,preview,sharedRange) {
    const w=canvas.clientWidth,h=canvas.clientHeight;
    if(w<30||h<30)return;
    const ratio=Math.min(2,root.devicePixelRatio||1);
    canvas.width=Math.round(w*ratio);canvas.height=Math.round(h*ratio);
    const ctx=canvas.getContext('2d');
    if(!ctx)return;
    const css=root.getComputedStyle(canvas),color=key=>css.getPropertyValue(key).trim();
    ctx.scale(ratio,ratio);ctx.font='10px system-ui';ctx.fillStyle=color('--muted');
    const left=45,right=w-10,top=7,bottom=h-18;
    const range=sharedRange??sharedPreviewRange([preview]);
    if(!range||!finite(preview?.start)){
      ctx.fillText('No retained corrected samples in the first 15 min',8,h/2);
      return;
    }
    const [lo,hi]=range;
    const Y=v=>bottom-(bottom-top)*(v-lo)/(hi-lo);
    const X=t=>left+(right-left)*(t-preview.start)/PREVIEW_SECONDS;
    ctx.strokeStyle=color('--border');ctx.lineWidth=.75;
    ctx.textAlign='right';
    for(const v of [hi,lo]) {
      ctx.fillText(Number(v.toPrecision(3))+' Z',left-5,Y(v)+3,left-5);
      ctx.beginPath();ctx.moveTo(left,Y(v));ctx.lineTo(right,Y(v));ctx.stroke();
    }
    ctx.textAlign='left';ctx.fillText('0',left,h-3);
    ctx.textAlign='right';ctx.fillText('15 min',right,h-3);
    ctx.save();ctx.beginPath();ctx.rect(left,top,right-left,bottom-top);ctx.clip();
    ctx.fillStyle=color('--warn');ctx.globalAlpha=.22;
    for(const f of preview.flags??[])ctx.fillRect(X(f.start),top,Math.max(1,X(f.end)-X(f.start)),bottom-top);
    ctx.globalAlpha=.92;ctx.fillStyle=ctx.strokeStyle=preview.color||color('--accent2');
    ctx.lineWidth=.85;ctx.beginPath();
    let prev=null;
    visitPreview(preview,(t,a,b,join)=>{
      const x=X(t);
      // Preserve extrema of each envelope bin, including isolated samples.
      if(a===b)ctx.fillRect(x,Y(a),1/ratio,1/ratio);
      else {ctx.moveTo(x,Y(a));ctx.lineTo(x,Y(b));}
      if(join&&prev){
        // Connect the closest edges, or the overlapping region, so each
        // min/max stroke belongs to a continuous trace rather than bars.
        let from,to;
        if(prev.b<a){from=prev.b;to=a;}
        else if(prev.a>b){from=prev.a;to=b;}
        else from=to=(Math.max(prev.a,a)+Math.min(prev.b,b))/2;
        ctx.moveTo(X(prev.t),Y(from));ctx.lineTo(x,Y(to));
      }
      prev={t,a,b};
    });
    ctx.stroke();ctx.restore();
    if(!prev){
      ctx.fillStyle=color('--muted');ctx.textAlign='center';
      ctx.fillText('No retained corrected samples in the first 15 min',(left+right)/2,(top+bottom)/2);
    }
  }

  const esc=s=>String(s??'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
  // The batch queue calls update after progress or pause changes. Keep
  // the plot hidden until every recording is terminal, including failures.
  function waitForBatch(owner,onReady,onResume) {
    const doc=root.document,dialog=doc.getElementById('qcPlotDialog');
    const note=doc.getElementById('qcPlotNote'),wait=doc.getElementById('qcPlotWait');
    const progress=doc.getElementById('qcPlotWaitProgress'),count=doc.getElementById('qcPlotWaitCount');
    const resume=doc.getElementById('qcPlotResume');
    for(const id of ['qcPlotPlot','qcPlotPreview','qcPlotEmpty','qcPlotMethod'])
      doc.getElementById(id).hidden=true;
    note.textContent='Waiting for all recordings to finish QC. The QC plot will open automatically.';
    wait.hidden=false;
    resume.onclick=onResume;
    let waiting=true;
    function update() {
      if(!waiting||!dialog.open){waiting=false;return false;}
      const total=owner.rows.length,done=owner.rows.filter(r=>r.state==='done').length;
      if(done===total){
        waiting=false;wait.hidden=true;resume.onclick=null;
        onReady();return false;
      }
      progress.max=total;progress.value=done;
      count.textContent=(owner.paused?'Paused · ':'')+done+' / '+total+' recordings processed';
      resume.hidden=!owner.paused;
      return true;
    }
    if(!dialog.open)dialog.showModal();
    update();
    return {update,cancel(){
      if(!waiting)return;
      waiting=false;resume.onclick=null;
      if(dialog.open)dialog.close();
    }};
  }

  function open(entries,scope) {
    const doc=root.document, dialog=doc.getElementById('qcPlotDialog');
    const chart=doc.getElementById('qcPlotPlot'),note=doc.getElementById('qcPlotNote');
    const message=doc.getElementById('qcPlotEmpty'),preview=doc.getElementById('qcPlotPreview');
    const canvas=doc.getElementById('qcPlotTrace'),filename=doc.getElementById('qcPlotFilename');
    const previewQC=doc.getElementById('qcPlotPreviewQC'),details=doc.getElementById('qcPlotMethod');
    const result=compute(entries);
    note.textContent=scope+' · '+result.n+' scored channel'+(result.n===1?'':'s')+(result.skipped?' · '+result.skipped+' unscored/incomplete omitted':'');
    doc.getElementById('qcPlotWait').hidden=true;
    details.textContent='Each dot is one channel. Better recordings tend toward the upper left. Hover or tap to preview the trace.';
    const plotly=root.Plotly;
    if(plotly)plotly.purge(chart);
    chart.hidden=preview.hidden=details.hidden=!!result.error||!plotly;
    message.hidden=!result.error&&!!plotly;
    message.textContent=result.error||(!plotly?'Plot unavailable. Check your internet connection.':'');
    if(!dialog.open)dialog.showModal();
    if(result.error||!plotly)return;
    const points=result.points, sharedRange=sharedPreviewRange(points.map(p=>entries[p.entryIndex]?.preview));
    let selected=-1,currentPreview;
    function select(index) {
      if(index===selected||!points[index])return;
      selected=index;
      const point=points[index];
      filename.textContent=filename.title=point.name;
      previewQC.textContent='QC '+point.score;
      previewQC.dataset.level=point.score>=80?'Strong':point.score>=50?'Review':'Poor';
      currentPreview=entries[point.entryIndex]?.preview;
      drawPreview(canvas,currentPreview,sharedRange);
    }
    select(0);
    const observer=typeof root.ResizeObserver==='function'?new root.ResizeObserver(()=>drawPreview(canvas,currentPreview,sharedRange)):null;
    observer?.observe(canvas);
    dialog.addEventListener('close',()=>observer?.disconnect(),{once:true});
    const css=root.getComputedStyle(doc.documentElement),color=key=>css.getPropertyValue(key).trim();
    const ink=color('--text'),bg=color('--panel'),grid=color('--border'),muted=color('--muted');
    const xmax=points.reduce((max,p)=>Math.max(max,p.overlap),.1);
    const axis=title=>({title,gridcolor:grid,zeroline:true,zerolinecolor:muted,zerolinewidth:1,automargin:true});
    const data=[{type:'scatter',mode:'markers',name:'Channels',x:points.map(p=>p.overlap),y:points.map(p=>p.peak),
      customdata:points.map(p=>[esc(p.name),p.score]),
      hovertemplate:'%{customdata[0]}<br>QC %{customdata[1]}<br>Reference overlap %{x:.3f}<br>Peak quality %{y:.2f}×<extra></extra>',
      marker:{size:10,opacity:.86,color:points.map(p=>p.score),cmin:0,cmax:100,
        colorscale:[[0,color('--danger')],[.5,color('--warn')],[1,color('--accent2')]],
        colorbar:{title:'QC',thickness:12,len:.8},line:{width:.5,color:bg}}}];
    const layout={autosize:true,paper_bgcolor:bg,plot_bgcolor:bg,font:{color:ink,size:12},showlegend:false,
      margin:{l:64,r:65,t:16,b:58},hovermode:'closest',
      xaxis:{...axis('Reference overlap |r| · lower is better'),range:[-.015,Math.min(1.025,xmax*1.10+.02)]},
      yaxis:{...axis('Peak quality (×) · higher is better'),rangemode:'tozero'}};
    plotly.newPlot(chart,data,layout,{responsive:true,displaylogo:false,toImageButtonOptions:{filename:'FPViz_QC_plot'}})
      .then(()=>{
        const pick=event=>{const point=event.points?.find(p=>p.curveNumber===0);if(point)select(point.pointNumber);};
        chart.on('plotly_hover',pick);
        chart.on('plotly_click',pick);
      })
      .catch(()=>{chart.hidden=preview.hidden=true;message.hidden=false;message.textContent='Unable to draw the QC plot.';});
  }
  root.FPVizQCPlot={compute,values,open,waitForBatch,batchPreview,correctedPreview,previewColumns,visitPreview,sharedPreviewRange};
  if(typeof module!=='undefined'&&module.exports)module.exports=root.FPVizQCPlot;
})(typeof window==='undefined'?globalThis:window);
