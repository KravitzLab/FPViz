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
  const api={create};
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.FPVizTrackingView=api;
})(typeof globalThis==='object'?globalThis:this);
