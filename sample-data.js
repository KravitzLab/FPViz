'use strict';
(function(root){
  const samples=[
    {name:'Fluorescence.csv',url:'Sampledata/example/Fluorescence.csv',type:'text/csv'},
    ...Array.from({length:7},(_,i)=>{
      const name='Sample '+(i+1)+'.zip';
      return {name,url:'Sampledata/tracking/'+encodeURIComponent(name),type:'application/zip'};
    })
  ];

  // Only download blobs. No reading, ZIP extraction, analysis, status changes,
  // or usage reporting happens until the user chooses Load sample data.
  function createLoader(fetchFile=(...args)=>root.fetch(...args), toFile=(blob,sample)=>new File([blob],sample.name,{type:sample.type})){
    const cache=new Map();
    function request(sample,priority){
      const existing=cache.get(sample.url);
      if(existing)return existing;
      const entry={priority,ready:false,promise:null};
      entry.promise=Promise.resolve().then(()=>fetchFile(sample.url,{priority})).then(response=>{
        if(!response.ok)throw Error('Could not fetch '+sample.name+' (HTTP '+response.status+').');
        return response.blob();
      }).then(blob=>{
        entry.ready=true;
        return blob;
      }).catch(error=>{
        if(cache.get(sample.url)===entry)cache.delete(sample.url);
        throw error;
      });
      cache.set(sample.url,entry);
      return entry;
    }
    async function warm(canContinue=()=>true){
      let index=0;
      const lane=async()=>{
        while(index<samples.length&&canContinue()){
          const sample=samples[index++];
          try{await request(sample,'low').promise;}
          catch{/* Silent; the explicit action can retry. */}
        }
      };
      await Promise.all([lane(),lane()]);
    }
    async function load(){
      return Promise.all(samples.map(async sample=>{
        const entry=request(sample,'high');
        let blob;
        try{blob=await entry.promise;}
        catch(error){
          // A background request may have failed while the user was clicking.
          if(entry.priority!=='low')throw error;
          blob=await request(sample,'high').promise;
        }
        return toFile(blob,sample);
      }));
    }
    return {warm,load,ready:()=>samples.every(sample=>cache.get(sample.url)?.ready)};
  }
  function canPrefetch(connection){
    return !connection?.saveData&&!['slow-2g','2g'].includes(connection?.effectiveType);
  }
  root.FPVizSamples={createLoader,canPrefetch};
  if(typeof module!=='undefined')module.exports=root.FPVizSamples;
})(typeof globalThis!=='undefined'?globalThis:this);
