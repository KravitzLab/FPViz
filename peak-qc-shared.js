'use strict';
// Shared post-processing Peak QC implementation. Keep this file byte-identical
// in FPX and FPViz. Each app supplies acquired channels and its final trace.
(function(root){
const N=typeof module!=='undefined'?require('./numerics.js'):root.FPVizNumerics;
const TechnicalQC=(()=>{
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
function features(y,x){
 const ly=med(y),lx=med(x);if(!(ly>0&&lx>0))throw Error('Nonpositive fluorescence baseline in retained recording');
 const d=diff(y),quiet=Float64Array.from({length:d.length-4},(_,i)=>(Math.abs(d[i])+Math.abs(d[i+4]))/2),cut=quant(quiet,.25),selected=[];
 for(let i=0;i<quiet.length;i++)if(quiet[i]<=cut)selected.push(d[i+2]);
 const noise=mad(selected)/Math.SQRT2/ly,lp=N.butterworth(2,1.6,5);
 const fl=detrend(N.zeroPhase(y,lp).map(v=>v/ly)),fr=detrend(N.zeroPhase(x,lp).map(v=>v/lx));
 const refamp=quant(fr.map(Math.abs),.95),dx=diff(fl),dr=diff(fr),refCut=quant(dr.map(Math.abs),.85),signalCut=quant(dx.map(Math.abs),.85),indices=[];
 for(let i=6;i<dr.length-6;i++)if(Math.abs(dr[i])>=refCut&&Math.abs(dr[i])>1e-12)indices.push(i);
 let coinc=0;
 if(indices.length>=10)for(let lag=-3;lag<=3;lag++){let hits=0;for(const i of indices)if(Math.abs(dx[i+lag])>=signalCut)hits++;coinc=Math.max(coinc,Math.max(0,(hits/indices.length-.15)/.85));}
 return {noise,refamp,coinc};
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
 if(!(record.rate>=4.995&&record.rate<=1000))return {...result,reason:'Requires 5–1000 Hz input; validated primarily at 5–20 Hz'};
 const duration=record.t.at(-1)-record.t[0];if(!(duration>=59.5))return {...result,reason:'At least 60 seconds of continuous paired samples required'};
 if(record.y.every(v=>v===record.y[0])||record.x.every(v=>v===record.x[0]))return {...result,reason:'Constant channel in retained continuous segment'};
 if(duration<179.5)warnings.push('Less than 3 minutes; provisional estimate');
 try{
  const y=resample5(record.y,record.rate),x=resample5(record.x,record.rate),f=features(y,x);
  const penalties=[50*f.noise/(f.noise+ANCHORS.noise),30*clamp(Math.log10(Math.max(f.refamp,1e-12)/ANCHORS.referenceLow)/Math.log10(ANCHORS.referenceHigh/ANCHORS.referenceLow)),20*clamp((f.coinc-ANCHORS.coincidenceLow)/(ANCHORS.coincidenceHigh-ANCHORS.coincidenceLow))];
  const values=[f.noise,f.refamp,f.coinc],labels=['Quiet-pair noise','Reference activity','Signal/reference coincidence'],max=[50,30,20];
  if(!penalties.every(Number.isFinite))throw Error('Nonfinite QC estimate');
  const components=labels.map((name,i)=>({name,max:max[i],points:max[i]-penalties[i],risk:penalties[i]/max[i],raw:values[i]}));
  return {...result,components,value:100*(1-Math.sqrt(components.reduce((s,c)=>s+c.max/100*c.risk**2,0))),additiveValue:100-penalties.reduce((s,v)=>s+v,0),duration};
 }catch(e){return {...result,reason:e.message};}
}

return {inspect,score,resample5};
})();
const PROTOCOL='peak-quality-workflow-70-30-v1',clamp=x=>Math.max(0,Math.min(1,x));
const med=x=>N.quantileInPlace(Float64Array.from(x),.5);
const quant=(x,p)=>N.quantileInPlace(Float64Array.from(x),p);
function detrend(x){
 const n=x.length,half=75,at=i=>x[i<0?-i-1:i>=n?2*n-i-1:i];let sum=0;
 for(let i=-half;i<=half;i++)sum+=at(i);
 return Float64Array.from(x,(v,i)=>{const y=v-sum/151;sum+=at(i+half+1)-at(i-half);return y;});
}
function excursions(z,k){
 const center=med(z),peaks=[];
 for(const [i,p] of N.findPeaks(z,0,z.length,1e-12)){
  if(i<15||i+15>=z.length)continue;
  const h=Math.min(p,z[i]-center,z[i]-med(z.subarray(i-15,i)),z[i]-med(z.subarray(i+1,i+16)));
  if(h<1e-12)continue;
  const cut=z[i]-.5*h;let l=i-1,r=i+1,ratio=null;
  while(l>=i-15&&z[l]>cut)l--;
  while(r<=i+15&&z[r]>cut)r++;
  if(l>=i-15&&r<=i+15){
   const rise=i-(l+(cut-z[l])/Math.max(z[l+1]-z[l],1e-15)),decay=r-1+(z[r-1]-cut)/Math.max(z[r-1]-z[r],1e-15)-i;
   if(rise>0&&decay>0)ratio=decay/rise;
  }
  peaks.push({h,ratio,i});
 }
 const top=peaks.sort((a,b)=>b.h-a.h||(b.ratio??0)-(a.ratio??0)).slice(0,k);
 const heights=Float64Array.from({length:k},(_,i)=>top[i]?.h||0);
 return {height:med(heights),top};
}
function quietNoise(y){
 const d=Float64Array.from({length:y.length-1},(_,i)=>y[i+1]-y[i]);
 const flank=Float64Array.from({length:d.length-4},(_,i)=>(Math.abs(d[i])+Math.abs(d[i+4]))/2),cut=quant(flank,.25);
 const selected=[];for(let i=0;i<flank.length;i++)if(flank[i]<=cut)selected.push(d[i+2]);
 const middle=med(selected);return 1.4826*med(selected.map(v=>Math.abs(v-middle)))/Math.SQRT2;
}
function peakFeatures(z,noise,display){
 const count=z.length/90,floor=Math.floor(count),k=Math.max(5,count-floor===.5?floor+floor%2:Math.round(count));
 const pos=excursions(z,k),neg=excursions(z.map(v=>-v),k);
 const ratios=pos.top.map(p=>p.ratio).filter(v=>v!==null);
 const ratio=ratios.length>=5?Math.exp(med(ratios.map(Math.log))):null;
 const excess=Math.max(0,pos.height-neg.height)/Math.max(noise,1e-12);
 const shape=ratio===null?0:clamp(Math.log(ratio)/Math.log(1.2));
 // Display the median of the exact ranked excursions. Align the extremum at
 // t=0 and subtract its local excursion floor (peak height minus scored h).
 // Pad missing ranks with zeros, just as the scalar amplitude estimator does.
 // Only 31 points per sign are kept; window scores do not store waveforms.
 const waveforms=display?(()=>{
  const medianWave=(v,top,sign)=>{
   const work=new Float64Array(k);
   return Array.from({length:31},(_,j)=>{
    work.fill(0);
    for(let i=0;i<top.length;i++){const p=top[i];work[i]=v[p.i+j-15]-v[p.i]+p.h;}
    return sign*N.quantileInPlace(work,.5);
   });
  };
  return {time:Array.from({length:31},(_,i)=>(i-15)/5),
   positive:medianWave(z,pos.top,1),negative:medianWave(z.map(v=>-v),neg.top,-1),
   positiveCount:pos.top.length,negativeCount:neg.top.length};
 })():null;

 return {positive:pos.height,negative:neg.height,noise,excess,ratio,shape,shapeCount:ratios.length,k,...(display?{waveforms,positiveHeights:pos.top.slice(0,300).map(p=>p.h),negativeHeights:neg.top.slice(0,300).map(p=>p.h)}:{}),peakQuality:100*clamp(excess/6)*(.8+.2*shape)};
}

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
    const runs = [values];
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

  function qualityResidual(values, radius) {
    const n = values.length, prefix = new Float64Array(n + 1), residual = new Float64Array(n);
    for (let i = 0; i < n; i++) prefix[i + 1] = prefix[i] + values[i];
    for (let i = 0; i < n; i++) {
      const start = Math.max(0, i - radius), end = Math.min(n, i + radius + 1);
      residual[i] = values[i] - (prefix[end] - prefix[start]) / (end - start);
    }
    return residual;
  }


// Review diagnostics operate on acquisition channels, independent of score.
function reviewMetrics(record, includeSpectrum=false){
 const rate=record.rate;
 const y=record.y,x=record.x;
 const spectrum=qualityPSD(qualityResidual(y,Math.max(1,Math.round(rate*2.5))),null,rate,includeSpectrum);
 const sy=detrend(TechnicalQC.resample5(y,rate)),sx=detrend(TechnicalQC.resample5(x,rate));
 const diff=Float64Array.from({length:sy.length-1},(_,i)=>sy[i+1]-sy[i]);
 const m=med(diff),sigma=Math.max(1e-12,1.4826*med(diff.map(v=>Math.abs(v-m))));
 const extrema=[];
 for(let i=3;i<sy.length-3;i++){
  const a=sy[i]-sy[i-1],b=sy[i+1]-sy[i];
  if(a*b<0)extrema.push({time:record.t[0]+i/5,value:Math.min(Math.abs(a),Math.abs(b))/sigma});
 }
 const sharp=extrema.sort((a,b)=>b.value-a.value);
 const local=[];
 for(let i=0;i+50<=sy.length;i+=25){
  let best=0;
  for(let lag=-3;lag<=3;lag++){
   const a=Math.max(i,i-lag),b=Math.min(i+50,i+50-lag);
   const r=N.regression(sx.subarray(a+lag,b+lag),sy.subarray(a,b)).r;
   if(Number.isFinite(r))best=Math.max(best,Math.abs(r));
  }
  local.push({time:record.t[0]+(i+25)/5,value:best});
 }
 const motion=local.length?quant(local.map(v=>v.value),.9):null;
 return {highFraction:spectrum.fraction,cutoff:spectrum.cutoff,sharpMax:sharp[0]?.value||0,sharpSecond:sharp[1]?.value||0,sharpThird:sharp[2]?.value||0,motion,sharp,local,...(includeSpectrum?{spectrum}: {})};
}


// Fixed review thresholds, calibrated on 87 unmodified windows and 2,088
// controlled artifact injections. Review never changes score or excludes data.
const REVIEW_THRESHOLDS=Object.freeze({highFraction:.40,sharpMax:12,motion:.85});
// Merge overlapping candidate intervals before counting independent episodes.
// A single reversal/glitch or continuous coupling period is not a review flag.
function reviewEpisodes(points,halfWidth){
 const episodes=[];
 for(const hit of [...points].sort((a,b)=>a.time-b.time)){
  const start=hit.time-halfWidth,end=hit.time+halfWidth,last=episodes.at(-1);
  if(last&&start<=last.end+1e-9){
   last.end=Math.max(last.end,end);
   if(hit.value>last.value){last.value=hit.value;last.time=hit.time;}
  }else episodes.push({start,end,time:hit.time,value:hit.value});
 }
 return episodes;
}
function review(record,includeSpectrum=false){
 const m=reviewMetrics(record,includeSpectrum),flags=[];
 // Two thirds of flat-spectrum power above the cutoff, capped at 40%.
 // At 5 Hz only 20% of white-noise bandwidth is above 2 Hz.
 const highThreshold=Math.min(REVIEW_THRESHOLDS.highFraction,(2/3)*Math.max(0,1-2*m.cutoff/record.rate));
 if(Number.isFinite(m.highFraction)&&m.highFraction>=highThreshold)
  flags.push({key:'high_frequency',label:'High-frequency noise',detail:(100*m.highFraction).toFixed(1)+'% of raw power ≥ '+Number(m.cutoff.toPrecision(3))+' Hz',value:m.highFraction});
 const sharp=reviewEpisodes(m.sharp.filter(v=>v.value>=REVIEW_THRESHOLDS.sharpMax),1);
 if(sharp.length>=2){
  const strongest=sharp.reduce((a,b)=>a.value>b.value?a:b);
  flags.push({key:'sharp_artifact',label:'Possible sharp artifacts',detail:sharp.length+' separate artifact episodes · strongest '+strongest.value.toFixed(1)+'× robust difference SD',value:strongest.value,time:strongest.time,count:sharp.length,periods:sharp});
 }
 const coupling=reviewEpisodes(m.local.filter(v=>v.value>=REVIEW_THRESHOLDS.motion),5);
 if(Number.isFinite(m.motion)&&m.motion>=REVIEW_THRESHOLDS.motion&&coupling.length>=2){
  const strongest=coupling.reduce((a,b)=>a.value>b.value?a:b);
  flags.push({key:'motion',label:'Strong local signal/reference coupling',detail:coupling.length+' separate coupling periods · 90th percentile |r| = '+m.motion.toFixed(2),value:m.motion,time:strongest.time,count:coupling.length,periods:coupling});
 }
 return {flags,highFraction:m.highFraction,highThreshold,cutoff:m.cutoff,sharpMax:m.sharpMax,motion:m.motion,...(includeSpectrum?{spectrum:m.spectrum}:{})};
}

const rawCache=new WeakMap();
function score(record,out,display=false,includeReview=true){
 const result={protocol:PROTOCOL,value:null,components:[]};
 const rate=Math.abs(record.rate-Math.round(record.rate))/record.rate<.001?Math.round(record.rate):record.rate;
 try{
  let raw=rawCache.get(record);
  if(!raw){
   const guard=TechnicalQC.score({...record,rate});
   raw={guard,ref:guard.value===null?null:detrend(TechnicalQC.resample5(record.x,rate))};
   rawCache.set(record,raw);
  }
  result.warnings=raw.guard.warnings;result.integrity=raw.guard.integrity;result.duration=raw.guard.duration??null;
  if(raw.guard.value===null)throw Error(raw.guard.reason);
  if(includeReview){try{if(!raw.review||display&&!raw.review.spectrum)raw.review=review({...record,rate},true);result.review=raw.review;}catch(e){result.review={flags:[],reason:'Review diagnostics unavailable: '+e.message};}}
  const gain=out.qcGain;
  if(!(gain>0)||!Number.isFinite(gain))throw Error('Processed noise scale unavailable');
  if(!out.y||out.y.length!==record.y.length||out.y.some(v=>!Number.isFinite(v)))throw Error('Processed trace unavailable or nonfinite');
  const center=med(out.y),v=out.y.map(y=>(y-center)/gain);
  if(!v.some(y=>y!==v[0]))throw Error('Processed trace is flat');
  const z=TechnicalQC.resample5(v,rate),noise=quietNoise(z),f=peakFeatures(z,noise,display);
  const residual=detrend(z),r=N.regression(raw.ref,residual).r;
  if(!Number.isFinite(r))throw Error('Residual reference overlap not estimable');
  const components=[{key:'peak_quality',name:'Peak quality',max:70,quality:f.peakQuality,raw:f.excess},{key:'reference_overlap',name:'Residual reference overlap',max:30,quality:100*clamp((.85-Math.abs(r))/.8),raw:r}].map(c=>({...c,points:c.max*c.quality/100}));
  let reference=null;
  if(display){const n=Math.min(160,residual.length);reference={x:[],y:[]};for(let i=0;i<n;i++){const j=Math.floor(i*(residual.length-1)/Math.max(1,n-1));reference.x.push(raw.ref[j]);reference.y.push(residual[j]);}}
  return {...result,features:f,components,value:components.reduce((sum,c)=>sum+c.points,0),...(display?{spectrum:result.review?.spectrum??null,reference}: {})};
 }catch(e){return {...result,reason:e.message};}
}
const api={PROTOCOL,REVIEW_THRESHOLDS,inspect:TechnicalQC.inspect,score,review};
root.FPSharedPeakQC=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);
