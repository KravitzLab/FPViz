// One plot, two sets of already-prepared traces. No engine reruns or new plots
// during comparison. Auto comparison is slow, cancellable and opt-out.
(function(root){
  'use strict';
  function create({show,active,interval=1600,reducedMotion=false,setTimer=setTimeout,clearTimer=clearTimeout}){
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
  function timeWindow(clock,span,offset=0){
    const [first,last]=clock,duration=Math.max(0,last-first);
    const width=span==='all'?duration:Math.min(duration,Math.max(0,Number(span)||duration));
    const maxOffset=Math.max(0,duration-width);
    offset=Math.max(0,Math.min(maxOffset,Number(offset)||0));
    return {start:first+offset,end:first+offset+width,span:width,offset,maxOffset,all:maxOffset===0};
  }
  const api={create,regionFromShape,timeWindow};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.FPVizTrackingView=api;
})(typeof globalThis==='object'?globalThis:this);
