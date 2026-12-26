'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const Files = require('../batch-files.js');
const {createEngine} = require('../engine.js');
const classify = createEngine();
const input=(path,text)=>({path,file:new File([text],path.split('/').pop())});
function samples(n, seed=19) {
  let x=seed;
  return Array.from({length:n},()=>{
    x=(Math.imul(x,1664525)+1013904223)>>>0; const signal=(100000+x%100000)/1000;
    x=(Math.imul(x,1664525)+1013904223)>>>0; return [signal,(200000+x%100000)/1000];
  });
}
function raw(rows, offset=0) {
  return ['TimeStamp,CH1-410,CH1-470',...rows.map(([s,r],i)=>[offset+i*67,r,s].join(','))].join('\n');
}
function processed(rows, offset=0) {
  return ['TimeStamp,Events,UV,Fluorescence,Corrected_Z',...rows.map(([s,r],i)=>[offset+i*67,'',r.toFixed(3),s.toFixed(3),i/2].join(','))].join('\r\n');
}
function named(rows) {
  return ['Isosbestic,Time,Fluorescence',...rows.map(([s,r],i)=>[r,i*.067,s].join(','))].join('\n');
}
const track='TimeStamp,Position\n0,10;20\n1000,12;25';
const events='TimeStamp,Name,State\n0,Input1,1\n1000,Input1,0';
test('RWD derived copy is removed before pairing raw, tracking and events; a processed-only folder is retained',async()=>{
  const rows=samples(500);
  const result=await Files.discover([
    input('animal/date/Fluorescence_processed.csv',processed(rows)),
    input('animal/date/Fluorescence.csv',raw(rows)),
    input('animal/date/Track.csv',track), input('animal/date/Events.csv',events),
    input('alone/Fluorescence_processed.csv',processed(samples(500,21)))
  ], classify);
  assert.equal(result.recordings.length,2);
  assert.equal(result.recordings[0].photo.name,'Fluorescence.csv');
  assert.equal(result.recordings[0].tracking.name,'Track.csv');
  assert.equal(result.recordings[0].events.name,'Events.csv');
  assert.equal(result.recordings[1].photo.name,'Fluorescence_processed.csv');
  assert.equal(result.warnings.length,1);
  assert.match(result.warnings[0],/Verified derived copy/);
});
test('RWD processed crop can be omitted only if all its readings are verified',async()=>{
  const rows=samples(600);
  const result=await Files.discover([
    input('A/date/Fluorescence.csv',raw(rows)),input('A/date/Fluorescence_processed.csv',processed(rows.slice(57,441))),
    input('A/date/Track.csv',track),input('B/date/Fluorescence.csv',raw(samples(500,29))),
    input('B/date/Fluorescence_processed.csv',processed(samples(500,31))),input('B/date/Track.csv',track)
  ],classify);
  assert.equal(result.recordings.length,3);
  assert.equal(result.recordings[0].tracking.name,'Track.csv');
  assert.ok(result.recordings.slice(1).every(r=>!r.tracking));
  assert.ok(result.warnings.some(w=>w.includes('No unique tracking match')));
});
test('renamed, reformatted, clock-reset and partial overlapping files flag both, not independent controls',async()=>{
  const rows=samples(1200), other=samples(1200,21);
  const result=await Files.discover([
    input('a/first.csv',raw(rows)),input('b/renamed.csv',named(rows)),
    input('c/cropped.csv',raw(rows.slice(193,861),5000)),input('d/overlap.csv',raw([...other.slice(0,100), ...rows.slice(801), ...other.slice(100,200)])),
    input('e/unrelated.csv',raw(samples(1200,31)))
  ],classify);
  assert.equal(result.recordings.length,5);
  assert.match(result.warnings.join('\n'),/Duplicate fluorescence readings: a\/first.csv ↔ b\/renamed.csv/);
  assert.match(result.warnings.join('\n'),/668 shared samples \(55.7% \/ 100.0%\); rows 194–861 \/ 1–668/);
  assert.match(result.warnings.join('\n'),/399 shared samples/);
  assert.ok(result.recordings.slice(0,4).every(r=>r.warnings.length));
  assert.deepEqual(result.recordings[4].warnings,[]);
});
test('same filename but unrelated content, short shared regions and repetitive flat segments are not flagged', async()=>{
  const rows=samples(500);
  const flat=Array.from({length:500},()=>[0,0]);
  const result=await Files.discover([
    input('a/same.csv',raw(rows)), input('b/same.csv',raw(samples(500,31))),
    input('c/short.csv',raw([...samples(500,99),...rows.slice(0,100)])),
    input('d/flat.csv',raw(flat)), input('e/flat.csv',raw(flat,5000))
  ],classify);
  assert.equal(result.warnings.length,0);
});
test('identical short files are flagged by content, across independent ZIPs without cross-pairing',async()=>{
  const one=Files.archive(), two=Files.archive(), text=raw(samples(4));
  await one.add('same/first.csv',text);
  await two.add('same/different.csv',text);
  await two.add('same/Track.csv',track);
  const result=await Files.discover([input('one.zip',one.finish()),input('two.zip',two.finish())],classify);
  assert.equal(result.recordings.length,2);
  assert.equal(result.recordings[0].tracking,undefined);
  assert.equal(result.recordings[1].tracking.path,'two.zip/same/Track.csv');
  assert.match(result.warnings.join('\n'),/Exact duplicate CSV/);
});
test('one channel matching while the reference differs is not a duplicate',async()=>{
  const rows=samples(500);
  const result=await Files.discover([input('a.csv',raw(rows)),input('b.csv',raw(rows.map(([s,r])=>[s,r+1])))],classify);
  assert.equal(result.warnings.length,0);
});
test('bundled samples skip fingerprinting but preserve discovery and sidecar pairing',async()=>{
  const one=Files.archive(), two=Files.archive(), text=raw(samples(500));
  for(const archive of [one,two]){
    await archive.add('record/Fluorescence.csv',text);
    await archive.add('record/Track.csv',track);
    await archive.add('record/Events.csv',events);
  }
  const entries=[input('sample-one.zip',one.finish()),input('sample-two.zip',two.finish())];
  const phases=[],actions=[];
  const result=await Files.discover(entries,(action,args)=>{
    actions.push(action);assert.equal(action,'classify_csv');return classify(action,args);
  },(_done,_total,phase)=>phases.push(phase),{checkDuplicates:false});
  assert.equal(result.recordings.length,2);
  assert.ok(result.recordings.every(r=>r.tracking&&r.events&&!r.warnings.length));
  assert.equal(result.warnings.length,0);
  assert.equal(actions.length,6);
  assert.ok(!phases.includes('duplicates'));
  const normal=await Files.discover(entries,classify);
  assert.match(normal.warnings.join('\n'),/Exact duplicate CSV/);
});
test('only the bundled sample import disables the duplicate check',()=>{
  const html=require('node:fs').readFileSync(require.resolve('../index.html'),'utf8');
  assert.match(html,/importCSVs\(files,false,0,true\)/);
  assert.match(html,/function importCSVs\(files,folder=false,skipped=0,demo=false\)/);
  assert.match(html,/\{checkDuplicates:!demo\}/);
});
