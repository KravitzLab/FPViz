'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {createLoader,canPrefetch}=require('../sample-data.js');
const response=(url)=>({ok:true,blob:async()=>url});
const file=(blob,sample)=>({blob,name:sample.name,type:sample.type});
test('background fetch shares all eight files with explicit import and never creates files until clicked',async()=>{
  let active=0,maxActive=0,created=0;const calls=[];
  const loader=createLoader(async(url,options)=>{
    active++;maxActive=Math.max(maxActive,active);calls.push([url,options.priority]);
    await new Promise(r=>setTimeout(r,2));active--;return response(url);
  },(blob,sample)=>{created++;return file(blob,sample)});
  await loader.warm();
  assert.equal(maxActive,2);assert.equal(calls.length,8);assert.equal(created,0);assert.equal(loader.ready(),true);
  assert.ok(calls.every(([,p])=>p==='low'));
  const files=await loader.load();assert.equal(files.length,8);assert.equal(calls.length,8);assert.equal(created,8);
  assert.equal(files[0].name,'Fluorescence.csv');assert.equal(files[7].name,'Sample 7.zip');
});
test('click while warming shares downloads and fetches remaining files without waiting for the background queue',async()=>{
  const calls=[],resolvers=[];
  const loader=createLoader((url,options)=>new Promise(resolve=>{calls.push([url,options.priority]);resolvers.push(()=>resolve(response(url)))}),file);
  const warm=loader.warm();await Promise.resolve();assert.equal(calls.length,2);
  const load=loader.load();await Promise.resolve();assert.equal(calls.length,8);
  assert.equal(calls.filter(([,p])=>p==='high').length,6);
  resolvers.forEach(resolve=>resolve());
  assert.equal((await load).length,8);await warm;assert.equal(calls.length,8);
});
test('silent prefetch errors are retried only on explicit load',async()=>{
  const calls=[];const loader=createLoader(async(url,{priority})=>{
    calls.push([url,priority]);
    if(priority==='low'&&url.includes('Sample%203'))throw Error('offline');
    return response(url);
  },file);
  await loader.warm();assert.equal(loader.ready(),false);
  assert.equal((await loader.load()).length,8);
  assert.equal(calls.length,9);assert.equal(calls.at(-1)[1],'high');
});
test('in-flight prefetch failure while clicked retries at high priority',async()=>{
  let reject;const calls=[];
  const loader=createLoader((url,{priority})=>{
    calls.push([url,priority]);
    if(priority==='low'&&url.includes('example'))return new Promise((_,r)=>{reject=r});
    return Promise.resolve(response(url));
  },file);
  const warm=loader.warm();await Promise.resolve();const load=loader.load();
  reject(Error('network'));await warm;assert.equal((await load).length,8);
  assert.equal(calls.filter(([url])=>url.includes('example')).length,2);
});
test('manual import or poor network can stop the background queue',async()=>{
  let allow=true,count=0;
  const loader=createLoader(async url=>{count++;allow=false;return response(url)},file);
  await loader.warm(()=>allow);assert.equal(count,2);
  assert.equal((await loader.load()).length,8);assert.equal(count,8);
  assert.equal(canPrefetch({saveData:true}),false);assert.equal(canPrefetch({effectiveType:'2g'}),false);
  assert.equal(canPrefetch({effectiveType:'4g'}),true);assert.equal(canPrefetch(undefined),true);
});

test('background scheduling starts at DOM readiness and resumes on eligible visibility/network changes',async()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const script=html.slice(html.indexOf('let sampleWarmScheduled='),html.indexOf("$('demoBtn').onclick"));
 const events={},jobs=[],calls=[];
 const document={readyState:'loading',visibilityState:'visible',addEventListener(k,fn){events[k]=fn;}};
 const connection={effectiveType:'2g',addEventListener(k,fn){events[k]=fn;}};
 const ctx=vm.createContext({document,navigator:{connection},window:{requestIdleCallback:fn=>jobs.push(fn)},FPVizSamples:{canPrefetch},
  busy:false,info:null,batch:null,pendingImports:[],sampleLoader:{ready:()=>false,warm:async can=>{calls.push(can());}}});
 vm.runInContext(script,ctx);
 assert.equal(jobs.length,0);events.DOMContentLoaded();assert.equal(jobs.length,0);
 connection.effectiveType='4g';events.change();assert.equal(jobs.length,1);
 document.visibilityState='hidden';await jobs.shift()();assert.deepEqual(calls,[false]);
 document.visibilityState='visible';events.visibilitychange();assert.equal(jobs.length,1);await jobs.shift()();
 assert.deepEqual(calls,[false,true]);
});

test('the welcome guide shares the visible page help button in the workflow bar, without dimming or an overlay',()=>{
 const html=require('node:fs').readFileSync(require.resolve('../index.html'),'utf8');
 const nav=html.slice(html.indexOf('<nav class="workflow-tabs"'),html.indexOf('</nav>',html.indexOf('<nav class="workflow-tabs"')));
 assert.match(nav,/id="guideOpen" type="button" data-welcome="true"[^>]*>New to FPViz\? Click here<\/button>/);
 assert.doesNotMatch(html,/welcomeGuide|welcome-arrow|fpviz-welcome|id="guideStart"/);
 assert.match(html,/buildTabs\(tabBar,tabs,go,\$\('guideOpen'\)\)/);
 assert.match(html,/id="demoBtn"[^>]*><span>Don't have data yet\?<\/span><strong>Load Sample Data<\/strong>/);
});
test('the one help button switches labels and topics when data load or the user changes tabs',()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8'),guide=fs.readFileSync(require.resolve('../guide.js'),'utf8');
 const button={dataset:{}},ctx=vm.createContext({stage:'load',busy:false,processingView:'norm',$:()=>button,byId:()=>button});
 vm.runInContext(html.slice(html.indexOf('function updateWelcomeState('),html.indexOf('function updateUploadControls(')),ctx);
 vm.runInContext(guide.slice(guide.indexOf('function currentPageTopic('),guide.indexOf("  byId('Open').onclick")),ctx);
 const expect=(loaded,welcome,topic)=>{ctx.updateWelcomeState(loaded);assert.equal(button.dataset.welcome,String(welcome));assert.equal(button.textContent,welcome?'New to FPViz? Click here':'Help me understand this page');assert.equal(ctx.currentPageTopic(),topic);};
 expect(false,true,'start');ctx.busy=true;expect(false,true,'start');ctx.busy=false;expect(true,false,'load');
 ctx.stage='slice';expect(true,false,'slice');
 ctx.stage='processing';ctx.processingView='filtering';expect(true,false,'spectral');
 ctx.stage='load';expect(false,true,'start');
 assert.match(guide,/byId\('Open'\).onclick = \(\) => open\(currentPageTopic\(\)\)/);
 assert.match(guide,/event.preventDefault\(\);\s*open\(currentPageTopic\(\)\)/);
});
test('feedback header styling is present before first paint and matches the deferred script',()=>{
 const fs=require('node:fs');
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8'),feedback=fs.readFileSync(require.resolve('../feedback.js'),'utf8');
 const rule=feedback.match(/#kl-feedback-open\{[^}]+\}/)[0];
 assert.ok(html.slice(0,html.indexOf('</head>')).includes(rule));
});
