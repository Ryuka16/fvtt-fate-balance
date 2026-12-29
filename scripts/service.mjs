import {ID,createCatalog,labelOf,safePreferences} from './catalog.mjs';

export const providers=new Map();

// Accept only known, purely numeric updates. Composite changes (including
// effects or flags from another module) take the normal refresh path.
function onlyKeys(change,allowed){
 if(!change||typeof change!=='object')return false;
 const keys=Object.keys(change).filter(k=>k!=='_id'&&k!=='_stats');
 return keys.length>0&&keys.every(k=>allowed.includes(k));
}
export const motionOnly=change=>onlyKeys(change,['x','y','elevation','rotation']);
export function hpOnly(change){
 const attributes=change?.system?.attributes;
 return onlyKeys(change,['system'])&&onlyKeys(change.system,['attributes'])&&
  onlyKeys(attributes,['hp'])&&onlyKeys(attributes.hp,['value','temp','tempmax','max']);
}
export function statusKey(actor){
 return JSON.stringify([[...actor.statuses],actor.system.attributes?.exhaustion,
  Array.from(actor.effects,e=>[e.id,!!e.disabled,!!e.isSuppressed])]);
}
const records=[];
export function log(action,data){records.push({at:new Date().toISOString(),action,...data});if(records.length>80)records.shift();}
export function diagnostics(){return records.slice();}
export function preferences(){return safePreferences(game.settings.get(ID,'preferences'));}
let preferenceQueue=Promise.resolve();
export function savePreferences(change){
  const run=preferenceQueue.then(async()=>{const next=preferences();change(next);await game.settings.set(ID,'preferences',safePreferences(next));return next;});
  preferenceQueue=run.catch(()=>{});return run;
}
export function actorEffects(actor){return [...(actor?.allApplicableEffects?.()??actor?.effects??[])];}
const enabled=e=>!e.disabled&&!e.isSuppressed;
const owned=(actor,e)=>e.parent===actor||e.parent?.uuid===actor?.uuid;
function isAuto(effect){return ['dnd5ebloodied000','dnd5eencumbered0'].includes(effect.id);}
export function directStatusEffects(actor,entry){
  const def=entry.definition;
  return [...(actor.effects??[])].filter(e=>def._id?e.id===def._id:e.statuses?.size===1&&e.statuses.has(entry.id));
}
function ceApplied(actor,entry){
  return [...(actor.effects??[])].filter(e=>{
    const flags=e.flags?.['dfreds-convenient-effects'];
    return flags?.isConvenient&&(flags.ceEffectId===entry.id||e.id===entry.id||e.name===entry.originalName);
  });
}
const countMode=effect=>['count','countDeleteDecrement'].includes(effect?.flags?.dae?.stackable);
const countOf=effect=>countMode(effect)?Math.max(1,Number(effect.flags.dae.stackCount)||1):1;
export function stateOf(actor,entry){
  if(entry.kind==='provider')return entry.provider.getState(actor,entry.definition);
  if(entry.kind==='status'&&entry.id==='concentrating'){
    const effects=[...(actor.concentration?.effects??[])].filter(enabled);
    if(effects.length)return {active:true,count:effects.length,instances:effects.length,layered:false,readonly:false,effects};
  }
  if(entry.kind==='status'&&entry.id==='exhaustion'&&game.system.id==='dnd5e'){
    const level=Number(actor.system.attributes.exhaustion);
    return {active:level>0,count:Number.isFinite(level)?level:0,layered:true,max:Number(CONFIG.DND5E.conditionTypes.exhaustion.levels),readonly:!Number.isFinite(level),effects:directStatusEffects(actor,entry)};
  }
  if(entry.kind==='status'){
    const direct=directStatusEffects(actor,entry),all=actorEffects(actor).filter(e=>enabled(e)&&e.statuses?.has(entry.id));
    const active=all.length>0||direct.some(enabled)||actor.statuses?.has(entry.id);
    const inherited=active&&!direct.some(enabled);
    const automatic=game.system.id==='dnd5e'&&['encumbered','heavilyEncumbered','exceedingCarryingCapacity'].includes(entry.id);
    const layers=direct.filter(enabled),layered=layers.some(countMode);
    return {active:Boolean(active),count:layered?layers.reduce((n,e)=>n+countOf(e),0):Number(Boolean(active)),layered,readonly:inherited||automatic,reason:automatic?'由系统按照实际负重自动计算':inherited?'由其他效果提供：'+all.map(e=>e.name).join('、'):'',effects:direct,disabled:direct.length>0&&!direct.some(enabled)};
  }
  if(entry.kind==='ce'){
    const effects=ceApplied(actor,entry),active=effects.filter(enabled);
    const mode=entry.definition.flags?.dae?.stackable;
    const layered=['count','multi','countDeleteDecrement'].includes(mode)||active.some(countMode)||Boolean(entry.definition.flags?.['dfreds-convenient-effects']?.stackable);
    return {active:active.length>0,count:active.reduce((n,e)=>n+countOf(e),0),layered,effects,readonly:false};
  }
  const effect=entry.definition;
  return {active:enabled(effect),count:enabled(effect)?countOf(effect):0,layered:countMode(effect),readonly:isAuto(effect)||!owned(actor,effect),reason:isAuto(effect)?'由系统自动计算':!owned(actor,effect)?'来自物品：'+(effect.parent?.name??''):'',effects:[effect]};
}
export async function loadEntries(actor){
  const ce=game.modules.get('dfreds-convenient-effects')?.active?game.dfreds?.effectInterface:null;
  const errors=[];let convenient=[];
  if(ce?.findEffects)try{convenient=await ce.findEffects();}catch(error){errors.push('Convenient Effects：'+error.message);}
  const entries=createCatalog({statuses:CONFIG.statusEffects,convenient,modules:[...game.modules.values()],localize:s=>game.i18n.localize(s)});
  const represented=new Set();
  for(const entry of entries)for(const e of entry.kind==='ce'?ceApplied(actor,entry):directStatusEffects(actor,entry))represented.add(e.uuid??e.id);
  // 补全原 HUD 列表之外的当前效果；物品被动只读展示，不因“取消全部”被删除。
  for(const effect of actorEffects(actor)){
    if(represented.has(effect.uuid??effect.id))continue;
    entries.push({key:'applied:'+(effect.uuid??effect.id),kind:'applied',id:effect.id,originalName:effect.name,img:effect.img??'',category:'extra',source:{id:'applied',name:effect.parent?.documentName==='Item'?'物品 · '+effect.parent.name:'当前效果',extension:true},definition:effect});
  }
  for(const [id,provider] of providers)try{
    for(const e of await provider.list(actor))entries.push({key:'provider:'+id+':'+e.id,kind:'provider',id:e.id,originalName:e.name,img:e.img??'',category:'extra',source:{id,name:provider.name,extension:true},provider,definition:e});
  }catch(error){errors.push(id+'：'+error.message);}
  const prefs=preferences();
  return {entries:entries.map(e=>({...e,name:labelOf(e,prefs),state:stateOf(actor,e)})),errors};
}
export function assertOwner(actor){if(!actor?.canUserModify?.(game.user,'update'))throw new Error('你没有修改这张角色卡的权限。');}
async function erase(effect){
  // DAE 的 countDeleteDecrement 会在删除时减一；完整解除先归为一层，再交给原删除流程。
  if(countMode(effect)&&countOf(effect)>1)await effect.update({'flags.dae.stackCount':1});
  await effect.delete();
}
export async function setExhaustion(actor,value){
  assertOwner(actor);const max=Number(CONFIG.DND5E.conditionTypes.exhaustion.levels);
  if(!Number.isInteger(value)||value<0||value>max)throw new Error(`力竭必须是 0—${max} 的整数。`);
  if(actor.system.attributes.exhaustion===value)return;
  await actor.update({'system.attributes.exhaustion':value});
  // Actor._onUpdate schedules _onUpdateExhaustion without awaiting its result.
  // Read the prepared level and do not send another update while it catches up.
  const until=performance.now()+4500;
  while(actor.system.attributes.exhaustion!==value){
    if(performance.now()>=until)throw Error('力竭效果还未同步，请核对角色后再操作。');
    await new Promise(resolve=>setTimeout(resolve,35));
  }
}
export async function changeEntry(actor,entry,{delta=0,remove=false}={}){
  assertOwner(actor);const state=stateOf(actor,entry);
  if(state.readonly)throw new Error(state.reason||'这个状态由系统管理。');
  if(entry.kind==='status'&&entry.id==='exhaustion'&&game.system.id==='dnd5e'){
    return setExhaustion(actor,remove?0:Math.min(state.max,Math.max(0,state.count+(delta||1))));
  }
  if(entry.kind==='provider')return entry.provider.change(actor,entry.definition,{delta,remove});
  const effects=state.effects??[];
  if(state.layered&&delta<0&&!remove){
    const effect=effects.filter(enabled).at(-1);if(!effect)return;
    const count=countOf(effect);
    if(count>1)return effect.update({'flags.dae.stackCount':count-1});
    return erase(effect);
  }
  if(state.layered&&delta>0&&!remove){
    const effect=effects.find(e=>enabled(e)&&countMode(e));
    if(effect)return effect.update({'flags.dae.stackCount':countOf(effect)+1});
    if(entry.kind==='ce')return game.dfreds.effectInterface.addEffect({effectId:entry.id,uuid:actor.uuid});
  }
  if(entry.kind==='applied')return entry.definition.update({disabled:remove||state.active});
  const deactivate=remove||(!delta&&state.active);
  if(deactivate&&entry.kind==='status'&&entry.id==='concentrating'&&actor.concentration?.effects?.size){
    if(state.effects.length===1)return actor.endConcentration(state.effects[0]);
    return CONFIG.ActiveEffect.documentClass._manageConcentration({button:0,preventDefault(){},stopPropagation(){}},actor);
  }
  if(deactivate){
    for(const effect of effects)if(owned(actor,effect))await erase(effect);
    return;
  }
  if(effects.length&&effects.every(e=>e.disabled)){
    for(const effect of effects)await effect.update({disabled:false});return;
  }
  if(entry.kind==='status')return actor.toggleStatusEffect(entry.id,{active:true});
  if(entry.kind==='ce')return game.dfreds.effectInterface.addEffect({effectId:entry.id,uuid:actor.uuid});
}
export function clearPlan(actor,entries=[]){
  const effects=[...(actor.effects??[])].filter(e=>enabled(e)&&!isAuto(e)&&((e.statuses?.size??0)>0||e.isTemporary||e.flags?.['dfreds-convenient-effects']?.isConvenient));
  return {effects,exhaustion:Number(actor.system.attributes.exhaustion)||0,external:entries.filter(e=>e.kind==='provider'&&e.state.active&&!e.state.readonly)};
}
export async function clearAll(actor,plan=clearPlan(actor)){
  assertOwner(actor);const failures=[];
  if(plan.exhaustion>0)try{await setExhaustion(actor,0);}catch(error){failures.push('力竭：'+error.message);}
  // 逐项经过真实 delete/hooks，保留 midi、DAE 的清理逻辑；不碰装备/职业的永久被动。
  for(const effect of plan.effects){
    if(!actor.effects.get(effect.id))continue;
    try{if(actor.concentration?.effects?.has(effect.id))await actor.endConcentration(effect);else await erase(effect);}catch(error){failures.push(effect.name+'：'+error.message);}
  }
  for(const entry of plan.external??[])try{await entry.provider.change(actor,entry.definition,{remove:true,delta:0});}catch(error){failures.push(entry.name+'：'+error.message);}
  if(failures.length)throw new Error('部分效果未能解除：'+failures.join('；'));
}
export function registerProvider(id,provider){
  if(!id||!provider?.name||typeof provider.list!=='function'||typeof provider.getState!=='function'||typeof provider.change!=='function')throw new Error('效果提供者需要 name、list、getState、change。');
  if(providers.has(id))throw new Error('效果提供者已注册：'+id);
  providers.set(id,provider);return()=>providers.delete(id);
}
