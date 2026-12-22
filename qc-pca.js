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
    const rows=entries.flatMap(entry=>{
      const x=values(entry.score);
      return x?.every(finite)?[{...entry,x}]:[];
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
    const points=rows.map((r,i)=>({name:r.name,score:r.score.value,pc1:project(z[i],pc1.vector),pc2:project(z[i],pc2.vector)}));
    // Correlation loadings: correlations of each standardized factor with
    // PC scores. Multiply by sqrt(eigenvalue), not arbitrary arrow scaling.
    const loadings=active.map((c,j)=>({key:c.key,label:c.label,
      pc1:pc1.vector[j]*Math.sqrt(pc1.value),pc2:pc2.vector[j]*Math.sqrt(pc2.value)}));
    return {...meta,points,loadings,variance:[pc1.value/total,pc2.value/total]};
  }

  const esc=s=>String(s??'').replace(/[&<>]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[c]));
  const pct=x=>(100*x).toFixed(1)+'%';
  const fmt=x=>(x>=0?'+':'')+x.toFixed(2);
  function open(entries,scope,pending=0) {
    const doc=root.document, dialog=doc.getElementById('qcPCADialog');
    const chart=doc.getElementById('qcPCAPlot'), note=doc.getElementById('qcPCANote');
    const table=doc.getElementById('qcPCALoadings'), message=doc.getElementById('qcPCAEmpty');
    const pca=compute(entries);
    note.textContent=scope+' · '+pca.n+' scored channels'+(pca.skipped?' · '+pca.skipped+' unscored/incomplete omitted':'')+(pending?' · '+pending+' recordings still processing':'');
    const details=doc.getElementById('qcPCAMethod');
    details.textContent='Each dot is one channel. Five measured QC factors (absolute reference r), plus the applied instability and artifact deductions, are standardized. Overall QC only colors the dots. A zero penalty includes cases where no deduction was assessed. Arrows are correlation loadings, scaled together to fit the plot.'+(pca.dropped.length?' Constant factors omitted: '+pca.dropped.join(', ')+'.':'');
    const plotly=root.Plotly;
    if(plotly)plotly.purge(chart);
    table.replaceChildren();
    chart.hidden=table.hidden=!!pca.error||!plotly;
    message.hidden=!pca.error&&!!plotly;
    message.textContent=pca.error||(!plotly?'Plot unavailable. Check your internet connection.':'');
    dialog.showModal();
    if(pca.error||!plotly)return;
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
        text:pca.points.map(p=>esc(p.name)),customdata:pca.points.map(p=>p.score),
        marker:{size:9,opacity:.88,color:pca.points.map(p=>p.score),cmin:0,cmax:100,
          colorscale:[[0,color('--danger')],[.5,color('--warn')],[1,color('--accent2')]],
          colorbar:{title:'QC',thickness:12,len:.65},line:{width:.5,color:bg}},
        hovertemplate:'%{text}<br>QC %{customdata}<br>PC1 %{x:.2f} · PC2 %{y:.2f}<extra></extra>'},
      {type:'scatter',mode:'markers+text',name:'Loadings',x,y,
        text:pca.loadings.map(l=>esc(l.label)),textposition:pca.loadings.map(l=>l.pc2>=0?'top center':'bottom center'),
        textfont:{color:ink,size:11},marker:{size:5,color:muted},cliponaxis:false,
        customdata:pca.loadings.map(l=>[l.pc1,l.pc2]),
        hovertemplate:'%{text}<br>PC1 loading %{customdata[0]:.2f}<br>PC2 loading %{customdata[1]:.2f}<extra></extra>'}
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
      .catch(()=>{chart.hidden=true;message.hidden=false;message.textContent='Unable to draw the PCA plot.';});
  }
  root.FPVizQCPCA={compute,values,eigen,open};
  if(typeof module!=='undefined'&&module.exports)module.exports=root.FPVizQCPCA;
})(typeof window==='undefined'?globalThis:window);
