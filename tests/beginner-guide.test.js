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
 assert.match(ctx.topics.slice.join(' '),/Retain only event-related data/);
});
