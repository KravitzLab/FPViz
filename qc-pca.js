// Browser-only PCA of the QC factors. No traces or identifiers leave FPViz.
(function(root) {
  'use strict';
  const factors = [
    ['transient_z','Peak prominence'],
    ['decay_rise','Decay / rise'],
    ['peak_dominance','Peak dominance'],
    ['low_fraction','Power < 2 Hz'],
    ['reference_r','Reference overlap |r|'],
    ['instability','Instability penalty'],
    ['artifacts','Artifacts penalty']
  ];
  const finite = Number.isFinite;
  const PREVIEW_SECONDS = 900;

  function values(score) {
    if (!finite(score?.value) || score.reason) return null;
    const byKey = new Map((score.factors ?? []).map(f => [f.key,f.value]));
    const r = byKey.get('reference_r');
    return [byKey.get('transient_z'),byKey.get('decay_rise'),byKey.get('peak_dominance'),
      byKey.get('low_fraction'),finite(r)?Math.abs(r):null,
      score.stability?.deduction,score.artifact?.deduction];
  }

  // Jacobi rotations solve the small, symmetric correlation matrix without
  // shipping another numerical library. Columns of v are eigenvectors.
  function eigen(matrix) {
    const a=matrix.map(row=>row.slice()), n=a.length;
    const v=Array.from({length:n},(_,i)=>Array.from({length:n},(_,j)=>+(i===j)));
    for(let iter=0;iter<100*n*n;iter++){
      let p=0,q=1,max=0;
      for(let i=0;i<n;i++)for(let j=i+1;j<n;j++){
        const x=Math.abs(a[i][j]);if(x>max){max=x;p=i;q=j;}
      }
      if(max<1e-12)break;
      const phi=.5*Math.atan2(2*a[p][q],a[q][q]-a[p][p]), c=Math.cos(phi),s=Math.sin(phi);
      const pp=a[p][p],qq=a[q][q],pq=a[p][q];
      for(let i=0;i<n;i++)if(i!==p&&i!==q){
        const x=a[i][p],y=a[i][q];
        a[i][p]=a[p][i]=c*x-s*y;
        a[i][q]=a[q][i]=s*x+c*y;
      }
      a[p][p]=c*c*pp-2*s*c*pq+s*s*qq;
      a[q][q]=s*s*pp+2*s*c*pq+c*c*qq;
      a[p][q]=a[q][p]=0;
      for(let i=0;i<n;i++){
        const x=v[i][p],y=v[i][q];v[i][p]=c*x-s*y;v[i][q]=s*x+c*y;
      }
    }
    return a.map((row,j)=>{
      const vector=v.map(r=>r[j]);
      const largest=vector.reduce((k,x,i)=>Math.abs(x)>Math.abs(vector[k])?i:k,0);
      if(vector[largest]<0)for(let i=0;i<n;i++)vector[i]*=-1;
      return {value:Math.max(0,row[j]),vector};
    }).sort((a,b)=>b.value-a.value);
  }

  function compute(entries) {
    const rows=entries.flatMap((entry,index)=>{
      const x=values(entry.score);
      return x?.every(finite)?[{...entry,index,x}]:[];
    });
    const skipped=entries.length-rows.length, n=rows.length;
    const meta={n,skipped,dropped:[]};
    if(n<3)return {...meta,error:'At least three scored recording channels are needed for a 2D PCA.'};
    const columns=factors.map(([key,label],j)=>{
      // Center first, including the subtraction from a reference value to
      // avoid loss of precision when a column is nearly constant.
      const origin=rows[0].x[j], mean=origin+rows.reduce((sum,r)=>sum+(r.x[j]-origin),0)/n;
      const sd=Math.sqrt(rows.reduce((sum,r)=>sum+(r.x[j]-mean)**2,0)/(n-1));
      return {key,label,j,mean,sd};
    });
    const active=columns.filter(c=>c.sd>1e-12*Math.max(1,Math.abs(c.mean)));
    meta.dropped=columns.filter(c=>!active.includes(c)).map(c=>c.label);
    if(active.length<2)return {...meta,error:'At least two varying QC factors are needed for a 2D PCA.'};
    const z=rows.map(r=>active.map(c=>(r.x[c.j]-c.mean)/c.sd));
    const m=active.length, corr=Array.from({length:m},()=>Array(m).fill(0));
    for(const row of z)for(let i=0;i<m;i++)for(let j=i;j<m;j++)corr[i][j]+=row[i]*row[j];
    for(let i=0;i<m;i++)for(let j=i;j<m;j++)corr[j][i]=corr[i][j]/(n-1),corr[i][j]=corr[j][i];
    const eig=eigen(corr), [pc1,pc2]=eig;
    if(pc2.value<1e-10*Math.max(1,pc1.value))return {...meta,error:'These QC factors vary along only one independent direction; a second PC is not defined.'};
    const total=eig.reduce((sum,e)=>sum+e.value,0);
    const project=(row,vector)=>row.reduce((sum,x,j)=>sum+x*vector[j],0);
    const points=rows.map((r,i)=>({name:r.name,score:r.score.value,entryIndex:r.index,pc1:project(z[i],pc1.vector),pc2:project(z[i],pc2.vector)}));
    // Correlation loadings: correlations of each standardized factor with
    // PC scores. Multiply by sqrt(eigenvalue), not arbitrary arrow scaling.
    const loadings=active.map((c,j)=>({key:c.key,label:c.label,
      pc1:pc1.vector[j]*Math.sqrt(pc1.value),pc2:pc2.vector[j]*Math.sqrt(pc2.value)}));
    return {...meta,points,loadings,variance:[pc1.value/total,pc2.value/total]};
  }

  // Reuse the report's 15-minute window, not a full recording envelope.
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

  // Match the report's pooled middle-99% Z scale, weighted by sample count.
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
  const pct=x=>(100*x).toFixed(1)+'%';
  const fmt=x=>(x>=0?'+':'')+x.toFixed(2);
  // The batch queue calls update after progress or pause changes. Keep
  // the plot hidden until every recording is terminal, including failures.
  function waitForBatch(owner,onReady,onResume) {
    const doc=root.document,dialog=doc.getElementById('qcPCADialog');
    const note=doc.getElementById('qcPCANote'),wait=doc.getElementById('qcPCAWait');
    const progress=doc.getElementById('qcPCAWaitProgress'),count=doc.getElementById('qcPCAWaitCount');
    const resume=doc.getElementById('qcPCAResume');
    for(const id of ['qcPCAPlot','qcPCALoadings','qcPCAPreview','qcPCAEmpty','qcPCAMethod'])
      doc.getElementById(id).hidden=true;
    note.textContent='Waiting for all recordings to finish QC. The PCA plot will open automatically.';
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
    const doc=root.document, dialog=doc.getElementById('qcPCADialog');
    const chart=doc.getElementById('qcPCAPlot'), note=doc.getElementById('qcPCANote');
    const table=doc.getElementById('qcPCALoadings'), message=doc.getElementById('qcPCAEmpty');
    const preview=doc.getElementById('qcPCAPreview'),canvas=doc.getElementById('qcPCATrace');
    const filename=doc.getElementById('qcPCAFilename'),previewQC=doc.getElementById('qcPCAPreviewQC');
    const pca=compute(entries);
    note.textContent=scope+' · '+pca.n+' scored channels'+(pca.skipped?' · '+pca.skipped+' unscored/incomplete omitted':'');
    doc.getElementById('qcPCAWait').hidden=true;
    const details=doc.getElementById('qcPCAMethod');
    details.hidden=false;
    details.textContent='Each dot is one channel. Five measured QC factors (absolute reference r), plus the applied instability and artifact deductions, are standardized. Overall QC only colors the dots. A zero penalty includes cases where no deduction was assessed. Arrows are correlation loadings, scaled together to fit the plot.'+(pca.dropped.length?' Constant factors omitted: '+pca.dropped.join(', ')+'.':'');
    const plotly=root.Plotly;
    if(plotly)plotly.purge(chart);
    table.replaceChildren();
    chart.hidden=table.hidden=preview.hidden=!!pca.error||!plotly;
    message.hidden=!pca.error&&!!plotly;
    message.textContent=pca.error||(!plotly?'Plot unavailable. Check your internet connection.':'');
    if(!dialog.open)dialog.showModal();
    if(pca.error||!plotly)return;
    const sharedRange=sharedPreviewRange(pca.points.map(p=>entries[p.entryIndex]?.preview));
    let selected=-1,currentPreview;
    function select(index) {
      if(index===selected||!pca.points[index])return;
      selected=index;
      const point=pca.points[index];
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
    const css=root.getComputedStyle(doc.documentElement), color=key=>css.getPropertyValue(key).trim();
    const ink=color('--text'),bg=color('--panel'),grid=color('--border'),muted=color('--muted');
    const radius=pca.points.reduce((max,p)=>Math.max(max,Math.hypot(p.pc1,p.pc2)),1);
    const longest=Math.max(...pca.loadings.map(l=>Math.hypot(l.pc1,l.pc2)));
    const scale=.78*radius/longest;
    const x=pca.loadings.map(l=>l.pc1*scale),y=pca.loadings.map(l=>l.pc2*scale);
    const annotations=pca.loadings.map((l,i)=>({x:x[i],y:y[i],ax:0,ay:0,axref:'x',ayref:'y',
      xref:'x',yref:'y',text:'',showarrow:true,arrowcolor:muted,arrowwidth:1.4,arrowhead:3,arrowsize:1}));
    const traces=[
      {type:'scatter',mode:'markers',name:'Channels',x:pca.points.map(p=>p.pc1),y:pca.points.map(p=>p.pc2),
        hoverinfo:'none',
        marker:{size:9,opacity:.88,color:pca.points.map(p=>p.score),cmin:0,cmax:100,
          colorscale:[[0,color('--danger')],[.5,color('--warn')],[1,color('--accent2')]],
          colorbar:{title:'QC',thickness:12,len:.65},line:{width:.5,color:bg}},
        },
      {type:'scatter',mode:'markers+text',name:'Loadings',x,y,
        text:pca.loadings.map(l=>esc(l.label)),textposition:pca.loadings.map(l=>l.pc2>=0?'top center':'bottom center'),
        textfont:{color:ink,size:11},marker:{size:5,color:muted},cliponaxis:false,
        customdata:pca.loadings.map(l=>[l.pc1,l.pc2]),
        hoverinfo:'skip'}
    ];
    const axis=(title)=>({title,gridcolor:grid,zeroline:true,zerolinecolor:muted,zerolinewidth:1});
    const layout={autosize:true,paper_bgcolor:bg,plot_bgcolor:bg,font:{color:ink,size:12},showlegend:false,
      margin:{l:54,r:54,t:28,b:52},hovermode:'closest',annotations,
      xaxis:axis('PC1 ('+pct(pca.variance[0])+')'),
      yaxis:{...axis('PC2 ('+pct(pca.variance[1])+')'),scaleanchor:'x',scaleratio:1}};
    // Numeric loadings are not stretched by the visual arrow scale.
    const caption=doc.createElement('caption');caption.textContent='Correlation loadings';table.append(caption);
    const header=doc.createElement('tr');
    for(const label of ['Factor','PC1','PC2']){const th=doc.createElement('th');th.textContent=label;header.append(th);}
    table.append(header);
    for(const l of pca.loadings){
      const tr=doc.createElement('tr');
      for(const value of [l.label,fmt(l.pc1),fmt(l.pc2)]){const td=doc.createElement('td');td.textContent=value;tr.append(td);}
      table.append(tr);
    }
    plotly.newPlot(chart,traces,layout,{responsive:true,displaylogo:false,toImageButtonOptions:{filename:'FPViz_QC_PCA'}})
      .then(()=>{
        const pick=event=>{
          const point=event.points?.find(p=>p.curveNumber===0);
          if(point)select(point.pointNumber);
        };
        chart.on('plotly_hover',pick);
        chart.on('plotly_click',pick);
      })
      .catch(()=>{chart.hidden=preview.hidden=true;message.hidden=false;message.textContent='Unable to draw the PCA plot.';});
  }
  root.FPVizQCPCA={compute,values,eigen,open,waitForBatch,batchPreview,correctedPreview,previewColumns,visitPreview,sharedPreviewRange};
  if(typeof module!=='undefined'&&module.exports)module.exports=root.FPVizQCPCA;
})(typeof window==='undefined'?globalThis:window);
