// Render from the worker summaries, including recordings outside the viewport.
// Each page is encoded locally, so filenames can use any font the browser supports.
const FPVizReport = (() => {
  'use strict';
  const width = 612, height = 792, perPage = 10;
  const ink = '#182e44', muted = '#496274', green = '#087568', amber = '#995008';
  const fixedRange = [-10,30], rowHeight=69, plotHeight=47;
  const metrics = [['peak_quality','Peaks'],['reference_overlap','Ref.']];

  // The same simple rounded shield used in the interactive QC badge.
  const shieldShape=[[0,17],[8,15],[14,11],[18,5],[32,2],[50,0],[68,2],[82,5],[86,11],[92,15],[100,17],[100,31],[98,47],[94,60],[86,73],[75,84],[63,93],[50,100],[37,93],[25,84],[14,73],[6,60],[2,47],[0,31]];
  function scoreShield(ctx,value,x,y,w,h,color){
    const tint=!Number.isFinite(value)?'#edf1f3':value>=80?'#e7f3ef':value>=50?'#fff1dc':'#f9e6e6';
    ctx.save();
    ctx.beginPath();
    shieldShape.forEach(([px,py],i)=>{const X=x+w*px/100,Y=y+h*py/100;i?ctx.lineTo(X,Y):ctx.moveTo(X,Y);});
    ctx.closePath();ctx.fillStyle=tint;ctx.fill();ctx.strokeStyle=color;ctx.lineWidth=.9;ctx.stroke();
    ctx.fillStyle=color;ctx.font='bold '+(value>=100?12:14)+'px Arial, sans-serif';
    ctx.textAlign='center';ctx.textBaseline='middle';
    ctx.fillText(Number.isFinite(value)?String(value):'N/A',x+w/2,y+h*.38,w*.84);
    ctx.font='5.5px Arial, sans-serif';ctx.fillText('beta',x+w/2,y+h*.72,w*.64);
    ctx.restore();
  }
  // Use balanced integer display points, matching the interactive badge.
  function reportPoints(score,factor){
    if(!Number.isFinite(factor?.points))return null;
    const rows=(score.factors??[]).map(f=>({key:f.key,raw:f.points,max:f.weight}));
    if(!Number.isFinite(score.value)||!rows.length||rows.some(r=>!Number.isFinite(r.raw)||!Number.isFinite(r.max)))return Math.round(factor.points);
    for(const r of rows){r.raw=Math.max(0,Math.min(r.max,r.raw));r.points=Math.floor(r.raw);}
    let remaining=score.value-rows.reduce((sum,r)=>sum+r.points,0);
    for(const r of [...rows].sort((a,b)=>(b.raw-b.points)-(a.raw-a.points))){
      if(remaining>0&&r.points<r.max){r.points++;remaining--;}
    }
    return rows.find(r=>r.key===factor.key)?.points??Math.round(factor.points);
  }

  // Small image-only PDF container. Byte offsets include the binary JPEG streams.
  function pdf(images) {
    const parts = [], offsets = [0];
    let bytes = 0;
    function add(value) {
      const blob = value instanceof Blob ? value : new Blob([value]);
      bytes += blob.size;
      parts.push(blob);
    }
    function object(body, stream) {
      offsets.push(bytes);
      add((offsets.length-1)+' 0 obj\n'+body+'\n');
      if (stream) {
        add('stream\n');
        add(stream);
        add('\nendstream\n');
      }
      add('endobj\n');
    }
    add('%PDF-1.4\n%âãÏÓ\n');
    object('<< /Type /Catalog /Pages 2 0 R >>');
    const kids = images.map((_,i) => (3+i*3)+' 0 R').join(' ');
    object('<< /Type /Pages /Count '+images.length+' /Kids ['+kids+'] >>');
    const annotations=[];
    let nextAnnotation=3+images.length*3;
    for (const image of images) {
      const id = offsets.length, pageHeight = image.h/3;
      const refs=(image.links??[]).map(link=>{
        const annotationId=nextAnnotation++;
        annotations.push({link,pageHeight});
        return annotationId+' 0 R';
      });
      object('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+width+' '+pageHeight+'] '+(refs.length?'/Annots ['+refs.join(' ')+'] ':'')+
        '/Resources << /XObject << /QC '+(id+2)+' 0 R >> >> /Contents '+(id+1)+' 0 R >>');
      const draw = new Blob(['q '+width+' 0 0 '+pageHeight+' 0 0 cm /QC Do Q']);
      object('<< /Length '+draw.size+' >>',draw);
      object('<< /Type /XObject /Subtype /Image /Width '+image.w+' /Height '+image.h+
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+image.blob.size+' >>',image.blob);
    }
    for(const {link,pageHeight} of annotations){
      const [x,y,w,h]=link.rect, target=images[link.page];
      const dest=(3+link.page*3)+' 0 R '+(link.top==null?'/Fit':'/XYZ null '+(target.h/3-link.top)+' null');
      object('<< /Type /Annot /Subtype /Link /Rect ['+[x,pageHeight-y-h,x+w,pageHeight-y].join(' ')+'] /Border [0 0 0] /A << /S /GoTo /D ['+dest+'] >> >>');
    }
    const xref = bytes;
    add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
    for (const offset of offsets.slice(1)) add(String(offset).padStart(10,'0')+' 00000 n \n');
    add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
    return new Blob(parts,{type:'application/pdf'});
  }

  function trace(ctx, series, flags, start, end, x, y, w, h, events=[]) {
    if (!series?.limits) return false;
    const range=fixedRange;
    const env = series.envelope;
    const timeX = t => x+w*(t-start)/(end-start || 1);
    const Y = v => y+h*(range[1]-v)/(range[1]-range[0]);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x,y,w,h);
    ctx.clip();
    ctx.fillStyle='#d98927';ctx.globalAlpha=.65;
    for(const group of events)for(const t of group.times??[])if(t>=start&&t<=end)ctx.fillRect(timeX(t),y,.65,h);
    ctx.globalAlpha=1;
    // Artifact intervals are small amber markers, not a shaded plot background.
    ctx.fillStyle = amber;
    for (const f of flags) ctx.fillRect(timeX(f.start),y,Math.max(1.6,timeX(f.end)-timeX(f.start)),1.2);
    ctx.fillStyle = green;
    ctx.lineWidth=.45;
    ctx.strokeStyle=green;
    // Clipped excursions are indicated at the corresponding plot edge.
    const clipped=[];
    function mark(px,lo,hi){
      if(px<x||px>x+w)return;
      if(hi>range[1])clipped.push([px,y]);
      if(lo<range[0])clipped.push([px,y+h-1.2]);
    }
    ctx.beginPath();
    if (!env) {
      // Short previews retain exact readings and explicit gap markers.
      let move=true;
      for (let i=0;i<series.x.length;i++) {
        if (!Number.isFinite(series.x[i]) || !Number.isFinite(series.y[i])) {
          move=true;
          continue;
        }
        const px=timeX(series.x[i]), py=Y(series.y[i]);
        mark(px,series.y[i],series.y[i]);
        if (move) { ctx.moveTo(px,py);ctx.fillRect(px,py,.45,.45); }
        else ctx.lineTo(px,py);
        move=false;
      }
    } else {
      const {low,high}=env;
      // Preserve short peaks when several summary bins share a printed pixel.
      // Use the original recording clock, including any excluded time at
      // either end. Restrict the envelope to the remaining plotted span.
      const left = timeX(env.start), right = timeX(env.end);
      const cols = Math.max(1,Math.round((right-left)*3));
      let previous;
      for (let j=0;j<cols;j++) {
        let min=Infinity, max=-Infinity;
        const first=Math.floor(j*low.length/cols), stop=Math.max(first+1,Math.floor((j+1)*low.length/cols));
        for (let k=first;k<stop;k++) {
          min=Math.min(min,low[k]);
          max=Math.max(max,high[k]);
        }
        if (min>max) { previous=null; continue; }
        const px=left+j/3, upper=Y(max), lower=Y(min);
        mark(px,min,max);
        ctx.fillRect(px,upper,.4,Math.max(.65,lower-upper));
        // Join only the nearest edges of disjoint adjacent ranges. Never
        // draw through a pause or alternate between overlapping extremes.
        if (previous && (previous.lower<upper || previous.upper>lower)) {
          const down=previous.lower<upper;
          ctx.moveTo(px-.17,down?previous.lower:previous.upper);
          ctx.lineTo(px+.17,down?upper:lower);
        }
        previous={upper,lower};
      }
    }
    ctx.stroke();
    ctx.fillStyle=amber;
    for(const [px,py] of clipped)ctx.fillRect(px,py,1.2,1.2);
    ctx.restore();
    const size=20,barHeight=h*size/(range[1]-range[0]);
    const bx=x-5, by=y+h/2-barHeight/2;
    ctx.strokeStyle=ink;
    ctx.lineWidth=.6;
    ctx.beginPath();
    ctx.moveTo(bx-2,by);ctx.lineTo(bx+2,by);
    ctx.moveTo(bx,by);ctx.lineTo(bx,by+barHeight);
    ctx.moveTo(bx-2,by+barHeight);ctx.lineTo(bx+2,by+barHeight);
    ctx.stroke();
    ctx.font='7px Arial, sans-serif';
    ctx.textAlign='right';
    ctx.fillStyle=ink;
    ctx.fillText(Number(size.toPrecision(2))+' Z',bx-4,y+h/2+2,27);
    return true;
  }

  function draw(ctx, rows, page, total, sort, all, windows, summaryPages, reviews, links) {
    function box(x,y,w,h,color) {
      ctx.fillStyle=color;
      ctx.fillRect(x,y,w,h);
    }
    function text(value,x,y,size,color=ink,bold=false,max=width,align='left') {
      ctx.font=(bold?'bold ':'')+size+'px Arial, sans-serif';
      ctx.fillStyle=color;
      ctx.textAlign=align;
      const chars=Array.from(String(value));
      let s=String(value);
      if (ctx.measureText(s).width>max) {
        let n=Math.min(chars.length,Math.ceil(max/size*3));
        do {
          n--;
          s=chars.slice(0,Math.ceil(n/2)).join('')+'…'+chars.slice(chars.length-Math.floor(n/2)).join('');
        } while(n>0 && ctx.measureText(s).width>max);
      }
      ctx.fillText(s,x,y,max);
    }
    const bottom=ctx.canvas.height/3;
    box(0,0,width,bottom,'white');
    box(20,19,4,26,green);
    text('FPViz   /   Quality Control',32,30,15,ink,true);
    const count = total===all ? total : total+' of '+all;
    text(count+' recording'+(all===1?'':'s')+'    ·    '+sort,32,44,8.5,muted);
    text('Overview '+(page+1)+' of '+summaryPages,592,30,9,ink,true,120,'right');
    text('Displayed time windows   /   corrected Z-score',592,44,8,muted,false,240,'right');
    const units = rows.map(rowUnits);
    let top=55;
    rows.forEach((row,i) => {
      const {data,record,index,options}=row;
      const {info,quality}=data;
      const h=units[i]*rowHeight;
      const title=recordingName(record);
      const path=record.path.split('/');
      path.pop();
      if (title!==record.photo.name) path.pop();
      const mid=top+h/2;
      text('#'+String(index+1).padStart(2,'0')+'   '+path.join('/'),21,mid-14,7,muted,false,138);
      text(title,21,mid,9,ink,true,138);
      if (info) text(formatPeakTime(info.duration)+'   ·   '+Number(info.rate.toFixed(2))+' Hz   ·   '+options.percentile+'% baseline'+(info.motionMethod==='lowess'?' · LOWESS':''),21,mid+13,7.3,muted,false,138);
      if (!info?.channels.length) text('Recording unavailable · check import notes',170,mid,9,amber);
      info?.channels.forEach((channel,k) => {
        const q=quality?.[k], score=q?.score, value=score?.value;
        const block=h/info.channels.length, y=top+k*block;
        const good=Number.isFinite(value);
        const color=!good?muted:value>=80?green:value>=50?amber:'#ac3844';
        const channelName=channel.label+(channel.wave && !channel.label.endsWith('-'+channel.wave)?' · '+channel.wave+' nm':'');
        text(channelName,169,y+11,7.5,ink,true,76);
        const starts=[248,342,436,535];
        metrics.forEach(([key,label],j) => {
          const factor=score?.factors?.find(f=>f.key===key) ?? (key==='decay_rise'?{value:score?.decay_rise}:null);
          text(label+'  '+(Number.isFinite(factor?.points)?reportPoints(score,factor)+'/'+factor.weight:'—'),starts[j],y+11,7.5,ink,false,starts[j+1]-starts[j]-3);
        });
        const {series,start,end}=windows.get(row)[k];
        const plotTop=y+15;
        if (!trace(ctx,series,q?.flagged || [],start,end,203,plotTop,328,plotHeight,data.eventPreview??data.overlay??[]))
          text(info.norm?'No retained samples in this window':'Corrected trace unavailable',203,y+block-6,7,muted);
        text(formatPeakTime(start),203,y+block-.5,6,muted);
        text(formatPeakTime(end),531,y+block-.5,6,muted,false,55,'right');
        const reason=score?.reason || '';
        const short=reason.includes('five upward')?'Few peaks':reason.includes('five peaks')?'Few timed peaks':reason.includes('60 seconds')?'Short trace':reason.includes('5 Hz')?'Low rate':reason.includes('Uneven')?'Uneven time':reason.includes('reference is flat')?'Flat reference':reason.includes('Reference fit')?'No ref. fit':reason.includes('baseline')?'No baseline':q?'Low variation':'No QC';
        const review=reviews.get(row)?.get(k),labels={high_frequency:'High-freq noise',sharp_artifact:'Sharp artifacts',missing_events:'Missing Events.csv'};
        scoreShield(ctx,value,549.5,y+4,32,26,color);
        if(good){
          metrics.forEach(([key,label],j)=>{
            const factor=score.factors?.find(f=>f.key===key),earned=reportPoints(score,factor);
            const lost=earned===null?null:Math.max(0,factor.weight-earned);
            text(label,542,y+36+j*7,6.7,muted,false,29);
            text(lost===null?'—':lost?'−'+lost:'0',589,y+36+j*7,6.7,lost?amber:green,true,18,'right');
          });
        }else text(short,565.5,y+38,6.5,muted,false,49,'center');
        if(review){
          text('Review ›',565.5,y+49,7,amber,true,49,'center');
          review.flags.forEach((flag,j)=>text(labels[flag.key]??flag.label,565.5,y+55+j*5.5,5.9,amber,false,49,'center'));
          links.push({rect:[539,y+3,53,block-6],page:review.page});
          review.back={page,top:y};
        }else{
          text(q&&score?.review?.flags?'No flags':q?'Review unavailable':'No QC',565.5,y+57,6.6,muted,false,49,'center');
        }
      });
      top+=h;
    });
    text('Processed · Shared −10 to +30 Z · amber: event, artifact or clipped excursion · Select Review to inspect flags',20,bottom-23,8,muted,false,510);
  }

  // All channel rows occupy identical physical space, even in multi-channel files.
  const rowUnits = row => Math.max(1,row.data.info?.channels.length || 0);

  function reviewPage(ctx,entry,links) {
    const {row,k,q,flags,back}=entry, info=row.data.info, score=q.score;
    const channel=info.channels[k], blue='#356cb2';
    function text(s,x,y,size=9,color=ink,bold=false,max=560){
      ctx.font=(bold?'bold ':'')+size+'px Arial, sans-serif';
      ctx.fillStyle=color;ctx.textAlign='left';ctx.fillText(String(s),x,y,max);
    }
    function line(x1,y1,x2,y2,color='#bfd0d8',w=.6){
      ctx.strokeStyle=color;ctx.lineWidth=w;ctx.beginPath();ctx.moveTo(x1,y1);ctx.lineTo(x2,y2);ctx.stroke();
    }
    function plot(series,x,y,w,h,xlo,xhi,range,color,transform=v=>v,marker=null){
      if(!series?.x?.length)return false;
      const [lo,hi]=range;
      const X=t=>x+w*(transform(t)-xlo)/(xhi-xlo),Y=v=>y+h*(hi-v)/(hi-lo||1);
      ctx.save();ctx.beginPath();ctx.rect(x,y,w,h);ctx.clip();
      if(marker!==null){const at=X(marker);line(at,y,at,y+h,amber,1);}
      ctx.strokeStyle=color;ctx.lineWidth=.8;ctx.beginPath();let move=true;
      for(let i=0;i<series.x.length;i++){
        const t=series.x[i],v=series.y[i];
        if(!Number.isFinite(t)||!Number.isFinite(v)||!Number.isFinite(transform(t))){move=true;continue;}
        if(move){ctx.moveTo(X(t),Y(v));move=false;}else ctx.lineTo(X(t),Y(v));
      }
      ctx.stroke();ctx.restore();
      line(x,y,x,y+h);line(x,y+h,x+w,y+h);
      text(Number(hi.toPrecision(3)),x-45,y+5,7,muted,false,42);
      text(Number(lo.toPrecision(3)),x-45,y+h,7,muted,false,42);
      return true;
    }
    function range(series){
      const r=series?.limits?.full;
      if(!r||!r.every(Number.isFinite))return null;
      const pad=Math.max((r[1]-r[0])*.05, Math.abs(r[0])*1e-6,1e-9);
      return [r[0]-pad,r[1]+pad];
    }
    ctx.fillStyle='white';ctx.fillRect(0,0,width,height);
    text('FPViz / Review',20,30,16,ink,true);
    text('‹ Back to score',470,30,11,green,true,122);
    links.push({rect:[463,13,129,25],page:back.page,top:back.top});
    text('#'+String(row.index+1).padStart(2,'0')+' · '+recordingName(row.record)+' · '+channel.label+(channel.wave?' · '+channel.wave+' nm':''),20,51,11,ink,true);
    text(row.record.path,20,66,8,muted);
    text('FPViz QC: '+(score.value??'N/A')+' / 100 · '+flags.length+' advisory '+(flags.length===1?'flag':'flags')+' · no score deduction',20,82,9,muted);
    let top=99;
    for(const f of flags){
      const elapsed=Number.isFinite(f.time)?f.time-info.raw_first:null;
      text(f.label+(elapsed===null?'':' · '+formatPeakTime(elapsed)),20,top+16,12,amber,true);
      text(f.detail,20,top+30,8,muted);
      if(f.key==='missing_events'){
        top+=48;
      }else if(f.key==='high_frequency'){
        const s=score.review.spectrum, maxHz=Math.min(5,s?.frequency?.at(-1)??0);
        const values=s?.power?.filter((v,i)=>s.frequency[i]>=.1&&s.frequency[i]<=maxHz&&Number.isFinite(v))??[];
        if(values.length&&maxHz>.1){
          const lo=Math.min(...values),hi=Math.max(...values);
          const r=[lo,Math.max(lo+1,hi)];
          const x=75,y=top+44,w=500,h=95,cutoff=score.review.cutoff;
          const cutX=x+w*(Math.log10(cutoff)+1)/(Math.log10(maxHz)+1);
          if(cutX<x+w){ctx.fillStyle='#f6dfdc';ctx.fillRect(Math.max(x,cutX),y,x+w-Math.max(x,cutX),h);}
          plot({x:s.frequency,y:s.power},x,y,w,h,-1,Math.log10(maxHz),r,green,Math.log10,cutoff);
          for(const hz of [.1,1,2,5])if(hz<=maxHz)text(hz+' Hz',x+w*(Math.log10(hz)+1)/(Math.log10(maxHz)+1)-8,y+h+12,7,muted);
          text('Raw power (dB/Hz) · flag threshold '+(100*score.review.highThreshold).toFixed(1)+'% · score uses no spectral points',75,y-4,8,muted);
        }else text('Raw power spectrum unavailable.',20,top+55,9,muted);
        top+=168;
      }else{
        const view=q.reviewViews?.find(v=>v.key===f.key);
        if(view&&view.end>view.start&&view.raw?.length){
          const x=78,w=497,panelH=43;
          const panels=[[view.raw[0],'Signal (AU)',green],[view.raw[1],'Reference (AU)',blue],[view.corrected,'Corrected Z',green]];
          panels.forEach(([s,label,color],i)=>{
            const y=top+47+i*55,r=range(s);
            text(label,20,y-4,8,color,true);
            if(r)plot(s,x,y,w,panelH,view.start,view.end,r,color,v=>v,f.time);
            else text('Unavailable',x,y+20,8,muted);
          });
          const y=top+47+2*55+panelH+12;
          text((view.start-info.raw_first).toFixed(1)+' s',78,y,7,muted);
          text((view.end-info.raw_first).toFixed(1)+' s from recording start',452,y,7,muted,false,123);
          text('Independent detail axes · amber line: strongest flagged time',78,y+12,8,muted);
          top+=235;
        }else{
          text('Time-local preview unavailable. Inspect this time in the recording.',20,top+53,9,muted);
          top+=72;
        }
      }
    }
    text('Review flags are advisory: they do not remove samples or deduct points.',20,771,8,muted);
  }

  async function build(rows, sort, all, progress) {
    if (!rows.length) throw Error('No matching recordings.');
    const canvas=document.createElement('canvas');
    canvas.width=width*3;
    const ctx=canvas.getContext('2d');
    const images=[],groups=[],reviews=new Map(),entries=[];
    let group=[],count=0;
    for(const row of rows){
      const n=rowUnits(row);
      if(group.length&&count+n>perPage){groups.push(group);group=[];count=0;}
      group.push(row);count+=n;
      row.data.info?.channels.forEach((_,k)=>{
        const q=row.data.quality?.[k],flags=q?.score?.review?.flags??[];
        if(!flags.length)return;
        const entry={row,k,q,flags};
        if(!reviews.has(row))reviews.set(row,new Map());
        reviews.get(row).set(k,entry);entries.push(entry);
      });
    }
    if(group.length)groups.push(group);
    entries.forEach((e,i)=>{e.page=groups.length+i;});
    // Snapshot every channel's independent zoom and pan before the first page yields.
    const windows=new Map(rows.map(row=>[row,row.data.info?.channels.map((_,k)=>{
      const key=row.qcDurations?.[k]??'900', seconds=key==='all'?null:Number(key);
      const view=FPVizBatch.qcWindow(row.data.info,seconds,row.qcPan?.[k]);
      return {...view,series:FPVizBatch.panTrace(row.data,k,seconds,view.start)};
    })??[]]));
    async function render(pageHeight,paint){
      progress(images.length+1,groups.length+entries.length);
      canvas.height=pageHeight*3;ctx.scale(3,3);
      const links=[];paint(links);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.95));
      if(blob?.type!=='image/jpeg')throw Error('Could not render the QC report.');
      images.push({blob,w:canvas.width,h:canvas.height,links});
    }
    for(const [page,group] of groups.entries()){
      const extra=Math.max(0,group.reduce((n,r)=>n+rowUnits(r),0)-perPage);
      await render(height+extra*rowHeight,links=>draw(ctx,group,page,rows.length,sort,all,windows,groups.length,reviews,links));
    }
    for(const entry of entries)await render(height,links=>reviewPage(ctx,entry,links));
    canvas.width=0;
    return pdf(images);
  }
  return {build};
})();
