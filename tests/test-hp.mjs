import assert from 'node:assert/strict';
import {LifeHud} from '../scripts/life.mjs';
import {hpOnly,motionOnly,statusKey} from '../scripts/service.mjs';
const hpPatch={_id:'t',system:{attributes:{hp:{value:22,temp:2}}}};
assert.ok(hpOnly(hpPatch));
assert.ok(!hpOnly({system:{attributes:{hp:{value:22},exhaustion:2}}}));
assert.ok(!hpOnly({...hpPatch,effects:[]}));
assert.ok(!hpOnly({system:{attributes:{hp:{other:1}}}}));
assert.ok(!hpOnly({}));
assert.ok(motionOnly({_id:'t',x:1,y:2,elevation:3}));
assert.ok(!motionOnly({x:1,hidden:true}));
const dummy={statuses:new Set(),system:{attributes:{}},effects:[]};
const key=statusKey(dummy);
dummy.statuses.add('unconscious');
assert.notEqual(key,statusKey(dummy));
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
const bar=new LifeHud({},{});bar.lifeBox={};
assert.equal(bar.amount,'1');
for(const amount of ['1','','7']){
 bar.amount=amount;
 const step=amount==='7'?7:1;
 for(const op of ['hurt','heal'])assert.deepEqual(bar.plan(a.actor,op,''),{action:op,value:step});
 assert.deepEqual(bar.plan(a.actor,'plus','temp'),{action:'temp',value:4+step});
 assert.deepEqual(bar.plan(a.actor,'minus','tempmax'),{action:'tempmax',value:-step});
}
for(const amount of ['0','-1','1.5','1e2','100000']){
 bar.amount=amount;
 for(const op of ['hurt','heal','plus','minus'])assert.throws(()=>bar.plan(a.actor,op,'temp'),/点数/);
}
bar.lifeBox={querySelector:()=>({value:'',validity:{badInput:true}})};
assert.throws(()=>bar.plan(a.actor,'heal',''),/点数/);
bar.lifeBox={};bar.amount='9';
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
assert.deepEqual(log,[],'successful group updates and undo must be silent');
b.actor.system.attributes.hp.value=22;
await edit([a,b],'undo-hp');assert.deepEqual(hps(),[[32,4],[32,4],[22,0],[32,4]]);
assert.equal(bar.groupUndo.records.size,1);assert.equal(log.length,1);assert.match(log.at(-1),/跳过 1/);
bar.amount='0';await assert.rejects(()=>edit([a,b],'hurt'),/点数/);
bar.amount='';
await edit([a,b],'heal');
assert.deepEqual(hps(),[[32,4],[33,4],[23,0],[32,4]]);
await edit([a,b],'hurt');
assert.deepEqual(hps(),[[32,4],[33,3],[22,0],[32,4]]);
assert.equal(log.length,1,'only one warning for the skipped target');
console.log('HP, default amount, invalid input and multi-target assertions passed');
