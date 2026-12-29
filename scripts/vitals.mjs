import {assertOwner} from './service.mjs';
import {gm} from './checks.mjs';

const BG='fvtt-bg3-downed', hpPath='system.attributes.hp.', deathPath='system.attributes.death.';
const num=v=>Number.isFinite(v)?v:0;
const bounded=(value,min=0,max=99999)=>{
 if(!/^-?\d+$/.test(String(value).trim())||!Number.isSafeInteger(+value)||+value<min||+value>max)
  throw Error('请填入 '+min+' 到 '+max+' 之间的整数。');
 return +value;
};
export function directEffect(a,id){
 const def=CONFIG.statusEffects.find(s=>s.id===id);
 if(!def)return null;
 const e=def._id?a.effects.get(def._id):a.effects.find(v=>v.statuses?.size===1&&v.statuses.has(id)&&v.name===game.i18n.localize(def.name));
 if(!e||e.parent!==a||e.disabled||e.isSuppressed||!e.statuses?.has(id)||e.origin?.includes('Item.'))return null;
 return e;
}
export function vitals(a){
 const {hp,death}=a.system.attributes;
 const bg=game.modules.get(BG)?.active&&a.type==='character';
 const success=num(death?.success),failure=num(death?.failure);
 const dead=failure>=3||a.statuses.has('dead');
 const stable=!dead&&(success>=3||a.statuses.has('stable')||!!(bg&&a.flags[BG]?.stable));
 const c=game.combat,cb=c?.combatant,last=a.flags[BG]?.lastRoll;
 const used=!!(bg&&c?.started&&cb?.actor?.uuid===a.uuid&&(
  (last?.combat===c.id&&last?.combatant===cb.id&&last?.round===c.round)||
  c.flags[BG]?.turns?.[cb.id]?.round===c.round));
 return {hp:num(hp.value),max:num(hp.effectiveMax??hp.max),temp:num(hp.temp),tempmax:num(hp.tempmax),
  dies:!!death,success,failure,dead,stable,used,bg,
  block:!death?'该角色不支持死亡豁免':dead?'已死亡':stable?'伤势稳定':hp.value>0?'生命归零后可投':used?'本回合已投或正在投掷':''};
}
const state=a=>{
 const raw=a._source.system.attributes,v=vitals(a);
 return {uuid:a.uuid,hp:raw.hp.value,temp:raw.hp.temp,tempmax:raw.hp.tempmax,max:v.max,
  success:v.success,failure:v.failure,dead:!!directEffect(a,'dead'),stable:!!directEffect(a,'stable'),
  bgStable:v.bg&&!!a.flags[BG]?.stable};
};
async function mark(a,id,on){
 if(on&&!a.statuses.has(id))await a.toggleStatusEffect(id,{active:true,overlay:id==='dead'});
 if(!on){const effect=directEffect(a,id);if(effect)await effect.delete();}
}
function deathPatch(v,success,failure){
 return v.dies?{[deathPath+'success']:success,[deathPath+'failure']:failure}:{};
}
async function apply(a,v,op,val){
 if(op==='death-roll'){
  if(v.block)throw Error(v.block);
  const rolls=await a.rollDeathSave({midiOptions:{fastForward:true}},{configure:false},{data:{speaker:ChatMessage.getSpeaker({actor:a,token:a.token})}});
  if(!rolls?.length)return;
  const post=vitals(a);
  if(post.failure>=3)await mark(a,'dead',true);
  if(v.success===2&&!post.hp&&!post.success&&!post.failure&&!post.stable&&!post.dead)await mark(a,'stable',true);
  return;
 }
 if(op==='hurt'||op==='heal'){
  const amount=bounded(val,1);
  if(op==='hurt')await a.applyDamage(amount);
  else await a.applyDamage([{value:amount,type:'healing',properties:new Set()}]);
  if(op==='heal'&&a.system.attributes.hp.value>0){await mark(a,'dead',false);await mark(a,'stable',false);}
  return;
 }
 if(op==='full'||op==='kill'||op==='zero'){
  const full=op==='full',kill=op==='kill';
  if(full&&v.max<1)throw Error('请先设置生命上限。');
  const values={[hpPath+'value']:full?v.max:0,...deathPatch(v,0,kill?3:0)};
  if(!full)values[hpPath+'temp']=0;
  await a.update(values);
  if(kill&&a.system.attributes.hp.value>0)throw Error('生命未归零，未添加死亡标记。');
  await mark(a,'stable',false);
  await mark(a,'dead',kill);
  return;
 }
 if(['temp','tempmax'].includes(op)){
  const target=bounded(val,op==='temp'?0:-99999);
  const delta=target-v[op];
  const patch={[hpPath+op]:num(a._source.system.attributes.hp[op])+delta};
  if(op==='tempmax'){
   const max=v.max+delta;
   if(max<1)throw Error('调整后的生命上限至少为 1。');
   if(a._source.system.attributes.hp.value>max)patch[hpPath+'value']=max;
  }
  if(op==='temp'&&patch[hpPath+op]<0)throw Error('部分临时生命来自其他效果。');
  if(delta)await a.update(patch);
  return;
 }
 if(['success','failure','reset-death'].includes(op)){
  if(!v.dies||v.hp>0)throw Error('生命归零后才能修改死亡豁免。');
  const wanted=op==='reset-death'?0:bounded(val,1,3);
  const n=v[op]===wanted?wanted-1:wanted;
  const success=op==='reset-death'||(op==='failure'&&n===3)?0:op==='success'?n:v.success;
  const failure=op==='reset-death'||(op==='success'&&n===3)?0:op==='failure'?n:v.failure;
  if(failure===3&&op==='success'||success===3&&op==='failure')throw Error('请先重置死亡豁免。');
  await a.update(deathPatch(v,success,failure));
  await mark(a,'dead',failure>=3);await mark(a,'stable',success>=3);
  return;
 }
 throw Error('未知生命操作。');
}
export async function editVital(a,op,val,record){
 gm();assertOwner(a);
 const before=state(a),v=vitals(a);
 if(op==='undo-hp'){
  if(!record||JSON.stringify(before)!==JSON.stringify(record.after))throw Error('生命或死亡豁免已改变，不能覆盖后续操作。');
  const s=record.before;
  await a.update({[hpPath+'value']:s.hp,[hpPath+'temp']:s.temp,[hpPath+'tempmax']:s.tempmax,
   ...deathPatch(v,s.success,s.failure),...(v.bg?{['flags.'+BG+'.stable']:!!s.bgStable}:{})});
  await mark(a,'dead',s.dead);await mark(a,'stable',s.stable);
  return null;
 }
 await apply(a,v,op,val);
 const after=state(a);
 return JSON.stringify(before)===JSON.stringify(after)?record:{before,after};
}
