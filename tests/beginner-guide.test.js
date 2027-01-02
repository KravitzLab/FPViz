'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
test('every in-app help topic has a schematic, working related links, and accessible technical details',()=>{
 const js=fs.readFileSync(require.resolve('../guide.js'),'utf8'),ctx=vm.createContext({document:{getElementById(){return {}; }},tabs:[]});
 vm.runInContext(js.slice(0,js.indexOf('  let current;'))+'globalThis.topics=topics;globalThis.labels=labels;})();',ctx);
 assert.equal(Object.keys(ctx.topics).length,17);
 for(const [id,parts] of Object.entries(ctx.topics)){
   assert.ok(parts.some(x=>typeof x==='string'&&x.startsWith('<figure>')),id+' needs a schematic');
   assert.ok(ctx.labels[id]?.trim(),id+' needs a visible label');
   for(const target of parts.at(-1))assert.ok(ctx.topics[target],id+' points to missing '+target);
 }
 for(const id of ['quality','qcref','qcreview','methods','processing','slice','spectral','load','tracking'])assert.ok(ctx.topics[id].some(x=>typeof x==='string'&&x.startsWith('<details')),id+' needs details');
 assert.match(ctx.topics.quality.join(' '),/Peak points = 70/);
 assert.match(ctx.topics.qcref.join(' '),/Reference points = 30/);
 assert.match(ctx.topics.slice.join(' '),/Filter non-event data/);
});

test('tutorial plot illustrations omit decorative axis frames and retain measurement guides',()=>{
  const source=require('node:fs').readFileSync(require.resolve('../guide.js'),'utf8');
  for(const path of ['M38 8V67H363','M20 10V67H174 M206 10V67H360','M42 7V66H358','M10 7V63H370','M25 8V65H366','M201 8V65H365'])
    assert.ok(!source.includes(path),'decorative axis: '+path);
  assert.ok(source.includes('M210 10V65 M25 10H210'));
  assert.ok(source.includes("label(190,85,'Time →')"));
});
