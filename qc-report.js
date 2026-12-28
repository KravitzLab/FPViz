// Render from the worker summaries, including recordings outside the viewport.
// Each page is encoded locally, so filenames can use any font the browser supports.
const FPVizReport = (() => {
  'use strict';
  const width = 612, height = 792, perPage = 10;
  const ink = '#182e44', muted = '#496274', green = '#087568', amber = '#995008';
  const metrics = [['peak_quality','Peaks'],['reference_overlap','Ref.']];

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
    for (const image of images) {
      const id = offsets.length, pageHeight = image.h/3;
      object('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+width+' '+pageHeight+'] '+
        '/Resources << /XObject << /QC '+(id+2)+' 0 R >> >> /Contents '+(id+1)+' 0 R >>');
      const draw = new Blob(['q '+width+' 0 0 '+pageHeight+' 0 0 cm /QC Do Q']);
      object('<< /Length '+draw.size+' >>',draw);
      object('<< /Type /XObject /Subtype /Image /Width '+image.w+' /Height '+image.h+
        ' /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length '+image.blob.size+' >>',image.blob);
    }
    const xref = bytes;
    add('xref\n0 '+offsets.length+'\n0000000000 65535 f \n');
    for (const offset of offsets.slice(1)) add(String(offset).padStart(10,'0')+' 00000 n \n');
    add('trailer\n<< /Size '+offsets.length+' /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
    return new Blob(parts,{type:'application/pdf'});
  }

  function reportRange(series, shared) {
    const bounds=shared??series?.limits?.middle999??series?.limits?.auto;
    if(!bounds||!bounds.every(Number.isFinite))return null;
    const [lo,hi]=bounds,span=hi-lo,mid=(lo+hi)/2;
    // Preserve the actual robust amplitude range; the scale bar is a separate ruler.
    const size=Math.max(5,span*1.08);
    return [mid-size/2,mid+size/2];
  }

  function trace(ctx, series, flags, start, end, x, y, w, h, shared) {
    const range = reportRange(series, shared);
    if (!series?.limits) return false;
    if (!range) return false;
    const env = series.envelope;
    const timeX = t => x+w*(t-start)/(end-start || 1);
    const Y = v => y+h*(range[1]-v)/(range[1]-range[0]);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x,y,w,h);
    ctx.clip();
    // Artifact intervals are small amber markers, not a shaded plot background.
    ctx.fillStyle = amber;
    for (const f of flags) ctx.fillRect(timeX(f.start),y,Math.max(1.6,timeX(f.end)-timeX(f.start)),1.2);
    ctx.fillStyle = green;
    ctx.lineWidth=.45;
    ctx.strokeStyle=green;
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
    ctx.restore();
    // A labelled ruler, independent of the plot limits and proportional to the trace.
    const span=range[1]-range[0];
    const size=[20,10,5].find(v=>v<=span*.75)??5,barHeight=h*size/span;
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

  function draw(ctx, rows, page, total, sort, all, shared, seconds, span) {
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
    text('Page '+(page+1)+' of '+Math.ceil(total/perPage),592,30,9,ink,true,120,'right');
    const endLabel=seconds==null ? formatPeakTime(span) : seconds/60+' min';
    text('0–'+endLabel+'   /   corrected Z-score',592,44,8,muted,false,240,'right');
    const units = rows.map(rowUnits);
    const step = 69/2;
    let top=55;
    rows.forEach((row,i) => {
      const {data,record,index,options}=row;
      const {info,quality}=data;
      const plots=FPVizBatch.reportPlots(data,seconds);
      const h=units[i]*step;
      box(20,top,572,.55,'#bfd0d8');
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
          text(label+'  '+(Number.isFinite(factor?.points)?factor.points.toFixed(1)+'/'+factor.weight:'—'),starts[j],y+11,7.5,ink,false,starts[j+1]-starts[j]-3);
        });
        const series=plots[k]?.series[0];
        const start=info.raw_first, end=start+span;
        const plotTop=y+15, plotHeight=block-15-(i===0&&k===0?9:4);
        if (!trace(ctx,series,q?.flagged || [],start,end,203,plotTop,328,plotHeight,shared))
          text(info.norm?'No retained samples in this window':'Corrected trace unavailable',203,y+block-6,7,muted);
        if (i===0 && k===0) {
          text('0',203,y+block-.5,6,muted);
          text(endLabel,531,y+block-.5,6,muted,false,45,'right');
        }
        const center=y+block/2;
        box(539,y+3,53,block-6,'#f0f5f7');
        const reason=score?.reason || '';
        const short=reason.includes('five upward')?'Few peaks':reason.includes('five peaks')?'Few timed peaks':reason.includes('60 seconds')?'Short trace':reason.includes('5 Hz')?'Low rate':reason.includes('Uneven')?'Uneven time':reason.includes('reference is flat')?'Flat reference':reason.includes('Reference fit')?'No ref. fit':reason.includes('baseline')?'No baseline':q?'Low variation':'No QC';
        text(good?value:'N/A',565,center+(good?1:-4),good?13:11,color,true,50,'center');
        if(!good)text(short,565,center+4,6,muted,false,50,'center');
        text(q ? (score?.review?.flags?.length??0)+' review' : 'No QC',565,center+(good?10:11),good?7:6,score?.review?.flags?.length?amber:muted,false,50,'center');
      });
      top+=h;
    });
    box(20,bottom-39,572,.6,'#bfd0d8');
    text('Processed · '+(shared?'Shared Y limits':'Independent Y limits')+' · 5/10/20 Z scale bars · Amber: artifact markers · Peak QC (70/30)',20,bottom-23,8,muted,false,510);
    text('QC / 100',592,bottom-23,8,ink,true,55,'right');
  }

  const rowUnits = row => Math.max(2,row.data.info?.channels.length || 0);

  async function build(rows, sort, all, progress, shareY = false, seconds = 900) {
    if (!rows.length) throw Error('No matching recordings.');
    const canvas=document.createElement('canvas');
    canvas.width=width*3;

    const ctx=canvas.getContext('2d');

    const images=[];
    // All uses the longest matching recording so shorter traces retain
    // the same horizontal time scale.
    const span=seconds ?? Math.max(1,...rows.map(({data}) =>
      data.info ? data.info.raw_last-data.info.raw_first : 0));
    const shared=shareY ? FPVizBatch.sharedQCScale(rows,seconds) : null;
    for (let i=0;i<rows.length;i+=perPage) {
      progress(images.length+1,Math.ceil(rows.length/perPage));
      const group=rows.slice(i,i+perPage);
      // Keep a recording intact even for files with more than two channels.
      const extra=Math.max(0,group.reduce((n,r)=>n+rowUnits(r),0)-2*perPage);
      canvas.height=(height+Math.ceil(extra*34.5))*3;
      ctx.scale(3,3);
      draw(ctx,group,images.length,rows.length,sort,all,shared,seconds,span);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.95));
      if (blob?.type!=='image/jpeg') throw Error('Could not render the QC report.');
      images.push({blob,w:canvas.width,h:canvas.height});
    }
    canvas.width=0;
    return pdf(images);
  }
  return {build};
})();
