'use strict';

(function (root) {
  const N = typeof module !== 'undefined' ? require('./numerics.js') : root.FPVizNumerics;
  const SharedPeakQC=typeof module !== 'undefined'?require('./peak-qc-shared.js'):root.FPSharedPeakQC;
  // Fixed acquisition-based technical QC, ported from the FPX validation engine.
  const TechnicalQC = (() => {
const PROTOCOL='technical-rms-v1',ANCHORS=Object.freeze({noise:0.00658942508402577,referenceLow:0.0020332891091302805,referenceHigh:0.2260202705920978,coincidenceLow:.1,coincidenceHigh:.6});
const quant=(x,p)=>N.quantileInPlace(Float64Array.from(x),p),med=x=>quant(x,.5),clamp=x=>Math.max(0,Math.min(1,x));
const diff=x=>Float64Array.from({length:x.length-1},(_,i)=>x[i+1]-x[i]);
const mad=x=>{const m=med(x);return 1.4826*quant(Float64Array.from(x,v=>Math.abs(v-m)),.5);};
function inspectChannel(t,x,scale=1){
 if(t.length!==x.length||t.length<2)return {invalid:true,reason:'Missing channel',n:t.length};
 const dt=[],n=x.length;let nonmonotonic=0,nonfinite=0,lo=Infinity,hi=-Infinity,nonpositive=0;
 for(let i=0;i<n;i++){if(!Number.isFinite(x[i])||!Number.isFinite(t[i]))nonfinite++;if(x[i]<=0)nonpositive++;lo=Math.min(lo,x[i]);hi=Math.max(hi,x[i]);if(i){const d=(t[i]-t[i-1])*scale;if(d>0)dt.push(d);else nonmonotonic++;}}
 if(!dt.length||nonfinite)return {invalid:true,reason:'Invalid or nonfinite samples/timestamps',n,nonmonotonic,nonfinite};
 const nominal=med(dt),limit=Math.max(.5,3*nominal);let gaps=0,maxGap=0,start=0,longest=0,atMin=0,atMax=0;
 for(let i=0;i<n;i++){if(x[i]===lo)atMin++;if(x[i]===hi)atMax++;
  if(i){const d=(t[i]-t[i-1])*scale;maxGap=Math.max(maxGap,d);if(d>limit)gaps++;
   if(x[i]!==x[i-1]||d<=0||d>limit){longest=Math.max(longest,(t[i-1]-t[start])*scale+nominal);start=i;}
  }
 }
 longest=Math.max(longest,(t[n-1]-t[start])*scale+nominal);
 const rail=Math.max(atMin,atMax)/n,median=med(x),flat=lo===hi;
 return {n,nominalRate:1/nominal,median,flat,rail,longestHold:longest,gaps,maxGap,nonmonotonic,nonpositiveFraction:nonpositive/n,invalid:flat||rail>=.9||!(median>0),reason:flat?'Constant channel':rail>=.9?'Channel occupies an observed extreme for ≥90% of samples':!(median>0)?'Nonpositive raw fluorescence baseline; fractional QC is not defined':null};
}
function inspect(t,y,x,scale=1,missingRows=0){
 return {source:'original aligned samples',signal:inspectChannel(t,y,scale),reference:inspectChannel(t,x,scale),missingRows};
}
// SciPy resample_poly style: rational up/down, Kaiser(beta=5) FIR, 10*max(up,down)
// half length, zero-phase centered convolution and linear edge extrapolation.
function ratio(rate){
 if(Math.abs(rate-Math.round(rate))/rate<.001)rate=Math.round(rate);
 const target=5/rate;let up=1,down=1,err=Infinity;
 for(let q=1;q<=3000;q++){const p=Math.round(target*q);if(p<1)continue;const e=Math.abs(target-p/q);if(e<err){up=p;down=q;err=e;}if(e<1e-14)break;}
 return [up,down];
}
function bessel0(x){let a=1,s=1;for(let i=1;i<40;i++){a*=x*x/(4*i*i);s+=a;if(a<s*1e-15)break;}return s;}
function resample5(x,rate){
 const [up,down]=ratio(rate);if(up===down)return Float64Array.from(x);
 const m=Math.max(up,down),half=10*m,filter=new Float64Array(2*half+1),den=bessel0(5);let sum=0;
 for(let i=-half;i<=half;i++){const u=i/m,k=i===0?1:Math.sin(Math.PI*u)/(Math.PI*u);const v=k*bessel0(5*Math.sqrt(Math.max(0,1-(i/half)**2)))/den;filter[i+half]=v;sum+=v;}
 for(let i=0;i<filter.length;i++)filter[i]*=up/sum;
 const y=new Float64Array(Math.ceil(x.length*up/down)),last=x.length-1,slope=(x[last]-x[0])/last;
 for(let i=0;i<y.length;i++){const k=i*down,first=Math.ceil((k-half)/up),end=Math.floor((k+half)/up);let s=0;
  for(let j=first;j<=end;j++){const v=j<0?x[0]+j*slope:j>last?x[last]+(j-last)*slope:x[j];s+=v*filter[k-j*up+half];}
  y[i]=s;
 }
 return y;
}
function detrend(x){const half=75,w=151,out=new Float64Array(x.length),last=x.length-1;let s=half*x[0];for(let j=0;j<=half;j++)s+=x[Math.min(last,j)];
 for(let i=0;i<x.length;i++){out[i]=x[i]-s/w;s+=x[Math.min(last,i+half+1)]-x[Math.max(0,i-half)];}
 return out;
}
// Compact exact-count histograms of the same data used by the score.
function technicalHistogram(values,marker){
 const max=Math.max(1e-9,marker*1.2,quant(values,.99)),bins=24,counts=Array(bins).fill(0);
 let overflow=0;
 for(const v of values){if(v>max)overflow++;else counts[Math.min(bins-1,Math.floor(v/max*bins))]++;}
 return {counts,max,marker,overflow,n:values.length};
}
function features(y,x,display=false){
 const ly=med(y),lx=med(x);if(!(ly>0&&lx>0))throw Error('Nonpositive fluorescence baseline in retained recording');
 const d=diff(y),quiet=Float64Array.from({length:d.length-4},(_,i)=>(Math.abs(d[i])+Math.abs(d[i+4]))/2),cut=quant(quiet,.25),selected=[];
 for(let i=0;i<quiet.length;i++)if(quiet[i]<=cut)selected.push(d[i+2]);
 const noise=mad(selected)/Math.SQRT2/ly,lp=N.butterworth(2,1.6,5);
 const fl=detrend(N.zeroPhase(y,lp).map(v=>v/ly)),fr=detrend(N.zeroPhase(x,lp).map(v=>v/lx));
 const refamp=quant(fr.map(Math.abs),.95),dx=diff(fl),dr=diff(fr),refCut=quant(dr.map(Math.abs),.85),signalCut=quant(dx.map(Math.abs),.85),indices=[];
 for(let i=6;i<dr.length-6;i++)if(Math.abs(dr[i])>=refCut&&Math.abs(dr[i])>1e-12)indices.push(i);
 let coinc=0;const lags=[];
 if(indices.length>=10)for(let lag=-3;lag<=3;lag++){let hits=0;for(const i of indices)if(Math.abs(dx[i+lag])>=signalCut)hits++;const excess=Math.max(0,(hits/indices.length-.15)/.85);coinc=Math.max(coinc,excess);if(display)lags.push({lag:lag/5,excess});}
 let diagnostics=null;
 if(display){
  const center=med(selected);
  diagnostics={
   quiet_noise:technicalHistogram(selected.map(v=>1.4826*Math.abs(v-center)/Math.SQRT2/ly),noise),
   reference_activity:technicalHistogram(fr.map(Math.abs),refamp),
   coincidence:{lags,marker:coinc,n:indices.length}
  };
 }
 return {noise,refamp,coinc,diagnostics};
}
function score(record){
 const integrity=record.integrity||{...inspect(record.t,record.y,record.x),source:record.source==='synthetic'?'generated samples':'original aligned samples'},warnings=[];
 const result={protocol:PROTOCOL,value:null,integrity,warnings,components:[],rate:5,anchors:ANCHORS};
 for(const [label,ch] of [['Fluorescence',integrity.signal],['Reference',integrity.reference]]){
  if(ch?.invalid)return {...result,reason:label+': '+ch.reason};
  if(ch?.longestHold>=2-1e-8)warnings.push(label+': repeated samples for '+ch.longestHold.toFixed(1)+' s');
  if(ch?.rail>=.01)warnings.push(label+': '+(100*ch.rail).toFixed(1)+'% at an observed extreme (possible clipping/quantization)');
  if(ch?.gaps)warnings.push(label+': '+ch.gaps+' timestamp gap(s)');
  if(ch?.nonmonotonic)warnings.push(label+': '+ch.nonmonotonic+' non-increasing timestamps');
  if(ch?.nonpositiveFraction>.05)warnings.push(label+': many nonpositive values; confirm the instrument baseline');
 }
 if(integrity.missingRows)warnings.push(integrity.missingRows+' nonfinite/empty row(s) omitted during import');
 if(integrity.retainedFraction<.999)warnings.push('Only '+(100*integrity.retainedFraction).toFixed(1)+'% of finite rows retained (longest continuous segment)');
 if(record.irregular>.05)return {...result,reason:'Uneven timestamps make technical QC unreliable'};
 if(!(record.rate>=4.995&&record.rate<=1000))return {...result,reason:'Requires 5–1000 Hz input; validated primarily at 5–20 Hz'};
 const duration=record.t.at(-1)-record.t[0];if(!(duration>=59.5))return {...result,reason:'At least 60 seconds of continuous paired samples required'};
 if(record.y.every(v=>v===record.y[0])||record.x.every(v=>v===record.x[0]))return {...result,reason:'Constant channel in retained continuous segment'};
 if(duration<179.5)warnings.push('Less than 3 minutes; provisional estimate');
 try{
  const y=resample5(record.y,record.rate),x=resample5(record.x,record.rate),f=features(y,x,record.diagnostics===true);
  const penalties=[50*f.noise/(f.noise+ANCHORS.noise),30*clamp(Math.log10(Math.max(f.refamp,1e-12)/ANCHORS.referenceLow)/Math.log10(ANCHORS.referenceHigh/ANCHORS.referenceLow)),20*clamp((f.coinc-ANCHORS.coincidenceLow)/(ANCHORS.coincidenceHigh-ANCHORS.coincidenceLow))];
  const values=[f.noise,f.refamp,f.coinc],labels=['Quiet-pair noise','Reference activity','Signal/reference coincidence'],max=[50,30,20];
  if(!penalties.every(Number.isFinite))throw Error('Nonfinite QC estimate');
  const keys=['quiet_noise','reference_activity','coincidence'];
  const components=labels.map((label,i)=>({key:keys[i],label,weight:max[i],risk:penalties[i]/max[i],value:values[i]}));
  const additiveValue=100-penalties.reduce((s,v)=>s+v,0);
  const value=100*(1-Math.sqrt(components.reduce((s,c)=>s+c.weight/100*c.risk**2,0)));
  return {...result,components,value,additiveValue,duration,diagnostics:f.diagnostics};
 }catch(e){return {...result,reason:e.message};}
}

return {PROTOCOL,ANCHORS,inspect,score,features,resample5};
  })();
  const channels = ['Fluorescence', 'UV'];
  const debleached = ['Debleached Fluorescence', 'Debleached UV'];
  const zColumns = ['CorrectedFluorescence_Z', 'Corrected_Fluorescence_Z_25'];
  const bandpassColumns = ['Bandpass_CorrectedFluorescence_Z', 'Bandpass_Corrected_Fluorescence_Z_25'];
  const adaptiveColumns = ['Adaptive_CorrectedFluorescence_Z', 'Adaptive_Corrected_Fluorescence_Z_25'];
  const filteredColumns = () => bandpassColumns;
  const trackingColumns = [
    'Tracking_X_px', 'Tracking_Y_px', 'Tracking_X_cm', 'Tracking_Y_cm', 'Tracking_Speed_cm_s_1Hz'
  ];
  // Per-channel columns, in export order. A one-channel recording uses these names as they are;
  // with several channels each is prefixed with the channel ID (CH1_Fluorescence) and exported with its label.
  const channelColumns = [
    ...channels, ...debleached, 'Estimated Motion', 'CorrectedFluorescence', ...zColumns, ...bandpassColumns, ...adaptiveColumns
  ];
  const leading = ['TimeStamp', 'TimeStamp_Sec', 'Events', 'DecodedEvents'];
  // Default colors for each channel's signal (470 or 560 nm) and its 410 nm reference.
  // Use green for the first channel and purple for the second, with separate reference shades.
  const channelPalette = [
    { signal: '#38ad86', reference: '#659df0' },
    { signal: '#a77be0', reference: '#c5a8ef' },
    { signal: '#e0a030', reference: '#b395e5' },
    { signal: '#ef766f', reference: '#3fb8c4' }
  ];
  const hexColor = /^#[0-9a-f]{6}$/i;
  function signalColorsShareHue(colors) {
    const hues = colors.map(color => {
      const rgb = [1, 3, 5].map(index => parseInt(color.slice(index, index + 2), 16) / 255);
      const [r, g, b] = rgb, max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min;
      if (!delta || max === 0) return { hue: 0, saturation: 0 };
      let hue = max === r ? 60 * (((g - b) / delta) % 6)
        : max === g ? 60 * ((b - r) / delta + 2)
        : 60 * ((r - g) / delta + 4);
      if (hue < 0) hue += 360;
      return { hue, saturation: delta / max };
    });
    return hues.some((current, index) => hues.slice(index + 1).some(other => {
      const distance = Math.abs(current.hue - other.hue);
      return current.saturation >= .25 && other.saturation >= .25 && Math.min(distance, 360 - distance) < 55;
    }));
  }
  const finite = Number.isFinite;

  // RWD writes a 410 nm column and one or more signal columns (470, 560) per fiber: CH1-410, CH1-470, CH2-410, ...
  // Each signal column paired with its fiber's 410 nm reference becomes one channel.
  function detectChannels(columns) {
    const fibers = new Map();
    for (const column of columns) {
      const match = /^CH(\d+)-(\d{3})$/.exec(column.trim());
      if (!match) continue;
      if (!fibers.has(match[1])) fibers.set(match[1], {});
      fibers.get(match[1])[match[2]] = column;
    }
    const found = [];
    for (const [number, waves] of [...fibers].sort(([a], [b]) => a - b)) {
      const signals = Object.keys(waves).filter(wave => wave !== '410').sort();
      if (!waves['410']) continue;
      for (const wave of signals) {
        const id = signals.length > 1 ? `CH${number}-${wave}` : `CH${number}`;
        found.push({ id, label: id, wave, signal: waves[wave], reference: waves['410'] });
      }
    }
    return found;
  }
  const csvMissing = new Set([
    '', '#N/A', '#N/A N/A', '#NA', '-1.#IND', '-1.#QNAN', '-NaN', '-nan',
    '1.#IND', '1.#QNAN', '<NA>', 'N/A', 'NA', 'NULL', 'NaN', 'None', 'n/a', 'nan', 'null'
  ]);

  // Stream full files directly into columns. Only the header probe keeps rows.
  function csvRecords(input, limit = Infinity, consume = null) {
    const text = input.replace(/^\uFEFF/, '');
    const rows = [];
    // Plain CSV recordings need no character-by-character quote state.
    // Stream one row at a time using native string scanning; retain the
    // general parser for quoted fields, embedded newlines and bare CRs.
    if (consume && !text.includes('"') && !/\r(?!\n)/.test(text)) {
      let count = 0;
      for (let first = 0; first < text.length;) {
        let end = text.indexOf('\n', first);
        if (end < 0) end = text.length;
        const stop = end > first && text[end - 1] === '\r' ? end - 1 : end;
        const row = text.slice(first, stop).split(',');
        if (row.length > 1 || row[0].trim()) {
          consume(row, count++);
          if (count === limit) break;
        }
        first = end + 1;
      }
      return rows;
    }
    let row = [], field = '', quoted = false, lineHasContent = false, count = 0;
    function finishRow() {
      row.push(field);
      if (lineHasContent || row.length > 1 || field.trim()) {
        if (consume) consume(row, count);
        else rows.push(row);
        count++;
      }
      row = [];
      field = '';
      lineHasContent = false;
    }
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch !== '"') field += ch;
        else if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else quoted = false;
      } else if (ch === '"' && field === '') {
        quoted = true;
        lineHasContent = true;
      } else if (ch === ',') {
        row.push(field);
        field = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        finishRow();
        if (count === limit) return rows;
      } else {
        // Most samples are plain numbers. Copy the field once, preserving
        // quoted commas, embedded newlines and escaped quotes above.
        const start = i;
        while (i + 1 < text.length && text[i + 1] !== ',' && text[i + 1] !== '\n' && text[i + 1] !== '\r') i++;
        field += text.slice(start, i + 1);
      }
    }
    if (quoted) throw Error('CSV contains an unterminated quoted field.');
    finishRow();
    return rows;
  }

  // Some systems name the two readings instead of reporting wavelengths.
  // Use the original keys for the data and audit, even if X follows Y.
  function namedColumns(fields) {
    const keys = new Map();
    for (const field of fields) {
      const key = field.toLowerCase().replace(/[\s_-]/g, '').replace(/^isobestic$/, 'isosbestic');
      if (['time', 'fluorescence', 'isosbestic', 'xposition', 'yposition'].includes(key)) {
        if (keys.has(key)) throw Error('Ambiguous CSV columns: ' + keys.get(key) + ' and ' + field);
        keys.set(key, field);
      }
    }
    const time = keys.get('time'), signal = keys.get('fluorescence'), reference = keys.get('isosbestic');
    if (!time || !signal || !reference) return null;
    return { time, signal, reference, x: keys.get('xposition'), y: keys.get('yposition') };
  }

  function headerTypes(fields) {
    const columns = new Set(fields.map(field => field.trim()));
    const types = [];
    if ((columns.has('Time') || columns.has('TimeStamp'))
        && (detectChannels(columns).length || (columns.has('Fluorescence') && columns.has('UV')))) types.push('photometry');
    if (namedColumns(columns)) types.push('processed-photometry');
    if (columns.has('TimeStamp') && columns.has('Position')) types.push('tracking');
    if (columns.has('TimeStamp') && columns.has('Name') && columns.has('State')) types.push('events');
    return types;
  }

  function classifyCSV({ text }) {
    for (const header of csvRecords(text, 2)) {
      const types = headerTypes(header);
      if (types.length > 1) throw Error('CSV mixes file formats. Use separate photometry and tracking files.');
      if (types.length) return types[0];
    }
    throw Error('CSV columns do not match a photometry, tracking, or events file. Expected RWD or Time, Fluorescence and Isosbestic.');
  }

  function photometryLayout(data) {
    const fields = Object.keys(data);
    const named = namedColumns(fields);
    let found;
    if (named) {
      const { signal, reference } = named;
      found = [{ id: 'CH1', label: 'CH1', wave: null, signal, reference }];
    } else {
      found = detectChannels(fields);
      if (!found.length && 'Fluorescence' in data && 'UV' in data) {
        found = [{ id: 'CH1', label: 'CH1', wave: '470', signal: 'Fluorescence', reference: 'UV' }];
      }
    }
    const sources = new Set(found.flatMap(channel => [channel.signal, channel.reference]));
    const timeColumn = named ? named.time : 'TimeStamp' in data ? 'TimeStamp' : 'Time';
    return { named, found, sources, timeColumn };
  }

  function readCSV(text, required, type) {
    const headers = csvRecords(text, 2);
    let header = headers.findIndex(row => headerTypes(row).some(candidate => candidate === type || (type === 'photometry' && candidate === 'processed-photometry')));
    if (header < 0) header = headers.findIndex(row => row.some(field => required.includes(field.trim())));
    if (header < 0) throw Error('CSV header not recognized: expected ' + required.join(', '));
    const data = Object.create(null), columns = [];
    headers[header].forEach((field, j) => {
      const key = field.trim();
      if (!key || key.startsWith('Unnamed')) return;
      if (Object.hasOwn(data, key)) throw Error('Duplicate CSV column: ' + key);
      data[key] = [];
      columns.push({ j, key, values: data[key] });
    });
    // Convert readings as each row arrives. Text annotations and auxiliary
    // columns retain their original spelling, including leading zeroes.
    const layout = type === 'photometry' ? photometryLayout(data) : null;
    const numeric = [], strings = [];
    for (const column of columns) {
      const isReading = layout && (column.key === layout.timeColumn || layout.sources.has(column.key)
        || column.key === layout.named?.x || column.key === layout.named?.y);
      (isReading ? numeric : strings).push(column);
    }
    csvRecords(text, Infinity, (row, i) => {
      if (i <= header) return;
      if (row.length > headers[header].length) throw Error('A CSV row has more fields than the header.');
      for (const { j, values } of numeric) values.push(number(row[j]));
      for (const { j, values } of strings) {
        const value = row[j] ?? '';
        values.push(csvMissing.has(value) ? '' : value);
      }
    });
    for (const { key, values } of numeric) data[key] = new Float64Array(values);
    return { data, layout };
  }

  // A stateless fingerprint of the *acquired* readings, not a processed
  // trace or the clock. Numeric conversion and channel ordering are exactly
  // those used by the loader. Missing values break partial matches.
  function duplicateFingerprint({ text, values = false }) {
    const { data, layout } = readCSV(text, ['TimeStamp', 'Time'], 'photometry');
    const columns = layout.found.flatMap(channel => [data[channel.signal], data[channel.reference]]);
    if (!columns.length) throw Error('No paired fluorescence readings.');
    const n = columns[0].length;
    const rows = new Uint32Array(n), scratch = new DataView(new ArrayBuffer(8));
    let fingerprint = 2166136261;
    for (let i = 0; i < n; i++) {
      let hash = 2166136261, valid = true;
      for (const column of columns) {
        const value = column[i];
        if (!finite(value)) { valid = false; break; }
        scratch.setFloat64(0, value === 0 ? 0 : value);
        hash = Math.imul(hash ^ scratch.getUint32(0), 16777619);
        hash = Math.imul(hash ^ scratch.getUint32(4), 16777619);
      }
      rows[i] = valid ? (hash >>> 0) || 1 : 0;
      fingerprint = Math.imul(fingerprint ^ rows[i], 16777619);
    }
    const format = layout.named ? 'named' : Object.keys(data).some(key => /^CH\d+-\d{3}$/.test(key)) ? 'rwd' : 'derived';
    return {rows, count: columns.length, key: fingerprint >>> 0, format, ...(values ? {columns, time: data[layout.timeColumn]} : {})};
  }

  function number(value) {
    const trimmed = typeof value === 'string' ? value.trim() : String(value ?? '').trim();
    if (!trimmed) return NaN;
    // Number already recognizes the decimal grammar (including signed
    // exponent notation). Disallow its extra Infinity and radix literals,
    // exactly like the previous decimal-only validation.
    const first = trimmed.charCodeAt(0);
    const signed = first === 43 || first === 45;
    if (trimmed.charCodeAt(signed ? 1 : 0) === 73) return NaN;
    if (first === 48) {
      const prefix = trimmed.charCodeAt(1) | 32;
      if (prefix === 120 || prefix === 111 || prefix === 98) return NaN;
    }
    return Number(trimmed);
  }

  function* csvChunks(columns, headers) {
    function quote(value) {
      if (typeof value === 'number') return finite(value) ? value : '';
      const text = String(value ?? '');
      return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
    }
    const fields = new Array(columns.length), rows = [headers.map(quote).join(',')];
    // Bound temporary strings for both long recordings and wide trial tables.
    const batch = Math.max(1, Math.floor(32768 / columns.length));
    for (let i = 0; i < columns[0].length; i++) {
      for (let j = 0; j < columns.length; j++) fields[j] = quote(columns[j][i]);
      rows.push(fields.join(','));
      if (rows.length >= batch) {
        yield rows.join('\n') + '\n';
        rows.length = 0;
      }
    }
    if (rows.length) yield rows.join('\n') + '\n';
  }

  async function csvBlob(chunks) {
    // Encode as we go so large downloads need no single full-size JS string.
    const parts = [];
    let start = performance.now();
    for (const chunk of chunks) {
      parts.push(new Blob([chunk]));
      if (performance.now() - start > 32) {
        await new Promise(resolve => setTimeout(resolve, 0));
        start = performance.now();
      }
    }
    return new Blob(parts, { type: 'text/csv' });
  }

  function writeCSV(data, { names = Object.keys(data), headers = names, asBlob = false } = {}) {
    const chunks = csvChunks(names.map(name => data[name]), headers);
    return asBlob ? csvBlob(chunks) : Array.from(chunks).join('');
  }

  function bound(values, target, after = false, key = null) {
    let lo = 0, hi = values.length;
    while (lo < hi) {
      const mid = Math.floor((lo + hi) / 2);
      const value = key === null ? values[mid] : values[mid][key];
      if (value < target || (after && value === target)) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  }

  function windowBounds(time, start, end) {
    return [start == null ? 0 : bound(time, start), end == null ? time.length : bound(time, end, true)];
  }

  const fitMethod = method => method === 'fast' ? 'fast' : 'legacy';
  function fitStrategy(method, lo, hi, length) {
    if (method !== 'fast' || lo > 0 || hi - lo < 8192) return 'legacy';
    return hi < length ? 'fast-prefix' : 'fast';
  }

  function fitSolution(result, strategy) {
    // Older or externally supplied background fit callbacks return an array.
    const solution = Array.isArray(result) ? { parameters: result, solver: 'legacy' } : result;
    if (!solution || solution.parameters?.length !== 5 || !solution.parameters.every(finite)) return null;
    if (solution.solver === 'legacy' || (strategy !== 'legacy' && solution.solver === 'fast-v1')) return solution;
    return null;
  }

  function maximumValue(values) {
    let largest = -Infinity;
    for (let i = 0; i < values.length; i++) largest = Math.max(largest, values[i]);
    return largest;
  }

  function baselineStats(y, time, start, end, percentile) {
    const window = y.subarray(...windowBounds(time, start, end));
    if (window.length < 2) throw Error('Z-score window needs more samples.');
    const selected = window.slice();
    const threshold = N.quantileInPlace(selected, percentile / 100);
    // Accumulate in acquisition order, exactly as for the full recording.
    let count = 0;
    for (let i = 0; i < window.length; i++) if (window[i] <= threshold) selected[count++] = window[i];
    const baseline = selected.subarray(0, count);
    const avg = N.mean(baseline), sd = N.sampleSD(baseline, avg);
    return { mean: avg, sd, n: count, threshold };
  }

  function differences(values) {
    const result = new Float64Array(values.length - 1);
    for (let i = 0; i < result.length; i++) result[i] = values[i + 1] - values[i];
    return result;
  }

  function selectionBlocks(time, ranges) {
    const hasIncludes = ranges.some(range => range.mode === 'include');
    const changes = new Map([[0, [0, 0]], [time.length, [0, 0]]]);
    for (const { mode, start, end } of ranges) {
      if (!['include', 'exclude'].includes(mode) || ![start, end].every(finite)
          || !(time[0] <= start && start < end && end <= time.at(-1))) {
        throw Error('Choose a start and end within the original recording.');
      }
      const [first, stop] = windowBounds(time, start, end);
      const group = mode === 'include' ? 0 : 1;
      for (const [index, delta] of [[first, 1], [stop, -1]]) {
        if (!changes.has(index)) changes.set(index, [0, 0]);
        changes.get(index)[group] += delta;
      }
    }

    const blocks = [];
    let last = 0, include = 0, exclude = 0;
    for (const [index, delta] of [...changes.entries()].sort(([a], [b]) => a - b)) {
      if (last < index && (!hasIncludes || include > 0) && exclude === 0) {
        if (blocks.at(-1)?.[1] === last) blocks.at(-1)[1] = index;
        else blocks.push([last, index]);
      }
      [include, exclude] = [include + delta[0], exclude + delta[1]];
      last = index;
    }
    return blocks;
  }
  function sameSelection(a, b) {
    return a === b || (a && b && a.length === b.length &&
      a.every(([first, stop], i) => first === b[i][0] && stop === b[i][1]));
  }

  function copyBlocks(values, blocks, n) {
    const typed = ArrayBuffer.isView(values);
    const output = typed ? new Float64Array(n) : new Array(n);
    let offset = 0;
    for (const [first, stop] of blocks) {
      if (typed) output.set(values.subarray(first, stop), offset);
      else for (let i = first; i < stop; i++) output[offset + i - first] = values[i];
      offset += stop - first;
    }
    return output;
  }

  function pick(values, rows) {
    const output = ArrayBuffer.isView(values) ? new Float64Array(rows.length) : new Array(rows.length);
    for (let i = 0; i < rows.length; i++) output[i] = values[rows[i]];
    return output;
  }

  // An alternating acquisition writes one new reading and holds the other.
  // Require consistent, complementary row parity throughout the file, with
  // frequent changes on BOTH channels. Repeated or flat readings alone are
  // not evidence of alternation.
  function fluorescenceParity(signal, reference) {
    if (signal.length < 64) return null;
    let parity = null, signalChanges = 0, referenceChanges = 0;
    for (let i = 1; i < signal.length; i++) {
      const f = signal[i] !== signal[i - 1], r = reference[i] !== reference[i - 1];
      if (!f && !r) continue;
      if (f && r) return null;
      const phase = f ? i % 2 : 1 - i % 2;
      if (parity !== null && parity !== phase) return null;
      parity = phase;
      if (f) signalChanges++;
      else referenceChanges++;
    }
    return Math.min(signalChanges, referenceChanges) >= .45 * (signal.length - 1) ? parity : null;
  }

  const validPosition = (x, y) => finite(x) && finite(y) && !(x === -1 && y === -1);

  function prepareNamedRecording(raw, named, scale) {
    const time = raw.TimeStamp, n = time.length, { x, y } = named;
    const step = N.medianInPlace(differences(time));
    // Keep annotated tables row-for-row. A discrete annotation on the
    // reference row must never silently disappear during pairing.
    const plain = Object.keys(raw).every(key => ['TimeStamp', 'Fluorescence', 'UV', x, y].includes(key));
    const phase = plain ? fluorescenceParity(raw.Fluorescence, raw.UV) : null;
    const paired = phase !== null;
    const signal = paired ? new Uint32Array(n >> 1) : null;
    const reference = paired ? new Uint32Array(n >> 1) : null;
    const ids = new Float64Array(paired ? n >> 1 : n);
    let count = 0, gaps = 0, longest = 0, gapTime = 0, segment = -1;
    for (let first = 0, stop = 1; stop <= n; stop++) {
      // Restart on the first *new* reading after a pause, even if it is
      // now the other channel. Never pair over a pause or fill in samples.
      if (stop < n) {
        const dt = time[stop] - time[stop - 1];
        if (dt < 1.5 * step) continue;
        gaps++;
        longest = Math.max(longest, dt);
        gapTime += dt;
      }
      if (paired) {
        if (stop - first >= 2) segment++;
        for (let i = first; i + 1 < stop; i += 2) {
          const f = +(i % 2 !== phase);
          signal[count] = i + f;
          reference[count] = i + 1 - f;
          ids[count++] = segment;
        }
      } else {
        ids.fill(++segment, first, stop);
        count = stop;
      }
      first = stop;
    }
    if (count < 6) throw Error('Need at least six complete fluorescence and reference pairs.');
    if (paired) {
      const f = signal.subarray(0, count), r = reference.subarray(0, count);
      raw.TimeStamp = pick(time, f);
      raw.ReferenceTime_Original = pick(time, r);
      raw.Fluorescence = pick(raw.Fluorescence, f);
      raw.UV = pick(raw.UV, r);
      if (x || y) {
        // Prefer the position at the fluorescence sample. Fall back to a
        // complete coordinate pair on its partner, never one axis at a time.
        const rows = f.slice();
        if (x && y) for (let i = 0; i < count; i++) {
          if (!validPosition(raw[x][f[i]], raw[y][f[i]]) && validPosition(raw[x][r[i]], raw[y][r[i]])) rows[i] = r[i];
        }
        if (x) raw[x] = pick(raw[x], rows);
        if (y) raw[y] = pick(raw[y], rows);
      }
    }
    raw.SpliceSegment = ids.subarray(0, count);
    // Only minute-long pauses get a shortcut in Exclude artifacts. Even
    // smaller gaps still break the trace and the time-series calculations.
    const periods = [];
    if (longest / scale >= 60) {
      const t = raw.TimeStamp;
      for (let i = 1, first = 0; i <= count; i++) {
        if (i < count && t[i] - t[i - 1] < 60 * scale) continue;
        periods.push({ start: (t[first] - t[0]) / scale, end: (t[i - 1] - t[0]) / scale, samples: i - first });
        first = i;
      }
    }
    let positions = 0;
    if (x && y) for (let i = 0; i < count; i++) {
      if (validPosition(raw[x][i], raw[y][i])) positions++;
    }
    return {
      source_rows: n, alternating: paired, unmatched_rows: paired ? n - 2 * count : 0,
      origin_s: raw.TimeStamp[0] / scale, gaps, longest_gap_s: longest / scale, periods,
      recorded_s: (time[n - 1] - time[0] - gapTime) / scale,
      position_columns: [x, y].filter(Boolean), positions
    };
  }

  function* segments(ids) {
    let start = 0;
    for (let end = 1; end <= ids.length; end++) {
      if (end < ids.length && ids[end] === ids[start]) continue;
      yield [start, end];
      start = end;
    }
  }

  // Pair each transition into the active state with the next transition out of it.
  function channelPulses({ times, states }, active) {
    const pulses = [];
    for (let i = 0; i < times.length; i++) {
      if (states[i] !== active) continue;
      let j = i + 1;
      while (j < times.length && states[j] === active) j++;
      pulses.push({ onset: times[i], width: j < times.length ? (times[j] - times[i]) * 1000 : NaN });
      i = j - 1;
    }
    return pulses;
  }

  // The active state is the one with shorter runs: TTL pulses are brief compared with the gaps between them.
  function activeState({ times, states }) {
    const runs = [[], []];
    for (let i = 0; i + 1 < times.length; i++) {
      const state = states[i];
      if ((state === 0 || state === 1) && states[i + 1] !== state) runs[state].push(times[i + 1] - times[i]);
    }
    if (!runs[1].length) return 0;
    if (!runs[0].length) return 1;
    return N.median(Float64Array.from(runs[1])) < N.median(Float64Array.from(runs[0])) ? 1 : 0;
  }

  function widthClusters(widths) {
    const sorted = widths.filter(finite).sort((a, b) => a - b), clusters = [];
    let start = 0;
    for (let i = 1; i <= sorted.length; i++) {
      if (i < sorted.length && sorted[i] <= sorted[i - 1] * 1.25 + 10) continue;
      const group = Float64Array.from(sorted.slice(start, i));
      clusters.push({ width: N.median(group), min: group[0], max: group.at(-1), count: group.length });
      start = i;
    }
    return clusters.sort((a, b) => b.count - a.count);
  }

  // Store the endpoints of each matching range, not a copy of all the
  // events inside it. Overlapping windows can otherwise use quadratic space.
  function eventRange(times, start, stop, omit = -1) {
    const count = stop - start - Number(omit >= start && omit < stop);
    // Only the source occurrence is excluded, even for simultaneous events.
    const first = start === omit ? start + 1 : start;
    const last = stop - 1 === omit ? stop - 2 : stop - 1;
    return { times, first, last, count, omit };
  }

  function eventWindow(times, t, a, b, omit) {
    return eventRange(times, bound(times, t + a), bound(times, t + b, true), omit);
  }

  // Only the median gap requires looking inside a range. If the source
  // falls between two matches, count the gap across it exactly once.
  function medianGap({ times, first, last, count, omit }) {
    if (count < 2) return NaN;
    const gaps = new Float64Array(count - 1);
    let previous = first, k = 0;
    for (let i = first + 1; i <= last; i++) {
      if (i === omit) continue;
      gaps[k++] = times[i] - times[previous];
      previous = i;
    }
    return N.medianInPlace(gaps);
  }

  // Each event has a marker time, a reference for latency, and a linked
  // range for measurements. Windows crossing recording edges are unmatched
  // when the observed part cannot establish the outcome.
  function contextEvents(source, other, { window: [a, b], present, anchor }, span) {
    const result = { times: [], refs: [], links: [], unmatched: 0, of: null };
    const nearest = new Map();
    const add = (time, ref, link) => {
      result.times.push(time);
      result.refs.push(ref);
      result.links.push(link);
    };
    source.times.forEach((t, i) => {
      const link = eventWindow(other.times, t, a, b, source === other ? i : -1);
      if (!link.count && (t + a < span[0] || t + b > span[1])) { result.unmatched++; return; }
      if ((link.count > 0) !== present) return;
      if (anchor === 'source') { add(t, t, link); return; }
      // Credit a linked event to the closest source that found it.
      const j = link.first, previous = nearest.get(j);
      if (!previous || Math.abs(other.times[j] - t) < Math.abs(other.times[j] - previous.t)) {
        nearest.set(j, { t, link });
      }
    });
    if (anchor === 'source') result.of = source.times.length - result.unmatched;
    else for (const [j, { t, link }] of [...nearest].sort(([x], [y]) => x - y)) add(other.times[j], t, link);
    return result;
  }

  function boutEvents(source, { max_gap, min_count, max_count, anchor }, span) {
    const times = source.times, result = { times: [], refs: [], links: [], unmatched: 0, of: null };
    let start = 0;
    for (let end = 1; end <= times.length; end++) {
      if (end < times.length && times[end] - times[end - 1] <= max_gap) continue;
      const link = eventRange(times, start, end);
      start = end;
      // A bout near the recording edge may continue outside the recording,
      // unless it is already too large to qualify.
      if (max_count !== null && link.count > max_count) continue;
      if (times[link.first] - max_gap < span[0] || times[link.last] + max_gap > span[1]) { result.unmatched++; continue; }
      if (link.count < min_count) continue;
      const first = anchor === 'end' ? link.last : link.first;
      const last = anchor === 'start' ? link.first : link.last;
      for (let i = first; i <= last; i++) {
        result.times.push(times[i]);
        result.refs.push(times[link.first]);
        result.links.push(link);
      }
    }
    return result;
  }

  const allKinds = ['pulse', 'context', 'absent', 'bout'];
  const median = values => values.length ? N.median(values) : NaN;
  const linkSpan = ({ times, first, last, count }) => count ? times[last] - times[first] : NaN;
  // Per-event measures. `kinds` lists the event types that offer each one: pulse (decoded from TTL),
  // context (followed or preceded by a linked event), absent (a context rule requiring no event) and bout.
  // Comparisons take another type and a window, and work for every kind.
  const eventMeasures = [
    { id: 'index', label: 'Event number', column: 'EventNumber', kinds: allKinds,
      compute: ({ times }) => times.map((_, i) => i + 1) },
    { id: 'since_previous', label: 'Time since previous event (s)', column: 'SincePrevious_s', kinds: allKinds,
      compute: ({ times }) => times.map((t, i) => i ? t - times[i - 1] : NaN) },
    { id: 'until_next', label: 'Time until next event (s)', column: 'UntilNext_s', kinds: allKinds,
      compute: ({ times }) => times.map((t, i) => i + 1 < times.length ? times[i + 1] - t : NaN) },
    { id: 'latency', label: 'Latency to linked event (s)', column: 'Latency_s', kinds: ['context'],
      compute: ({ refs, links }) => links.map(({ times, first, count }, i) => count ? times[first] - refs[i] : NaN) },
    { id: 'linked_count', label: 'Number of linked events', column: 'LinkedCount', kinds: ['context', 'bout'],
      compute: ({ links }) => links.map(link => link.count) },
    { id: 'span', label: 'First to last linked event (s)', column: 'Span_s', kinds: ['context', 'bout'],
      compute: ({ links }) => links.map(linkSpan) },
    { id: 'rate', label: 'Rate of linked events (Hz)', column: 'Rate_Hz', kinds: ['context', 'bout'],
      compute: ({ links }) => links.map(link => linkSpan(link) > 0 ? (link.count - 1) / linkSpan(link) : NaN) },
    { id: 'mean_gap', label: 'Mean gap between linked events (s)', column: 'MeanGap_s', kinds: ['context', 'bout'],
      compute: ({ links }) => links.map(link => link.count > 1 ? linkSpan(link) / (link.count - 1) : NaN) },
    { id: 'median_gap', label: 'Median gap between linked events (s)', column: 'MedianGap_s', kinds: ['context', 'bout'],
      compute: ({ links }) => links.map(medianGap) },
    { id: 'count_in', label: 'Count of', column: 'Count', kinds: allKinds, compare: true },
    { id: 'latency_first', label: 'Latency to first', column: 'LatencyFirst', kinds: allKinds, compare: true },
    { id: 'latency_last', label: 'Latency to last', column: 'LatencyLast', kinds: allKinds, compare: true }
  ];

  function compareValues(type, other, { id, window: [a, b] }, span) {
    return type.times.map((t, i) => {
      if (t + a < span[0] || t + b > span[1]) return NaN;
      const { first, last, count } = eventWindow(other.times, t, a, b, other === type ? i : -1);
      if (id === 'count_in') return count;
      return count ? other.times[id === 'latency_first' ? first : last] - t : NaN;
    });
  }

  const columnName = name => name.trim().replace(/\s+/g, '_');
  const windowLabel = ([a, b]) => `${a}_to_${b}s`;

  function readMeasures(measures, typeName, kind) {
    const seen = new Set();
    return (measures ?? []).map(spec => {
      const measure = eventMeasures.find(candidate => candidate.id === spec?.id);
      if (!measure) throw Error(`Unknown measure for ${typeName}: ${spec?.id}`);
      if (!measure.kinds.includes(kind)) throw Error(`${measure.label} is not available for ${typeName}.`);
      let column = measure.column, label = measure.label, parsed = { id: measure.id };
      if (measure.compare) {
        const other = String(spec.type ?? '').trim(), window = (spec.window ?? []).map(Number);
        if (!other) throw Error(`Choose the event type to compare with for ${typeName}.`);
        if (window.length !== 2 || !window.every(finite) || !(window[0] < window[1])) {
          throw Error(`Comparison windows need a start before the end for ${typeName}.`);
        }
        parsed = { id: measure.id, type: other, window };
        column = `${measure.column}_${columnName(other)}_${windowLabel(window)}`;
        label = `${measure.label} ${other} in ${window[0]} to ${window[1]} s`;
      }
      if (seen.has(column)) return null;
      seen.add(column);
      return { ...parsed, column, label, measure };
    }).filter(Boolean);
  }

  function readRule(rule, typeName, known) {
    const op = rule?.op;
    const reference = key => {
      const name = String(rule[key] ?? '').trim();
      if (!known.has(name)) throw Error(`${typeName} must use an event type listed above it, not "${name}".`);
      return name;
    };
    if (op === 'context') {
      const window = (rule.window ?? []).map(Number), present = rule.present !== false, anchor = rule.anchor ?? 'source';
      if (window.length !== 2 || !window.every(finite) || !(window[0] < window[1])) {
        throw Error(`${typeName} needs a window whose start is before its end.`);
      }
      if (!['source', 'other'].includes(anchor)) throw Error(`Unknown marker for ${typeName}: ${anchor}`);
      if (anchor === 'other' && !present) throw Error(`${typeName} cannot be marked at an event that must be absent.`);
      return { op, source: reference('source'), other: reference('other'), window, present, anchor };
    }
    if (op === 'bout') {
      const max_gap = Number(rule.max_gap), min_count = Number(rule.min_count ?? 1);
      const max_count = rule.max_count == null || rule.max_count === '' ? null : Number(rule.max_count);
      const anchor = rule.anchor ?? 'start';
      if (!(finite(max_gap) && max_gap > 0)) throw Error(`The bout gap must be positive for ${typeName}.`);
      if (!(Number.isInteger(min_count) && min_count >= 1)) throw Error(`The minimum bout size must be a whole number of at least 1 for ${typeName}.`);
      if (max_count !== null && !(Number.isInteger(max_count) && max_count >= min_count)) {
        throw Error(`The maximum bout size must be a whole number no smaller than the minimum for ${typeName}.`);
      }
      if (!['start', 'end', 'all'].includes(anchor)) throw Error(`Unknown marker for ${typeName}: ${anchor}`);
      return { op, source: reference('source'), max_gap, min_count, max_count, anchor };
    }
    throw Error(`Choose a rule for ${typeName}.`);
  }

  function peakThresholds(time, y, ids, relative, window) {
    const candidates = [], wave = new Float64Array(relative.length);
    const thresholds = {};
    for (let level = 1; level <= 10; level++) {
      thresholds[level] = { mean: new Float64Array(relative.length), count: 0, n: 0 };
    }
    for (const [start, end] of segments(ids)) {
      const tx = time.subarray(start, end), ty = y.subarray(start, end);
      for (const peak of N.findPeaks(y, start, end, 1)) {
        candidates.push(peak);
        const [i, value] = peak;
        const complete = time[i] - window >= tx[0] && time[i] + window <= tx[tx.length - 1];
        if (complete) N.interpolate(relative, tx, ty, false, time[i], wave);
        for (let level = 1; level <= 10 && level <= value; level++) {
          const stats = thresholds[level];
          stats.count++;
          if (!complete) continue;
          stats.n++;
          for (let j = 0; j < wave.length; j++) stats.mean[j] += wave[j];
        }
      }
    }
    for (const { mean, n } of Object.values(thresholds)) {
      for (let i = 0; i < mean.length; i++) mean[i] /= n;
    }
    return { candidates, thresholds };
  }

  const movementNames = ['Movement onset', 'Movement offset', 'Immobility'];

  // Each run has continuous speed support. Only emit bouts with observed
  // boundaries. The confirmation delays never shift the alignment markers.
  function movementBouts(time, speed, { high, low, minMove, minStop, minStill }) {
    const bouts = [];
    const sustained = (a, b, seconds) => time[b] - time[a] >= seconds - 1e-9;
    let ready = false, moving = -1, candidate = -1, first = 0;
    for (let i = 0; i < time.length;) {
      if (!finite(speed[i])) {
        ready = false;
        candidate = moving = -1;
        first = ++i;
        continue;
      }
      if (speed[i] <= low) {
        const start = i;
        while (i < time.length && speed[i] <= low) i++;
        candidate = -1;
        if (!sustained(start, i - 1, minStop)) continue;
        if (moving >= 0) bouts.push({ kind: 'Movement', start: moving, end: start });
        moving = -1;
        ready = true;
        // Immobility requires uninterrupted low speed. It can begin at
        // an offset but does not require a preceding full movement bout.
        if (start > first && finite(speed[i]) && sustained(start, i - 1, minStill)) {
          bouts.push({ kind: 'Immobility', start, end: i });
        }
      } else {
        if (ready && moving < 0) {
          if (candidate < 0 && speed[i] >= high) candidate = i;
          if (candidate >= 0 && sustained(candidate, i, minMove)) moving = candidate;
        }
        i++;
      }
    }
    return bouts;
  }

  const trackingCleanupDefaults=Object.freeze({maxSpeed:50,maxGap:.5,removeSpikes:true,repair:true});

  class Session {
    constructor() {
      this.raw = this.data = this.selection = this.trackRaw = this.track = this.trackPreview = null;
      this.fit = this.motion = this.norm = this.bandpass = this.tracking = this.peaks = null;
      this.eventSource = this.ttlTypes = this.movement = this.perievent = null;
      this.channels = [];
      this.log = [];
      this.settings = {};
    }

    get eventTypes() {
      if (!this.movement) return this.ttlTypes;
      return [...(this.ttlTypes ?? []), ...this.movement.types];
    }

    // Column key for one channel: plain names for a single channel, CH2_Fluorescence and so on for several.
    col(channel, base) {
      return this.channels.length === 1 ? base : channel.id + '_' + base;
    }

    load({ text, name, unit = 'auto' }) {
      const { data: parsed, layout } = readCSV(text, ['Time', 'TimeStamp'], 'photometry');
      const { named, found, sources, timeColumn } = layout;
      if (!found.length) throw Error('Missing column: Fluorescence (CH1-470) and UV (CH1-410)');
      const key = (channel, base) => found.length === 1 ? base : channel.id + '_' + base;
      const raw = Object.create(null);
      for (const [column, values] of Object.entries(parsed)) {
        if (sources.has(column)) continue;
        const target = column === timeColumn ? 'TimeStamp' : column;
        if (Object.hasOwn(raw, target)) throw Error('Duplicate CSV column: ' + target);
        raw[target] = values;
      }
      if (!('TimeStamp' in raw)) throw Error('Missing column: TimeStamp');
      for (const channel of found) {
        for (const [base, column] of [[channels[0], channel.signal], [channels[1], channel.reference]]) {
          if (Object.hasOwn(raw, key(channel, base))) throw Error('Duplicate CSV column: ' + key(channel, base));
          raw[key(channel, base)] = parsed[column];
        }
      }
      const time = raw.TimeStamp;
      const scale = unit === 'ms' || (unit === 'auto' && !named && time.at(-1) > 60000) ? 1000 : 1;
      for (let i = 0; i < time.length; i++) {
        if (!finite(time[i]) || (i && time[i] <= time[i - 1])) {
          throw Error('Need at least six finite, strictly increasing timestamps.');
        }
      }
      if (time.length < 6) throw Error('Need at least six finite, strictly increasing timestamps.');
      if (!found.every(channel => channels.every(base => raw[key(channel, base)].every(finite)))) {
        throw Error('Signals contain missing/non-numeric values. Clean the source CSV first.');
      }

      const input = named && prepareNamedRecording(raw, named, scale);
      raw.TimeStamp_Original = raw.TimeStamp;
      // Numeric Time in these files may be the acquisition clock in seconds.
      // Keep it for export and use elapsed time for all analysis windows.
      if (input) raw.TimeStamp = raw.TimeStamp_Original.map(t => t - raw.TimeStamp_Original[0]);
      const seconds = raw.TimeStamp.map(t => t / scale);
      raw.TimeStamp_Sec = raw.TimeStamp_Sec_Original = seconds;
      raw.OriginalSample = new Float64Array(seconds.length);
      for (let i = 0; i < seconds.length; i++) raw.OriginalSample[i] = i;
      raw.SpliceSegment ??= new Float64Array(seconds.length);
      this.raw = raw;
      this.name = name;
      this.scale = scale;
      this.channels = found.map((channel, i) => {
        const defaults = channelPalette[i % channelPalette.length];
        return { ...channel, colors: { ...defaults }, defaults };
      });
      this.trackingDensity = null;
      this.trackingPreviewCache = null;
      this.selection = this.trackRaw = this.trackPreview = this.trackRuns = this.trackInput = this.trackSource = this.trackOriginal = this.trackReview = null;
      this.eventSource = this.ttlTypes = this.movement = null;
      this.settings = { time_unit: unit, channels: this.channelSettings() };
      if (input) {
        this.settings.input = input;
        if (input.positions >= 2) {
          this.trackRaw = [raw[named.x], raw[named.y]];
          if (input.positions < seconds.length) {
            // Sparse tracking may have no consecutive positions. Show
            // measured points without drawing paths through missing frames.
            // Mask both axes together, preserving source columns in exports.
            this.trackRaw = this.trackRaw.map(values => values.slice());
            const [x, y] = this.trackRaw, rows = new Uint32Array(input.positions);
            for (let i = 0, j = 0; i < x.length; i++) {
              if (validPosition(x[i], y[i])) rows[j++] = i;
              else x[i] = y[i] = NaN;
            }
            this.trackPreview = trace(pick(x, rows), pick(y, rows), 'Position', '#c4a6ff', 'markers');
          } else this.trackPreview = segmentedTrace(...this.trackRaw, raw.SpliceSegment, 'Position', '#c4a6ff', 6000);
          this.trackingDensity = positionDensity(...this.trackRaw);
          this.settings.tracking_source = 'embedded';
          this.trackSource={time:raw.TimeStamp_Sec.slice(),x:this.trackRaw[0].slice(),y:this.trackRaw[1].slice(),step:N.medianInPlace(differences(seconds))};
          this.trackOriginal={raw:this.trackRaw,runs:null};
        }
      }
      this.rawInterval = N.medianInPlace(differences(raw.TimeStamp_Sec));
      this.reset();
      if (!named && timeColumn === 'TimeStamp' && Object.keys(parsed).some(column => /^CH\d+-\d{3}$/.test(column))) {
        this.loadEmbeddedEvents();
      }
      return this.info();
    }

    info() {
      const d = this.data, time = d.TimeStamp_Sec, raw = this.raw.TimeStamp_Sec;
      return {
        ...(this.settings.input ? { input: this.settings.input, tracking_source: this.settings.tracking_source } : {}),
        name: this.name, n: time.length, duration: time.at(-1) - time[0], first: time[0], last: time.at(-1),
        rate: 1 / this.interval, unit: this.scale === 1000 ? 'ms' : 's', cuts: this.log.length,
        slice: this.settings.slice ?? null, raw_first: raw[0], raw_last: raw.at(-1), raw_n: raw.length,
        events: this.eventCount ??= d.Events?.reduce((count, value) => count + +(value !== ''), 0) ?? 0,
        ...(this.motionModels ? {motionMethod:'lowess'} : {}),
        tracking: this.track !== null, tracking_review:this.settings.tracking_review ?? null, fit: this.fit !== null, motion: this.motion !== null,
        norm: this.norm !== null, tracked: this.tracking !== null, peaks: this.peaks !== null,
        bandpass_filter: this.settings.bandpass_filter ?? null, bandpass_applied: Boolean(this.bandpass),
        photometry_filter: this.settings.photometry_filter ?? null,
        movement: this.settings.movement ? { ...this.settings.movement } : null,
        event_file: this.eventSource?.name ?? null, event_rows: this.eventSource?.rows ?? 0,
        event_source: this.settings.event_source ?? null,
        event_warning: this.settings.event_warning ?? null,
        event_types: this.eventTypes?.map(({ name, color, times, show }) => ({ name, color, show, count: times.length })) ?? [],
        perievent: this.perievent !== null,
        channels: this.channels.map(({ id, label, wave, signal, reference, colors, defaults }) => ({
          id, label, wave, signal, reference, colors: { ...colors }, default_colors: { ...defaults }
        }))
      };
    }

    channelSettings() {
      return this.channels.map(({ id, label, signal, reference, colors }) => ({
        id, label, signal_column: signal, reference_column: reference, signal_color: colors.signal, reference_color: colors.reference
      }));
    }

    // Name and color channels, e.g. { CH1: { label: 'NAc', colors: { signal: '#38ad86', reference: '#659df0' } } }.
    // Channels left out keep their current name and colors.
    setChannels({ channels: updates = {} }) {
      const next = this.channels.map(channel => {
        const { label = channel.label, colors = {} } = updates[channel.id] ?? {};
        return {
          label: String(label).trim(),
          colors: { signal: (colors.signal ?? channel.colors.signal).toLowerCase(), reference: (colors.reference ?? channel.colors.reference).toLowerCase() }
        };
      });
      const signals = next.map(channel => channel.colors.signal);
      if (new Set(signals).size !== signals.length || signalColorsShareHue(signals)) {
        next.forEach((channel, index) => { channel.colors = { ...this.channels[index].defaults }; });
      }
      if (next.some(({ label }) => !label)) throw Error('Give each channel a name.');
      if (new Set(next.map(({ label }) => label.toLowerCase())).size !== next.length) throw Error('Channel names must be unique.');
      if (!next.every(({ colors }) => hexColor.test(colors.signal) && hexColor.test(colors.reference))) {
        throw Error('Channel colors must be hex colors such as #38ad86.');
      }
      this.channels.forEach((channel, i) => {
        channel.label = next[i].label;
        channel.colors = { signal: next[i].colors.signal.toLowerCase(), reference: next[i].colors.reference.toLowerCase() };
      });
      this.settings.channels = this.channelSettings();
      return this.info().channels;
    }

    clearProcessing(stage = 'fit') {
      if (stage === 'fit') {
        this.preparing?.controller.abort();
        this.preparing = null;
      }
      const sections = {
        fit: debleached, motion: ['Estimated Motion', 'CorrectedFluorescence'], norm: zColumns,
        bandpass: [...bandpassColumns, ...adaptiveColumns], peaks: [], perievent: []
      };
      if (stage === 'bandpass' && this.spectralCache) {
        // The original spectrum is unchanged. Drop only the previous overlay.
        for (const channel of this.spectralCache.channels) {
          channel.filtered = channel.filtered_spectrum = null;
        }
        this.spectralCache.bandpass = null;
      } else if (stage !== 'peaks' && stage !== 'perievent') this.spectralCache = null;
      const entries = Object.entries(sections);
      for (const [key, columns] of entries.slice(entries.findIndex(([key]) => key === stage))) {
        if (key==='motion') this.motionModels=null;
        this[key] = null;
        delete this.settings[key];
        for (const base of columns) for (const channel of this.channels) delete this.data[this.col(channel, base)];
      }
    }

    clearMovement() {
      if (this.movement?.types.some(type => type.name === this.perievent?.type)) this.clearProcessing('perievent');
      this.movement = null;
      delete this.settings.movement;
    }

    clearTracking() {
      this.clearMovement();
      this.track = this.data.OriginalSample === this.raw.OriginalSample
        ? this.trackRaw : this.trackRaw?.map(values => pick(values, this.data.OriginalSample)) ?? null;
      this.tracking = null;
      delete this.settings.tracking;
      for (const name of Object.keys(this.data)) if (name.startsWith('Tracking_')) delete this.data[name];
    }

    // Sidecars may use elapsed seconds or the original acquisition clock.
    // Prefer the shared clock when it accounts for as many rows.
    sidecarClock(times, scales) {
      const raw = this.raw.TimeStamp_Sec, first = raw[0], last = raw.at(-1);
      let best = { count: -1 };
      for (const origin of new Set([this.settings.input?.origin_s ?? 0, 0])) {
        for (const scale of scales) {
          let count = 0;
          for (const t of times) {
            const seconds = t / scale - origin;
            if (seconds >= first && seconds <= last) count++;
          }
          if (count > best.count) best = { origin, scale, count };
        }
      }
      return best;
    }

    loadTracking({ text, unit = 'same', name = 'Track.csv' }) {
      if (!this.raw) throw Error('Load photometry first.');
      const { data: parsed } = readCSV(text, ['TimeStamp'], 'tracking');
      if (!parsed.Position) throw Error('Tracking CSV must have Position (X;Y) column.');
      const scale = unit === 'same' ? this.scale : unit === 'ms' ? 1000 : 1;
      // Keep missing observations on the source clock, including RWD's
      // lost-position sentinel. A duplicate timestamp uses its first valid pair.
      const columns = Array.from({ length: 3 }, () => new Float64Array(parsed.Position.length));
      let hasPosition = false, ordered = true, count = 0;
      for (let i = 0; i < parsed.Position.length; i++) {
        const t = number(parsed.TimeStamp[i]) / scale;
        if (!finite(t)) continue;
        if (count && t <= columns[0][count - 1]) ordered = false;
        const value = parsed.Position[i], separator = value.indexOf(';');
        hasPosition ||= separator >= 0;
        const x = separator < 0 ? NaN : number(value.slice(0, separator));
        const y = number(value.slice(separator + 1));
        columns[0][count] = t;
        columns[1][count] = validPosition(x, y) ? x : NaN;
        columns[2][count++] = y;
      }
      if (!hasPosition) throw Error('Position must be X;Y.');
      let sorted = columns.map(values => values.subarray(0, count));
      if (!ordered) {
        const indices = Array.from({ length: count }, (_, i) => i).sort((i, j) =>
          columns[0][i] - columns[0][j] || +finite(columns[1][j]) - +finite(columns[1][i]));
        const unique = indices.filter((i, j) => !j || columns[0][i] !== columns[0][indices[j - 1]]);
        sorted = columns.map(values => pick(values, unique));
      }
      const [clock, x, y] = sorted;
      if (clock.length < 2) throw Error('Need at least two valid tracking samples.');
      const step = N.medianInPlace(differences(clock));
      const { origin } = this.sidecarClock(clock, [1]);
      // Preserve source frames before compaction; keep incomplete pairs missing.
      const source={time:clock.map(v=>v-origin),x:x.slice(),y:y.map((v,i)=>finite(x[i])?v:NaN),step};
      const runs = new Uint32Array(clock.length);
      // Compact in place only after estimating cadence from all timestamps.
      let n = 0, gaps = 0, previous = -1;
      for (let i = 0; i < clock.length; i++) {
        const gap = i && clock[i] - clock[i - 1] >= 1.5 * step;
        if (gap) gaps++;
        if (!finite(x[i])) continue;
        if (n) runs[n] = runs[n - 1] + +(gap || previous !== i - 1);
        clock[n] = clock[i];
        x[n] = x[i];
        y[n++] = y[i];
        previous = i;
      }
      if (n < 2) throw Error('Need at least two valid tracking samples.');
      const [time, ...position] = sorted.map(values => values.subarray(0, n));
      if (origin) for (let i = 0; i < n; i++) time[i] -= origin;
      const target = this.raw.TimeStamp_Sec;
      const track = position.map(values => N.interpolate(target, time, values, true));
      // A gap shorter than one photometry sample still breaks velocity.
      const alignedRuns = new Uint32Array(target.length);
      // Two isolated positions can bracket minutes of photometry. Keep
      // their position preview but never infer a speed run from one delta.
      const counts = new Uint32Array(runs[n - 1] + 1);
      for (let i = 0; i < n; i++) counts[runs[i]]++;
      for (let i = 0, j = 0; i < target.length; i++) {
        while (j + 1 < time.length && time[j + 1] <= target[i]) j++;
        alignedRuns[i] = counts[runs[j]] >= 3 ? runs[j] + 1 : 0;
        if (j + 1 < n && target[i] > time[j] && runs[j] !== runs[j + 1]) track[0][i] = track[1][i] = NaN;
      }
      if (!track[0].some(finite)) throw Error('No overlap: check tracking and photometry timestamp units.');
      if (this.settings.input) this.settings.tracking_source = 'external';
      this.trackRuns = alignedRuns;
      this.trackInput = { name, origin_s: origin, time_scale: scale, missing: clock.length - time.length, gaps, rate: 1 / step };
      this.trackRaw = track;
      this.trackSource=source;this.trackOriginal={raw:track,runs:alignedRuns};
      this.trackingPreviewCache=null;
      this.trackReview=null;delete this.settings.tracking_review;
      this.trackingDensity = positionDensity(...position);
      this.trackPreview = segmentedTrace(...position, runs.subarray(0, n), 'Position', '#c4a6ff', 6000);
      this.clearTracking();
      return { rows: time.length, rate: 1 / step, coverage: this.trackingCoverage() };
    }

    // Source camera frames are immutable. Cleanup is opt-in and regenerated
    // from the original coordinates every time, before alignment to photometry.
    trackingSelectionRuns() {
      if(!this.selection||!this.trackSource)return null;
      const time=this.trackSource.time,raw=this.raw.TimeStamp_Sec,ids=new Uint32Array(time.length);
      for(const [i,[first,stop]] of this.selection.entries())
        ids.fill(i+1,bound(time,raw[first]),bound(time,raw[stop-1],true));
      return ids;
    }

    retainedTrackingPosition(limit=6000) {
      if(!this.trackSource)return null;
      const ids=this.trackingSelectionRuns();
      if(!ids)return {series:[this.trackPreview],density:this.trackingDensity,videoCoordinates:true};
      const {x,y,time,step}=this.trackSource;
      const a=x.map((v,i)=>ids[i]?v:NaN),b=y.map((v,i)=>ids[i]?v:NaN),runs=new Uint32Array(x.length);
      for(let i=1;i<x.length;i++)runs[i]=runs[i-1]+ +(!ids[i]||ids[i]!==ids[i-1]||
        time[i]-time[i-1]>=1.5*step||!validPosition(a[i],b[i])||!validPosition(a[i-1],b[i-1]));
      if(!a.some((v,i)=>validPosition(v,b[i])))return null;
      return {series:[retainedPositionTrace(a,b,runs,ids,0,a.length,'Position',limit)],density:positionDensity(a,b),videoCoordinates:true};
    }

    trackingReview(args = {}) {
      if (!this.trackSource) throw Error('No tracking source is available.');
      let {box=17.5,height=720}=args;
      const {cutoff=1,order=2,maxSpeed=trackingCleanupDefaults.maxSpeed,maxGap=trackingCleanupDefaults.maxGap,removeSpikes=trackingCleanupDefaults.removeSpikes,repair=trackingCleanupDefaults.repair,regions=[],calibrationLines=[]}=args;
      // Each measured line contributes one independent cm/source-unit ratio.
      // Endpoints are in the immutable camera coordinate system; changing the
      // estimate or adding another line never changes earlier measurements.
      if(!Array.isArray(calibrationLines)||calibrationLines.length>100)throw Error('Invalid calibration lines.');
      const lines=calibrationLines.map(line=>{
        if(!line||![line.x0,line.y0,line.x1,line.y1,line.cm].every(finite)||line.cm<=0)
          throw Error('Enter a positive measured length for each calibration line.');
        const {x0,y0,x1,y1,cm}=line,length=Math.hypot(x1-x0,y1-y0),ratio=cm/length;
        if(!finite(ratio)||ratio<=0)throw Error('Draw a nonzero calibration line.');
        return {x0,y0,x1,y1,cm};
      });
      if(lines.length){box=lines.reduce((sum,l)=>sum+(l.cm/Math.hypot(l.x1-l.x0,l.y1-l.y0))/lines.length,0);height=1;}
      if (![box,height,cutoff,order,maxSpeed,maxGap].every(finite) || Math.min(box,height,cutoff,maxSpeed)<=0 ||
          maxGap<0 || maxGap>1 || !Number.isInteger(order) || order<1 || order>8 || cutoff>=1/this.rawInterval/2)
        throw Error('Check calibration, speed limit, gap (0–1 s) and filter settings.');
      if (!Array.isArray(regions)||regions.length>100||regions.some(r=>!r||!Array.isArray(r)||r.length!==4||
          !r.every(finite)||r[0]>=r[1]||r[2]>=r[3])) throw Error('Invalid spatial exclusion rectangle.');
      // Rectangles use immutable source coordinate units, not calibrated cm.
      const settings={box,height,cutoff,order,maxSpeed,maxGap,removeSpikes:!!removeSpikes,repair:!!repair,regions:regions.map(r=>r.slice()),calibrationLines:lines};
      const inside=(a,b)=>regions.some(r=>a>=r[0]&&a<=r[1]&&b>=r[2]&&b<=r[3]);
      const crossesRegion=(ax,ay,bx,by)=>regions.some(r=>trackingRegionCrosses(ax,ay,bx,by,r));
      const {time,x:rawX,y:rawY,step}=this.trackSource, n=time.length, scale=box/height;
      const x=rawX.slice(), y=rawY.slice(), state=new Uint8Array(n), breaks=new Uint32Array(n);
      const qcRuns=this.trackingSelectionRuns();
      const contiguous=(a,b)=>a>=0&&b<n&&(!qcRuns||qcRuns[a]&&qcRuns[a]===qcRuns[b])&&time[b]-time[a]>0&&time[b]-time[a]<1.5*step;
      const valid=i=>i>=0&&i<n&&finite(x[i])&&finite(y[i]);
      const velocity=(a,b)=>Math.hypot(x[b]-x[a],y[b]-y[a])*scale/(time[b]-time[a]);
      let missing=0,spikes=0,healed=0,jumps=0,excluded=0,regionBreaks=0,qcExcluded=0;
      for(let i=0;i<n;i++) {
        if(qcRuns&&!qcRuns[i]){x[i]=y[i]=NaN;state[i]=6;qcExcluded++;}
        else if(!validPosition(x[i],y[i])){x[i]=y[i]=NaN;state[i]=1;missing++;}
        else if(inside(x[i],y[i])){x[i]=y[i]=NaN;state[i]=5;excluded++;}
      }
      // Both adjacent steps must be implausibly fast AND the two neighbours
      // must agree. Do not classify a sustained displacement as a bad point.
      if(removeSpikes) {
        const bad=[];
        for(let i=1;i<n-1;i++) if(valid(i-1)&&valid(i)&&valid(i+1)&&contiguous(i-1,i)&&contiguous(i,i+1)&&
          velocity(i-1,i)>maxSpeed && velocity(i,i+1)>maxSpeed && velocity(i-1,i+1)<=maxSpeed) bad.push(i);
        for(const i of bad){x[i]=y[i]=NaN;state[i]=2;spikes++;}
      }
      // Fill only explicit, bracketed missing camera frames. Do not bridge
      // omitted timestamps, recording pauses, long gaps or fast endpoints.
      if(repair&&maxGap>0) for(let i=0;i<n;){
        if(valid(i)){i++;continue;}
        const a=i-1;while(i<n&&!valid(i))i++;const b=i;
        if(a<0||b>=n||time[b]-time[a]>maxGap+step+1e-9||velocity(a,b)>maxSpeed)continue;
        // Explicit spatial exclusions are never repaired, and a proposed
        // interpolation may not pass through any excluded rectangle.
        if(state.subarray(a+1,b).includes(5)||state.subarray(a+1,b).includes(6)||crossesRegion(x[a],y[a],x[b],y[b]))continue;
        let continuous=true;for(let j=a+1;j<=b;j++)if(!contiguous(j-1,j)){continuous=false;break;}
        if(!continuous)continue;
        // Never repair a span whose camera interval overlaps a missing
        // photometry interval. User exclusions independently split speed runs.
        const p=this.raw.TimeStamp_Sec, q=bound(p,time[a],true);
        if(q>0&&q<p.length&&p[q]-p[q-1]>=1.5*this.rawInterval)continue;
        const stop=bound(p,time[b],true);
        let crosses=false;
        for(let j=Math.max(1,q);j<stop;j++)if(p[j]-p[j-1]>=1.5*this.rawInterval){crosses=true;break;}
        if(crosses)continue;

        for(let j=a+1;j<b;j++){const f=(time[j]-time[a])/(time[b]-time[a]);x[j]=x[a]+f*(x[b]-x[a]);y[j]=y[a]+f*(y[b]-y[a]);state[j]=state[j]===2?4:3;healed++;}
      }
      // Ambiguous fast transitions are retained as observed points but split
      // speed runs, rather than fabricated or treated as real running.
      for(let i=1;i<n;i++){
        const fast=valid(i-1)&&valid(i)&&contiguous(i-1,i)&&velocity(i-1,i)>maxSpeed;
        if(fast)jumps++;
        const blocked=valid(i-1)&&valid(i)&&contiguous(i-1,i)&&crossesRegion(x[i-1],y[i-1],x[i],y[i]);
        if(blocked)regionBreaks++;
        breaks[i]=breaks[i-1]+ +(!contiguous(i-1,i)||!valid(i-1)||!valid(i)||fast||blocked);
      }
      const frames=n-qcExcluded,coverage=frames?100*x.reduce((s,v,i)=>s+ +(finite(v)&&finite(y[i])),0)/frames:0;
      return {settings,time,x,y,state,breaks,qcRuns,summary:{frames,missing,spikes,healed,jumps,excluded,regionBreaks,qcExcluded,coverage,originalCoverage:frames?100*(frames-missing)/frames:0}};
    }

    previewTrackingReview(args={}) {
      const {start=null,end=null,...options}=args;
      const key=JSON.stringify(options);
      let cached=this.trackingPreviewCache;
      if(!cached||cached.source!==this.trackSource||cached.selection!==this.selection||cached.key!==key){
        cached={source:this.trackSource,selection:this.selection,key,result:this.trackingReview(options)};
        this.trackingPreviewCache=cached;
      }
      return this.trackingReviewPlots(cached.result,{start,end});
    }

    trackingReviewPlots(result,{start=null,end=null}={}) {
      const {time,x,y,state,breaks,settings,summary,qcRuns}=result, {x:rawX,y:rawY,step}=this.trackSource;
      const scale=settings.box/settings.height;
      // Compute full-recording context once for scrubbing; only the selected
      // camera-frame range is decimated and density-colored on each redraw.
      if(!result.preview){
        const rawBreaks=new Uint32Array(time.length), originalX=rawX.map((v,i)=>state[i]===6?NaN:v*scale), originalY=rawY.map((v,i)=>state[i]===6?NaN:v*scale);
        let loX=Infinity,hiX=-Infinity,loY=Infinity,hiY=-Infinity;
        for(let i=0;i<time.length;i++){
          if(state[i]!==6&&validPosition(rawX[i],rawY[i])){
            loX=Math.min(loX,rawX[i]);hiX=Math.max(hiX,rawX[i]);loY=Math.min(loY,rawY[i]);hiY=Math.max(hiY,rawY[i]);
          }
          if(i)rawBreaks[i]=rawBreaks[i-1]+ +(qcRuns&&qcRuns[i]!==qcRuns[i-1]||time[i]-time[i-1]>=1.5*step||!finite(originalX[i-1])||!finite(originalY[i-1])||!finite(originalX[i])||!finite(originalY[i]));
        }
        const cleanX=x.map(v=>v*scale),cleanY=y.map(v=>v*scale);
        const speed=(a,b,ids)=>{const v=new Float64Array(time.length).fill(NaN);for(let i=1;i<time.length;i++)if(ids[i]===ids[i-1])v[i]=Math.hypot(a[i]-a[i-1],b[i]-b[i-1])/(time[i]-time[i-1]);return v;};
        const rawSpeed=speed(originalX,originalY,rawBreaks);
        const eligibleSpeed=rawSpeed.map((v,i)=>i&&state[i]!==5&&state[i-1]!==5&&
          !settings.regions.some(r=>trackingRegionCrosses(rawX[i-1],rawY[i-1],rawX[i],rawY[i],r))?v:NaN);
        const d=qcRuns?positionDensity(rawX.map((v,i)=>state[i]===6?NaN:v),rawY.map((v,i)=>state[i]===6?NaN:v)):this.trackingDensity;
        const density=d?{...d,x0:d.x0*scale,y0:d.y0*scale,step:d.step*scale,counts:d.counts.slice()}:null;
        const coordMin=finite(loX)?Math.min(loX,loY):0,coordMax=finite(hiX)?Math.max(hiX,hiY):0;
        // Preview the same zero-phase speed filter used by movement analysis
        // on retained photometry runs; reinsert gaps on the original clock.
        // The camera-step histogram stays unfiltered to guide spike rejection.
        const original=this.trackOriginal, cleaned=this.alignTrackingReview(result);
        const speedData=qcRuns?this.data:this.raw,rate=1/(qcRuns?this.interval:this.rawInterval),speedTime=this.raw.TimeStamp_Sec;
        const previewSpeed=(aligned,name,color)=>{
          const clock=qcRuns?speedData.TimeStamp_Sec_Original:speedTime;
          const filtered=aligned&&settings.cutoff<rate/2?
            filteredTrackingSpeed(speedData,qcRuns?aligned.raw.map(v=>pick(v,speedData.OriginalSample)):aligned.raw,aligned.runs,settings,rate).filtered:
            new Float64Array(clock.length).fill(NaN);
          return qcRuns?segmentedTrace(clock,filtered,speedData.SpliceSegment,name,color,6000):
            trace(clock,filtered,name,color,'line',6000);
        };
        result.preview={rawBreaks,originalX,originalY,cleanX,cleanY,density,
          bounds:{x:[loX*scale,hiX*scale],y:[loY*scale,hiY*scale]},
          histograms:{
            coordinates:{min:coordMin,max:coordMax,x:trackingHistogram(rawX.map((v,i)=>state[i]===6?NaN:v),coordMin,coordMax),
              y:trackingHistogram(rawY.map((v,i)=>state[i]===6?NaN:v),coordMin,coordMax),spanX:finite(loX)?hiX-loX:0,spanY:finite(loY)?hiY-loY:0},
            speed:trackingSpeedHistogram(eligibleSpeed,settings.maxSpeed)
          },
          speed:[previewSpeed(original,'Original','#ef766f'),previewSpeed(cleaned,'Cleaned','#c4a6ff')]};
      }
      const {rawBreaks,originalX,originalY,cleanX,cleanY,density,bounds,histograms,speed}=result.preview;
      const [first,stop]=windowBounds(time,start,end);
      const markers=(coordsX,coordsY,which,color,name)=>{
        const xx=[],yy=[];for(let i=first;i<stop;i++)if(which(state[i])&&finite(coordsX[i])&&finite(coordsY[i])){xx.push(coordsX[i]);yy.push(coordsY[i]);}
        return trace(xx,yy,name,color,'markers',1200);
      };
      const original=retainedPositionTrace(originalX,originalY,rawBreaks,qcRuns,first,stop,'Original',6000);
      const cleaned=retainedPositionTrace(cleanX,cleanY,breaks,qcRuns,first,stop,'Cleaned',6000);
      // Decimation can draw a chord across a rectangle even when the actual
      // camera path bends around it. Never display that false connection.
      if(settings.regions.length){
        const xx=[],yy=[];
        for(let i=0;i<cleaned.x.length;i++){
          if(i&&[cleaned.x[i-1],cleaned.y[i-1],cleaned.x[i],cleaned.y[i]].every(finite)&&
            settings.regions.some(r=>trackingRegionCrosses(cleaned.x[i-1]/scale,cleaned.y[i-1]/scale,
              cleaned.x[i]/scale,cleaned.y[i]/scale,r))){xx.push(null);yy.push(null);}
          xx.push(cleaned.x[i]);yy.push(cleaned.y[i]);
        }
        cleaned.x=xx;cleaned.y=yy;
      }
      return {settings,summary,density,bounds,histograms,clock:[time[0],time.at(-1)],window:[start??time[0],end??time.at(-1)],
        qcRanges:this.settings.slice?.periods??null,original:[original,markers(originalX,originalY,v=>v===2||v===4,'#ef766f','Flagged'),
          markers(originalX,originalY,v=>v===5,'#e8b45e','Excluded area')],
        cleaned:[cleaned,markers(cleanX,cleanY,v=>v===3||v===4,'#69d2b0','Interpolated')],speed};
    }

    alignTrackingReview(result,strict=false) {
      const {time,x,y,breaks}=result;
      const indices=[];for(let i=0;i<time.length;i++)if(finite(x[i])&&finite(y[i]))indices.push(i);
      if(indices.length<2){
        if(strict)throw Error('Cleanup leaves fewer than two observations. Adjust the settings.');
        return null;
      }
      const t=pick(time,indices), a=pick(x,indices), b=pick(y,indices), ids=pick(breaks,indices);
      const target=this.raw.TimeStamp_Sec, track=[a,b].map(v=>N.interpolate(target,t,v,true));
      const counts=new Map();for(const id of ids)counts.set(id,(counts.get(id)??0)+1);
      const alignedRuns=new Uint32Array(target.length);
      for(let i=0,j=0;i<target.length;i++){
        while(j+1<t.length&&t[j+1]<=target[i])j++;
        if(j+1<t.length&&target[i]>t[j]&&ids[j]!==ids[j+1])track[0][i]=track[1][i]=NaN;
        if(finite(track[0][i])&&finite(track[1][i])&&counts.get(ids[j])>=3)alignedRuns[i]=ids[j]+1;
      }
      if(!track[0].some(finite)){
        if(strict)throw Error('No remaining tracking overlaps the photometry clock.');
        return null;
      }
      return {raw:track,runs:alignedRuns};
    }

    applyTrackingReview(args,strict=true) {
      const result=this.trackingReview(args),{settings,summary}=result;
      if(strict&&settings.cutoff>=1/this.interval/2)throw Error('Cutoff must be below Nyquist frequency.');
      // Editing QC after cleanup preserves line/area settings even when the
      // new selection contains no camera observations. Explicit Apply remains strict.
      const aligned=this.alignTrackingReview(result,strict)??{
        raw:[new Float64Array(this.raw.TimeStamp_Sec.length).fill(NaN),new Float64Array(this.raw.TimeStamp_Sec.length).fill(NaN)],
        runs:new Uint32Array(this.raw.TimeStamp_Sec.length)};
      this.trackRaw=aligned.raw;this.trackRuns=aligned.runs;
      this.trackReview=result;
      this.settings.tracking_review={...settings,...summary,protocol:this.selection?'source-frame-v4':settings.calibrationLines.length?'source-frame-v3':settings.regions.length?'source-frame-v2':'source-frame-v1'};
      this.clearTracking();
      if(settings.cutoff<1/this.interval/2)this.speed(settings);
      return this.settings.tracking_review;
    }

    resetTrackingReview() {
      if(!this.trackOriginal)throw Error('No tracking source is available.');
      this.trackRaw=this.trackOriginal.raw;this.trackRuns=this.trackOriginal.runs;
      this.trackReview=null;delete this.settings.tracking_review;
      this.clearTracking();
    }

    trackingReviewCSV({asBlob=false}={}) {
      if(!this.trackReview)throw Error('Apply tracking cleanup first.');
      const {time,x,y,state,breaks,settings}=this.trackReview,{x:originalX,y:originalY}=this.trackSource;
      const scale=settings.box/settings.height;
      return writeCSV({TimeStamp_Sec_Original:time,Original_X:originalX,Original_Y:originalY,
        Cleaned_X:x,Cleaned_Y:y,Cleaned_X_cm:x.map(v=>v*scale),Cleaned_Y_cm:y.map(v=>v*scale),
        Status:Array.from(state,v=>['observed','missing','flagged','interpolated_missing','interpolated_spike','excluded_area','excluded_qc'][v]),Run:breaks},{asBlob});
    }

    trackingCoverage() {
      return 100 * this.track[0].reduce((count, x, i) => count + +(finite(x) && finite(this.track[1][i])), 0)
        / this.track[0].length;
    }

    slicePlan({ ranges = [], start = null, end = null }) {
      const time = this.raw.TimeStamp_Sec;
      if (start !== null || end !== null) ranges = [{ mode: 'include', start, end }];
      const blocks = selectionBlocks(time, ranges);
      const samples = blocks.reduce((sum, [first, stop]) => sum + stop - first, 0);
      const selection = samples === time.length ? null : blocks;
      const unchanged = sameSelection(selection, this.selection);
      return { selection, samples, ranges, changed: !unchanged };
    }

    previewSlice(args) {
      const { selection, samples, changed } = this.slicePlan(args);
      const result={ samples, periods: selection?.length ?? 1, changed };
      if(args.intervals){
        const time=this.raw.TimeStamp_Sec;
        result.intervals=(selection??[[0,time.length]]).map(([a,b])=>({start:time[a],end:time[b-1]}));
      }
      return result;
    }

    setSlice(args) {
      const { selection, samples, ranges, changed } = this.slicePlan(args);
      if (samples < 6) throw Error('The slice must keep at least six samples.');
      // Only the latest QC exclusion has a fast undo. Never reuse the
      // report of a spliced trace for the original, unspliced selection.
      const previous = args.keepQuality && !this.log.length && this.qualityCache
        ? { selection: this.selection, cache: this.qualityCache, fits: this.fitHistory } : null;
      const undo = args.keepQuality && this.previousQuality;
      this.selection = selection;
      if (selection) {
        const time = this.raw.TimeStamp_Sec;
        const periods = selection.map(([first, stop]) => ({ start_s: time[first], end_s: time[stop - 1] }));
        this.settings.slice = {
          start_s: periods[0].start_s, end_s: periods.at(-1).end_s,
          samples, ranges: ranges.map(range => ({ ...range })), periods
        };
      } else delete this.settings.slice;
      if (changed) {
        this.reset();
        if (undo && sameSelection(undo.selection, selection)) {
          this.qualityCache = undo.cache;
          this.fitHistory = undo.fits;
        }
        this.previousQuality = previous;
      }
      return changed;
    }

    updateInterval() {
      const { TimeStamp_Sec: time, SpliceSegment: ids } = this.data;
      if (ids.at(-1) === 0) {
        this.interval = N.medianInPlace(differences(time));
        return;
      }
      const intervals = new Float64Array(time.length - ids.at(-1) - 1);
      let next = 0;
      for (let i = 1; i < time.length; i++) {
        if (ids[i] === ids[i - 1]) intervals[next++] = time[i] - time[i - 1];
      }
      this.interval = intervals.length ? N.medianInPlace(intervals) : this.rawInterval;
    }

    clearSampleCaches() {
      this.relativeFitTime = null;
      this.bleachCache = new Map();
      this.fitHistory = new Map();
      this.qualityCache = this.previousQuality = this.jitterCache = null;
      this.eventCount = null;
      this.eventMappings = new WeakMap();
      this.compactTraceCache = new WeakMap();
      this.interactiveTraceCache = new WeakMap();
    }

    reset() {
      this.clearSampleCaches();
      this.data = Object.assign(Object.create(null), this.raw);
      if (this.selection) {
        const n = this.selection.reduce((sum, [first, stop]) => sum + stop - first, 0);
        const ids = this.data.SpliceSegment = new Float64Array(n);
        const source = this.raw.SpliceSegment;
        let offset = 0, segment = -1;
        for (const [first, stop] of this.selection) {
          for (let i = first; i < stop; i++) {
            if (i === first || source[i] !== source[i - 1]) segment++;
            ids[offset++] = segment;
          }
        }
        for (const name of Object.keys(this.data)) {
          if (name !== 'SpliceSegment') this.data[name] = copyBlocks(this.raw[name], this.selection, n);
        }
        this.updateInterval();
      } else this.interval = this.rawInterval;
      this.log = [];
      this.clearTracking();
      if(this.settings.tracking_review) this.applyTrackingReview(this.settings.tracking_review,false);
      this.clearProcessing();
    }

    applyBandpassFilter() {
      if (!this.norm) throw Error('Run Preprocessing first.');
      const d = this.data, rate = 1 / this.interval;
      let skipped = 0;
      const settings = this.settings.bandpass_filter;
      for (const channel of this.channels) {
        for (let i = 0; i < zColumns.length; i++) {
          const original = d[this.col(channel, zColumns[i])];
          const result = bandpassSeries(original, d.SpliceSegment, rate, settings.low, settings.high);
          d[this.col(channel, bandpassColumns[i])] = result.values;
          skipped = Math.max(skipped, result.skipped);
        }
      }
      this.bandpass = { ...settings, skipped_short_segments: skipped };
      this.settings.bandpass_filter.skipped_short_segments = skipped;
      return this.bandpass;
    }

    samplingJitter() {
      const { TimeStamp_Sec: time, SpliceSegment: ids } = this.data;
      if (this.jitterCache?.time !== time) {
        this.jitterCache = { time, value: samplingJitter(time, ids, this.interval) };
      }
      return this.jitterCache.value;
    }

    // A documented, fixed default for the application workflow. Never guess
    // a different cutoff for a slow or irregular clock.
    setDefaultPhotometryFilter() {
      if (!this.norm) throw Error('Run Preprocessing before filtering.');
      const reason = !(2 < 0.5 / this.interval)
        ? '2 Hz is not below Nyquist at this sampling rate.'
        : this.samplingJitter() > .02 ? 'Sampling is uneven (median interval jitter exceeds 2%).' : null;
      const result = reason ? this.setBandpassFilter({enabled:false}) : this.setBandpassFilter({low:null,high:2});
      this.settings.photometry_filter = {mode:'default',requested_high_hz:2,applied:result.enabled,...(reason?{reason}: {})};
      return result;
    }

    setBandpassFilter({ enabled = true, low = 0.1, high = 5, adaptive = false, adaptiveCutoff = false } = {}) {
      if (!this.norm) throw Error('Run Preprocessing before filtering.');
      // Retired adaptive filtering: old calls turn filtering off, never substitute a bandpass.
      const retired=Boolean(adaptive || adaptiveCutoff);
      if(retired)enabled=false;
      const lower = enabled && low !== 0 ? low : null;
      const upper = enabled ? high : null;
      const active = lower !== null || upper !== null;
      if (active) {
        const nyquist = 0.5 / this.interval;
        if ([lower, upper].some(cutoff => cutoff !== null && !(cutoff > 0 && cutoff < nyquist))) {
          throw Error('Cutoffs must be below the Nyquist frequency (' + nyquist.toFixed(3) + ' Hz).');
        }
        if (lower !== null && upper !== null && lower >= upper) {
          throw Error('The low cutoff must be below the high cutoff.');
        }
        const jitter = this.samplingJitter();
        if (jitter > .02) throw Error('Filtering requires evenly sampled data. Median interval jitter is ' + (100 * jitter).toFixed(2) + '%.');
        this.settings.bandpass_filter = { low: lower, high: upper, order: 2, phase: 'zero-phase' };
      } else {
        delete this.settings.bandpass_filter;
      }
      this.clearProcessing('bandpass');
      if (active) this.applyBandpassFilter();
      this.settings.photometry_filter = {mode:retired?'retired':active?'manual':'off',applied:active,
        ...(retired?{reason:'Historical adaptive filter request is no longer supported.'}:{})};
      return { enabled: active, ...(this.settings.bandpass_filter ?? {}), ...(retired?{retired:true}:{}) };
    }

    spectralData({ start = null, end = null, limit = 6000, previewBins = 0 } = {}) {
      if (!this.norm) throw Error('Run Preprocessing first.');
      const d = this.data, time = d.TimeStamp_Sec, ids = d.SpliceSegment, rate = 1 / this.interval;
      if (this.spectralCache?.norm !== this.norm) {
        const jitter = this.samplingJitter(), nyquist = rate / 2;
        const channels = this.channels.map(channel => {
          const z = d[this.col(channel, zColumns[1])];
          const spectrum = qualityPSD(z, ids, rate);
          return { z, filtered: null, rate, nyquist, jitter, spectrum, peaks: spectralPeaks(spectrum), filtered_spectrum: null };
        });
        this.spectralCache = { norm: this.norm, bandpass: null, channels };
      }
      if (this.spectralCache.bandpass !== this.bandpass) {
        this.channels.forEach((channel, i) => {
          const cached = this.spectralCache.channels[i];
          cached.filtered = d[this.col(channel, filteredColumns(this.bandpass)[1])];
          cached.filtered_spectrum = qualityPSD(cached.filtered, ids, rate);
        });
        this.spectralCache.bandpass = this.bandpass;
      }

      const [first, stop] = windowBounds(time, start, end);
      const windowTime = time.subarray(first, stop), segments = ids.subarray(first, stop);
      return this.channels.map((channel, index) => {
        const mask = channelArtifacts(this, channel, this.data).mask ?? undefined;
        const { z, filtered, ...spectra } = this.spectralCache.channels[index];
        const series = [
          sessionTrace(this, windowTime, z, segments, 'Preprocessed Z-score', channel.colors.signal, limit, mask, previewBins, false, first, stop)
        ];
        if (filtered) {
          series.push(sessionTrace(this, windowTime, filtered, segments,
            filteredTraceName(this.bandpass), channel.colors.reference, limit, mask, previewBins, false, first, stop));
        }
        return {
          ...spectra, id: channel.id, label: channel.label,
          signal_color: channel.colors.signal, reference_color: channel.colors.reference, preview_series: series
        };
      });
    }

    splice({ start, end, window = 5 }) {
      const old = this.data, time = old.TimeStamp_Sec;
      const first = bound(time, start), stop = bound(time, end);
      if (![start, end, window].every(finite) || !(time[0] <= start && start < end && end <= time.at(-1))
          || window <= 0 || first >= stop) {
        throw Error('Select a nonempty interval inside the current trace and positive baseline window.');
      }
      const segment = old.SpliceSegment[first];
      if (old.SpliceSegment[stop] !== segment) throw Error('Keep the artifact cut within one retained period.');
      const segmentStart = bound(old.SpliceSegment, segment);
      const segmentEnd = bound(old.SpliceSegment, segment, true);
      const pre = Math.max(segmentStart, bound(time, start - window));
      const post = Math.min(segmentEnd, bound(time, end + window));
      const removed = stop - first;
      if (Math.min(first - pre, post - stop) < 3 || time.length - removed < 6) {
        throw Error('Need at least three clean samples on each side and six remaining samples.');
      }

      const rows = Array.from({ length: time.length - removed }, (_, i) => i < first ? i : i + removed);
      const d = Object.create(null);
      for (const [name, values] of Object.entries(old)) d[name] = pick(values, rows);
      const removedTime = end - start;
      const record = {
        start_current_s: start, end_current_s: end, removed_s: removedTime,
        baseline_window_s: window, removed_samples: removed
      };
      for (const name of this.channels.flatMap(channel => channels.map(base => this.col(channel, base)))) {
        const offset = N.median(old[name].subarray(stop, post)) - N.median(old[name].subarray(pre, first));
        record[name + '_offset_subtracted'] = offset;
        for (let i = first; i < segmentEnd - removed; i++) {
          d[name][i] -= offset;
        }
      }
      for (let i = first; i < rows.length; i++) d.TimeStamp_Sec[i] -= removedTime;
      if (!differences(d.TimeStamp_Sec).every(dt => dt > 0)) throw Error('Cut would create non-increasing timestamps.');
      d.TimeStamp = d.TimeStamp_Sec.map(value => value * this.scale);
      d.SpliceSegment = new Float64Array(rows.length);
      for (let i = 1; i < rows.length; i++) {
        const boundary = rows[i] !== rows[i - 1] + 1 || old.SpliceSegment[rows[i]] !== old.SpliceSegment[rows[i - 1]];
        d.SpliceSegment[i] = d.SpliceSegment[i - 1] + +boundary;
      }
      this.clearSampleCaches();
      this.data = d;
      this.updateInterval();
      this.log.push(record);
      this.clearTracking();
      if(this.settings.tracking_review) this.speed(this.settings.tracking_review);
      this.clearProcessing();
      return record;
    }

    // Window keys use the exact sample bounds for this retained trace.
    // Keep only the five fitted parameters per input for older windows.
    // Never keep historical full-length fitted or residual arrays.
    fitParameters(lo, hi, method) {
      const key = lo + ':' + hi + ':' + method;
      const params = this.fitHistory.get(key) ?? new Map();
      this.fitHistory.delete(key);
      this.fitHistory.set(key, params);
      if (this.fitHistory.size > 8) this.fitHistory.delete(this.fitHistory.keys().next().value);
      return params;
    }

    // If a period was selected after a long pause, fit from the first
    // retained measurement. Keep the recording clock for plots and events.
    fitTime() {
      const time = this.data.TimeStamp_Sec;
      if (!this.settings.input || !time[0]) return time;
      return this.relativeFitTime ??= time.map(t => t - time[0]);
    }

    // Warm the same fit cache for QC and preprocessing. A later edit or
    // replacement load must never receive results from a previous window.
    async prepareFits(args, fitInBackground) {
      if (!fitInBackground || this.fit || !this.data) return;
      if (args.forQuality && hasQuality(this.qualityCache, qualityKey(this, args))) return;
      const { start = 0, end = null } = args;
      const method = fitMethod(args.fitMethod);
      const data = this.data, time = data.TimeStamp_Sec, cache = this.bleachCache;
      const [lo, hi] = windowBounds(time, start, end);
      const strategy = fitStrategy(method, lo, hi, time.length);
      const previous = this.preparing;
      if (previous?.cache === cache && previous.lo === lo && previous.hi === hi && previous.method === method) return previous.done;
      if (previous) {
        previous.controller.abort();
        this.preparing = null;
      }
      if (hi - lo < 8000) return;
      const known = this.fitParameters(lo, hi, method);
      const inputs = new Map();
      for (const channel of this.channels) {
        for (const base of channels) {
          const key = this.col(channel, base), source = this.raw[key];
          if (!known.has(source)) inputs.set(source, key);
        }
      }
      const queue = [...inputs.values()];
      if (!queue.length) return;
      const job = this.preparing = { cache, lo, hi, method, controller: new AbortController() };
      const current = () => this.preparing === job && this.bleachCache === cache;
      const run = async () => {
        while (queue.length && current()) {
          const key = queue.shift(), values = data[key].subarray(lo, hi);
          const maximum = maximumValue(values);
          if (maximum <= 0) continue;
          let parameters;
          try {
            parameters = fitSolution(await fitInBackground(this.fitTime().slice(lo, hi), values.slice(), maximum, job.controller.signal, key, strategy), strategy);
          } catch {
            // If workers are unavailable, the normal synchronous fit still runs.
            continue;
          }
          if (current() && parameters) this.bleachingTrace(key, lo, hi, method, parameters);
        }
      };
      const workers = Math.min(queue.length, 4, root.navigator?.hardwareConcurrency || 2);
      job.done = Promise.all(Array.from({ length: workers }, run));
      try { await job.done; }
      finally { if (this.preparing === job) this.preparing = null; }
    }

    // Batch imports already proved the input identity and fit window.
    // Seed the existing parameter cache directly, including short trials
    // that deliberately skip background fitting.
    restoreFitParameters({ start = 0, end = null, parameters, solvers, fitMethod: requested }) {
      const method = fitMethod(requested);
      const [lo, hi] = windowBounds(this.data.TimeStamp_Sec, start, end);
      const known = this.fitParameters(lo, hi, method);
      for (const channel of this.channels) for (const base of channels) {
        const key = this.col(channel, base), values = parameters?.[key];
        if (values?.length === 5 && typeof values.every === 'function' && values.every(finite)) {
          const solver = solvers?.[key] ?? (method === 'legacy' ? 'legacy' : null);
          if (solver === 'legacy' || (method === 'fast' && solver === 'fast-v1')) {
            known.set(this.raw[key], { parameters: values.slice(), solver });
          }
        }
      }
    }

    // QC can run before preprocessing. Share the exact fit without publishing
    // processed columns, changing the audit log or fitting the same data twice.
    bleachingTrace(key, lo, hi, method, solution) {
      const source = this.raw[key], cached = this.bleachCache.get(source);
      if (cached && cached.lo === lo && cached.hi === hi && cached.method === method) return cached;
      if (hi - lo < 6) throw Error('Fit window needs at least six samples.');
      const time = this.fitTime(), values = this.data[key], y = values.subarray(lo, hi);
      const known = this.fitParameters(lo, hi, method);
      solution ??= known.get(source);
      if (!solution) {
        const maximum = maximumValue(y);
        if (maximum <= 0) throw Error(key + ' fit requires positive maximum signal.');
        const strategy = fitStrategy(method, lo, hi, time.length), fitTime = time.subarray(lo, hi);
        solution = strategy === 'legacy'
          ? { parameters: N.fitExponential(fitTime, y, maximum), solver: 'legacy' }
          : N.fitExponentialResult(fitTime, y, maximum, strategy);
      }
      const { parameters, solver } = solution;
      const fitted = new Float64Array(time.length), residual = new Float64Array(time.length);
      for (let i = 0; i < time.length; i++) {
        fitted[i] = N.doubleExponential(time[i], parameters);
        residual[i] = values[i] - fitted[i];
      }
      const total = N.ss(y, N.mean(y));
      const errors = N.ss(residual.subarray(lo, hi), 0);
      const quality = { r2: total > 0 ? 1 - errors / total : null, rmse: Math.sqrt(errors / y.length), warnings: [] };
      const result = { lo, hi, method, fitted, residual, parameters, solver, quality };
      known.set(source, solution);
      this.bleachCache.set(source, result);
      return result;
    }

    debleach({ start = 0, end = null, fitMethod: requested }) {
      const method = fitMethod(requested);
      const d = this.data, time = d.TimeStamp_Sec;
      const [lo, hi] = windowBounds(time, start, end);
      const fit = {}, parameters = {}, solvers = {}, quality = {}, residuals = {};
      for (const channel of this.channels) {
        channels.forEach((base, j) => {
          const key = this.col(channel, base);
          const result = this.bleachingTrace(key, lo, hi, method);
          fit[key] = result.fitted;
          parameters[key] = result.parameters.slice();
          solvers[key] = result.solver;
          quality[key] = { ...result.quality, warnings: result.quality.warnings.slice() };
          residuals[this.col(channel, debleached[j])] = result.residual;
        });
      }
      this.clearProcessing();
      this.fit = fit;
      Object.assign(d, residuals);
      return this.settings.fit = { start, end, fitMethod: method, solvers, parameters, quality, ...(this.settings.input ? { origin_s: time[0] } : {}) };
    }

    referenceFit(channel, { start = 0, end = null, fitMethod: requested } = {}) {
      const method = fitMethod(requested);
      const [lo, hi] = windowBounds(this.data.TimeStamp_Sec, start, end);
      const [fl, uv] = channels.map((base, j) => this.fit
        ? this.data[this.col(channel, debleached[j])]
        : this.bleachingTrace(this.col(channel, base), lo, hi, method).residual);
      return { fl, uv, fit: this.motion?.[channel.id] ?? N.regression(uv, fl) };
    }

    // Per-channel results are keyed by channel ID. A single channel reports its result directly, as before.
    perChannel(results) {
      return this.channels.length === 1 ? results[this.channels[0].id] : results;
    }

    correct({method='ols'} = {}) {
      if (!['ols','lowess'].includes(method)) throw Error('Unknown motion correction method.');
      if (!this.fit) throw Error('Run double-exponential fit first.');
      const d = this.data, motion = {}, alternatives = {};
      for (const channel of this.channels) {
        // OLS coefficients remain available for historical diagnostics;
        // the current Peak QC uses the actual corrected output.
        const {uv,fl,fit} = this.referenceFit(channel);
        motion[channel.id] = fit;
        if (method==='lowess') alternatives[channel.id] = N.lowess(uv,fl);
      }
      this.clearProcessing('motion');
      for (const channel of this.channels) {
        const fl = d[this.col(channel, debleached[0])], uv = d[this.col(channel, debleached[1])];
        const { intercept, slope } = motion[channel.id];
        const alternative=alternatives[channel.id];
        const estimated = d[this.col(channel, 'Estimated Motion')] = alternative?.estimated ?? new Float64Array(uv.length);
        const corrected = d[this.col(channel, 'CorrectedFluorescence')] = new Float64Array(fl.length);
        for (let i = 0; i < fl.length; i++) {
          if (!alternative) estimated[i] = intercept + slope * uv[i];
          corrected[i] = fl[i] - estimated[i];
        }
      }
      this.motion = motion;
      this.motionModels = method==='lowess'
        ? Object.fromEntries(this.channels.map(({id})=>[id,{...alternatives[id].model,ols:motion[id]}]))
        : null;
      return this.settings.motion = this.perChannel(this.motionModels ?? motion);
    }

    normalize({ start = 0, end = null, percentile = 25, defaultFilter = false }) {
      if (!this.motion) throw Error('Run motion correction first.');
      if (!(percentile > 0 && percentile <= 100)) throw Error('Percentile must be > 0 and <= 100.');
      const d = this.data, stats = {}, scores = {};
      for (const channel of this.channels) {
        const y = d[this.col(channel, 'CorrectedFluorescence')];
        const { mean: avg, sd, n, threshold } = baselineStats(y, d.TimeStamp_Sec, start, end, percentile);
        const fullMean = N.mean(y), fullSD = N.sampleSD(y, fullMean);
        if (!finite(sd) || sd <= 0 || !finite(fullSD) || fullSD <= 0) {
          throw Error((this.channels.length > 1 ? channel.label + ': ' : '') + 'Baseline or full trace SD is zero/undefined.');
        }
        stats[channel.id] = { mean: avg, sd, n, threshold };
        const full = new Float64Array(y.length), baseline = new Float64Array(y.length);
        for (let i = 0; i < y.length; i++) {
          full[i] = (y[i] - fullMean) / fullSD;
          baseline[i] = (y[i] - avg) / sd;
        }
        scores[channel.id] = [full, baseline];
      }
      this.clearProcessing('norm');
      for (const channel of this.channels) zColumns.forEach((base, j) => { d[this.col(channel, base)] = scores[channel.id][j]; });
      this.norm = this.channels.length === 1
        ? { start, end, percentile, ...stats[this.channels[0].id] }
        : { start, end, percentile, channels: stats };
      this.settings.norm = this.norm;
      // Retain explicit manual/off choices during reprocessing. Reassess the
      // fixed default after cuts, which may alter the clock.
      const mode=this.settings.photometry_filter?.mode;
      if (mode==='default' || (defaultFilter && !mode)) this.setDefaultPhotometryFilter();
      else if (this.settings.bandpass_filter) this.applyBandpassFilter();
      return this.norm;
    }

    speed({ box = 17.5, height = 720, cutoff = 1, order = 2 }) {
      if (!this.track) throw Error('Upload optional tracking CSV first.');
      if (![box, height, cutoff, order].every(finite) || Math.min(box, height, cutoff) <= 0
          || order < 1 || order > 8 || !Number.isInteger(order)) throw Error('Invalid calibration or filter parameters.');
      const rate = 1 / this.interval;
      if (cutoff >= rate / 2) throw Error('Cutoff must be below Nyquist frequency.');
      const d = this.data, time = d.TimeStamp_Sec;
      const {xy,raw,filtered,runs,short,usable}=filteredTrackingSpeed(d,this.track,this.trackRuns,{box,height,cutoff,order},rate);
      this.clearMovement();
      const columns = [...this.track, ...xy, filtered];
      trackingColumns.forEach((name, i) => { d[name] = columns[i]; });
      this.tracking = { raw, filtered, runs };
      return this.settings.tracking = {
        box, height, cutoff, order, rate, coverage: this.trackingCoverage(), short_segments: short,
        speed_coverage: 100 * usable / time.length, runs: runs.length, source: this.trackInput ?? 'embedded'
      };
    }

    defineMovement({ high = 3, low = 1, minMove = .5, minStop = .25, minStill = 2,
                     box = 17.5, height = 720, cutoff = 1, order = 2, show = true }) {
      if (![high, low, minMove, minStop, minStill].every(finite) || low < 0 || high <= low)
        throw Error('Use a movement threshold above the nonnegative stop threshold.');
      if (minMove <= 0 || minStop <= 0 || minStill < minStop)
        throw Error('Use positive durations. Minimum immobility must be at least the minimum stop.');
      const conflict = this.ttlTypes?.find(t => movementNames.includes(t.name));
      if (conflict) throw Error('Rename the existing event type first: ' + conflict.name);
      const review=this.settings.tracking_review;
      if(review) ({box,height,cutoff,order}=review);
      const settings = { high, low, minMove, minStop, minStill, box, height, cutoff, order, show };
      const calibration = this.speed(settings);
      const { TimeStamp_Sec: time, TimeStamp_Sec_Original: original } = this.data;
      const bouts = movementBouts(time, this.tracking.filtered, settings);
      const types = movementNames.map((name, k) => {
        const group = bouts.filter(b => b.kind === (k === 2 ? 'Immobility' : 'Movement'));
        return {
          name, kind: 'tracking', channel: 'Tracking', show, color: ['#24ad82', '#e48639', '#8371da'][k],
          times: group.map(b => original[k === 1 ? b.end : b.start]), widths: group.map(() => NaN),
          measures: [{ column: 'BoutDuration_s' }], values: [group.map(b => time[b.end] - time[b.start])]
        };
      });
      this.movement = { types, bouts };
      this.settings.movement = {
        ...settings, movement_bouts: types[0].times.length, immobility_bouts: types[2].times.length,
        speed_coverage: calibration.speed_coverage
      };
      return { ...this.settings.movement, calibration };
    }

    movementPreview() {
      if (!this.movement) return null;
      const { TimeStamp_Sec: time, TimeStamp_Sec_Original: original } = this.data;
      return {
        settings: this.settings.movement, calibration: this.settings.tracking,
        bouts: this.movement.bouts.map(({ kind, start, end }) => ({
          kind, start: time[start], end: time[end], duration: time[end] - time[start],
          originalStart: original[start], originalEnd: original[end]
        }))
      };
    }

    movementSpeed({ lo = null, hi = null }) {
      if (!this.movement) return null;
      const time = this.data.TimeStamp_Sec;
      const [start, end] = windowBounds(time, lo, hi);
      return trace(time.subarray(start, end), this.tracking.filtered.subarray(start, end), 'Filtered speed', '#538fde');
    }

    boutsCSV() {
      if (!this.movement) throw Error('Apply tracking events first.');
      const { TimeStamp_Sec: time, TimeStamp_Sec_Original: original } = this.data;
      const table = { Bout: [], Start_s: [], End_s: [], Duration_s: [], OriginalStart_s: [], OriginalEnd_s: [] };
      for (const { kind, start, end } of this.movement.bouts) {
        table.Bout.push(kind);
        table.Start_s.push(time[start]);
        table.End_s.push(time[end]);
        table.Duration_s.push(time[end] - time[start]);
        table.OriginalStart_s.push(original[start]);
        table.OriginalEnd_s.push(original[end]);
      }
      return writeCSV(table);
    }

    detect({ prominence = 5, window = 3 }) {
      if (!this.norm) throw Error('Run normalization first.');
      if (!Number.isInteger(prominence) || prominence < 1 || prominence > 10 || !finite(window) || window <= 0) {
        throw Error('Choose an integer prominence from 1 to 10 and a positive peak window.');
      }
      const d = this.data, time = d.TimeStamp_Sec;
      const half = Math.floor(window / this.interval);
      if (half < 1 || half > 100000) throw Error('Peak window incompatible with sampling rate.');
      // All ten levels use the same detected candidates and waveforms. Keep
      // just one window's results until the input trace or window changes.
      if (this.peaks?.window !== window) {
        const relative = Array.from({ length: 2 * half + 1 }, (_, i) => i === 2 * half ? window : -window + i * (window / half));
        const results = {};
        for (const channel of this.channels) {
          const y = d[this.col(channel, filteredColumns(this.bandpass)[1])] ?? d[this.col(channel, zColumns[1])];
          results[channel.id] = peakThresholds(time, y, d.SpliceSegment, relative, window);
        }
        this.peaks = { relative, window, channels: results };
      }
      this.peaks.prominence = prominence;
      const byChannel = this.peaks.channels;
      for (const result of Object.values(byChannel)) {
        const { mean, n } = result.thresholds[prominence];
        const indices = [], prominences = [];
        for (const [i, value] of result.candidates) {
          if (value >= prominence) {
            indices.push(i);
            prominences.push(value);
          }
        }
        Object.assign(result, { indices, prominences, mean, n });
      }
      const results = Object.values(byChannel);
      const summary = {
        prominence, window,
        count: results.reduce((sum, result) => sum + result.indices.length, 0),
        complete: results.reduce((sum, result) => sum + result.n, 0)
      };
      if (this.channels.length > 1) {
        summary.channels = this.channels.map(({ id, label }) => ({ id, label, count: byChannel[id].indices.length, complete: byChannel[id].n }));
      }
      return this.settings.peaks = summary;
    }
    // RWD stores digital transitions as Name*2*State; several can occur
    // in a single sample, separated by semicolons. Keep their order and
    // never invent sub-sample timing or pulse widths.
    loadEmbeddedEvents() {
      const cells = this.raw.Events, channels = new Map();
      let rows = 0, unsupported = 0;
      if (cells) for (let i = 0; i < cells.length; i++) {
        for (const token of cells[i].split(';')) {
          if (!token.trim()) continue;
          const match = /^(.+?)\*2\*([01])$/.exec(token.trim());
          if (!match) { unsupported++; continue; }
          const label = match[1].trim();
          if (!channels.has(label)) channels.set(label, {times: [], states: []});
          channels.get(label).times.push(this.raw.TimeStamp_Sec[i]);
          channels.get(label).states.push(Number(match[2]));
          rows++;
        }
      }
      const warning = cells
        ? 'No Events.csv · Embedded events'
        : 'No Events.csv · No events';
      this.settings.event_source = cells ? 'embedded' : 'missing';
      this.settings.event_warning = warning + (unsupported ? ' ' + unsupported + ' annotations skipped.' : '');
      if (cells) this.eventSource = {name: this.name + ' · Events column', rows, scale: this.scale, origin: 0, channels};
    }

    loadEvents({ text, name = 'Events.csv' }) {
      if (!this.raw) throw Error('Load photometry first.');
      const { data: parsed } = readCSV(text, ['TimeStamp', 'Name', 'State'], 'events');
      for (const key of ['TimeStamp', 'Name', 'State']) {
        if (!parsed[key]) throw Error('Events CSV needs TimeStamp, Name, and State columns.');
      }
      const rows = parsed.TimeStamp.map((value, i) => [number(value), parsed.Name[i].trim(), number(parsed.State[i])])
        .filter(([time, label, state]) => finite(time) && label && finite(state));
      if (!rows.length && parsed.TimeStamp.some((value, i) => value.trim() || parsed.Name[i].trim() || parsed.State[i].trim())) throw Error('Events CSV has no valid rows.');
      // A valid header-only Events.csv is authoritative: no transitions.
      const { origin, scale, count } = this.sidecarClock(rows.map(row => row[0]), [this.scale, this.scale === 1000 ? 1 : 1000]);
      if (rows.length && !count) throw Error('No events fall within the photometry recording. Check that the files belong together.');
      const channels = new Map();
      for (const [time, label, state] of rows.sort((a, b) => a[0] - b[0])) {
        if (!channels.has(label)) channels.set(label, { times: [], states: [] });
        channels.get(label).times.push(time / scale - origin);
        channels.get(label).states.push(state);
      }
      this.eventSource = { name, rows: rows.length, scale, origin, channels };
      this.settings.event_source = 'sidecar';
      delete this.settings.event_warning;
      if (this.ttlTypes?.some(type => type.name === this.perievent?.type)) this.clearProcessing('perievent');
      this.ttlTypes = null;
      delete this.settings.events;
      return this.eventSummary();
    }

    eventPolarity(channel, polarity) {
      return polarity === 0 || polarity === 1 ? polarity : activeState(this.eventSource.channels.get(channel));
    }

    eventSummary({ polarity = 'auto' } = {}) {
      if (!this.eventSource) return null;
      const { name, rows, channels } = this.eventSource;
      return {
        name, rows,
        channels: [...channels.keys()].sort().map(label => {
          const active = this.eventPolarity(label, polarity);
          const pulses = channelPulses(channels.get(label), active);
          return { name: label, active, pulses: pulses.length, clusters: widthClusters(pulses.map(pulse => pulse.width)) };
        })
      };
    }

    // Types with a pulse width take the nearest matching pulses on their channel; types without one take every pulse.
    // Derived types then apply their rules in order, each using pulse types or derived types listed above it.
    // Measures are worked out last, so comparisons may name any type.
    defineEvents({ types = [], derived = [], polarity = 'auto' }) {
      if (!this.eventSource) throw Error('Load an events CSV first.');
      const names = new Set();
      const named = value => {
        const name = String(value ?? '').trim();
        if (!name) throw Error('Give each event type a name.');
        if (names.has(name) || (this.movement && movementNames.includes(name))) throw Error('Event type names must be unique: ' + name);
        names.add(name);
        return name;
      };
      const decoded = types.map(({ name, channel, width = null, tolerance = 0, color, show = true, measures }) => {
        name = named(name);
        if (width !== null && !(finite(width) && width > 0)) throw Error('Pulse width must be positive for ' + name + '.');
        if (width !== null && !(finite(tolerance) && tolerance >= 0)) throw Error('Tolerance must be zero or more for ' + name + '.');
        return {
          name, kind: 'pulse', channel, width, tolerance, color, show: show !== false, rule: null,
          measures: readMeasures(measures, name, 'pulse'), times: [], widths: [], refs: null, links: null, unmatched: 0, of: null
        };
      });
      const rules = derived.map(({ name, color, show = true, rule, measures }) => {
        name = named(name);
        const parsed = readRule(rule, name, new Set([...names].slice(0, -1)));
        const kind = parsed.op === 'bout' ? 'bout' : parsed.present ? 'context' : 'absent';
        return { name, kind, channel: '', color, show: show !== false, rule: parsed, measures: readMeasures(measures, name, kind) };
      });
      const unmatched = [];
      for (const channel of new Set(decoded.map(type => type.channel))) {
        const source = this.eventSource.channels.get(channel);
        if (!source) continue;
        const onChannel = decoded.filter(type => type.channel === channel);
        const anyWidth = onChannel.filter(type => type.width === null);
        const byWidth = onChannel.filter(type => type.width !== null);
        let missed = 0;
        for (const pulse of channelPulses(source, this.eventPolarity(channel, polarity))) {
          const matches = [...anyWidth];
          if (byWidth.length) {
            let best = null;
            for (const type of byWidth) {
              const distance = Math.abs(pulse.width - type.width);
              if (distance <= type.tolerance && (!best || distance < Math.abs(pulse.width - best.width))) best = type;
            }
            if (best) matches.push(best);
            else missed++;
          }
          for (const type of matches) {
            type.times.push(pulse.onset);
            type.widths.push(pulse.width);
          }
        }
        if (byWidth.length) unmatched.push({ channel, count: missed });
      }
      const raw = this.raw.TimeStamp_Sec, span = [raw[0], raw.at(-1)];
      const all = [...decoded];
      const byName = name => all.find(type => type.name === name);
      for (const type of rules) {
        const { rule } = type, source = byName(rule.source);
        const result = rule.op === 'bout' ? boutEvents(source, rule, span)
          : contextEvents(source, byName(rule.other), rule, span);
        all.push({ ...type, ...result, widths: result.times.map(() => NaN) });
      }
      for (const type of all) {
        type.values = type.measures.map(spec => {
          if (!spec.measure.compare) return spec.measure.compute(type);
          const other = byName(spec.type);
          if (!other) throw Error(`${type.name} compares with an unknown event type: ${spec.type}`);
          return compareValues(type, other, spec, span);
        });
        // Subsequent rules and exports only need times and measured values.
        type.refs = type.links = null;
      }
      if (this.ttlTypes?.some(type => type.name === this.perievent?.type)) this.clearProcessing('perievent');
      this.ttlTypes = all;
      const measureSettings = measures => measures.map(({ id, type, window, column }) => (
        type ? { id, type, window_s: window, column } : { id, column }
      ));
      this.settings.events = {
        source: this.eventSource.name, source_kind: this.settings.event_source, polarity,
        ...(this.settings.input ? { time_scale: this.eventSource.scale, origin_s: this.eventSource.origin } : {}),
        types: decoded.map(({ name, channel, width, tolerance, times, show, measures }) => ({
          name, channel, width_ms: width, tolerance_ms: width === null ? null : tolerance, count: times.length,
          show, measures: measureSettings(measures)
        })),
        derived: all.filter(type => type.rule).map(({ name, rule, times, unmatched, show, measures }) => {
          const { op, source, other, window, present, anchor, max_gap, min_count, max_count } = rule;
          return {
            name, rule: op === 'bout'
              ? { op, source, max_gap_s: max_gap, min_count, max_count, anchor }
              : { op, source, other, window_s: window, present, anchor },
            count: times.length, unmatched, show, measures: measureSettings(measures)
          };
        })
      };
      return { types: all.map(type => this.eventTypeSummary(type)), unmatched };
    }

    // Counts and the median of each measure, for the summary beside the event types.
    eventTypeSummary({ name, kind, times, unmatched, of, measures, values }) {
      return {
        name, kind, count: times.length, unmatched, of,
        measures: measures.map(({ column, label }, i) => {
          const known = values[i].filter(finite);
          return { column, label, median: median(known), n: known.length };
        })
      };
    }

    // Map recording times onto the current trace. Events in removed periods are dropped.
    mapEvents(times) {
      // Event definitions replace their time arrays. A slice, splice or
      // new recording clears all mappings to the old sample coordinates.
      if (this.eventMappings.has(times)) return this.eventMappings.get(times);
      const raw = this.raw.TimeStamp_Sec, d = this.data, original = d.OriginalSample, time = d.TimeStamp_Sec;
      const mapped = [];
      times.forEach((t, index) => {
        const k = bound(raw, t, true) - 1;
        if (k < 0) return;
        const row = bound(original, k);
        if (row >= original.length || original[row] !== k) return;
        const fraction = k + 1 < raw.length ? (t - raw[k]) / (raw[k + 1] - raw[k]) : 0;
        if (fraction === 0) {
          mapped.push({ t: time[row], row, nearest: row, index });
          return;
        }
        if (row + 1 >= original.length || original[row + 1] !== k + 1
            || d.SpliceSegment[row + 1] !== d.SpliceSegment[row]) return;
        mapped.push({ t: time[row] + fraction * (time[row + 1] - time[row]), row, nearest: fraction < 0.5 ? row : row + 1, index });
      });
      this.eventMappings.set(times, mapped);
      return mapped;
    }

    eventOverlay({ space = 'data', lo = null, hi = null, types = this.eventTypes }) {
      if (!types || !this.raw) return [];
      const raw = this.raw.TimeStamp_Sec;
      return types.filter(type => type.show).map(({ name, color, times }) => {
        // Search the cached events directly. A one-minute pan should only
        // allocate space for timestamps that are actually on screen.
        const original = space === 'raw', key = original ? null : 't';
        const events = original ? times : this.mapEvents(times);
        const first = original ? bound(times, raw[0]) : 0;
        const stop = original ? bound(times, raw.at(-1), true) : events.length;
        const start = lo === null ? first : Math.max(first, bound(events, lo, false, key));
        const end = hi === null ? stop : Math.min(stop, bound(events, hi, true, key));
        const visible = [];
        for (let i = start; i < end; i++) visible.push(original ? events[i] : events[i].t);
        return { name, color, times: visible, ...(lo === null && hi === null ? {} : { total: stop - first }) };
      });
    }

    // The QC preview is an unclassified timeline of source TTL onsets.
    // Event Detection still uses the user's defined types and colors.
    eventPreview(args = {}) {
      if(!this.eventSource||!this.raw)return [];
      const first=this.raw.TimeStamp_Sec[0],last=this.raw.TimeStamp_Sec.at(-1),onsets=new Set();
      for(const channel of this.eventSource.channels.values()){
        for(const pulse of channelPulses(channel,activeState(channel))){
          if(pulse.onset>=first&&pulse.onset<=last)onsets.add(pulse.onset);
        }
      }
      if(!onsets.size)return [];
      return this.eventOverlay({...args,types:[{name:'Events',color:'#f4a340',show:true,times:[...onsets].sort((a,b)=>a-b)}]});
    }

    eventsCSV() {
      if (!this.eventTypes) throw Error('Define event types first.');
      const rows = [], extra = [];
      for (const { measures } of this.eventTypes) {
        for (const { column } of measures) if (!extra.includes(column)) extra.push(column);
      }
      // Derived types list the type their rule starts from in the Channel column.
      for (const { name, channel, rule, times, widths, measures, values } of this.eventTypes) {
        const current = new Float64Array(times.length).fill(NaN);
        for (const { t, index } of this.mapEvents(times)) current[index] = t;
        const columns = measures.map(({ column }) => extra.indexOf(column));
        times.forEach((t, i) => {
          const row = [name, rule ? rule.source : channel, t, current[i], widths[i], ...extra.map(() => NaN)];
          columns.forEach((k, m) => { row[5 + k] = values[m][i]; });
          rows.push(row);
        });
      }
      rows.sort((a, b) => a[2] - b[2]);
      const column = j => rows.map(row => row[j]);
      const data = {
        EventType: column(0), Channel: column(1), TimeStamp_Sec_Original: column(2),
        TimeStamp_Sec: column(3), PulseWidth_ms: column(4)
      };
      extra.forEach((name, k) => { data[name] = column(5 + k); });
      return writeCSV(data);
    }

    perieventAnalysis({ type, pre = 5, post = 10, column = zColumns[1], baseline = 'none' }) {
      if (!this.norm) throw Error('Run Preprocessing first.');
      const event = this.eventTypes?.find(candidate => candidate.name === type);
      if (!event) throw Error('Choose an event type defined in Event Detection.');
      if (![pre, post].every(finite) || pre < 0 || post <= 0) {
        throw Error('Use a nonnegative pre-event window and a positive post-event window.');
      }
      if (!['none', 'subtract', 'zscore'].includes(baseline)) throw Error('Unknown baseline option.');
      const d = this.data, time = d.TimeStamp_Sec;
      if (![...zColumns, 'CorrectedFluorescence'].includes(column) || !this.channels.every(channel => d[this.col(channel, column)])) {
        throw Error('Signal not available: ' + column);
      }
      const sourceColumn = this.bandpass && column === zColumns[1] ? filteredColumns(this.bandpass)[1]
        : this.bandpass && column === zColumns[0] ? filteredColumns(this.bandpass)[0] : column;
      const step = this.interval, before = Math.round(pre / step), after = Math.round(post / step);
      if (baseline !== 'none' && before < 2) throw Error('Baseline correction needs at least two pre-event samples.');
      if (before + after + 1 > 100000) throw Error('Perievent window incompatible with sampling rate.');
      const relative = Float64Array.from({ length: before + after + 1 }, (_, i) => (i - before) * step);
      // Segment numbers are contiguous and shared across channels. Keep an
      // onset and segment per trial instead of a copy of its entire time grid.
      const bounds = [...segments(d.SpliceSegment)];
      const windows = [], onsets = [];
      const mapped = this.mapEvents(event.times);
      let speedRun = 0;
      for (const { t, row } of mapped) {
        const segment = d.SpliceSegment[row], [start, end] = bounds[segment];
        if (t + relative[0] < time[start] || t + relative.at(-1) > time[end - 1]) continue;
        if (event.kind === 'tracking') {
          const runs = this.tracking.runs;
          while (speedRun < runs.length && row >= runs[speedRun][1]) speedRun++;
          const run = runs[speedRun];
          if (!run || t + relative[0] < time[run[0]] || t + relative.at(-1) > time[run[1] - 1]) continue;
        }
        windows.push(segment);
        onsets.push(t);
      }
      const n = windows.length;
      const results = this.channels.map(channel => {
        const y = d[this.col(channel, sourceColumn)];
        const runs = bounds.map(([start, end]) => ({
          time: time.subarray(start, end), signal: y.subarray(start, end)
        }));
        const mean = new Float64Array(relative.length), sem = new Float64Array(relative.length);
        const trials = windows.map((segment, i) => {
          const run = runs[segment];
          const values = N.interpolate(relative, run.time, run.signal, false, onsets[i]);
          if (baseline !== 'none') {
            const reference = values.subarray(0, before), avg = N.mean(reference);
            const sd = baseline === 'zscore' ? N.sampleSD(reference, avg) : 1;
            for (let j = 0; j < values.length; j++) values[j] = (values[j] - avg) / sd;
          }
          for (let j = 0; j < values.length; j++) mean[j] += values[j];
          return values;
        });
        // Same two passes and summation order, without transposing the trials.
        for (let j = 0; j < mean.length; j++) mean[j] /= n;
        if (n < 2) sem.fill(NaN);
        else {
          for (const trial of trials) {
            for (let j = 0; j < trial.length; j++) sem[j] += (trial[j] - mean[j]) ** 2;
          }
          const rootN = Math.sqrt(n);
          for (let j = 0; j < sem.length; j++) sem[j] = Math.sqrt(sem[j] / (n - 1)) / rootN;
        }
        return { id: channel.id, trials, mean, sem };
      });
      this.perievent = { type, color: event.color, pre, post, column, baseline, relative, onsets, channels: results };
      return this.settings.perievent = {
        type, pre, post, column, baseline, events: event.times.length, retained: mapped.length,
        complete: n, excluded: event.times.length - n
      };
    }

    // Use the same two discrete ranks as the heatmap and skip invalid cells.
    // Retain only the limits for this analysis, never a sorted trial matrix.
    heatmapRange() {
      const result = this.perievent;
      if (!result.range) {
        const values = new Float64Array(result.relative.length * result.onsets.length * result.channels.length);
        let n = 0;
        for (const { trials } of result.channels) {
          for (const trial of trials) {
            for (let i = 0; i < trial.length; i++) if (finite(trial[i])) values[n++] = trial[i];
          }
        }
        const cells = values.subarray(0, n);
        result.range = n ? [.02, .98].map(p => N.selectInPlace(cells, Math.floor(p * n))) : [];
      }
      return result.range.slice();
    }

    perieventResult({ includeRange = false, summaryOnly = false } = {}) {
      if (!this.perievent) return null;
      const { relative, onsets, type, color, column, baseline, channels: results } = this.perievent;
      const clean = values => {
        const out = new Array(values.length);
        for (let i = 0; i < values.length; i++) out[i] = finite(values[i]) ? values[i] : null;
        return out;
      };
      return {
        type, color, column, baseline, relative: clean(relative), onsets: onsets.slice(),
        ...(includeRange ? { range: this.heatmapRange() } : {}),
        channels: results.map(({ id, trials, mean, sem }) => {
          const { label, colors } = this.channels.find(channel => channel.id === id);
          return { id, label, color: colors.signal, mean: clean(mean), sem: clean(sem), ...(summaryOnly ? {} : { trials: trials.map(clean) }) };
        })
      };
    }

    perieventCSV({ asBlob = false }) {
      if (!this.perievent) throw Error('Run perievent analysis first.');
      const { relative, onsets, channels: results } = this.perievent;
      const data = { Time_Relative_s: relative };
      for (const { id, trials, mean, sem } of results) {
        const prefix = this.channels.length > 1 ? this.channels.find(channel => channel.id === id).label + '_' : '';
        data[prefix + 'Mean'] = mean;
        data[prefix + 'SEM'] = sem;
        trials.forEach((values, i) => { data[`${prefix}Trial_${i + 1}_at_${onsets[i].toFixed(3)}s`] = values; });
      }
      return writeCSV(data, { asBlob });
    }

    exportCSV({ asBlob = false }) {
      if (!this.norm) throw Error('Finish normalization before exporting.');
      let d = this.data;
      if (this.eventTypes) {
        const labels = Array(d.TimeStamp_Sec.length).fill('');
        for (const { name, times } of this.eventTypes) {
          for (const { nearest } of this.mapEvents(times)) labels[nearest] = labels[nearest] ? labels[nearest] + ';' + name : name;
        }
        d = Object.assign(Object.create(null), d, { DecodedEvents: labels });
      }
      const order = [
        ...leading, ...this.channels.flatMap(channel => channelColumns.map(base => this.col(channel, base))), ...trackingColumns
      ];
      const names = [...order.filter(key => key in d), ...Object.keys(d).filter(key => !order.includes(key))];
      // Several channels export as Label_Column, using the names given to each channel.
      const headers = this.settings.input ? names.map(name =>
        name === 'UV' ? 'Isosbestic' : name === 'Debleached UV' ? 'Debleached Isosbestic' : name
      ) : this.channels.length === 1 ? names.slice() : names.map(name => {
        const channel = this.channels.find(candidate => name.startsWith(candidate.id + '_'));
        return channel ? channel.label + name.slice(channel.id.length) : name;
      });
      if (this.tracking && this.settings.tracking.cutoff !== 1) {
        headers[names.indexOf(trackingColumns[4])] = 'Tracking_Speed_cm_s_' + this.settings.tracking.cutoff + 'Hz';
      }
      return writeCSV(d, { names, headers, asBlob });
    }

    peakCSV() {
      if (!this.peaks) throw Error('Run peak detection first.');
      const d = this.data, multiple = this.channels.length > 1;
      const table = { Channel: [], TimeStamp_Sec: [], TimeStamp_Sec_Original: [], OriginalSample: [], Zscore: [], Prominence: [] };
      for (const channel of this.channels) {
        const { indices, prominences } = this.peaks.channels[channel.id];
        const y = d[this.col(channel, filteredColumns(this.bandpass)[1])] ?? d[this.col(channel, zColumns[1])];
        // Avoid the argument-count limit of push(...samples) on long runs.
        for (let j = 0; j < indices.length; j++) {
          const i = indices[j];
          if (multiple) table.Channel.push(channel.label);
          table.TimeStamp_Sec.push(d.TimeStamp_Sec[i]);
          table.TimeStamp_Sec_Original.push(d.TimeStamp_Sec_Original[i]);
          table.OriginalSample.push(d.OriginalSample[i]);
          table.Zscore.push(y[i]);
          table.Prominence.push(prominences[j]);
        }
      }
      if (!multiple) delete table.Channel;
      return writeCSV(table);
    }

    audit() {
      return JSON.stringify({ source: this.name, time_scale: this.scale, quality_protocol: QC_PROTOCOL, settings: this.settings, splices: this.log }, null, 2);
    }
  }

  // Keep min/max values in each bucket so brief transients survive downsampling.
  // Count original observed position frames, never the decimated path or
  // interpolated positions. Square bins preserve spatial geometry.
  // Shared implementation: the tracking preview and actual movement analysis
  // use identical calibration, gap handling, filter math and edge padding.
  function filteredTrackingSpeed(d,track,trackRuns,{box,height,cutoff,order},rate) {
    const time=d.TimeStamp_Sec;
      const xy = track.map(values => values.map(value => value * box / height));
      const raw = new Float64Array(time.length).fill(NaN), filtered = raw.slice();
      const ids = qualityTiming(time, d.SpliceSegment, rate).ids;
      for (let i = 1; i < time.length; i++) {
        if (ids[i] !== ids[i - 1]) continue;
        if (trackRuns) {
          const run = trackRuns[d.OriginalSample[i]];
          if (!run || run !== trackRuns[d.OriginalSample[i - 1]]) continue;
        }
        raw[i] = Math.hypot(xy[0][i] - xy[0][i - 1], xy[1][i] - xy[1][i - 1]) / (time[i] - time[i - 1]);
      }
      let short = 0, usable = 0;
      const filter = N.butterworth(order, cutoff, rate);
      const runs = [];
      for (let i = 0; i < raw.length;) {
        if (!finite(raw[i])) { i++; continue; }
        const start = i;
        while (i < raw.length && finite(raw[i])) i++;
        if (i - start <= 3 * (order + 1)) {
          short++;
          continue;
        }
        const result = N.zeroPhase(raw.subarray(start, i), filter).map(value => Math.max(0, value));
        filtered.set(result, start);
        runs.push([start, i]);
        usable += i - start;
      }
      return {xy,raw,filtered,runs,short,usable};
  }

  // Intersect an observed or proposed straight segment with a closed rectangle.
  // Touching a boundary also interrupts a movement run.
  function trackingRegionCrosses(ax,ay,bx,by,r) {
    if(![ax,ay,bx,by].every(finite))return false;
    let lo=0,hi=1;
    for(const [a,b,min,max] of [[ax,bx,r[0],r[1]],[ay,by,r[2],r[3]]]){
      const delta=b-a;
      if(!delta){if(a<min||a>max)return false;continue;}
      const u=(min-a)/delta,v=(max-a)/delta;
      lo=Math.max(lo,Math.min(u,v));hi=Math.min(hi,Math.max(u,v));if(lo>hi)return false;
    }
    return true;
  }

  function trackingHistogram(values,min,max,log=false,bins=32) {
    const counts=new Array(bins).fill(0);
    const lo=log?Math.log1p(min):min,hi=log?Math.log1p(max):max;
    for(const v of values)if(finite(v)){
      const q=log?Math.log1p(v):v;
      counts[Math.max(0,Math.min(bins-1,Math.floor((q-lo)/(hi-lo||1)*bins)))]++;
    }
    return counts;
  }
  function trackingSpeedHistogram(values,threshold) {
    let max=threshold,n=0,above=0;
    for(const v of values)if(finite(v)){max=Math.max(max,v);n++;if(v>threshold)above++;}
    return {min:0,max,counts:trackingHistogram(values,0,max,true),n,above,threshold};
  }

  function positionDensity(x, y, bins = 36) {
    let loX=Infinity, hiX=-Infinity, loY=Infinity, hiY=-Infinity, total=0;
    for (let i=0;i<x.length;i++) if(validPosition(x[i],y[i])) {
      loX=Math.min(loX,x[i]);hiX=Math.max(hiX,x[i]);
      loY=Math.min(loY,y[i]);hiY=Math.max(hiY,y[i]);total++;
    }
    if(!total)return null;
    const step=Math.max(hiX-loX,hiY-loY)/bins || 1;
    const nx=Math.max(1,Math.min(bins,Math.ceil((hiX-loX)/step)));
    const ny=Math.max(1,Math.min(bins,Math.ceil((hiY-loY)/step)));
    const x0=(loX+hiX-nx*step)/2,y0=(loY+hiY-ny*step)/2;
    const counts=new Array(nx*ny).fill(0);
    let max=0;
    for(let i=0;i<x.length;i++)if(validPosition(x[i],y[i])){
      const ix=Math.max(0,Math.min(nx-1,Math.floor((x[i]-x0)/step)));
      const iy=Math.max(0,Math.min(ny-1,Math.floor((y[i]-y0)/step)));
      max=Math.max(max,++counts[iy*nx+ix]);
    }
    return {x0,y0,step,nx,ny,counts,max,total};
  }

  // Smooth only the display field. The original camera-frame histogram
  // remains exact for occupancy and is never replaced by a filled heatmap.
  // A compact Gaussian-like kernel followed by bilinear interpolation
  // avoids hard changes in color at the edges of the histogram bins.
  function trackingDensityBands(series,d,bands=17){
    const out=Array.from({length:bands},()=>({x:[],y:[],px:[],py:[]}));
    if(!d?.max)return out;
    const {nx,ny,step,x0,y0,counts}=d;
    const kernel=[1,4,6,4,1];
    const blur=new Float64Array(nx*ny), smooth=new Float64Array(nx*ny);
    const clamp=(v,n)=>Math.min(n-1,Math.max(0,v));
    for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
      let sum=0;
      for(let k=-2;k<=2;k++)sum+=kernel[k+2]*counts[y*nx+clamp(x+k,nx)];
      blur[y*nx+x]=sum/16;
    }
    let max=0;
    for(let y=0;y<ny;y++)for(let x=0;x<nx;x++){
      let sum=0;
      for(let k=-2;k<=2;k++)sum+=kernel[k+2]*blur[clamp(y+k,ny)*nx+x];
      max=Math.max(max,smooth[y*nx+x]=sum/16);
    }
    const level=(x,y)=>{
      const u=clamp((x-x0)/step-.5,nx), v=clamp((y-y0)/step-.5,ny);
      const ix=Math.floor(u),iy=Math.floor(v),jx=Math.min(nx-1,ix+1),jy=Math.min(ny-1,iy+1);
      const fx=u-ix,fy=v-iy;
      const a=smooth[iy*nx+ix]*(1-fx)+smooth[iy*nx+jx]*fx;
      const b=smooth[jy*nx+ix]*(1-fx)+smooth[jy*nx+jx]*fx;
      return Math.min(bands-1,Math.round((bands-1)*Math.sqrt((a*(1-fy)+b*fy)/max)));
    };
    const point=(x,y)=>{const b=out[level(x,y)];b.px.push(x);b.py.push(y);};
    for(const {x,y,kind} of series){
      let previous=-1;
      for(let i=0;i<x.length;i++){
        if(!finite(x[i])||!finite(y[i])){previous=-1;continue;}
        if(kind==='markers'){point(x[i],y[i]);continue;}
        if(previous<0){if(i===x.length-1||!finite(x[i+1])||!finite(y[i+1]))point(x[i],y[i]);previous=i;continue;}
        const ax=x[previous],ay=y[previous],bx=x[i],by=y[i];
        previous=i;
        if(ax===bx&&ay===by){point(ax,ay);continue;}
        const dx=bx-ax,dy=by-ay;
        // Sample evenly along the real preview segment, independently of
        // the bin boundaries. Combine adjacent pieces of the same color.
        const n=Math.min(144,Math.max(1,Math.ceil(Math.hypot(dx,dy)/(step*.4))));
        let start=0,last=level(ax+dx/(2*n),ay+dy/(2*n));
        for(let j=1;j<=n;j++){
          const next=j===n?-1:level(ax+dx*(j+.5)/n,ay+dy*(j+.5)/n);
          if(next===last)continue;
          const a=start/n,b=j/n,bin=out[last];
          bin.x.push(ax+dx*a,ax+dx*b,null);
          bin.y.push(ay+dy*a,ay+dy*b,null);
          start=j;last=next;
        }
      }
    }
    return out;
  }

  function trace(x, y, name, color, kind = 'line', limit = 6000) {
    const n = x.length;
    let indices;
    if (n > limit && kind === 'markers') {
      indices = Array.from({ length: limit }, (_, i) => Math.floor(i * (n - 1) / (limit - 1)));
    } else if (n > limit) {
      const selected = new Set([0, n - 1]), edgeCount = limit / 2;
      for (let bucket = 0; bucket < edgeCount - 1; bucket++) {
        const first = Math.floor(bucket * n / (edgeCount - 1));
        const end = Math.floor((bucket + 1) * n / (edgeCount - 1));
        let min = -1, max = -1, gap = -1;
        for (let i = first; i < end; i++) {
          if (!finite(x[i]) || !finite(y[i])) {
            // A short dropout and an hour-long pause can fall in the
            // same bucket. Preserve every explicit segment boundary.
            if (!finite(x[i])) selected.add(i);
            else if (gap < 0) gap = i;
          } else {
            if (min < 0 || y[i] < y[min]) min = i;
            if (max < 0 || y[i] > y[max]) max = i;
          }
        }
        for (const i of [min, max, gap]) if (i >= 0) selected.add(i);
      }
      indices = [...selected].sort((a, b) => a - b);
    }
    const clean = values => Array.from(indices?.map(i => values[i]) ?? values, value => finite(value) ? value : null);
    return { x: clean(x), y: clean(y), name, color, kind };
  }

  // Select only the ranks needed for the plot's three percentile ranges.
  // Partition around the middle requested rank, then recurse into disjoint
  // slices instead of scanning the entire recording for each percentile.
  function selectedQuantiles(values, fractions) {
    const positions = fractions.map(p => (values.length - 1) * p);
    const ranks = [...new Set(positions.flatMap(p => [Math.floor(p), Math.ceil(p)]))].sort((a,b) => a-b);
    const selected = new Map();
    function select(first, stop, lo, hi) {
      if (lo >= hi) return;
      const mid = (lo + hi) >> 1, rank = ranks[mid];
      selected.set(rank, N.selectInPlace(values.subarray(first, stop), rank - first));
      select(first, rank, lo, mid);
      select(rank + 1, stop, mid + 1, hi);
    }
    select(0, values.length, 0, ranks.length);
    return positions.map(p => {
      const lower = Math.floor(p), upper = Math.ceil(p), a = selected.get(lower);
      return lower === upper ? a : a + (selected.get(upper) - a) * (p - lower);
    });
  }

  // Preview buckets deliberately overrepresent extremes. Compute the limits
  // first, from the actual finite readings in each trace, on a disposable copy.
  function traceLimits(values, mask, distribution = false) {
    let low = Infinity, high = -Infinity;
    const work = new Float64Array(values.length);
    let n = 0, min = Infinity, max = -Infinity, negativeZero = false;
    for (let i = 0; i < values.length; i++) {
      const v = values[i];
      if (!finite(v)) continue;
      work[n++] = v;
      if (v === 0 && Object.is(v, -0)) negativeZero = true;
      if (mask && !mask[i]) {
        low = Math.min(low, v);
        high = Math.max(high, v);
      }
      min = Math.min(min, v);
      max = Math.max(max, v);
    }
    if (!n) return null;
    const full = [min, max], trim = Math.floor(n / 20);
    // Fall back to the full extent when the entire window is flagged.
    const auto = low <= high ? [low, high] : full;
    // A compact weighted rank summary represents every finite reading, rather
    // than the extrema-biased trace preview. Each bucket contains a known
    // number of samples; its midpoint rank represents the bucket.
    const copy = work.subarray(0, n);
    const sketch = () => {
      if (!distribution) return {};
      if (max === min) return { distribution: {count:n, values:Float64Array.of(min)} };
      const size = Math.min(n, 2048), values = new Float64Array(size);
      for (let i = 0; i < size; i++) {
        const first = Math.floor(i * n / size), stop = Math.floor((i + 1) * n / size);
        values[i] = copy[Math.floor((first + stop - 1) / 2)];
      }
      return { distribution: {count:n, values} };
    };
    if (!trim || max === min) {
      if (distribution && min !== max) copy.sort();
      return { full, auto, peaks: [auto[0], max], middle999: full, middle99: full, central: full, time: full, ...sketch() };
    }
    let lo = Infinity, hi = -Infinity;
    for (let i = trim; i < n - trim; i++) {
      lo = Math.min(lo, work[i]);
      hi = Math.max(hi, work[i]);
    }
    // Rank summaries need one sort. Reuse it for the individual percentile
    // modes instead of repeating selection several times.
    if (distribution) copy.sort();
    const fractions = [.005, 1 - .005, .0005, 1 - .0005, .05, 1 - .05];
    // Preserve the original tie behavior for the unusual signed-zero case.
    const selected = !distribution && !negativeZero ? selectedQuantiles(copy, fractions) : null;
    function quantile(p) {
      if (selected) return selected[fractions.indexOf(p)];
      if (!distribution) return N.quantileInPlace(copy, p);
      const rank = (n - 1) * p, lower = Math.floor(rank);
      return copy[lower] + (copy[Math.ceil(rank)] - copy[lower]) * (rank - lower);
    }
    function middle(tail) {
      const low = quantile(tail);
      const high = quantile(1 - tail);
      return low < high ? [low, high] : full;
    }
    const middle99 = middle(.005);
    // A dropout can survive raw QC, particularly after motion correction.
    // Only screen the lower tail. Never apply a percentile ceiling to peaks.
    const floor = middle99[0] - (middle99[1] - middle99[0]);
    let bottom = auto[0];
    if (n >= 200 && bottom < floor && (!mask || low <= high)) {
      let retained = Infinity;
      for (let i = 0; i < values.length; i++) {
        const v = values[i];
        if (!mask?.[i] && finite(v) && v >= floor && v < retained) retained = v;
      }
      if (retained < auto[1]) bottom = retained;
    }
    return { full, auto: [bottom, auto[1]], peaks: [bottom, max], middle999: middle(.0005), middle99,
      central: middle(.05), time: lo < hi ? [lo, hi] : full, ...sketch() };
  }

  // Take the union of the separate signal and reference ranges. Ignore
  // annotations, marker overlays and traces without a sample axis.
  function traceRange(series, mode = 'auto') {
    let min = Infinity, max = -Infinity;
    for (const { limits } of series) {
      const bounds = limits?.[mode];
      if (!bounds) continue;
      min = Math.min(min, bounds[0]);
      max = Math.max(max, bounds[1]);
    }
    if (!finite(min) || !finite(max)) return null;
    const pad = (max - min) * .06 || Math.max(.05, Math.abs(min) * .01);
    return [min - pad, max + pad];
  }

  // Preserve extrema AND endpoint order for a continuous compact preview.
  // Run IDs prevent a connector across acquisition gaps or explicit cuts.
  function previewGapLimit(time) {
    const steps=[], stride=Math.max(1,Math.floor(time.length/1024));
    for(let i=1;i<time.length;i+=stride){
      const dt=time[i]-time[i-1];
      if(finite(time[i])&&finite(time[i-1])&&dt>0)steps.push(dt);
    }
    return steps.length ? 1.5*N.median(Float64Array.from(steps)) : Infinity;
  }

  function amplitudeEnvelope(time, y, bins, segments = null, cursorTimes = false) {
    const start = time[0], end = time.at(-1);
    const low = new Float64Array(bins).fill(Infinity);
    const high = new Float64Array(bins).fill(-Infinity);
    const PointValue=cursorTimes?Float64Array:Float32Array;
    const first = new PointValue(bins), last = new PointValue(bins);
    const firstRun = new Uint32Array(bins), lastRun = new Uint32Array(bins);
    // Only Slice Data needs exact timestamps of the real samples represented
    // by the envelope. Keep this bounded by bins, not acquisition length.
    const pointTimes=cursorTimes?Object.fromEntries(['lowTime','highTime','firstTime','lastTime'].map(key=>[key,new Float64Array(bins).fill(NaN)])):null;
    const scale = (bins - 1) / (end - start || 1), gap=previewGapLimit(time);
    let run=0, previous=-2;
    for (let i = 0; i < time.length; i++) {
      if (!finite(time[i]) || !finite(y[i])) continue;
      if(previous!==i-1 || (i>0&&(time[i]-time[i-1]>gap || segments&&segments[i]!==segments[i-1])))run++;
      if(!run)run=1;
      previous=i;
      const j = Math.round((time[i] - start) * scale);
      if(!firstRun[j]){first[j]=y[i];firstRun[j]=run;if(pointTimes)pointTimes.firstTime[j]=time[i];}
      last[j]=y[i];lastRun[j]=run;if(pointTimes)pointTimes.lastTime[j]=time[i];
      if(y[i]<low[j]){low[j]=y[i];if(pointTimes)pointTimes.lowTime[j]=time[i];}
      if(y[i]>high[j]){high[j]=y[i];if(pointTimes)pointTimes.highTime[j]=time[i];}
    }
    return {start, end, low, high, first, last, firstRun, lastRun,...pointTimes};
  }

  function segmentedTrace(time, y, segments, name, color, limit, mask, previewBins = 0, distribution = false, cursorTimes = false) {
    const limits = traceLimits(y, mask, distribution);
    if (previewBins && time.length > previewBins) {
      return {name, color, limits, envelope: amplitudeEnvelope(time, y, previewBins, segments, cursorTimes)};
    }
    const gapLimit=previewBins ? previewGapLimit(time) : Infinity;
    if (previewBins) limit = Infinity;
    const boundary=i=>segments[i]!==segments[i-1]||time[i]-time[i-1]>gapLimit;
    let gaps=previewBins ? 0 : segments.length ? segments.at(-1)-segments[0] : 0;
    if(previewBins)for(let i=1;i<time.length;i++)if(boundary(i))gaps++;
    if (!gaps) return { ...trace(time, y, name, color, 'line', limit), limits };
    const xs = new Float64Array(time.length + gaps), ys = new Float64Array(xs.length);
    let out = 0;
    for (let i = 0; i < time.length; i++) {
      if (i && boundary(i)) {
        xs[out] = NaN;
        ys[out++] = NaN;
      }
      xs[out] = time[i];
      ys[out++] = y[i];
    }
    return { ...trace(xs, ys, name, color, 'line', limit), limits };
  }

  function retainedPositionTrace(x,y,runs,qcRuns,first,stop,name,limit){
    if(!qcRuns)return segmentedTrace(x.subarray(first,stop),y.subarray(first,stop),runs.subarray(first,stop),name,'#c4a6ff',limit);
    const xx=[],yy=[],ids=[];let segment=-1,previous=-1;
    for(let i=first;i<stop;i++){
      if(!qcRuns[i])continue;
      if(previous<0||runs[i]!==runs[previous])segment++;
      xx.push(x[i]);yy.push(y[i]);ids.push(segment);previous=i;
    }
    return segmentedTrace(Float64Array.from(xx),Float64Array.from(yy),Uint32Array.from(ids),name,'#c4a6ff',limit);
  }

  // A trace preview contains only numeric arrays, scalar labels and
  // known range/envelope structures. Copy just those buffers instead of
  // serializing thousands of plot coordinates through structuredClone.
  function cloneTracePreview(plot) {
    const copy = {...plot};
    if (plot.x) copy.x = plot.x.slice();
    if (plot.y) copy.y = plot.y.slice();
    if (plot.envelope) {
      copy.envelope = Object.fromEntries(Object.entries(plot.envelope).map(([k,v])=>[k,ArrayBuffer.isView(v)?v.slice():v]));
    }
    if (plot.limits) {
      copy.limits = {};
      for (const [key,value] of Object.entries(plot.limits)) {
        copy.limits[key] = key === 'distribution' ? {count:value.count,values:value.values.slice()} : value.slice();
      }
    }
    return copy;
  }

  // Keep a small cache of already downsampled trace geometry. Weak keys
  // release obsolete signal arrays after normalization or artifact edits.
  // Interactive plots revisit the same full trace and zoom windows when
  // tabs, plot colors or other display controls change.
  function sessionTrace(session, time, values, segments, name, color, limit, mask, bins, distribution, first, stop, cursorTimes = false) {
    const build = () => segmentedTrace(time, values.subarray(first, stop), segments, name, color, limit,
      mask?.subarray(first, stop), bins, distribution, cursorTimes);
    const compact = bins && time.length > bins && first === 0 && stop === values.length;
    // Limit both the number of windows and the size of the cached plot.
    // Small windows cost less to build than to keep a second copy.
    const interactive = !bins && time.length >= 8192 && limit <= 10000;
    if (!compact && !interactive) return build();
    const cache = compact
      ? (session.compactTraceCache ??= new WeakMap())
      : (session.interactiveTraceCache ??= new WeakMap());
    const entries = cache.get(values) ?? [];
    const index = entries.findIndex(c => c.time === time.buffer && c.offset === time.byteOffset &&
      c.length === time.length && c.segments === segments.buffer && c.segmentOffset === segments.byteOffset &&
      c.mask === mask && c.bins === bins && c.distribution === distribution && c.cursorTimes === cursorTimes && c.limit === limit &&
      c.first === first && c.stop === stop);
    if (index >= 0) {
      const [cached] = entries.splice(index, 1);
      entries.push(cached);
      return {...cloneTracePreview(cached.plot), name, color};
    }
    const plot = build();
    // Exceptionally fragmented acquisitions may have more explicit gaps
    // than the plot limit; avoid retaining those oversized arrays.
    if (!interactive || plot.x.length <= 24000) {
      entries.push({time:time.buffer, offset:time.byteOffset, length:time.length, segments:segments.buffer,
        segmentOffset:segments.byteOffset, mask, bins, distribution, cursorTimes, limit, first, stop, plot:cloneTracePreview(plot)});
      if (entries.length > (compact ? 1 : 3)) entries.shift();
      cache.set(values, entries);
    }
    return plot;
  }

  function plots(session, { stage, lo = null, hi = null, limit = 6000, previewBins = 0, summaryOnly = false, tracesOnly = false, regressionOnly = false, selectedTransientOnly = false, processed = false }) {
    if(stage==='tracking-retained'){const position=session.retainedTrackingPosition(limit);return position?[position]:[];}
    const d = stage === 'slice' || stage === 'load' ? session.raw : session.data;
    const clock=stage==='slice-processed'?d.TimeStamp_Sec_Original:d.TimeStamp_Sec;
    const [first, stop] = windowBounds(clock, lo, hi);
    const time = clock.subarray(first, stop);
    const segments = d.SpliceSegment.subarray(first, stop);
    const fullMask = channel => {
      if (!channel) return undefined;
      // Corrected flags are fit-dependent, so use them only when the exact
      // current QC diagnostics exist, and only on the corrected norm plot.
      const report = stage === 'norm' && hasQuality(session.qualityCache,qualityKey(session,{}))
        ? session.qualityCache.reports.find(r=>r.id===channel.id) : null;
      if(report?.suggestions.some(r=>r.corrected)) {
        const masks=session.correctedArtifactMasks??=new WeakMap();
        if(!masks.has(report))masks.set(report,artifactMask(d.TimeStamp_Sec_Original,report.suggestions));
        return masks.get(report)??undefined;
      }
      return channelArtifacts(session, channel, d).mask ?? undefined;
    };
    const mask = channel => fullMask(channel)?.subarray(first, stop);
    const T = (channel, values, name, color) =>
      sessionTrace(session, time, values, segments, name, color, limit, fullMask(channel), previewBins, stage === 'norm' && !!previewBins, first, stop, stage==='slice-processed');
    // Time-axis plots carry eventSpace so the page can overlay decoded events.
    const space = stage === 'slice' || stage === 'load' ? 'raw' : 'data';
    const P = (title, series, y = 'Signal (AU)', x = 'Time (s)') => ({
      title, series, y, x, ...(x === 'Time (s)' ? { eventSpace: space } : {})
    });
    const [green, blue, red, purple, gray] = ['#38ad86', '#659df0', '#ef766f', '#b395e5', '#a0acba'];
    // One channel keeps the original trace names. Several channels get their label in each trace name.
    // Raw traces use each channel's signal and reference colors (green and blue for channel 1).
    const list = session.channels, many = list.length > 1;
    const K = (channel, base) => session.col(channel, base);
    const named = (channel, text) => many ? channel.label + ' ' + text : text;
    const signalColor = channel => channel.colors.signal;
    const referenceColor = channel => channel.colors.reference;
    const dashed = (series, dash = 'dash') => ({ ...series, dash });
    // Processing steps draw one plot per channel, tagged with its label.
    const perChannel = build => list.flatMap(channel => [].concat(build(channel))
      .map(chart => many ? { ...chart, channel: channel.label } : chart));
    const light = channel => channel.wave ? channel.wave + ' nm' : 'Fluorescence';
    const control = channel => channel.wave ? '410 nm' : 'Isosbestic';
    const rawSeries = channel => [
      T(channel, d[K(channel, channels[0])], named(channel, light(channel)), signalColor(channel)),
      T(channel, d[K(channel, channels[1])], named(channel, control(channel)), referenceColor(channel))
    ];
    const titled = (channel, title) => many ? channel.label + ' · ' + title : title;
    if (stage === 'load' || stage === 'slice' || stage === 'artifact') {
      const previews = [P('Raw fluorescence and isosbestic', list.flatMap(rawSeries))];
      const unit = session.settings.tracking_source === 'embedded' ? '' : ' (px)';
      if (stage === 'load' && session.trackPreview) {
        previews.push({ ...P('Tracking position', [session.trackPreview], 'Y' + unit, 'X' + unit), videoCoordinates: true, density: session.trackingDensity });
      }
      if (stage === 'slice' && session.trackRaw && !tracesOnly) {
        previews.push(P('Tracking coordinates', [
          T(null, session.trackRaw[0], 'X', green), T(null, session.trackRaw[1], 'Y', blue)
        ], 'Position' + unit));
      }
      return previews;
    }
    if (stage === 'slice-processed') {
      return session.norm ? perChannel(channel => P(titled(channel,'Processed trace'), [
        T(channel,d[K(channel,filteredColumns(session.bandpass)[1])]??d[K(channel,zColumns[1])],named(channel,'Processed Z'),signalColor(channel))
      ],'Z-score')) : [];
    }
    if (stage === 'events') {
      return perChannel(channel => session.norm
        ? P(titled(channel, 'Decoded events on Z-scored trace'), [T(channel, d[K(channel, filteredColumns(session.bandpass)[1])] ?? d[K(channel, zColumns[1])], filteredTraceName(session.bandpass), many ? signalColor(channel) : gray)], 'Z-score')
        : P(titled(channel, 'Decoded events on photometry trace'), rawSeries(channel)));
    }
    if (stage === 'fit' && session.fit) {
      return perChannel(channel => {
        const [signal, reference] = channels.map(base => K(channel, base));
        return P(titled(channel, 'Bleaching fits'), [
          T(channel, d[signal], named(channel, (channel.wave || 'Fluorescence') + ' raw'), signalColor(channel)),
          dashed(T(channel, session.fit[signal], named(channel, (channel.wave || 'Fluorescence') + ' fit'), signalColor(channel))),
          T(channel, d[reference], named(channel, channel.wave ? '410 raw' : 'Isosbestic raw'), referenceColor(channel)),
          dashed(T(channel, session.fit[reference], named(channel, channel.wave ? '410 fit' : 'Isosbestic fit'), referenceColor(channel)))
        ]);
      });
    }
    if (stage === 'debleach' && session.fit) {
      return perChannel(channel => P(titled(channel, 'Debleached traces'), [
        T(channel, d[K(channel, debleached[0])], named(channel, light(channel)), signalColor(channel)),
        dashed(T(channel, d[K(channel, debleached[1])], named(channel, control(channel)), referenceColor(channel)))
      ]));
    }
    if (stage === 'motion' && session.motion) {
      return perChannel(channel => {
        const uv = d[K(channel, debleached[1])], fl = d[K(channel, debleached[0])];
        const { intercept, slope, r } = session.motion[channel.id];
        let min = Infinity, max = -Infinity;
        for (let i = 0; i < uv.length; i++) {
          min = Math.min(min, uv[i]);
          max = Math.max(max, uv[i]);
        }
        const extent = [min, max];
        // Only the dots are sampled. The line and signed r use every retained pair.
        const pairs = trace(uv, fl, 'Samples', gray, 'markers', limit);
        pairs.limits = traceLimits(fl, mask(channel));
        const model=session.motionModels?.[channel.id];
        const fitLine=model
          ? trace(model.reference,model.prediction,'LOWESS · Pearson r = '+r.toFixed(3),red)
          : trace(extent,extent.map(value=>intercept+slope*value),'OLS fit · r = '+r.toFixed(3),red);
        const rate=1/session.interval, clock=d.TimeStamp_Sec_Original;
        const timing=referenceTiming(clock,qualityTiming(clock,d.SpliceSegment,rate).ids,rate,uv,fl,pairs.x.length);
        const regression = { ...P(titled(channel, 'Motion regression'), [pairs,fitLine],
          'Debleached fluorescence', channel.wave ? 'Debleached UV' : 'Debleached isosbestic'),
          panel: 'regression', referenceTiming:timing, referenceR:r };
        if (regressionOnly) return [regression];
        return [regression,
          P(titled(channel, 'Motion correction'), [
            T(channel, fl, 'Debleached', green), T(channel, d[K(channel, 'Estimated Motion')], 'Estimated motion', purple),
            T(channel, d[K(channel, 'CorrectedFluorescence')], 'Corrected', blue)
          ])
        ];
      });
    }
    if (stage === 'norm' && session.norm) {
      return perChannel(channel => P(titled(channel, 'Normalized fluorescence'),
        [T(channel, d[K(channel, processed && session.bandpass ? bandpassColumns[1] : zColumns[1])], 'Z-score', many ? signalColor(channel) : red)], 'Z-score'));
    }
    if (stage === 'tracking' && session.tracking) {
      return [
        P('Locomotor speed', [T(null, session.tracking.raw, 'Raw speed', gray), T(null, session.tracking.filtered, 'Filtered speed', green)], 'cm/s'),
        P('Position', [trace(d.Tracking_X_cm, d.Tracking_Y_cm, 'Position', '#c4a6ff')], 'Y (cm)', 'X (cm)')
      ];
    }
    if (stage === 'peaks' && session.peaks) {
      const { relative, prominence } = session.peaks;
      if (summaryOnly) {
        const levels = Array.from({ length: 10 }, (_, i) => i + 1);
        const halfPeakTimes = values => {
          if (!values.length || values.some(value => !finite(value))) return [NaN, NaN];
          let peakIndex = 0;
          for (let i = 1; i < values.length; i++) if (values[i] > values[peakIndex]) peakIndex = i;
          const baseline = (values[0] + values.at(-1)) / 2;
          const amplitude = values[peakIndex] - baseline;
          if (!(amplitude > 0) || peakIndex < 1 || peakIndex >= values.length - 1) return [NaN, NaN];
          const half = baseline + amplitude * .5;
          const atLevel = (i, level) => {
            const delta = values[i] - values[i - 1];
            return delta ? relative[i - 1] + (level - values[i - 1]) * (relative[i] - relative[i - 1]) / delta : relative[i];
          };
          let riseHalf = NaN, fallHalf = NaN;
          for (let i = 1; i <= peakIndex; i++) {
            if (values[i - 1] < half && values[i] >= half) riseHalf = atLevel(i, half);
          }
          for (let i = peakIndex + 1; i < values.length; i++) {
            if (!finite(fallHalf) && values[i - 1] > half && values[i] <= half) fallHalf = atLevel(i, half);
          }
          return [relative[peakIndex] - riseHalf, fallHalf - relative[peakIndex]];
        };
        const summaries = { count: [], rise: [], fall: [] };
        for (const channel of list) {
          const byLevel = session.peaks.channels[channel.id].thresholds;
          const counts = [], rise = [], fall = [];
          for (const level of levels) {
            const stats = byLevel[level];
            counts.push(stats.count);
            const [riseTime, fallTime] = stats.n ? halfPeakTimes(stats.mean) : [NaN, NaN];
            rise.push(riseTime > 0 ? 50 / riseTime : NaN);
            fall.push(fallTime > 0 ? 50 / fallTime : NaN);
          }
          const name = many ? channel.label : 'Peaks';
          const color = many ? signalColor(channel) : green;
          const colors = levels.map(level => level === prominence ? color : gray);
          const series = values => ({
            ...trace(levels, values, name, color, 'markers'),
            pointColors: many ? levels.map(() => color) : colors,
            pointOpacity: levels.map(level => level === prominence ? 1 : .38),
            pointSizes: levels.map(level => level === prominence ? 9 : 6)
          });
          summaries.count.push(series(counts));
          summaries.rise.push(series(rise));
          summaries.fall.push(series(fall));
        }
        const x = 'Prominence threshold (Z-score)';
        return [
          P('Peak count by prominence', summaries.count, 'Number of peaks', x),
          P('Normalized rise slope (50–100%) by prominence', summaries.rise, 'Slope (% peak/s)', x),
          P('Normalized fall slope (100–50%) by prominence', summaries.fall, 'Slope (% peak/s)', x)
        ];
      }
      const charts = perChannel(channel => {
        const y = d[K(channel, filteredColumns(session.bandpass)[1])] ?? d[K(channel, zColumns[1])], { indices, thresholds } = session.peaks.channels[channel.id];
        const shown = indices.slice(bound(indices, first), bound(indices, stop));
        const raw = P(titled(channel, 'Detected peaks'), [
          T(channel, y, filteredTraceName(session.bandpass), many ? signalColor(channel) : gray),
          { ...trace(pick(d.TimeStamp_Sec, shown), pick(y, shown), 'Peaks', red, 'markers'), peaks: true }
        ], 'Z-score');
        raw.peakRaw = true;
        if (tracesOnly) return [raw];
        const transientSeries = [];
        for (let level = 1; level <= 10; level++) {
          const { mean, n } = thresholds[level];
          if (!n) continue;
          const selected = level === prominence;
          if (selectedTransientOnly && !selected) continue;
          transientSeries.push({
            ...trace(relative, mean, 'P' + level + (selected ? ' selected' : ''), selected ? (many ? signalColor(channel) : green) : gray),
            width: selected ? 2.8 : 1.2,
            opacity: selected ? 1 : .5,
            showlegend: false
          });
        }
        const transient = P(titled(channel, 'Mean transient'), transientSeries, 'Mean Z-score', 'Time from peak (s)');
        transient.transient = true;
        return [raw, transient];
      });
      return charts;
    }
    return [];
  }


  // Reuse the window, bit-reversal indices and rotations for each FFT
  // length (16 to 1024). These tables never contain recording data.
  const fftPlans = new Map();
  function fftPlan(n) {
    if (fftPlans.has(n)) return fftPlans.get(n);
    const reverse = new Uint16Array(n);
    for (let i = 1, j = 0; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      reverse[i] = j;
    }
    const cosine = new Float64Array(n), sine = new Float64Array(n);
    for (let half = 1; half < n; half *= 2) {
      const angle = -2 * Math.PI / (2 * half), stepR = Math.cos(angle), stepI = Math.sin(angle);
      let wr = 1, wi = 0;
      for (let j = 0; j < half; j++) {
        cosine[half + j] = wr;
        sine[half + j] = wi;
        [wr, wi] = [wr * stepR - wi * stepI, wr * stepI + wi * stepR];
      }
    }
    const window = Float64Array.from({ length: n }, (_, i) => .5 - .5 * Math.cos(2 * Math.PI * i / (n - 1)));
    const windowPower = window.reduce((sum, value) => sum + value * value, 0);
    const plan = { window, windowPower, reverse, cosine, sine };
    fftPlans.set(n, plan);
    return plan;
  }

  function qualityFFT(real, imag, { cosine, sine }) {
    for (let half = 1; half < real.length; half *= 2) {
      for (let start = 0; start < real.length; start += 2 * half) {
        for (let j = 0; j < half; j++) {
          const even = start + j, odd = even + half;
          const wr = cosine[half + j], wi = sine[half + j];
          const tr = wr * real[odd] - wi * imag[odd], ti = wr * imag[odd] + wi * real[odd];
          real[odd] = real[even] - tr; imag[odd] = imag[even] - ti;
          real[even] += tr; imag[even] += ti;
        }
      }
    }
  }

  function qualityPSD(values, ids, rate, includePlot = true) {
    const runs = [...segments(ids)].map(([start, end]) => values.subarray(start, end));
    const longest = runs.reduce((max, run) => Math.max(max, run.length), 0);
    const size = 2 ** Math.floor(Math.log2(Math.min(1024, longest)));
    const cutoff = Math.min(rate * .4, 2);
    if (size < 16 || !(rate > 0)) return { frequency: [], power: [], fraction: null, cutoff };
    const hop = size >> 1, bins = size >> 1, power = new Float64Array(bins + 1);
    const possible = runs.reduce((sum, run) => sum + Math.max(0, Math.floor((run.length - size) / hop) + 1), 0);
    const stride = Math.max(1, Math.ceil(possible / 256));
    let accepted = 0;
    const real = new Float64Array(size), imag = new Float64Array(size);
    const plan = fftPlan(size), { window, windowPower, reverse } = plan;
    for (const run of runs) {
      let localFrame = 0;
      for (let start = 0; start + size <= run.length; start += hop, localFrame++) {
        if (localFrame % stride) continue;
        imag.fill(0);
        let avg = 0;
        for (let i = 0; i < size; i++) avg += run[start + i];
        avg /= size;
        for (let i = 0; i < size; i++) real[reverse[i]] = (run[start + i] - avg) * window[i];
        qualityFFT(real, imag, plan);
        for (let k = 0; k <= bins; k++) {
          const edge = k === 0 || k === bins ? 1 : 2;
          power[k] += edge * (real[k] ** 2 + imag[k] ** 2) / (rate * windowPower);
        }
        accepted++;
      }
    }
    if (!accepted) return { frequency: [], power: [], fraction: null, cutoff };
    for (let k = 0; k <= bins; k++) power[k] /= accepted;
    let total = 0, high = 0;
    for (let k = 1; k <= bins; k++) {
      total += power[k];
      if (k * rate / size >= cutoff) high += power[k];
    }
    const fraction = total > 0 ? high / total : null;
    if (!includePlot) return { fraction, cutoff };
    return {
      frequency: Array.from({ length: bins + 1 }, (_, k) => k * rate / size),
      power: Array.from(power, value => 10 * Math.log10(Math.max(value, 1e-30))),
      fraction, cutoff
    };
  }

  // Local noise index: geometric mean of the Welch high-frequency floor and
  // robust second-difference roughness. This is a proxy, not a noise fraction.
  function adaptiveNoise(values, ids, rate, includeWeights = false) {
    const n=values.length, weights=includeWeights?new Float64Array(n):null;
    const binCount=Math.min(200,n), plotSum=new Float64Array(binCount), plotCount=new Uint32Array(binCount);
    let count=0, total=0, noisy=0, skipped=0;
    const win=Math.floor(12*rate), hop=Math.floor(3*rate);
    if (rate>=5 && Number.isFinite(rate) && win>=16) {
      const size=2**Math.floor(Math.log2(Math.min(win,4*rate,32768))), bins=size>>1, plan=fftPlan(size);
      const hann=Float64Array.from({length:win},(_,i)=>.5-.5*Math.cos(2*Math.PI*i/(win-1)));
      const real=new Float64Array(size), imag=new Float64Array(size), power=new Float64Array(bins);
      const sub=new Float64Array(win), diff=new Float64Array(win-2), dev=new Float64Array(win-2);
      for (const [start,end] of segments(ids)) {
        const len=end-start;
        if (len<win) { skipped++; continue; }
        const residual=qualityResidual(values.subarray(start,end),Math.max(1,Math.round(rate*2.5)));
        const pad=(win>>1)+hop, padded=len+2*pad;
        const norm=new Float64Array(len), qs=new Float64Array(len), as=new Float64Array(len);
        for(let offset=0;offset+win<=padded;offset+=hop) {
          for(let i=0;i<win;i++) {
            const j=offset+i-pad;
            sub[i]=residual[j<0?-j:j>=len?2*len-2-j:j];
          }
          let q=0;
          const v=N.ss(sub,N.mean(sub))/win;
          if(v>1e-12) {
            power.fill(0);
            for(let f=0;f+size<=win;f+=bins) {
              let avg=0; for(let j=0;j<size;j++)avg+=sub[f+j]; avg/=size;
              imag.fill(0);
              for(let j=0;j<size;j++)real[plan.reverse[j]]=(sub[f+j]-avg)*plan.window[j];
              qualityFFT(real,imag,plan);
              for(let k=1;k<=bins;k++)power[k-1]+=(k===bins?1:2)*(real[k]**2+imag[k]**2);
            }
            const sum=power.reduce((a,b)=>a+b,0);
            if(sum>1e-20) {
              const noiseFloor=N.medianInPlace(power.slice(Math.ceil(.75*bins)-1));
              const floor=Math.min(1,noiseFloor*bins/sum);
              for(let j=0;j<diff.length;j++)diff[j]=sub[j+2]-2*sub[j+1]+sub[j];
              const med=N.medianInPlace(diff);
              for(let j=0;j<diff.length;j++)dev[j]=Math.abs(diff[j]-med);
              const rough=Math.min(1,(1.4826*N.medianInPlace(dev))**2/(6*v));
              q=Math.sqrt(floor*rough);
            }
          }
          const t=Math.max(0,Math.min(1,(q-.035)/(.18-.035))), a=t*t*(3-2*t);
          for(let i=Math.max(0,pad-offset);i<Math.min(win,pad+len-offset);i++) {
            const j=offset+i-pad,w=hann[i]; norm[j]+=w;qs[j]+=q*w;as[j]+=a*w;
          }
        }
        for(let j=0;j<len;j++) {
          const q=qs[j]/norm[j],a=as[j]/norm[j];
          if(!Number.isFinite(q)||!Number.isFinite(a))continue;
          if(weights)weights[start+j]=a;
          total+=q;count++;if(a>=.5)noisy++;
          const b=Math.min(binCount-1,Math.floor((start+j)*binCount/n));
          plotSum[b]+=q;plotCount[b]++;
        }
      }
    }
    return {index:count?total/count:null,noisyFraction:count?noisy/count:null,coverage:n?count/n:0,
      timeline:Array.from(plotSum,(v,i)=>plotCount[i]?v/plotCount[i]:null),weights,skipped};
  }

  function butterworthSection(cutoff, rate, highpass) {
    const omega = 2 * Math.PI * cutoff / rate, cosine = Math.cos(omega);
    const alpha = Math.sin(omega) / (2 / Math.sqrt(2)), a0 = 1 + alpha;
    const b0 = highpass ? (1 + cosine) / 2 / a0 : (1 - cosine) / 2 / a0;
    const b1 = highpass ? -(1 + cosine) / a0 : (1 - cosine) / a0;
    const b2 = b0, a1 = -2 * cosine / a0, a2 = (1 - alpha) / a0;
    return { sections: [{ a: [1, a1, a2], b: [b0, b1, b2] }], order: 2 };
  }

  function filteredTraceName(filter) {
    if (!filter) return 'Z-score';
    if (filter.low === null) return 'Low-pass Z-score';
    if (filter.high === null) return 'High-pass Z-score';
    return 'Bandpass Z-score';
  }

  function bandpassSeries(values, ids, rate, low, high) {
    const output = new Float64Array(values.length);
    let skipped = 0;
    const highpass = low === null ? null : butterworthSection(low, rate, true);
    const lowpass = high === null ? null : butterworthSection(high, rate, false);
    for (const [start, end] of segments(ids)) {
      const part = values.subarray(start, end);
      if (part.length < 12) { output.set(part, start); skipped++; continue; }
      const target = output.subarray(start, end);
      if (highpass) N.zeroPhase(part, highpass, target);
      if (lowpass) N.zeroPhase(highpass ? target : part, lowpass, target);
    }
    return { values: output, skipped };
  }

  function samplingJitter(time, ids, interval) {
    const deviations = new Float64Array(time.length - 1);
    let n = 0;
    for (let i = 1; i < time.length; i++) {
      if (ids[i] === ids[i - 1]) deviations[n++] = Math.abs((time[i] - time[i - 1]) - interval);
    }
    return n ? N.medianInPlace(deviations.subarray(0, n)) / interval : 0;
  }

  function spectralPeaks(spectrum) {
    const { frequency, power } = spectrum;
    const peaks = [];
    for (let i = 2; i < power.length - 1; i++) {
      if (frequency[i] < .1 || !(power[i] > power[i - 1] && power[i] >= power[i + 1])) continue;
      peaks.push({ frequency: frequency[i], power: power[i] });
    }
    return peaks.sort((a, b) => b.power - a.power).slice(0, 5);
  }

  function qualityResidual(values, radius) {
    const n = values.length, prefix = new Float64Array(n + 1), residual = new Float64Array(n);
    for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + values[i];
    for (let i = 0; i < n; i++) {
      const start = Math.max(0, i - radius), end = Math.min(n, i + radius + 1);
      residual[i] = values[i] - (prefix[end] - prefix[start]) / (end - start);
    }
    return residual;
  }

  function qualityPeaks(residual, sigma, rate) {
    if (!(sigma > 0) || residual.length < 5) return [];
    const candidates = N.findPeaks(residual, 1, residual.length - 1, 3 * sigma);
    const distance = Math.max(1, Math.round(.5 * rate)), peaks = [];
    for (const peak of candidates) {
      const last = peaks.at(-1);
      if (last && peak[0] - last[0] < distance) {
        if (peak[1] > last[1]) peaks[peaks.length - 1] = peak;
      } else peaks.push(peak);
    }
    return peaks;
  }

  // Count missing frames only inside retained segments. A gap also starts a new
  // run so detrending, spectral estimates and event windows never bridge it.
  function qualityTiming(time, retained, rate) {
    const ids = new Uint32Array(time.length);
    let missing = 0, irregular = 0, intervals = 0;
    for (let i = 1; i < time.length; i++) {
      ids[i] = ids[i - 1];
      if (retained[i] !== retained[i - 1]) {
        ids[i]++;
        continue;
      }
      const frames = (time[i] - time[i - 1]) * rate;
      if (frames >= 1.5) {
        missing += Math.round(frames) - 1;
        ids[i]++;
      } else {
        intervals++;
        if (Math.abs(frames - 1) > .1) irregular++;
      }
    }
    return { ids, missing, irregular: intervals ? irregular / intervals : 1 };
  }

  // Use the acquisition clock even after a splice. Plot samples and time
  // colors use the same indices. Each local r uses all pairs in its window.
  function referenceTiming(time, ids, rate, uv, fl, dots) {
    const binSeconds=300;
    const first=time[0], last=time.at(-1), windows=[];
    const times=Array.from({length:dots},(_,i)=>time[Math.floor(i*(time.length-1)/Math.max(1,dots-1))]);
    for (const [start,end] of segments(ids)) {
      for (let i=start, left=time[start]; i<end && left+binSeconds<=time[end-1]+1/rate+1e-6; left+=binSeconds) {
        const a=i;
        while (i<end && time[i]<left+binSeconds) i++;
        if (i-a<3 || time[i-1]-time[a]<binSeconds-1.5/rate) continue;
        const x=uv.subarray(a,i), y=fl.subarray(a,i);
        const valid=x.some(v=>v!==x[0]) && y.some(v=>v!==y[0]);
        windows.push({start:left,end:left+binSeconds,n:i-a,r:valid?N.regression(x,y).r:null});
      }
    }
    return {first,last,times,windows};
  }

  function windowSkewness(block) {
    const mean = N.mean(block);
    let square = 0, cube = 0;
    for (const value of block) {
      const x = value - mean;
      square += x * x;
      cube += x * x * x;
    }
    return square > 0 ? (cube / block.length) / (square / block.length) ** 1.5 : null;
  }

  // Detect excursions on the acquisition once. Neither a new window edge
  // nor a different noise floor after a cut should create a new artifact.
  function artifactHits(original, ids, rate) {
    const radius = Math.max(1, Math.round(rate * 2.5));
    const residuals = new Float64Array(original.length);
    for (const [start, end] of segments(ids)) {
      residuals.set(qualityResidual(original.subarray(start, end), radius), start);
    }
    const work = residuals.slice();
    const center = N.medianInPlace(work);
    const mad = medianDeviation(work, center);
    // Guard against roundoff from the moving sum on flat or quantized signals.
    const max = original.reduce((v, x) => Math.max(v, Math.abs(x)), 0);
    const floor = Number.EPSILON * Math.max(1, max) * original.length;
    const threshold = Math.max(24 * 1.4826 * mad, floor);
    const hits = new Map();
    for (let i = 0; i < residuals.length; i++) {
      const strength = Math.abs(residuals[i] - center) / threshold;
      if (strength > 1) hits.set(i, strength);
    }
    return { threshold, hits };
  }

  // A large positive signal by itself can be a biological transient.
  // Retain coincident excursions, but require independent shape evidence
  // for isolated fluorescence hits. Do this once on the acquisition so
  // zooming or cutting cannot change a candidate's neighbors.
  function screenArtifacts(signal, ids, rate, [fl, uv]) {
    const shared = new Set(), lag = Math.round(.25 * rate);
    for (const i of fl.hits.keys()) {
      for (let j = Math.max(0, i - lag); j <= i + lag; j++) {
        if (uv.hits.has(j) && ids[j] === ids[i]) {
          shared.add(i);
          shared.add(j);
        }
      }
    }
    for (const [i, strength] of uv.hits) {
      if (strength < 1.5 && !shared.has(i)) uv.hits.delete(i);
    }
    const span = Math.max(2, Math.round(rate));
    for (const [i, strength] of fl.hits) {
      if (shared.has(i)) continue;
      if (strength < 1.5) { fl.hits.delete(i); continue; }
      let left = i, right = i;
      while (left > 0 && i-left < span && ids[left-1] === ids[i]) left--;
      while (right+1 < ids.length && right-i < span && ids[right+1] === ids[i]) right++;
      const v = signal[i], threshold = fl.threshold;
      const before = left < i ? N.median(signal.subarray(left,i)) : v;
      const after = right > i ? N.median(signal.subarray(i+1,right+1)) : v;
      // At a gap, require an abrupt drop relative to the available neighbor.
      const dropout = v < Math.min(before,after) - threshold ||
        (left === i && right > i && signal[i+1]-v > threshold) ||
        (right === i && left < i && signal[i-1]-v > threshold);
      const impulse = left < i && right > i &&
        v - Math.max(signal[i-1],signal[i+1]) > Math.max(threshold,.7*(v-Math.min(before,after)));
      // A step must persist on both sides of an abrupt edge.
      const jump = Math.abs(before-after);
      const step = i-left === span && right-i === span && jump > threshold &&
        Math.max(Math.abs(v-signal[i-1]),Math.abs(v-signal[i+1])) > .65*jump &&
        Math.abs(signal[left]-before) < .25*jump && Math.abs(signal[right]-after) < .25*jump;
      if (!dropout && !impulse && !step) fl.hits.delete(i);
    }
  }

  function artifactSuggestions(raw, rawReference, time, rate, originalSamples, [fl, uv]) {
    if (!fl.hits.size && !uv.hits.size) return [];
    const ranges = [];
    const pad = Math.max(1, Math.round(rate));
    // Detrending can hide the middle of a sustained step. Bridge its edges
    // only if the intervening raw trace stays far from its initial level.
    let last = -1;
    function onPlateau(values, threshold, next) {
      const baseline = values[ranges.at(-1).first];
      for (let j = last + 1; j < next; j++) {
        if (Math.abs(values[j] - baseline) < threshold / 2) return false;
      }
      return true;
    }
    // Candidate maps are usually sparse. Visit only hits in this retained
    // run, in acquisition order, rather than looking up both maps for every
    // sample. Dense flags use the original scan to bound worst-case work.
    let indices = null;
    if ((fl.hits.size + uv.hits.size) * 50 < time.length) {
      indices = [];
      const hits = [...new Set([...fl.hits.keys(), ...uv.hits.keys()])].sort((a,b) => a-b);
      for (const sample of hits) {
        if (sample < originalSamples[0] || sample > originalSamples.at(-1)) continue;
        const i = bound(originalSamples, sample);
        if (originalSamples[i] === sample) indices.push(i);
      }
    }
    for (let j = 0, n = indices?.length ?? time.length; j < n; j++) {
      const i = indices ? indices[j] : j;
      const fluorescence = fl.hits.get(originalSamples[i]) ?? 0;
      const control = uv.hits.get(originalSamples[i]) ?? 0;
      if (!fluorescence && !control) continue;
      const gap = last < 0 ? Infinity : time[i] - time[last];
      if (gap > 2 && (gap > 60 || !(onPlateau(raw, fl.threshold, i) || onPlateau(rawReference, uv.threshold, i)))) {
        ranges.push({ first: Math.max(0, i - pad), fluorescence: false, reference: false, strength: 0 });
      }
      const range = ranges.at(-1);
      range.end = time[Math.min(time.length - 1, i + pad)];
      range.fluorescence ||= fluorescence > 0;
      range.reference ||= control > 0;
      range.strength = Math.max(range.strength, fluorescence, control);
      last = i;
    }
    return ranges.map(({first, ...range}) => ({
      ...range, start: time[first],
      viewStart: Math.max(time[0], time[first] - 10),
      viewEnd: Math.min(time.at(-1), range.end + 10)
    }));
  }

  // The scratch buffer is already partitioned around its median.
  function medianDeviation(work, center) {
    for (let i = 0; i < work.length; i++) work[i] = Math.abs(work[i] - center);
    return N.medianInPlace(work);
  }

  // Cross half height on the nearest flank of the peak. Use the recorded time
  // axis and interpolate between samples, even for very fast rises.
  function halfHeightTimes(signal, time, i, baseline) {
    const half = (signal[i] + baseline) / 2;
    function duration(step) {
      for (let j = i + step; j >= 0 && j < time.length; j += step) {
        const previous = j - step;
        if (signal[j] <= half) {
          const fraction = (signal[previous] - half) / (signal[previous] - signal[j]);
          const t = time[previous] + fraction * (time[j] - time[previous]);
          const seconds = Math.abs(t - time[i]);
          return seconds <= 3 ? seconds : null;
        }
        if (Math.abs(time[j] - time[i]) >= 3) break;
      }
      return null;
    }
    const rise = duration(-1), decay = duration(1);
    return rise > 0 && decay > 0 ? { rise, decay, ratio: decay / rise } : null;
  }

  // Interpolate each complete event once. Keep the descriptive threshold
  // summaries separate from the mean of the timed peaks used by the score.
  function waveformAccumulator(rate) {
    const half = Math.max(1, Math.round(rate * 3));
    const relative = Array.from({ length: 2 * half + 1 }, (_, i) => 3 * (i - half) / half);
    const accumulator = () => ({ n: 0, sum: new Float64Array(relative.length) });
    const shape = accumulator();
    let rise = 0, decay = 0;
    const levels = [0, 1, 1.5, 2, 3].map(minZ => ({ minZ, pos: accumulator(), neg: accumulator() }));
    const wave = new Float64Array(relative.length);
    function add(signal, time, i, baseline, direction, size, times) {
      N.interpolate(relative, time, signal, false, time[i], wave);
      // Only the events with two measurable half-height crossings enter the shape check.
      if (times) {
        shape.n++;
        rise += times.rise;
        decay += times.decay;
        for (let j = 0; j < wave.length; j++) shape.sum[j] += wave[j] - baseline;
      }
      for (const level of levels) {
        if (size < level.minZ) break;
        const group = direction > 0 ? level.pos : level.neg;
        group.n++;
        for (let j = 0; j < wave.length; j++) group.sum[j] += wave[j] - baseline;
      }
    }
    function finish() {
      const average = ({ n, sum }) => Array.from(sum, value => n ? value / n : null);
      const [all, ...filtered] = levels.map(({ minZ, pos, neg }) => ({
        minZ, positive: average(pos), negative: average(neg),
        positive_n: pos.n, negative_n: neg.n, positive_total: pos.n, negative_total: neg.n,
        asymmetry: pos.n + neg.n ? (pos.n - neg.n) / (pos.n + neg.n) : null
      }));
      return {
        transients: { relative, ...all, filtered },
        meanPeak: shape.n ? { x: relative, y: average(shape), n: shape.n, rise: rise / shape.n, decay: decay / shape.n } : null
      };
    }
    return { add, finish };
  }

  // Peak windows overlap heavily. Keep a reusable buffer without changing
  // the exact median or the acquisition order of the source readings.
  function localMedianWorkspace() {
    let scratch = new Float64Array(0);
    return (signal, start, end) => {
      const n = end - start;
      if (!n) return NaN;
      if (scratch.length < n) scratch = new Float64Array(n);
      for (let i = 0; i < n; i++) scratch[i] = signal[start + i];
      return N.medianInPlace(n === scratch.length ? scratch : scratch.subarray(0, n));
    };
  }

  // Use one detector for the preview, the badge and each timeline block.
  function qualityEvents(bySegment, detrended, rate, seconds, preview) {
    const deltas = new Float64Array(bySegment.reduce((n, part) => n + part.residual.length - 1, 0));
    let next = 0;
    for (const { residual } of bySegment) {
      for (let i = 1; i < residual.length; i++) deltas[next++] = residual[i] - residual[i - 1];
    }
    const noise = deltas.length ? 1.4826 * medianDeviation(deltas, N.medianInPlace(deltas)) / Math.sqrt(2) : 0;
    const center = N.mean(detrended), sd = N.sampleSD(detrended, center);
    const waves = preview && waveformAccumulator(rate);
    // The two three-second baseline windows are short but evaluated for
    // thousands of peaks. Reuse storage and select only their middle ranks.
    const localMedian = localMedianWorkspace();
    const peaks = [], dips = [], ratios = [];
    for (const { signal, residual, segmentTime: time } of bySegment) {
      if (!(sd > 0 && noise > 0)) continue;
      for (const direction of [1, -1]) {
        const trace = direction === 1 ? residual : new Float64Array(residual.length);
        if (direction < 0) for (let i = 0; i < trace.length; i++) trace[i] = -residual[i];
        for (const [i, prominence] of qualityPeaks(trace, noise, rate)) {
          const onset = time[i], excursion = direction * (residual[i] - center);
          if (onset - 3 < time[0] || onset + 3 > time.at(-1) || excursion <= 0) continue;
          if (!waves && Math.min(excursion, prominence) < sd) continue;
          // A moving mean alone can turn the return from a peak into a dip.
          // Require a real excursion relative to BOTH sides on the original signal.
          const before = localMedian(signal, bound(time, onset - 3), i);
          const after = localMedian(signal, i + 1, bound(time, onset + 3, true));
          const height = Math.min(prominence, excursion, direction * (signal[i] - before), direction * (signal[i] - after));
          if (!(height > 0)) continue;
          const baseline = (before + after) / 2;
          const times = direction > 0 && height >= 1.5 * sd ? halfHeightTimes(signal, time, i, baseline) : null;
          waves?.add(signal, time, i, baseline, direction, height / sd, times);
          if (height < sd) continue;
          (direction > 0 ? peaks : dips).push(height);
          if (times) ratios.push(times.ratio);
        }
      }
    }
    // Compare typical large excursions on each side. Equal counts alone say
    // nothing about their sizes. One very tall spike should not set the scale.
    const limit = Math.max(5, Math.round(5 * seconds / 60));
    const largest = list => list.sort((a, b) => b - a).slice(0, limit);
    const up = largest(peaks), down = largest(dips);
    const p = up.length ? N.median(up) : 0, d = down.length ? N.median(down) : 0;
    const ratio = ratios.length ? N.median(ratios) : null;
    if (preview) {
      Object.assign(preview, waves.finish());
      preview.sizes = { peaks: up, dips: down, meanPeak: up.length ? N.mean(up) : null, meanDip: down.length ? N.mean(down) : null };
    }
    return {
      scored_peaks: peaks.length, scored_dips: dips.length, shape_peaks: ratios.length,
      peak_height: p, dip_depth: d, peak_dominance: p + d > 0 ? (p - d) / (p + d) : null,
      decay_rise: ratio
    };
  }

  // Rare excursions can survive motion correction even if neither original
  // channel crosses the raw spike detector. Compare a 30 s detrended trace
  // against the 90th percentile of 5 s block maxima (not individual samples,
  // so a multi-second excursion does not dominate the reference).
  // A fourfold outlier is a review candidate, not proof of an artifact.
  function correctedArtifactSuggestions(signal, time, ids, rate) {
    const block = Math.max(1, Math.round(5 * rate));
    const radius = Math.max(1, Math.round(15 * rate));
    const runs = [...segments(ids)], residual = new Float64Array(signal.length), maxima = [];
    if (signal.length < 12 * block) return [];
    let scale = 0;
    for (const [start,end] of runs) {
      if (end-start < block) continue;
      const local = qualityResidual(signal.subarray(start,end),radius);
      residual.set(local,start);
      for (let i=start;i<end;i++) scale=Math.max(scale,Math.abs(signal[i]));
      for (let i=start;i+block<=end;i+=block) {
        let max=0;
        for(let j=i;j<i+block;j++) max=Math.max(max,Math.abs(residual[j]));
        maxima.push(max);
      }
    }
    if(maxima.length<12)return [];
    const typical=N.quantileInPlace(Float64Array.from(maxima),.90);
    if(!(typical>Math.max(1e-12,scale*1e-10)))return [];
    const threshold=4*typical, shoulder=1.25*typical, pad=Math.max(1,Math.round(rate));
    const ranges=[], localMedian=localMedianWorkspace();
    for (const [start,end] of runs) {
      if(end-start<block)continue;
      for(let i=start;i<end;) {
        if(Math.abs(residual[i])<shoulder){i++;continue;}
        let j=i+1, peak=i;
        while(j<end&&Math.abs(residual[j])>=shoulder){
          if(Math.abs(residual[j])>Math.abs(residual[peak]))peak=j;
          j++;
        }
        if(Math.abs(residual[peak])>=threshold) {
          // Verify the excursion on the corrected samples themselves. This
          // avoids flagging artificial opposite lobes of the moving mean.
          const left=Math.max(start,peak-radius), right=Math.min(end,peak+radius+1);
          const baseline=localMedian(signal,left,right);
          const ratio=Math.min(Math.abs(residual[peak]),Math.abs(signal[peak]-baseline))/typical;
          if(ratio>=4) {
            const first=Math.max(start,i-pad), last=Math.min(end-1,j-1+pad);
            const prior=ranges.at(-1);
            if(prior&&prior.run===start&&time[first]<=prior.end+2) {
              prior.end=time[last];prior.extremeRatio=Math.max(prior.extremeRatio,ratio);
              prior.strength=Math.max(prior.strength,ratio/4);
              prior.viewEnd=Math.min(time[end-1],prior.end+10);
            } else ranges.push({start:time[first],end:time[last],viewStart:Math.max(time[start],time[first]-10),
              viewEnd:Math.min(time[end-1],time[last]+10),corrected:true,fluorescence:false,reference:false,
              extremeRatio:ratio,strength:ratio/4,run:start});
          }
        }
        i=j;
      }
    }
    return ranges.map(({run,...range})=>range);
  }

  // Measure typical positive peak prominence after motion correction, without
  // spectral filtering or user-selected normalization. A fixed quiet-baseline
  // denominator keeps comparisons across recordings and time blocks meaningful.
  function qualityAmplitude(motion, time, ids, rate, radius, extreme, waveform) {
    if (!motion || !finite(motion.fit.r) || time.length < 2) return null;
    const corrected = motion.fl.map((v, i) => v - (motion.fit.intercept + motion.fit.slope * motion.uv[i]));
    let scale = 0, extent = 0;
    for (let i = 0; i < corrected.length; i++) {
      scale = Math.max(scale, Math.abs(motion.fl[i]));
      extent = Math.max(extent, Math.abs(corrected[i]));
    }
    if (extent <= Math.max(1e-12, scale * 1e-10)) return [];
    if(extreme)extreme.push(...correctedArtifactSuggestions(corrected,time,ids,rate));
    const {sd} = baselineStats(corrected, time, null, null, 25);
    if (!(sd > 0 && finite(sd))) return null;
    const events = [], dips = [], localMedian = localMedianWorkspace();
    // Reuse the exact positive peaks scored for prominence; compare their
    // corrected waveforms in the same fixed quiet-baseline Z units.
    const x = waveform && Array.from({length:121}, (_,i)=>(i-60)/20);
    const sum = x && new Float64Array(x.length), wave = x && new Float64Array(x.length);
    for (const [start, end] of segments(ids)) {
      const signal = corrected.subarray(start, end), clock = time.subarray(start, end);
      if (signal.length < Math.max(5, Math.ceil(rate * 6))) continue;
      const residual = qualityResidual(signal, radius), deltas = differences(residual);
      const noise = 1.4826 * medianDeviation(deltas, N.medianInPlace(deltas)) / Math.sqrt(2);
      const center = N.mean(residual), threshold = N.sampleSD(residual, center);
      for (const [i, prominence] of qualityPeaks(residual, Math.max(noise, extent * 1e-12), rate)) {
        const t = clock[i];
        if (t - 3 < clock[0] || t + 3 > clock.at(-1)) continue;
        if (Math.min(prominence, residual[i] - center) < threshold) continue;
        const before = localMedian(signal, bound(clock, t - 3), i);
        const after = localMedian(signal, i + 1, bound(clock, t + 3, true));
        const height = Math.min(prominence, residual[i] - center, signal[i] - before, signal[i] - after);
        if (height > 0 && height >= threshold) {
          events.push({index: start + i, z: height / sd});
          if (waveform) {
            N.interpolate(x, clock, signal, false, t, wave);
            const baseline = (before + after) / 2;
            for (let j=0;j<x.length;j++) sum[j] += (wave[j]-baseline)/sd;
          }
        }
      }
      // Match the upward detector, baseline SD, separation and flanking
      // medians on the sign-inverted corrected trace. Display only: the
      // legacy raw-signal dominance and all weighted scores are unchanged.
      if (waveform) {
        const inverted = residual.map(v=>-v);
        for (const [i,prominence] of qualityPeaks(inverted,Math.max(noise,extent*1e-12),rate)) {
          const t=clock[i], depth=center-residual[i];
          if(t-3<clock[0]||t+3>clock.at(-1)||Math.min(prominence,depth)<threshold)continue;
          const before=localMedian(signal,bound(clock,t-3),i);
          const after=localMedian(signal,i+1,bound(clock,t+3,true));
          const height=Math.min(prominence,depth,before-signal[i],after-signal[i]);
          if(height>0&&height>=threshold)dips.push(height/sd);
        }
      }
    }
    if(waveform) {
      waveform.correctedDips=amplitudeDistribution(dips);
      waveform.dipHeights=dips; // transient; never returned in the report
    }
    if (waveform && events.length) waveform.meanCorrectedPeak = {
      x, y:Array.from(sum,v=>v/events.length), n:events.length
    };
    return events;
  }

  // Keep full-distribution statistics; limit the plotted dots in long sessions.
  function amplitudeDistribution(heights) {
    let max=0;
    for(const value of heights)max=Math.max(max,value);
    const step=Math.max(1,Math.ceil(heights.length/512));
    return {values:heights.filter((_,i)=>i%step===0),count:heights.length,
      median:heights.length?N.median(heights):null,max};
  }

  // Matched full-event histograms on a robust shared upper limit. Keep the total
  // counts/medians (and tail counts) from every event, not from the display sample.
  // A fine weighted grid estimates the KDE efficiently even for long recordings.
  function qualityPeakDisplay(up,down) {
    const a=up.filter(v=>finite(v)&&v>=0),b=down.filter(v=>finite(v)&&v>=0);
    const quant=(values,p)=>values.length?N.quantileInPlace(Float64Array.from(values),p):0;
    const previousMax=Math.max(7,Math.ceil(quant(a,.95)),Math.ceil(quant(b,.95)));
    const pool=a.concat(b);
    const scale=pool.length?Math.max(0,(quant(pool,.75)-quant(pool,.25))/1.349):0;
    // Preserve the smoothing bandwidth when the visible range is zoomed.
    const bandwidth=Math.min(previousMax/4,Math.max(.12,previousMax/180,.9*scale*Math.max(1,pool.length)**(-.2)));
    const lower=Math.min(...[a,b].filter(v=>v.length).map(v=>quant(v,.01)));
    const min=pool.length?Math.max(0,Math.floor((lower-1.5*bandwidth)*2)/2):0;
    const max=Math.max(min+1,Math.ceil(Math.max(quant(a,a.length<20?1:.90),quant(b,b.length<20?1:.90))*2)/2);
    const bins=24,width=(max-min)/bins,grid=Array.from({length:193},(_,i)=>min+(max-min)*i/192);
    // The KDE still includes events outside the visible range. Bound the fine grid
    // to the window plus five bandwidths without changing the smoothing width.
    const fineStart=Math.max(0,min-5*bandwidth),fineWidth=Math.max((max-min)/768,bandwidth/128);
    const fineLength=Math.ceil((max+5*bandwidth-fineStart)/fineWidth);
    function direction(values) {
      const counts=new Array(bins).fill(0), fineCounts=new Uint32Array(fineLength), fineSum=new Float64Array(fineLength);
      let below=0,above=0;
      for(const x of values) {
        if(x<min)below++;
        else if(x>max)above++;
        else counts[Math.min(bins-1,Math.floor((x-min)/width))]++;
        const k=Math.floor((x-fineStart)/fineWidth);
        if(k>=0&&k<fineLength){fineCounts[k]++;fineSum[k]+=x;}
      }
      const centers=[];
      for(let k=0;k<fineLength;k++)if(fineCounts[k])centers.push([fineSum[k]/fineCounts[k],fineCounts[k]]);
      const denom=values.length*bandwidth*Math.sqrt(2*Math.PI);
      const curve=values.length?grid.map(x=>{
        let sum=0;
        for(const [v,n] of centers){
          if(Math.abs(x-v)>5*bandwidth)continue;
          sum+=n*(Math.exp(-.5*((x-v)/bandwidth)**2)+Math.exp(-.5*((x+v)/bandwidth)**2));
        }
        return sum/denom;
      }):[];
      return {counts,below,above,curve};
    }
    const positive=direction(a),negative=direction(b);
    return {min,max,bins,width,bandwidth,grid,up:positive.curve,down:negative.curve,
      upCounts:positive.counts,downCounts:negative.counts,upOutside:positive.below+positive.above,downOutside:negative.below+negative.above,
      upBelow:positive.below,upAbove:positive.above,downBelow:negative.below,downAbove:negative.above};
  }

  function amplitudeSummary(events, start, end, preview) {
    if (!events) return {transient_z: null, transient_z_count: 0};
    // Events are emitted in sample order. Visit only the requested time block.
    const first = bound(events, start, false, 'index'), stop = bound(events, end, false, 'index');
    const heights = new Array(stop - first);
    for (let i = first; i < stop; i++) heights[i - first] = events[i].z;
    if (preview) {
      preview.correctedPeaks=amplitudeDistribution(heights);
      preview.amplitude=preview.correctedPeaks.values;
    }
    return {transient_z: heights.length >= 5 ? N.median(heights) : 0, transient_z_count: heights.length};
  }

  function qualityChecks(bySegment, detrended, timing, rate, values, reference, r, amplitude, preview) {
    const usable = bySegment.reduce((n, part) => n + part.residual.length, 0);
    const psd = qualityPSD(detrended, timing.ids, rate, !!preview);
    if (preview) preview.spectrum = psd;
    const metrics = {
      ...qualityEvents(bySegment, detrended, rate, usable / rate, preview),
      ...amplitude,
      hf_fraction: psd.fraction,
      low_fraction: rate >= 5 && finite(psd.fraction) ? 1 - psd.fraction : null,
      reference_r: finite(r) ? r : null
    };
    const guards = {
      rate, seconds: usable / rate, irregular: timing.irregular,
      flat: values.every(value => value === values[0]), flatReference: reference.every(value => value === reference[0])
    };
    const score = qualityScore(metrics, guards);
    return { metrics, score, cutoff: psd.cutoff, guards };
  }

  // Raw acquisition screening is independent of cuts and preprocessing.
  // Export only sparse hits, not the sample-length residuals or masks.
  // Bound the cache size even for exceptionally noisy acquisitions.
  function rawArtifactCache(session) {
    const maxHits = 4096;
    return session.channels.flatMap(channel => {
      const sources = channel.artifactHits;
      if (!sources || sources.reduce((n, source) => n + source.hits.size, 0) > maxHits) return [];
      return [{ id: channel.id, sources: sources.map(({threshold, hits}) => ({threshold, hits: new Map(hits)})) }];
    });
  }

  function restoreRawArtifacts(session, { reports }) {
    if (!session.raw || !Array.isArray(reports)) return;
    const n = session.raw.TimeStamp_Sec.length;
    for (const channel of session.channels) {
      const sources = reports.find(report => report?.id === channel.id)?.sources;
      if (!Array.isArray(sources) || sources.length !== channels.length ||
          !sources.every(source => finite(source?.threshold) && source.threshold > 0 &&
            source.hits instanceof Map && source.hits.size <= 4096 &&
            [...source.hits].every(([i, strength]) => Number.isInteger(i) && i >= 0 && i < n &&
              finite(strength) && strength > 1))) continue;
      channel.artifactHits = sources.map(({threshold, hits}) => ({threshold, hits: new Map(hits)}));
      channel.artifacts = new WeakMap();
    }
  }

  function artifactMask(time, ranges) {
    if (!ranges.length) return null;
    const mask = new Uint8Array(time.length);
    for (const {start, end} of ranges) mask.fill(1, ...windowBounds(time, start, end));
    return mask;
  }

  // QC and plot scales share the same flags, even before a QC report is
  // opened. Index by original samples so cuts and zooms cannot move a flag.
  function channelArtifacts(session, channel, data, timing) {
    const samples = data.OriginalSample;
    const cached = channel.artifacts?.get(samples);
    if (cached) return cached;
    const raw = session.raw, rate = 1 / (data === raw ? session.rawInterval : session.interval);
    if (!channel.artifactHits) {
      const rawRate = 1 / session.rawInterval;
      const ids = qualityTiming(raw.TimeStamp_Sec, raw.SpliceSegment, rawRate).ids;
      channel.artifactHits = channels.map(base => artifactHits(raw[session.col(channel, base)], ids, rawRate));
      screenArtifacts(raw[session.col(channel, channels[0])], ids, rawRate, channel.artifactHits);
      channel.artifacts = new WeakMap();
    }
    const time = data.TimeStamp_Sec_Original, suggestions = [];
    if (channel.artifactHits.some(source => source.hits.size)) {
      const [signal, reference] = channels.map(base => data[session.col(channel, base)]);
      const {ids} = timing ?? qualityTiming(data.TimeStamp_Sec, data.SpliceSegment, rate);
      for (const [start, end] of segments(ids)) {
        if (end - start < Math.max(5, Math.ceil(rate * 6))) continue;
        const ranges = artifactSuggestions(signal.subarray(start,end), reference.subarray(start,end),
          time.subarray(start,end), rate, samples.subarray(start,end), channel.artifactHits);
        for (const range of ranges) suggestions.push(range);
      }
      suggestions.sort((a,b) => b.strength - a.strength);
    }
    const result = { suggestions, mask: artifactMask(time, suggestions) };
    channel.artifacts.set(samples, result);
    return result;
  }

  // Each continuous retained run is scored independently. Never resample,
  // detrend, count peaks or calculate a correlation across an excluded gap.
  // Duration-weight the component points, not signed correlations.
  function retainedPeakQC(signal, reference, time, ids, rate, processed, display=false) {
    const runs = [...segments(ids)], scored=[], unscored=[], warnings=new Set();
    let total=0;
    for(const [a,b] of runs){
      const duration=(b-a)/rate;
      const t=time.subarray(a,b), y=signal.subarray(a,b), x=reference.subarray(a,b);
      if(t.at(-1)-t[0]<59.5){total+=duration;unscored.push({reason:'At least 60 seconds of continuous paired samples required',duration});continue;}
      const q=SharedPeakQC.score({t,y,x,rate},{y:processed?.subarray(a,b),qcGain:1},display,display);
      total+=duration;
      for(const w of q.warnings??[])warnings.add(w);
      if(Number.isFinite(q.value))scored.push({q,duration,start:t[0],end:t.at(-1),samples:b-a});
      else unscored.push({reason:q.reason,duration});
    }
    const duration=scored.reduce((sum,r)=>sum+r.duration,0);
    const coverage=total?duration/total:0;
    if(!scored.length)return {value:null,components:[],reason:unscored[0]?.reason??'No retained samples',warnings:[...warnings],duration:0,coverage,runs:0,totalRuns:runs.length,review:null};
    if(unscored.length)warnings.add(unscored.length+' of '+runs.length+' retained runs unscored ('+(100*(1-coverage)).toFixed(1)+'% of retained samples).');
    if(scored.length===1)return {...scored[0].q,warnings:[...warnings],duration,coverage,runs:1,totalRuns:runs.length};
    const mean=fn=>scored.reduce((sum,r)=>sum+r.duration*fn(r.q),0)/duration;
    const components=scored[0].q.components.map((c,i)=>({...c,quality:mean(q=>q.components[i].quality),
      raw:mean(q=>i===1?Math.abs(q.components[i].raw):q.components[i].raw),points:mean(q=>q.components[i].points)}));
    // Illustrative plots are from the longest scored run, not an artificial
    // concatenated waveform. Every scored run contributes to the numerical score.
    const representative=scored.reduce((best,r)=>r.duration>best.duration?r:best).q;
    const flags=scored.flatMap(({q})=>q.review?.flags??[]);
    const noise=scored.filter(({q})=>q.review?.flags?.some(f=>f.key==='high_frequency')).sort((a,b)=>(b.q.review.highFraction??0)-(a.q.review.highFraction??0))[0]?.q;
    const review=display?{...(noise??representative).review,flags:[...new Set(flags.map(f=>f.key))].map(key=>flags.filter(f=>f.key===key).reduce((a,b)=>(b.value??0)>(a.value??0)?b:a))}:null;
    warnings.add('QC averages '+scored.length+' continuous runs by duration. Diagnostic mini-plots show the longest scored run.');
    return {...representative,value:components.reduce((sum,c)=>sum+c.points,0),components,warnings:[...warnings],
      duration,coverage,runs:scored.length,totalRuns:runs.length,review};
  }

  function peakQCReport(signal, reference, time, timing, rate, previous, processed, display=true) {
    const integrity=SharedPeakQC.inspect(time,signal,reference);
    const q=retainedPeakQC(signal,reference,time,timing.ids,rate,processed,display);
    integrity.retainedFraction=q.coverage;
    const value=q.value===null?null:Math.round(q.value);
    const factors=[{key:'peak_quality',label:'Peak quality',weight:70},{key:'reference_overlap',label:'Residual reference overlap',weight:30}].map(f=>{
      const c=q.components.find(c=>c.key===f.key);return {...f,value:c?.raw??null,quality:c?.quality??null,points:c?.points??null};
    });
    return {...previous,protocol:QC_PROTOCOL,value,base:value,label:value===null?'Unscored':qualityLevel(value),reason:q.reason??null,
      factors,diagnosticFactors:previous.factors,historicalScore:previous,peakRawValue:q.value,peakFeatures:q.features??null,
      review:q.review??null,peakSpectrum:q.review?.spectrum??q.spectrum??null,peakReference:q.reference??null,technicalWarnings:q.warnings??[],technicalIntegrity:integrity,
      technicalDuration:q.duration??null,technicalCoverage:q.coverage,scoredRuns:q.runs,totalRuns:q.totalRuns,aggregation:'duration-weighted-continuous-runs-v1',caps:[],losses:[]};
  }

  // Source TTL onsets are independent of later event definitions and slicing.
  function sliceEventGroups(session, { before=60, after=60, channels: selected=null, eligibleIntervals=null }={}) {
    if(![before,after].every(v=>finite(v)&&v>=0)||before+after<=0)throw Error('Enter positive event window duration.');
    const time=session.raw.TimeStamp_Sec, first=time[0], last=time.at(-1);
    const groups=[];
    for(const [name,channel] of session.eventSource?.channels??[]){
      const times=channelPulses(channel,activeState(channel)).map(p=>p.onset).filter(t=>t>=first&&t<=last);
      groups.push({name,count:times.length,times});
    }
    groups.sort((a,b)=>a.name.localeCompare(b.name,undefined,{numeric:true}));
    const onsets=[...new Set(groups.filter(g=>selected===null||selected.includes(g.name)).flatMap(g=>g.times))].sort((a,b)=>a-b);
    // Both arrays are sorted. Membership is linear even with many TTLs.
    let cursor=0;
    const times=eligibleIntervals===null?onsets:onsets.filter(t=>{
      while(cursor<eligibleIntervals.length&&eligibleIntervals[cursor].end<t)cursor++;
      return cursor<eligibleIntervals.length&&eligibleIntervals[cursor].start<=t;
    });
    const ranges=[];
    for(const t of times){
      const start=Math.max(first,t-before),end=Math.min(last,t+after),lastRange=ranges.at(-1);
      if(start>=end)continue;
      if(lastRange&&start<=lastRange.end)lastRange.end=Math.max(lastRange.end,end);
      else ranges.push({mode:'include',start,end,source:'event'});
    }
    return {groups,ranges,eventCount:times.length};
  }

  // Each stage restricts the preceding selection. Never union time and event
  // includes: doing so would restore data that an earlier stage removed.
  function sliceWorkflowPlans(session, workflow={}) {
    const time=session.raw.TimeStamp_Sec, first=time[0], last=time.at(-1);
    const clean=(ranges,mode)=>ranges.map(({start,end})=>({mode,start:Math.max(first,start),end:Math.min(last,end)})).filter(r=>r.end>r.start);
    const intersect=(a,b)=>a.flatMap(x=>b.map(y=>({mode:'include',start:Math.max(x.start,y.start),end:Math.min(x.end,y.end)})).filter(r=>r.end>r.start));
    const artifacts=clean([...(workflow.artifacts??[]),...(workflow.autoArtifact?workflow.autoRanges??[]:[])],'exclude');
    const full=[{mode:'include',start:first,end:last}];
    const trimStart=Math.max(0,Number(workflow.trimStart)||0),trimEnd=Math.max(0,Number(workflow.trimEnd)||0);
    // New workflows use elapsed end time; older saved workflows used minutes removed from the end.
    const stop=workflow.trimStop==null?last-trimEnd:Math.min(last,first+Math.max(0,Number(workflow.trimStop)||0));
    const trimmed=clean([{start:first+trimStart,end:stop}],'include');
    const legacy=workflow.legacyKeep?.length?clean(workflow.legacyKeep,'include'):full;
    // A disabled trim keeps its configured endpoints for a future re-enable.
    const timeKeep=workflow.trimEnabled===false?full:intersect(legacy,trimmed);
    const make=(keep,exclude)=>!keep.length?[{mode:'exclude',start:first,end:last}]:
      [...(keep.length===1&&keep[0].start===first&&keep[0].end===last?[]:keep),...exclude];
    const preview=ranges=>({ranges,...session.previewSlice({ranges,intervals:true})});
    const all=preview([]),trim=preview(make(timeKeep,[])),cleaned=preview(make(timeKeep,artifacts));
    // Only onsets surviving the earlier rules are eligible. An onset
    // outside the trim or removed as an artifact must not retain a window.
    const eventKeep=workflow.events?intersect(timeKeep,sliceEventGroups(session,{...workflow.events,eligibleIntervals:cleaned.intervals}).ranges):timeKeep;
    return [all,trim,cleaned,preview(make(eventKeep,artifacts))];
  }

  // Independent, disposable processing session. The raw arrays are shared
  // read-only; fit, selection, tracking, exports and audit of the live session
  // remain untouched until the user explicitly applies the final selection.
  async function sliceStagePreview(session,{ranges=[],fitMethod='legacy',method='ols',percentile=25,fitWindow=null,filter=undefined,forceRefit=false,validateOnly=false,artifactThreshold=null,includeDetails=false}={},fitInBackground) {
    const plan=session.previewSlice({ranges});
    if(plan.samples<6)return {reports:[],plots:[],error:'Not enough retained samples.'};
    let copy=session;
    let bounds=fitWindow??{start:session.data.TimeStamp_Sec[0],end:null,fitMethod};
    if(forceRefit||plan.changed||!session.norm||session.log.length){
      copy=new Session();
      Object.assign(copy,{raw:session.raw,rawInterval:session.rawInterval,name:session.name,scale:session.scale,channels:session.channels.map(({artifactHits,artifacts,...channel})=>structuredClone(channel))});
      for(const key of ['input','time_unit','channels','photometry_filter','bandpass_filter','event_source','event_warning'])
        if(session.settings[key]!==undefined)copy.settings[key]=structuredClone(session.settings[key]);
      copy.reset();
      copy.setSlice({ranges});
      bounds={start:copy.data.TimeStamp_Sec[0],end:null,fitMethod};
      await copy.prepareFits(bounds,fitInBackground);
      copy.debleach(bounds);
      copy.correct({method});
      copy.normalize({start:bounds.start,end:null,percentile,defaultFilter:filter===undefined||filter?.mode==='default'});
      if(filter!==undefined&&filter?.mode!=='default')copy.setBandpassFilter(filter??{enabled:false});
    }
    if(artifactThreshold!==null)return {artifactRanges:amplitudeArtifactRanges(copy,artifactThreshold)};
    if(validateOnly)return {reports:[],plots:[]};
    const quality=qualityData(copy,{...bounds,percentile});
    const reports=quality.map(c=>({
      id:c.id,label:c.label,score:c.score,suggestions:c.suggestions.map(artifactReviewRange)
    }));
    const result={reports,plots:plots(copy,{stage:'slice-processed',limit:8000})};
    if(includeDetails){
      // Compact diagnostics for the exact same score, rather than fitting
      // again when a shield is clicked. No full-resolution arrays are kept.
      if(copy!==session)copy.eventSource=session.eventSource;
      result.qc={info:copy.info(),quality:quality.map(c=>({
        id:c.id,score:c.score,plots:c.plots,flagged:c.suggestions.map(artifactReviewRange),
        times:c.windows.map(w=>w.start/60),trend:c.windows.map(w=>w.score.value),breaks:c.windows.map(w=>w.newRun)
      })),norm:plots(copy,{stage:'norm',limit:1000,previewBins:4096,processed:true}),
      eventPreview:copy.eventPreview()};
    }
    return result;
  }

  // Detect excursions in the exact full-resolution displayed processed Z.
  // A single non-iterative pass on the trimmed, manually cleaned trace.
  // Pad two seconds on both sides, without crossing acquisition gaps.
  function amplitudeArtifactRanges(session,threshold) {
    if(!finite(threshold)||threshold<=0)throw Error('Artifact threshold must be a positive Z-score.');
    if(!session.norm)throw Error('Process the trace before detecting artifacts.');
    const d=session.data,time=d.TimeStamp_Sec_Original,rate=1/session.interval;
    const ids=qualityTiming(time,d.SpliceSegment,rate).ids;
    const values=session.channels.map(c=>d[session.col(c,filteredColumns(session.bandpass)[1])]??d[session.col(c,zColumns[1])]);
    const ranges=[];
    for(let a=0;a<time.length;){
      let b=a+1;while(b<time.length&&ids[b]===ids[a])b++;
      for(let i=a;i<b;i++){
        if(!values.some(v=>finite(v[i])&&Math.abs(v[i])>=threshold))continue;
        // A one-frame run has no interior span: exclude just that sample.
        const half=Math.min(2,session.interval/4);
        const start=b===a+1?Math.max(session.raw.TimeStamp_Sec[0],time[i]-half):Math.max(time[a],time[i]-2);
        const end=b===a+1?Math.min(session.raw.TimeStamp_Sec.at(-1),time[i]+half):Math.min(time[b-1],time[i]+2);
        if(!(end>start))continue;
        const prev=ranges.at(-1);
        if(prev&&prev.end>=start)prev.end=Math.max(prev.end,end);
        else ranges.push({start,end});
      }
      a=b;
    }
    return ranges;
  }

  async function findSliceArtifacts(session,{workflow={},threshold=15,...processing}={},fitInBackground){
    const plans=sliceWorkflowPlans(session,{...workflow,events:null,autoRanges:[]});
    if(plans[2].samples<6)throw Error('Not enough data to find artifacts.');
    const preview=await sliceStagePreview(session,{...processing,ranges:plans[2].ranges,forceRefit:true,artifactThreshold:threshold},fitInBackground);
    if(preview.error)throw Error(preview.error);
    return preview.artifactRanges;
  }

  async function resolveSliceWorkflow(session,{workflow={},...processing}={},fitInBackground){
    let plans=sliceWorkflowPlans(session,{...workflow,autoRanges:[]}),autoRanges=[];
    if(plans[1].samples<6)throw Error('Trim leaves fewer than six samples.');
    if(workflow.events&&!sliceEventGroups(session,workflow.events).eventCount)throw Error('No matching source events.');
    if(workflow.autoArtifact&&plans[2].samples>=6){
      autoRanges=await findSliceArtifacts(session,{...processing,workflow,threshold:workflow.autoArtifact.threshold??15},fitInBackground);
      plans=sliceWorkflowPlans(session,{...workflow,autoRanges});
    }
    if(plans[3].samples<6)throw Error(workflow.events?'No eligible event data in the retained window.':'Slice rules leave fewer than six samples.');
    return {ranges:plans[3].ranges,autoRanges};
  }

  // QC-only preview on the currently processed data. Selection is temporary:
  // raw clocks, fit, audit trail and analysis state are never changed.
  function sliceQC(session,{ranges=null,windowSeconds=120}={}) {
    const d=session.data,time=d.TimeStamp_Sec_Original,rate=1/session.interval;
    if(!finite(windowSeconds)||windowSeconds<60)throw Error('QC windows must be at least 60 seconds.');
    const timing=qualityTiming(time,d.SpliceSegment,rate);
    let blocks;
    if(ranges!==null){const clipped=ranges.map(r=>({...r,start:Math.max(time[0],r.start),end:Math.min(time.at(-1),r.end)})).filter(r=>r.start<r.end);
      blocks=ranges.some(r=>r.mode==='include')&&!clipped.some(r=>r.mode==='include')?[]:selectionBlocks(time,clipped);}
    else blocks=[[0,time.length]];
    // If requested include windows lie entirely outside the applied slice,
    // do not fall back to the full recording.
    if(ranges?.some(r=>r.mode==='include')&&!ranges.some(r=>r.mode==='include'&&r.end>time[0]&&r.start<time.at(-1)))blocks=[];
    const periods=[];
    for(const [a,b] of blocks){
      for(let i=a;i<b;){
        let j=i+1;while(j<b&&timing.ids[j]===timing.ids[i])j++;
        periods.push([i,j]);i=j;
      }
    }
    return session.channels.map(channel=>{
      const signal=d[session.col(channel,channels[0])],reference=d[session.col(channel,channels[1])];
      let processed=null;
      try{processed=qcProcessed(session,channel,session.referenceFit(channel));}catch{}
      const score=(a,b)=>retainedPeakQC(signal.subarray(a,b),reference.subarray(a,b),time.subarray(a,b),timing.ids.subarray(a,b),rate,processed?.subarray(a,b));
      const windows=[];
      for(const [a,b] of periods){
        let i=a;
        while(i<b){
          const stop=ranges!==null?b:Math.min(b,Math.max(i+1,bound(time,time[i]+windowSeconds)));
          const q=score(i,stop);
          windows.push({start:time[i],end:time[stop-1],value:q.value===null?null:Math.round(q.value),rawValue:q.value,
            duration:(stop-i)/rate,reason:q.reason??null,newRun:i===a});
          i=stop;
        }
      }
      const valid=windows.filter(w=>w.rawValue!==null);
      const assessed=valid.reduce((sum,w)=>sum+w.duration,0), duration=windows.reduce((sum,w)=>sum+w.duration,0);
      return {id:channel.id,label:channel.label,color:channel.colors.signal,windows,assessed,duration,
        value:assessed?Math.round(valid.reduce((sum,w)=>sum+w.rawValue*w.duration,0)/assessed):null};
    });
  }

  function qualityStats(values, reference, time, timing, rate, suggestions, motion, processed) {
    const { ids, missing } = timing;
    const n = values.length, work = values.slice();
    const mean = N.mean(values), sd = Math.sqrt(N.ss(values, mean) / n);
    let cube = 0, fourth = 0;
    if (sd) for (let i = 0; i < n; i++) {
      const z = (values[i] - mean) / sd;
      cube += z ** 3;
      fourth += z ** 4;
    }
    const skewness = sd ? cube / n : null, excessKurtosis = sd ? fourth / n - 3 : null;
    const p50 = N.medianInPlace(work), p01 = N.quantileInPlace(work, .01), p99 = N.quantileInPlace(work, .99);
    const tailRatio = p50 > p01 ? (p99 - p50) / (p50 - p01) : null;
    const radius = Math.max(1, Math.round(rate * 2.5));
    const bySegment = [], windows = [];
    const extreme=[];
    const waveform = {};
    const amplitude = qualityAmplitude(motion, time, ids, rate, radius, extreme, waveform);
    // Keep UV coverage precise: a corrected-only interval must not expand
    // the UV-flagged duration. Attach contained candidates to existing flags.
    suggestions=suggestions.map(range=>({...range}));
    for(const range of extreme) {
      const containing=suggestions.find(raw=>raw.start<=range.start&&raw.end>=range.end);
      if(containing) {
        containing.corrected=true;
        containing.extremeRatio=Math.max(containing.extremeRatio??0,range.extremeRatio);
      } else suggestions.push(range);
    }
    suggestions.sort((a,b)=>b.strength-a.strength);
    const size = Math.max(2, Math.round(300 * rate));
    const detrended = new Float64Array(n);
    const frozen = new Uint8Array(n);
    for (const [start, end] of segments(ids)) {
      const segmentValues = values.subarray(start, end), segmentTime = time.subarray(start, end);
      for (const samples of [values, reference]) {
        let first = start;
        for (let i = start + 1; i <= end; i++) {
          if (i < end && samples[i] === samples[first]) continue;
          if (time[i - 1] - time[first] >= 1) frozen.fill(1, first, i);
          first = i;
        }
      }
      const residual = qualityResidual(segmentValues, radius);
      detrended.set(residual, start);
      if (segmentValues.length < Math.max(5, Math.ceil(rate * 6))) continue;
      bySegment.push({ signal: segmentValues, residual, segmentTime });
      // Detrend once per retained run. Never join a partial bin across a cut or gap.
      for (let i = start; i + size <= end; i += size) {
        const stop = i + size;
        const block = detrended.subarray(i, stop);
        const skew = windowSkewness(block);
        const local = { signal: values.subarray(i, stop), segmentTime: time.subarray(i, stop), residual: block };
        const clock = qualityTiming(time.subarray(i, stop), ids.subarray(i, stop), rate);
        // Each block uses its own pairs from the same bleaching-corrected traces.
        const uv = motion?.uv.subarray(i, stop), fl = motion?.fl.subarray(i, stop);
        const r = uv && uv.some(value => value !== uv[0]) ? N.regression(uv, fl).r : null;
        const { score, metrics, guards } = qualityChecks([local], block, clock, rate, local.signal, reference.subarray(i, stop), r, amplitudeSummary(amplitude, i, stop));
        const localTime=time.subarray(i,stop);
        const localEvents=(amplitude??[]).filter(e=>e.index>=i&&e.index<stop).map(e=>({...e,index:e.index-i}));
        const localSuggestions=suggestions.filter(r=>r.end>=localTime[0]&&r.start<=localTime.at(-1));
        const legacy=applyArtifactDeduction(applyStability(score,[]),localTime,localSuggestions,localEvents);
        const diagnostics=integratedDiagnostics(local.signal,reference.subarray(i,stop),localTime,clock.ids,rate);
        windows.push({ start: time[i], end: time[stop - 1] + 1 / rate, newRun: i === start, skewness: skew,
          legacyScore:score.value, score:peakQCReport(local.signal,reference.subarray(i,stop),localTime,clock,rate,integratedQualityScore(metrics,guards,diagnostics,legacy),processed?.subarray(i,stop),false) });
      }
    }
    // Retain signed skewness for descriptive comparisons with earlier reports.
    const estimates = windows.map(w => w.skewness).filter(finite);
    const windowSkew = estimates.length ? N.median(estimates) : null;
    const preview = {};
    const checks = qualityChecks(bySegment, detrended, timing, rate, values, reference, motion?.fit.r, amplitudeSummary(amplitude, 0, n, preview), preview);
    const { transients, meanPeak, sizes, spectrum } = preview;
    const scatter = motion ? trace(motion.uv, motion.fl, 'Samples', '', 'markers', 1500) : null;
    const plots = { sizes, meanPeak, meanCorrectedPeak: waveform.meanCorrectedPeak ?? null, spectrum, amplitude: preview.amplitude ?? [], amplitudeCount: checks.metrics.transient_z_count,
      prominenceDistribution:{peaks:preview.correctedPeaks??null,dips:waveform.correctedDips??null,
        display:qualityPeakDisplay((amplitude??[]).map(e=>e.z),waveform.dipHeights??[])}, reference: scatter && {
      x: scatter.x, y: scatter.y, slope: motion.fit.slope, intercept: motion.fit.intercept
    }};
    if (scatter) plots.referenceTiming=referenceTiming(time,ids,rate,motion.uv,motion.fl,scatter.x.length);
    const frozenCount = frozen.reduce((total, value) => total + value, 0);
    const continuity = (n - frozenCount) / (n + missing);
    const local=motion && finite(motion.fit.r) && timing.irregular<=.05
      ? adaptiveNoise(motion.fl.map((v,i)=>v-(motion.fit.intercept+motion.fit.slope*motion.uv[i])),ids,rate)
      : {index:null,noisyFraction:null,coverage:0,timeline:[]};
    plots.adaptiveNoise={index:local.index,noisyFraction:local.noisyFraction,coverage:local.coverage,timeline:local.timeline};
    const metrics = {
      adaptive_noise_index:local.index, adaptive_noisy_fraction:local.noisyFraction, adaptive_noise_coverage:local.coverage,
      ...checks.metrics, window_skew: windowSkew, skewness, excess_kurtosis: excessKurtosis, tail_ratio: tailRatio, continuity,
      transient_asymmetry: transients.filtered[0].asymmetry
    };
    return {
      metrics, score: peakQCReport(values,reference,time,timing,rate,integratedQualityScore(metrics,checks.guards,integratedDiagnostics(values,reference,time,ids,rate),
        applyArtifactDeduction(applyStability(checks.score,windows.map(w=>({score:{value:w.legacyScore}}))),time,suggestions,amplitude)),processed), suggestions, windows, windowCount: estimates.length, missing, frozenCount, transients, plots,
      cutoff: checks.cutoff, percentiles: { p01, p50, p99 }
    };
  }

  const QC_PROTOCOL = SharedPeakQC.PROTOCOL;
  const LEGACY_QC_PROTOCOL = 'integrated-v1';
  const integratedFactors = [
    {key:'peak_dominance',label:'Peak dominance',weight:5,weak:0,strong:.15},
    {key:'low_fraction',label:'Power < 2 Hz',weight:40,weak:.50,strong:.90},
    {key:'reference_r',label:'Reference overlap',weight:15,weak:.85,strong:.05,magnitude:true},
    {key:'transient_z',label:'Peak prominence (Z)',weight:40,weak:1,strong:6}
  ];

  // Use raw acquisition values and the retained continuous runs. Neither a
  // cut nor a dropped frame can create a plateau or a lagged sample pair.
  function integratedDiagnostics(values, reference, time, ids, rate) {
    const runs = [...segments(ids)];
    function integrity(x) {
      let lo=Infinity,hi=-Infinity,low=0,high=0,frozen=0;
      for(const v of x){lo=Math.min(lo,v);hi=Math.max(hi,v);}
      for(const v of x){low+=+(v===lo);high+=+(v===hi);}
      for(const [a,b] of runs) {
        let first=a;
        for(let i=a+1;i<=b;i++){
          if(i<b&&x[i]===x[first])continue;
          if(time[i-1]-time[first]>=.5-1e-9)frozen+=i-first;
          first=i;
        }
      }
      return {rail:Math.max(low,high)/x.length, plateau:frozen/x.length};
    }
    const fluorescence=integrity(values), uv=integrity(reference);
    const rawFraction=Math.max(fluorescence.rail,fluorescence.plateau,uv.rail,uv.plateau);
    const stride=Math.max(1,Math.round(rate/4)), hz=rate/stride;
    const rad=Math.round(15*hz), width=Math.round(60*hz), lagMax=Math.round(3*hz);
    const blocks=[], local=[];
    if(rate>=5)for(const [start,stop] of runs) {
      if(stop-start<Math.ceil(6*rate))continue;
      const a=[],b=[];
      for(let i=start;i<stop;i+=stride){a.push(values[i]);b.push(reference[i]);}
      const x=qualityResidual(a,rad), y=qualityResidual(b,rad);
      blocks.push({x,y});
      // Match the validation protocol: skip the first minute and leave at
      // least half a minute at the end, in each uninterrupted segment.
      for(let i=width;i+width<x.length-width/2;i+=width)
        local.push({x:x.subarray(i,i+width),y:y.subarray(i,i+width)});
    }
    function corr(parts,lag=0,square=false) {
      let k=0,sx=0,sy=0,xx=0,yy=0,xy=0,mu=0;
      if(square){
        for(const {y} of parts)for(const v of y){mu+=v;k++;}
        mu=k?mu/k:0;k=0;
      }
      for(const {x,y} of parts)for(let i=Math.max(0,-lag),end=Math.min(x.length,y.length-lag);i<end;i++){
        const a=x[i],u=y[i+lag],b=square?(u-mu)**2:u;
        sx+=a;sy+=b;xx+=a*a;yy+=b*b;xy+=a*b;k++;
      }
      if(k<3)return null;
      const den=Math.sqrt(Math.max(0,xx-sx*sx/k)*Math.max(0,yy-sy*sy/k));
      return den?Math.min(1,Math.abs((xy-sx*sy/k)/den)):0;
    }
    function coupling(parts){
      const zero=corr(parts), nonlinear=corr(parts,0,true);
      let lagged=zero;
      if(zero!==null)for(let lag=-lagMax;lag<=lagMax;lag++)if(lag)lagged=Math.max(lagged,corr(parts,lag)??0);
      return {zero,lagged,nonlinear,lagFlag:zero!==null&&lagged>=.65&&lagged-zero>=.15,
        nonlinearFlag:zero!==null&&nonlinear>=.5&&nonlinear-zero>=.15};
    }
    const global=coupling(blocks), windows=local.map(b=>coupling([b]));
    const amplitudes=local.map(({x})=>Math.sqrt(N.ss(x,N.mean(x))/Math.max(1,x.length-1))).sort((a,b)=>a-b);
    const fraction=key=>windows.length?windows.filter(w=>w[key]).length/windows.length:null;
    const localLagFraction=fraction('lagFlag'), localNonlinearFraction=fraction('nonlinearFlag');
    return {rawFraction,fluorescence,uv,global,windowCount:windows.length,
      localLagFraction,localNonlinearFraction,
      amplitudeRatio:amplitudes.length?N.quantile(amplitudes,.1)/Math.max(N.quantile(amplitudes,.9),1e-9):null};
  }

  function integratedQualityScore(metrics, guards, diagnostics, legacy) {
    const factors=integratedFactors.map(f=>{
      const value=metrics[f.key], measure=f.magnitude?Math.abs(value):value;
      return {...f,value,points:finite(value)?f.weight*Math.max(0,Math.min(1,(measure-f.weak)/(f.strong-f.weak))):null};
    });
    const {rate,seconds,irregular,flat,flatReference}=guards;
    const {stability,artifact}=legacy;
    const caps=[];
    const raw=diagnostics.rawFraction>=.01;
    const coupling=Math.abs(metrics.reference_r)>=.8||diagnostics.global.lagFlag||diagnostics.global.nonlinearFlag||
      diagnostics.localLagFraction>=.2||diagnostics.localNonlinearFraction>=.2;
    const local=(diagnostics.amplitudeRatio!==null&&diagnostics.amplitudeRatio<=.15)||stability.deduction>=5;
    const burden=artifact.deduction>=5;
    for(const [flag,reason,limit] of [[raw,'Raw integrity',59],[coupling,'Reference coupling',49],
      [local,'Local instability',49],[burden,'Artifacts',59]])if(flag)caps.push({reason,limit});
    const report={protocol:LEGACY_QC_PROTOCOL,factors,stability,artifact,diagnostics,caps,decay_rise:metrics.decay_rise,legacyValue:legacy.value};
    const unscored=reason=>({...report,value:null,base:null,label:'Unscored',reason,losses:[]});
    if(flat)return {...report,value:0,base:0,label:'Poor',reason:'Fluorescence is flat throughout the recording.',losses:[{reason:'Flat signal',points:100}]};
    if(flatReference)return unscored('The reference is flat. Check the reference channel.');
    if(!finite(metrics.reference_r))return unscored('Reference fit unavailable. Check the bleaching fit and the reference channel.');
    if(rate<5)return unscored('The fast-noise check needs at least 5 Hz sampling.');
    if(seconds<30)return unscored('Need 30 s of data in continuous segments of at least 6 s.');
    if(irregular>.05)return unscored('Uneven timestamps make the noise estimate unreliable.');
    if(metrics.scored_peaks<5)return unscored('Fewer than five upward peaks stood out from the background.');
    if(metrics.shape_peaks<5)return unscored('Need five peaks of at least 1.5 SD with a measurable rise and fall at half height.');
    if(factors.some(f=>f.points===null))return unscored('Too little variation to estimate all four measures.');
    const base=Math.round(factors.reduce((s,f)=>s+f.points,0));
    const value=Math.min(base,...caps.map(c=>c.limit));
    const names={peak_dominance:'Peak dominance',low_fraction:'Fast noise',reference_r:'Reference overlap',transient_z:'Small peaks'};
    // Round only the total. Display factor deficits to one decimal, and the
    // cap reduction separately, rather than charging several overlapping caps.
    const losses=factors.map(f=>({reason:names[f.key],points:Math.round((f.weight-f.points)*10)/10})).filter(f=>f.points>0);
    if(value<base)losses.push({reason:'QC cap',points:base-value});
    losses.sort((a,b)=>b.points-a.points);
    return {...report,base,value,label:qualityLevel(value),losses};
  }

  // Legacy five-factor score, retained solely for the calibrated stability diagnostic.
  const qualityFactors = [
    { key: 'peak_dominance', label: 'Peak dominance', weight: 20, weak: 0, strong: .15 },
    { key: 'low_fraction', label: 'Power < 2 Hz', weight: 20, weak: .50, strong: .90 },
    { key: 'decay_rise', label: 'Decay / rise', weight: 20, weak: 1, strong: 1.20 },
    { key: 'reference_r', label: 'Reference overlap', weight: 20, weak: .85, strong: .05, magnitude: true },
    { key: 'transient_z', label: 'Peak prominence (Z)', weight: 20, weak: 1, strong: 6 }
  ];

  function qualityScore(metrics, { rate, seconds, irregular, flat, flatReference }) {
    const factors = qualityFactors.map(factor => {
      const { key, strong, weak, weight } = factor;
      const value = metrics[key];
      const measure = factor.magnitude ? Math.abs(value) : value;
      const fraction = finite(value) ? Math.max(0, Math.min(1, (measure - weak) / (strong - weak))) : null;
      // Compare the measured overlap before rounding so 0.05 cannot earn full credit.
      const maximum = factor.magnitude && measure >= strong ? weight - 1 : weight;
      const points = fraction === null ? null : Math.min(maximum, Math.round(fraction * weight));
      return { ...factor, value, points };
    });
    const unscored = reason => ({ value: null, label: 'Unscored', reason, factors });
    if (flat) return { value: 0, label: 'Poor', reason: 'Fluorescence is flat throughout the recording.', factors };
    if (flatReference) return unscored('The reference is flat. Check the reference channel.');
    if (!finite(metrics.reference_r)) return unscored('Reference fit unavailable. Check the bleaching fit and the reference channel.');
    if (rate < 5) return unscored('The fast-noise check needs at least 5 Hz sampling.');
    if (seconds < 30) return unscored('Need 30 s of data in continuous segments of at least 6 s.');
    if (irregular > .05) return unscored('Uneven timestamps make the noise estimate unreliable.');
    if (metrics.scored_peaks < 5) return unscored('Fewer than five upward peaks stood out from the background.');
    if (metrics.shape_peaks < 5) return unscored('Need five peaks of at least 1.5 SD with a measurable rise and fall at half height.');
    if (!finite(metrics.transient_z)) return unscored('Corrected baseline variation is unavailable.');
    if (factors.some(factor => factor.points === null)) return unscored('Too little variation to estimate all measures.');

    let value = factors.reduce((sum, factor) => sum + factor.points, 0);
    // Large shared changes can resemble strong transients before motion correction.
    const capped = Math.abs(metrics.reference_r) >= .8 && value > 69;
    if (capped) value = 69;
    return { value, label: qualityLevel(value), factors, capped };
  }

  function qualityLevel(value) {
    return value >= 80 ? 'Strong' : value >= 50 ? 'Review' : 'Poor';
  }

  // Compare independent, complete five-minute scores only. A constant
  // recording never gains points, and missing blocks are never scored as zero.
  function applyStability(score, windows) {
    const scores = windows.map(w => w.score.value).filter(finite).sort((a, b) => a - b);
    const valid = scores.length, base = score.value;
    const eligible = valid >= 3 && base !== null;
    // Window scores are integers. Round away floating point noise at half-point ties.
    const spread = eligible ? Math.round((N.quantile(scores, .9) - N.quantile(scores, .1)) * 10) / 10 : null;
    const deduction = eligible ? Math.min(base, 10, Math.max(0, Math.round((spread - 10) / 5))) : 0;
    const value = base === null ? null : base - deduction;
    const stability = { valid, total: windows.length, spread, base, deduction };
    return { ...score, value, label: value === null ? score.label : qualityLevel(value), stability };
  }


  // Measure the union of flagged retained samples, never wall-clock gaps
  // or excluded samples. Corrected peaks are the same events used for peak Z.
  // Reference flags are conservative, padded artifact intervals, not all UV peaks.
  function artifactCoverage(time, suggestions) {
    const merge = ranges => {
      const sorted = ranges.map(({start,end}) => windowBounds(time,start,end))
        .filter(([first,stop]) => stop > first).sort((a,b) => a[0]-b[0]);
      const union = [];
      for (const [first,stop] of sorted) {
        const last = union.at(-1);
        if (last && first <= last[1]) last[1] = Math.max(last[1],stop);
        else union.push([first,stop]);
      }
      return union;
    };
    const all = merge(suggestions), reference = merge(suggestions.filter(s => s.reference));
    const fraction = ranges => ranges.reduce((n,[first,stop]) => n+stop-first,0)/time.length;
    return { flaggedFraction: fraction(all), referenceFraction: fraction(reference), reference };
  }

  function applyArtifactDeduction(score, time, suggestions, events) {
    const { flaggedFraction, referenceFraction, reference } = artifactCoverage(time,suggestions);
    let coincident = 0, next = 0;
    for (const {index} of events ?? []) {
      while (next < reference.length && reference[next][1] <= index) next++;
      if (next < reference.length && reference[next][0] <= index) coincident++;
    }
    const peaks = events?.length ?? 0;
    const coincidence = peaks >= 5 ? coincident / peaks : null;
    // Approximate uniform-time chance overlap. Do not double-charge events
    // and their flagged duration; use the larger of the two deductions.
    const excess = coincidence === null || referenceFraction >= 1 ? null :
      Math.max(0,(coincidence-referenceFraction)/(1-referenceFraction));
    const points = (value,free,full) => value === null ? 0 :
      Math.round(10*Math.max(0,Math.min(1,(value-free)/(full-free))));
    const burdenPoints = points(flaggedFraction,.005,.05);
    const coincidencePoints = points(excess,.05,.40);
    // Even one extreme excursion should cost points in a long recording.
    // Use the worst corrected outlier; do not add it to burden/UV penalties.
    const extremeRatio=suggestions.reduce((max,r)=>Math.max(max,r.extremeRatio??0),0);
    const extremePoints=extremeRatio>=4?Math.min(10,Math.round(2+.75*(extremeRatio-4))):0;
    const base = score.value;
    const deduction = base === null ? 0 : Math.min(base,Math.max(burdenPoints,coincidencePoints,extremePoints));
    const value = base === null ? null : base-deduction;
    // Identify the intervals that contributed to the winning deduction.
    // Overlapping intervals still count only once in the actual score.
    const extremePenalty=extremePoints>0&&extremePoints>=Math.max(burdenPoints,coincidencePoints);
    const uvPenalty = !extremePenalty&&coincidencePoints > burdenPoints;
    const contributing = deduction ? suggestions.flatMap(range => {
      if (uvPenalty && !range.reference) return [];
      if (extremePenalty && !range.corrected) return [];
      const [first,stop] = windowBounds(time,range.start,range.end);
      if (stop <= first) return [];
      const count = uvPenalty ? bound(events,stop,false,'index')-bound(events,first,false,'index') : 0;
      if (uvPenalty && !count) return [];
      return [{start:range.start,end:range.end,reference:!!range.reference,
        fluorescence:!!range.fluorescence,corrected:!!range.corrected,extremeRatio:range.extremeRatio,peaks:count,samples:stop-first}];
    }).sort((a,b)=> (extremePenalty?b.extremeRatio-a.extremeRatio:uvPenalty?b.peaks-a.peaks:b.samples-a.samples)||a.start-b.start) : [];
    const artifact = { base, deduction, flaggedFraction, referenceFraction, peaks, coincident,
      coincidence, excess, burdenPoints, coincidencePoints, extremePoints, extremeRatio,
      contributingCount:contributing.length, contributors:contributing.slice(0,2) };
    const labels = {transient_z:'Small peaks',decay_rise:'Rise/decay shape',peak_dominance:'Peak dominance',
      low_fraction:'Fast noise',reference_r:'Reference overlap'};
    const losses = [];
    if (value !== null) {
      if (score.reason && score.value === 0) losses.push({ reason:'Flat signal', points:100 });
      else {
        for (const f of score.factors) if (f.points < f.weight) {
          losses.push({ reason:labels[f.key], points:f.weight-f.points });
        }
        const cap = score.factors.reduce((sum,f) => sum+f.points,0)-score.stability.base;
        if (cap > 0) losses.push({reason:'Reference cap',points:cap});
        if (score.stability.deduction) losses.push({reason:'Instability',points:score.stability.deduction});
        if (deduction) losses.push({reason:extremePenalty?'Extreme excursion':uvPenalty?'UV peak overlap':'Flagged artifacts',points:deduction});
      }
      losses.sort((a,b)=>b.points-a.points);
    }
    return {...score, value, label:value===null?score.label:qualityLevel(value), artifact, losses};
  }

  function qualityHistogram(signal, { p01, p50, p99 }, bins = 60) {
    let extent = 0;
    for (const value of signal) extent = Math.max(extent, Math.abs(value - p50));
    extent ||= 0.5;
    const width = 2 * extent / bins;
    const counts = new Array(bins).fill(0);
    for (const value of signal) {
      const bin = Math.floor((value - p50 + extent) / width);
      counts[Math.min(bins - 1, Math.max(0, bin))]++;
    }
    return {
      x: counts.map((_, i) => (i + .5) * width - extent),
      percent: counts.map(count => count / signal.length * 100),
      lower: p01 - p50, upper: p99 - p50, extent
    };
  }

  function spectralData(session, args) {
    return session.spectralData(args);
  }

  // QC can be the first tab opened. Preview the same processed Z-score
  // without publishing processing results or modifying the recording.
  function qualityTrace(session, channel, motion, timing, percentile) {
    if (!motion || !finite(motion.fit.r)) return null;
    const d = session.data;
    let z = d[session.col(channel, zColumns[1])];
    if (!z) {
      const { intercept, slope } = motion.fit;
      const y = d[session.col(channel, 'CorrectedFluorescence')] ??
        motion.fl.map((v, i) => v - (intercept + slope * motion.uv[i]));
      const { mean, sd } = baselineStats(y, d.TimeStamp_Sec, null, null, percentile);
      if (!finite(sd) || sd <= 0) return null;
      z = new Float64Array(y.length);
      for (let i = 0; i < y.length; i++) z[i] = (y[i] - mean) / sd;
    }
    if(session.bandpass)z=d[session.col(channel,bandpassColumns[1])]??z;
    else{
      const {low,high}=qcFilter(session);
      if(low!==null||high!==null)z=bandpassSeries(z,d.SpliceSegment,1/session.interval,low,high).values;
    }
    return {
      time: d.TimeStamp_Sec_Original.slice(), z: z.slice(), runs: timing.ids,
      ...(session.motionModels ? {method:"lowess"} : {}), percentile: session.norm?.percentile ?? percentile
    };
  }


  // QC depends on fitting, motion correction and the active filter. Peak
  // thresholds and constant Z normalization do not affect the numerical score.
  function qcFilter(session) {
    const filter=session.bandpass ?? session.settings.bandpass_filter;
    if(filter)return {low:filter.low,high:filter.high};
    if(!session.norm&&!session.settings.photometry_filter&&1/session.interval>4&&session.samplingJitter()<=.02)
      return {low:null,high:2};
    return {low:null,high:null};
  }

  function qualityKey(session, args) {
    const time = session.data.TimeStamp_Sec;
    const fit = session.settings.fit ?? args, norm = session.norm;
    const [lo, hi] = windowBounds(time, fit.start === undefined ? 0 : fit.start, fit.end);
    const [first, stop] = windowBounds(time, norm?.start, norm?.end);
    const percentile = norm?.percentile ?? (args.percentile === undefined ? 25 : args.percentile);
    return { lo, hi, method: fitMethod(fit.fitMethod), first, stop, percentile,
      lowess:!!session.motionModels, parameters:JSON.stringify(session.settings.fit?.parameters??null), filter:JSON.stringify(qcFilter(session)), includeTrace: !!args.includeTrace };
  }

  const qcKeyFields=['lo','hi','method','lowess','parameters','filter'];
  function sameQualityKey(cached,key) {
    return !!cached&&qcKeyFields.every(k=>cached[k]===key[k]);
  }
  function hasQuality(cached, key) {
    return sameQualityKey(cached,key) &&
      (!key.includeTrace || (cached.includeTrace && cached.first===key.first && cached.stop===key.stop && cached.percentile===key.percentile));
  }

  // Batch.open has already checked the immutable recording, cuts, fit window
  // and exact fitted coefficients. Seed diagnostics only: the interactive
  // corrected trace is reconstructed for the current baseline on demand.
  function restoreQualityReports(session, { reports, key }) {
    if (typeof structuredClone !== 'function' || !session.fit || !session.norm || !sameQualityKey(key,qualityKey(session,{})) || !Array.isArray(reports) ||
        reports.length !== session.channels.length ||
        !reports.every((r, i) => r?.id === session.channels[i].id &&
          r.metrics && Object.hasOwn(r.metrics,"adaptive_noise_index") && r.score?.protocol === QC_PROTOCOL && Object.hasOwn(r.score,"peakFeatures") && (r.score.value===null||r.score.peakFeatures?.waveforms) && r.score?.artifact && Array.isArray(r.score.losses) && r.plots && Array.isArray(r.windows) && r.windows.every(w=>w.score?.protocol===QC_PROTOCOL) && !r.corrected)) return false;
    session.qualityCache={...qualityKey(session,{}),reports:structuredClone(reports)};
    return true;
  }

  // Acquisition metadata is advisory, not part of the cached numerical QC.
  // Re-evaluate it on every report so attaching Events.csv clears the flag.
  function eventReviewFlag(session, report) {
    if (!session.settings.event_warning) return report;
    const flag = {key:'missing_events', label:'Missing Events.csv',
      detail:session.settings.event_source === 'embedded'
        ? 'Embedded event timing is approximate.' : 'No event source available.'};
    const review = report.score.review ?? {};
    return {...report, score:{...report.score, review:{...review, flags:[...(review.flags ?? []),flag]}}};
  }

  function qualityData(session, args) {
    if (!session.data) throw Error('Load photometry first.');
    const key = qualityKey(session, args);
    if (!hasQuality(session.qualityCache, key)) {
      // Recompute after any change to the actual processed signal.
      const previous=sameQualityKey(session.qualityCache,key)?session.qualityCache.reports:null;
      const reports = computeQuality(session, args, previous);
      if (typeof structuredClone !== 'function') return reports.map(report => eventReviewFlag(session,report));
      session.qualityCache = { reports, ...key };
    }
    // Keep callers from altering cached scores or sample buffers. Channel
    // names and colors can change independently of the numerical results.
    return session.qualityCache.reports.map(({ corrected, ...report }, i) => {
      const channel = session.channels[i];
      report.label = channel.label;
      report.signal_color = channel.colors.signal;
      if (key.includeTrace) report.corrected = corrected;
      return eventReviewFlag(session,structuredClone(report));
    });
  }

  function qcProcessed(session, channel, motion) {
    if(!motion||!finite(motion.fit.r))return null;
    const d=session.data, rate=1/session.interval;
    const {intercept,slope}=motion.fit;
    const corrected=d[session.col(channel,'CorrectedFluorescence')] ?? motion.fl.map((v,i)=>v-(intercept+slope*motion.uv[i]));
    const filter=qcFilter(session);
    if(filter&&(filter.low!==null||filter.high!==null))return bandpassSeries(corrected,d.SpliceSegment,rate,filter.low,filter.high).values;
    return corrected;
  }

  function computeQuality(session, { includeTrace = false, percentile = 25, ...fitWindow }, previous) {
    if (!session.data || !session.channels.length) throw Error('Load photometry first.');
    const d = session.data, time = d.TimeStamp_Sec, ids = d.SpliceSegment, rate = 1 / session.interval;
    const timing = qualityTiming(time, ids, rate);
    const output = [];
    for (const channel of session.channels) {
      const signal = d[session.col(channel, channels[0])];
      const reference = d[session.col(channel, channels[1])];
      let motion = null;
      if (signal.some(x => x !== signal[0]) && reference.some(x => x !== reference[0])) {
        try {
          motion = session.referenceFit(channel, fitWindow);
        } catch (error) {
          // A failed fit leaves this channel unscored. Its other diagnostic
          // plots and other channels must still be available for review.
          if (!/fit requires|Fit window|Optimal parameters|linear regression/.test(error.message)) throw error;
        }
      }
      if (previous) {
        output.push({ ...previous[output.length], corrected: qualityTrace(session, channel, motion, timing, percentile) });
        continue;
      }
      const summary = qualityStats(signal, reference, d.TimeStamp_Sec_Original, timing, rate, channelArtifacts(session, channel, d, timing).suggestions, motion, qcProcessed(session,channel,motion));
      output.push({
        id: channel.id, label: channel.label, wave: channel.wave, signal_color: channel.colors.signal,
        metrics: summary.metrics, score: summary.score, cutoff: summary.cutoff,
        suggestions: summary.suggestions, window_count: summary.windowCount, windows: summary.windows,
        missing: summary.missing, frozen: summary.frozenCount,
        histogram: qualityHistogram(signal, summary.percentiles),
        transients: summary.transients, plots: summary.plots,
        ...(includeTrace ? { corrected: qualityTrace(session, channel, motion, timing, percentile) } : {})
      });
    }
    return output;
  }

  function createEngine({ fitInBackground } = {}) {
    const session = new Session();
    const operations = {
      classify_csv: classifyCSV,
      duplicate_fingerprint: duplicateFingerprint,
      load: args => session.load(args),
      load_tracking: args => session.loadTracking(args),
      set_channels: args => session.setChannels(args),
      load_events: args => session.loadEvents(args),
      event_summary: args => session.eventSummary(args),
      define_events: args => session.defineEvents(args),
      event_overlay: args => session.eventOverlay(args),
      event_preview: args => session.eventPreview(args),
      events_csv: () => session.eventsCSV(),
      event_measures: () => eventMeasures.map(({ id, label, kinds, compare = false }) => ({ id, label, kinds, compare })),
      perievent: args => session.perieventAnalysis(args),
      perievent_result: args => session.perieventResult(args),
      perievent_csv: args => session.perieventCSV(args),
      preview_slice: args => session.previewSlice(args),
      slice_event_groups: args => sliceEventGroups(session,args),
      slice_qc: args => sliceQC(session,args),
      slice_workflow_plans: workflow => sliceWorkflowPlans(session,workflow),
      slice_stage_preview: args => sliceStagePreview(session,args,fitInBackground),
      find_slice_artifacts: args => findSliceArtifacts(session,args,fitInBackground),
      slice_amplitude_artifacts: ({threshold}) => amplitudeArtifactRanges(session,threshold),
      resolve_slice_workflow: args => resolveSliceWorkflow(session,args,fitInBackground),
      set_slice: args => session.setSlice(args),
      splice: args => session.splice(args),
      reset: () => session.reset(),
      clear_processing: ({ stage }) => session.clearProcessing(stage),
      prepare_fits: args => session.prepareFits(args, fitInBackground),
      restore_fit_parameters: args => session.restoreFitParameters(args),
      fit: args => session.debleach(args),
      motion: args => session.correct(args),
      norm: args => session.normalize(args),
      tracking: args => session.speed(args),
      preview_tracking_review: args => session.previewTrackingReview(args),
      apply_tracking_review: args => session.applyTrackingReview(args),
      reset_tracking_review: () => session.resetTrackingReview(),
      tracking_review_csv: args => session.trackingReviewCSV(args),
      define_movement: args => session.defineMovement(args),
      clear_movement: () => session.settings.tracking_review ? session.clearMovement() : session.clearTracking(),
      movement_preview: () => session.movementPreview(),
      movement_speed: args => session.movementSpeed(args),
      bouts_csv: () => session.boutsCSV(),
      raw_artifact_cache: () => rawArtifactCache(session),
      restore_raw_artifacts: args => restoreRawArtifacts(session, args),
      restore_quality_reports: args => restoreQualityReports(session, args),
      quality_cache: () => {
        const cache=session.qualityCache;
        if(!cache||!sameQualityKey(cache,qualityKey(session,{})))return null;
        return {key:Object.fromEntries(qcKeyFields.map(k=>[k,cache[k]])),
          reports:structuredClone(cache.reports.map(({corrected,...report})=>report))};
      },
      quality_data: args => qualityData(session, args),
      spectral_data: args => spectralData(session,args),
      set_bandpass_filter: args => session.setBandpassFilter(args),
      set_default_photometry_filter: () => session.setDefaultPhotometryFilter(),
      peaks: args => session.detect(args),
      plots: args => plots(session, args),
      peak_summary_plots: () => plots(session, { stage: 'peaks', summaryOnly: true }),
      info: () => session.info(),
      export: args => session.exportCSV(args),
      peak_csv: () => session.peakCSV(),
      audit: () => session.audit(),
      log: () => session.log
    };
    return (action, args = {}) => operations[action](args);
  }

  // Add a conservative four-second margin to the original suggested interval,
  // clipped to the same uninterrupted retained run. Detection and scoring
  // continue to use the original artifact bounds.
  function artifactReviewRange(range) {
    return {...range,start:Math.max(range.viewStart,range.start-4),end:Math.min(range.viewEnd,range.end+4)};
  }

  root.FPVizEngine = { TechnicalQC, PeakQC: SharedPeakQC, qualityPeakDisplay, adaptiveNoise, trackingCleanupDefaults, artifactReviewRange, createEngine, positionDensity, trackingDensityBands, traceLimits, traceRange, artifactMask, amplitudeEnvelope, applyArtifactDeduction, correctedArtifactSuggestions, integratedDiagnostics, integratedQualityScore };
  if (typeof module !== 'undefined') module.exports = root.FPVizEngine;
})(globalThis);





