// One plot, two sets of already-prepared traces. No engine reruns or new plots
// during comparison. Auto comparison is cancellable and opt-out.
(function(root){
  'use strict';
  function create({show,active,interval=700,reducedMotion=false,setTimer=setTimeout,clearTimer=clearTimeout}){
    let mode=reducedMotion?'cleaned':'compare',frame='cleaned',shown=null;
    let attached=false,timer=null,pending=false,generation=0;
    const cancel=()=>{if(timer!==null){clearTimer(timer);timer=null;}};
    function refresh(){
      if(!attached||!active()){cancel();return;}
      if(pending)return;
      if(frame!==shown){
        cancel();pending=true;
        const target=frame,rev=generation;
        Promise.resolve().then(()=>{
          if(rev!==generation||!attached||!active())return false;
          return Promise.resolve(show(target)).then(()=>true);
        }).then(didShow=>{
          if(didShow&&rev===generation)shown=target;
        },()=>{if(rev===generation){mode=shown||'cleaned';frame=mode;}}).finally(()=>{
          if(rev!==generation)return;pending=false;refresh();
        });
        return;
      }
      if(mode!=='compare'){cancel();return;}
      if(timer===null)timer=setTimer(()=>{
        timer=null;if(!attached||!active()||mode!=='compare')return;
        frame=frame==='original'?'cleaned':'original';refresh();
      },interval);
    }
    function detach(){cancel();attached=false;generation++;pending=false;shown=null;}
    function attach(initial){
      detach();attached=true;shown=initial;frame=mode==='compare'?initial:mode;refresh();
    }
    function choose(next){
      if(!['original','cleaned','compare'].includes(next))return;
      mode=next;cancel();if(mode!=='compare')frame=mode;refresh();
    }
    return {attach,detach,choose,refresh,get mode(){return mode;},get frame(){return frame;}};
  }
  function regionFromShape(shape,scale){
    if(!shape||shape.type!=='rect'||!Number.isFinite(scale)||scale<=0)return null;
    const v=[shape.x0,shape.x1,shape.y0,shape.y1];
    if(!v.every(Number.isFinite))return null;
    const [x0,x1,y0,y1]=v.map(x=>x/scale);
    if(x0===x1||y0===y1)return null;
    return [Math.min(x0,x1),Math.max(x0,x1),Math.min(y0,y1),Math.max(y0,y1)];
  }
  function calibrationFromShape(shape,scale){
    if(!shape||shape.type!=='line'||!Number.isFinite(scale)||scale<=0)return null;
    const v=[shape.x0,shape.y0,shape.x1,shape.y1];
    if(!v.every(Number.isFinite))return null;
    const [x0,y0,x1,y1]=v.map(x=>x/scale),length=Math.hypot(x1-x0,y1-y0);
    if(!Number.isFinite(length)||length<=0)return null;
    return {x0,y0,x1,y1};
  }
  function timeWindow(clock,span,offset=0){
    const [first,last]=clock,duration=Math.max(0,last-first);
    const width=span==='all'?duration:Math.min(duration,Math.max(0,Number(span)||duration));
    const maxOffset=Math.max(0,duration-width);
    offset=Math.max(0,Math.min(maxOffset,Number(offset)||0));
    return {start:first+offset,end:first+offset+width,span:width,offset,maxOffset,all:maxOffset===0};
  }
  // Convert a pointer location on either stacked speed panel into the
  // displayed numeric time axis (including clicks between trace points).
  function timeAtPixel(range,pixel,left,width){
    if(!Array.isArray(range)||range.length!==2||![...range,pixel,left,width].every(Number.isFinite)||width<=0)return null;
    const fraction=Math.max(0,Math.min(1,(pixel-left)/width));
    return range[0]+fraction*(range[1]-range[0]);
  }
  // Play at the selected multiple of recording time, dropping intermediate redraws if necessary.
  // Timers never continue after hiding the tab or leaving a recording.
  function createPlayback({active,getWindow,onFrame,onChange=()=>{},now=()=>performance.now(),setTimer=setTimeout,clearTimer=clearTimeout,interval=250,rate=1}){
    let playing=false,timer=null,last=0;
    if(!Number.isFinite(rate)||rate<=0)rate=1;
    function stop(){
      if(timer!==null){clearTimer(timer);timer=null;}
      if(playing){playing=false;onChange(false);}
    }
    function refresh(){if(playing&&!active())stop();}
    function advance(){
      const t=now(),w=getWindow(),offset=Math.min(w.maxOffset,w.offset+Math.max(0,t-last)*rate/1000);last=t;
      if(offset!==w.offset)onFrame(offset);
      if(offset>=w.maxOffset)stop();
    }
    function tick(){
      timer=null;if(!playing||!active()){stop();return;}
      advance();
      if(playing)timer=setTimer(tick,interval);
    }
    function setRate(value){
      const next=Number(value);
      if(!Number.isFinite(next)||next<=0||next===rate)return;
      // Account for elapsed time at the old rate before switching.
      if(playing){if(active())advance();else stop();}
      rate=next;
    }
    function start(){
      if(playing||!active())return;
      const w=getWindow();if(w.all)return;
      playing=true;last=now();onChange(true);
      if(w.offset>=w.maxOffset)onFrame(0);
      timer=setTimer(tick,interval);
    }
    return {start,stop,refresh,setRate,get rate(){return rate;},get playing(){return playing;}};
  }
  const api={create,createPlayback,regionFromShape,calibrationFromShape,timeWindow,timeAtPixel};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.FPVizTrackingView=api;
})(typeof globalThis==='object'?globalThis:this);
