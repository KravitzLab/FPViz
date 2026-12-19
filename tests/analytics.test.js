const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const {readFileSync} = require('node:fs');
const {randomUUID} = require('node:crypto');
const source = readFileSync(require('node:path').join(__dirname,'../analytics.js'),'utf8');
function setup({navigator={},origin='https://kravitzlab.github.io',pathname='/FPViz/',choice,broken=false,reject=false}={}) {
  const storage=new Map(), sent=[], queue=[], nodes={openUsage:{},usageDialog:{showModal(){this.open=true}},analyticsConsent:{},analyticsStatus:{},appVersion:{textContent:'v0.34.1'}};
  if(choice) storage.set('fpviz-analytics-choice-v1',choice);
  const context={navigator,window:{},location:{origin,pathname},crypto:{randomUUID},
   document:{getElementById:id=>nodes[id]},localStorage:{
     getItem:key=>storage.get(key)??null,setItem:(key,value)=>{if(broken)throw Error('storage');storage.set(key,value)},removeItem:key=>storage.delete(key)},
   fetch:(url,opts)=>{sent.push({url,opts,payload:JSON.parse(opts.body)});return reject?Promise.reject(Error('offline')):Promise.resolve({ok:true})},
   setTimeout:fn=>queue.push(fn)};
  vm.runInNewContext(source+'\nglobalThis.report = fpAnalytics;',context);
  return {nodes,storage,sent,report:context.report,flush:()=>{while(queue.length)queue.shift()()},toggle:value=>{nodes.analyticsConsent.checked=value;nodes.analyticsConsent.onchange()}};
}
const photo={path:'private/experiment',file:{name:'mouse.csv',size:1024,lastModified:42}};
const info={n:36000,rate:10,secret:'raw data'};
test('reports only aggregate usage and deduplicates successful recording events',()=>{
  const app=setup();app.report.record('import',photo,info);app.report.record('import',photo,info);app.report.record('analysis',photo,info);app.report.record('analysis',photo,info);app.report.record('import',null,info);app.flush();
  assert.deepEqual(app.sent.map(x=>x.payload.event),['visit','import','analysis']);
  const ids=app.sent.map(x=>x.payload.visitor_id);assert.equal(new Set(ids).size,1);
  for(const x of app.sent){assert.equal(x.url,'https://analytics.lex-kravitz.workers.dev/');assert.equal(x.opts.credentials,'omit');assert.equal(x.opts.referrerPolicy,'no-referrer');assert.equal(x.payload.app,'FPViz');assert.equal(x.payload.version,'0.34.1');assert.deepEqual(Object.keys(x.payload).sort(),['app','event','event_id','recording_hours','recordings','session_id','session_type','version','visitor_id'].sort());assert.doesNotMatch(x.opts.body,/mouse.csv|private|raw data/)}
  assert.equal(app.sent[1].payload.recordings,1);assert.equal(app.sent[1].payload.recording_hours,1);
});
test('opting out cancels pending reports, removes visitor ID and resets it when opted in',()=>{
  const app=setup(),id=app.storage.get('fpviz-analytics-visitor-v1');app.report.record('import',photo,info);app.toggle(false);app.flush();assert.equal(app.sent.length,0);assert.equal(app.storage.has('fpviz-analytics-visitor-v1'),false);
  app.report.record('analysis',photo,info);app.flush();assert.equal(app.sent.length,0);app.toggle(true);app.flush();assert.equal(app.sent.length,1);assert.notEqual(app.sent[0].payload.visitor_id,id);
});
test('respects browser privacy, prior opt-out, and local or unrelated websites',()=>{
  for(const opts of [{navigator:{globalPrivacyControl:true}},{navigator:{doNotTrack:'1'}},{choice:'no'},{origin:'http://localhost:8000'},{pathname:'/FEDViz/'},{broken:true}]){const app=setup(opts);app.report.record('import',photo,info);app.flush();assert.equal(app.sent.length,0)}
});
test('network failures do not interrupt the app',async()=>{const app=setup({reject:true});app.report.record('analysis',photo,info);app.flush();await Promise.resolve();assert.equal(app.sent.length,2)});

test('footer link opens the privacy dialog without recording another visit',()=>{const app=setup();app.flush();app.nodes.openUsage.onclick();app.flush();assert.equal(app.nodes.usageDialog.open,true);assert.equal(app.sent.length,1)});
