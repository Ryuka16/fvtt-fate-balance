import assert from 'node:assert/strict';
import {LifeHud} from '../scripts/life.mjs';
const log=[];
globalThis.game={user:{isGM:true},modules:new Map()};
globalThis.ui={notifications:{warn:s=>log.push(s),info:s=>log.push(s)}};
globalThis.CONFIG={statusEffects:[]};
const scene={id:'tmp',tokens:[]};scene.tokens.get=k=>scene.tokens.find(d=>d.id===k);
globalThis.canvas={ready:true,scene};
let base={value:32,temp:4,tempmax:0,max:50};
function make(id,linked){
 const hp=linked?base:Object.create(base);
 const actor={flags:{},uuid:linked?'Actor.A':'Scene.world.Token.'+id+'.Actor.A',system:{attributes:{hp}},effects:[],statuses:new Set(),canUserModify:()=>true,
 async applyDamage(n){if(Array.isArray(n)) hp.value=Math.min(hp.max,hp.value+n[0].value);else{hp.value-=Math.max(n-hp.temp,0);hp.temp=Math.max(hp.temp-n,0)}},
 async update(patch){for(const [k,v] of Object.entries(patch))hp[k.split('.').at(-1)]=v}};
 actor._source={system:actor.system};
 const doc={id,name:id,actorId:'A',parent:scene,actorLink:linked,actor};scene.tokens.push(doc);return doc;
}
const linked=make('link',true),a=make('a',false),b=make('b',false),c=make('c',false);
b.actor.system.attributes.hp.value=48;b.actor.system.attributes.hp.temp=0;
const bar=new LifeHud({},{});bar.lifeBox={};bar.amount='9';
const hps=()=>scene.tokens.map(d=>[d.actor.system.attributes.hp.value,d.actor.system.attributes.hp.temp]);
const original=hps();
const edit=(ds,op)=>{bar.lifeSignature=ds.map(d=>d.id).sort().join();return bar.groupEdit(ds,op,'')};
await assert.rejects(()=>edit([linked,a,b],'hurt'),/未选中/);
assert.deepEqual(hps(),original);
await edit([a,b],'hurt');assert.deepEqual(hps(),[[32,4],[27,0],[39,0],[32,4]]);
await edit([a,b],'undo-hp');assert.deepEqual(hps(),original);
await edit([linked,a,b,c],'hurt');assert.deepEqual(hps(),[[27,0],[27,0],[39,0],[27,0]]);
await edit([c,b,a,linked],'undo-hp');assert.deepEqual(hps(),original);
await edit([a,b],'heal');assert.deepEqual(hps(),[[32,4],[41,4],[50,0],[32,4]]);
b.actor.system.attributes.hp.value=22;
await edit([a,b],'undo-hp');assert.deepEqual(hps(),[[32,4],[32,4],[22,0],[32,4]]);
assert.equal(bar.groupUndo.records.size,1);assert.match(log.at(-1),/跳过 1/);
bar.amount='0';await assert.rejects(()=>edit([a,b],'hurt'),/点数/);
console.log('11 HP assertions passed');
