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

test('the welcome guide is a large analysis-area action, not a tab, with an accessible animated arrow',()=>{
 const html=require('node:fs').readFileSync(require.resolve('../index.html'),'utf8');
 const nav=html.slice(html.indexOf('<nav class="workflow-tabs"'),html.indexOf('</nav>',html.indexOf('<nav class="workflow-tabs"')));
 const load=html.slice(html.indexOf('<section class="section active" id="load"'),html.indexOf('<section class="section" id="tracking"'));
 assert.doesNotMatch(nav,/id="guideStart"/);
 assert.match(load,/id="welcomeGuide">[\s\S]*?class="welcome-arrow" aria-hidden="true"[\s\S]*?id="guideStart"[^>]*>New to FPViz\?<\/button>/);
 assert.match(html,/buildTabs\(tabBar,tabs,go,\$\('guideOpen'\)\)/);
 assert.match(html,/id="demoBtn"[^>]*><span>Don't have data yet\?<\/span><strong>Load Sample Data<\/strong>/);
 assert.match(html,/<body class="fpviz-welcome">/);
 assert.match(html,/\.fpviz-welcome \.load-preview\{opacity:\.22;pointer-events:none\}/);
 assert.match(html,/prefers-reduced-motion:reduce\)\{\.welcome-arrow\{animation:none\}/);
 assert.match(html,/\.fpviz-welcome \.workflow-tabs button:not\(\[data-tab="load"\]\)/);
});
test('the welcome state clears on import or another tab and returns on an empty load page',()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8');
 const elements={welcomeGuide:{},guideOpen:{}},classes=new Set();
 const ctx=vm.createContext({stage:'load',busy:false,$:id=>elements[id],document:{body:{classList:{toggle(key,on){on?classes.add(key):classes.delete(key);}}}}});
 vm.runInContext(html.slice(html.indexOf('function updateWelcomeState('),html.indexOf('function updateUploadControls(')),ctx);
 const expect=(loaded,welcome)=>{ctx.updateWelcomeState(loaded);assert.equal(classes.has('fpviz-welcome'),welcome);assert.equal(elements.welcomeGuide.hidden,!welcome);assert.equal(elements.guideOpen.hidden,welcome);};
 expect(false,true);ctx.busy=true;expect(false,false);ctx.busy=false;expect(true,false);
 ctx.stage='slice';expect(false,false);ctx.stage='load';expect(false,true);
});
test('feedback header styling is present before first paint and matches the deferred script',()=>{
 const fs=require('node:fs');
 const html=fs.readFileSync(require.resolve('../index.html'),'utf8'),feedback=fs.readFileSync(require.resolve('../feedback.js'),'utf8');
 const rule=feedback.match(/#kl-feedback-open\{[^}]+\}/)[0];
 assert.ok(html.slice(0,html.indexOf('</head>')).includes(rule));
});
