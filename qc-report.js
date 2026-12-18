// Render from the worker summaries, including recordings outside the viewport.
// Each page is encoded locally, so filenames can use any font the browser supports.
const FPVizReport = (() => {
  'use strict';
  const width = 612, height = 792, perPage = 10;
  const ink = '#182e44', muted = '#496274', green = '#087568', amber = '#995008';
  const metrics = [['peak_dominance','Dominance'],['low_fraction','<2 Hz'],
    ['decay_rise','Decay/rise'],['reference_r','Ref. r']];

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

  function trace(ctx, series, mode, flags, x, y, w, h) {
    const range = series && FPVizEngine.traceRange([series], mode);
    if (!range) return false;
    const env = series.envelope || FPVizEngine.amplitudeEnvelope(series.x,series.y,Math.round(w*3));
    const {low,high,start,end} = env;
    const timeX = t => x+w*(t-start)/(end-start || 1);
    const Y = v => y+h*(range[1]-v)/(range[1]-range[0]);
    ctx.save();
    ctx.beginPath();
    ctx.rect(x,y,w,h);
    ctx.clip();
    ctx.fillStyle = '#eaf2f4';
    ctx.fillRect(x,y,w,h);
    ctx.fillStyle = '#ffce7d';
    for (const f of flags) ctx.fillRect(timeX(f.start),y,Math.max(1.6,timeX(f.end)-timeX(f.start)),h);
    ctx.fillStyle = green;
    // Preserve short peaks when several summary bins share a printed pixel.
    const cols = Math.round(w*3);
    let previous;
    ctx.lineWidth=.45;
    ctx.strokeStyle=green;
    ctx.beginPath();
    for (let j=0;j<cols;j++) {
      let min=Infinity, max=-Infinity;
      const first=Math.floor(j*low.length/cols), stop=Math.floor((j+1)*low.length/cols);
      for (let k=first;k<stop;k++) {
        min=Math.min(min,low[k]);
        max=Math.max(max,high[k]);
      }
      if (min>max) { previous=null; continue; }
      const px=x+j/3, upper=Y(max), lower=Y(min);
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
    ctx.stroke();
    ctx.restore();
    return true;
  }

  function draw(ctx, rows, page, total, sort, all) {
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
    text('Corrected Z-score   /   before filtering',592,44,8,muted,false,240,'right');
    const units = rows.map(rowUnits);
    const step = 69/2;
    let top=55;
    rows.forEach((row,i) => {
      const {data,record,index,options,scales}=row;
      const {info,quality,norm}=data;
      const h=units[i]*step;
      box(20,top,572,.55,'#bfd0d8');
      const title=recordingName(record);
      const path=record.path.split('/');
      path.pop();
      if (title!==record.photo.name) path.pop();
      const mid=top+h/2;
      text('#'+String(index+1).padStart(2,'0')+'   '+path.join('/'),21,mid-14,7,muted,false,138);
      text(title,21,mid,9,ink,true,138);
      if (info) text(formatPeakTime(info.duration)+'   ·   '+Number(info.rate.toFixed(2))+' Hz   ·   '+options.percentile+'% baseline',21,mid+13,7.3,muted,false,138);
      if (!info?.channels.length) text('Recording unavailable · check import notes',170,mid,9,amber);
      info?.channels.forEach((channel,k) => {
        const q=quality?.[k], score=q?.score, value=score?.value;
        const block=h/info.channels.length, y=top+k*block;
        const good=Number.isFinite(value);
        const color=!good?muted:value>=80?green:value>=50?amber:'#ac3844';
        const channelName=channel.label+(channel.wave && !channel.label.endsWith('-'+channel.wave)?' · '+channel.wave+' nm':'');
        text(channelName,169,y+11,7.5,ink,true,76);
        const starts=[248,333,393,467,535];
        metrics.forEach(([key,label],j) => {
          const factor=score?.factors?.find(f=>f.key===key);
          text(label+'  '+qualityValue(factor?.value,key),starts[j],y+11,7.5,ink,false,starts[j+1]-starts[j]-3);
        });
        const mode=scales.get('quality:'+k) || 'auto';
        if (!trace(ctx,norm?.[k]?.series[0],mode,q?.flagged || [],169,y+15,362,block-20))
          text('Corrected trace unavailable',169,y+block-6,7,muted);
        const center=y+block/2;
        box(539,y+3,53,block-6,'#f0f5f7');
        text(good?value:'N/A',565,center+1,13,color,true,50,'center');
        text(q ? q.flags+' flag'+(q.flags===1?'':'s') : 'No QC',565,center+10,7,q?.flags?amber:muted,false,50,'center');
      });
      top+=h;
    });
    box(20,bottom-39,572,.6,'#bfd0d8');
    text('Each trace uses its own Y scale. Amber marks possible artifacts. Scores include any stability deduction.',20,bottom-23,8,muted);
    text('QC / 100',592,bottom-23,8,ink,true,55,'right');
  }

  const rowUnits = row => Math.max(2,row.data.info?.channels.length || 0);

  async function build(rows, sort, all, progress) {
    if (!rows.length) throw Error('No matching recordings.');
    const canvas=document.createElement('canvas');
    canvas.width=width*3;

    const ctx=canvas.getContext('2d');

    const images=[];
    for (let i=0;i<rows.length;i+=perPage) {
      progress(images.length+1,Math.ceil(rows.length/perPage));
      const group=rows.slice(i,i+perPage);
      // Keep a recording intact even for files with more than two channels.
      const extra=Math.max(0,group.reduce((n,r)=>n+rowUnits(r),0)-2*perPage);
      canvas.height=(height+Math.ceil(extra*34.5))*3;
      ctx.scale(3,3);
      draw(ctx,group,images.length,rows.length,sort,all);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.95));
      if (blob?.type!=='image/jpeg') throw Error('Could not render the QC report.');
      images.push({blob,w:canvas.width,h:canvas.height});
    }
    canvas.width=0;
    return pdf(images);
  }
  return {build};
})();
