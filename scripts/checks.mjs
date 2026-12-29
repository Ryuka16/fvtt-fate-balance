import {ID,createCatalog,labelOf,statusNames as names} from './catalog.mjs';
import {preferences} from './service.mjs';

export const abilities={str:'力量',dex:'敏捷',con:'体质',int:'智力',wis:'感知',cha:'魅力'};
export const skills={acr:'体操',ani:'驯兽',arc:'奥秘',ath:'运动',dec:'欺瞒',his:'历史',ins:'洞悉',itm:'威吓',inv:'调查',med:'医药',nat:'自然',prc:'察觉',prf:'表演',per:'游说',rel:'宗教',slt:'巧手',ste:'隐匿',sur:'求生'};
export const kinds={save:'豁免',check:'属性检定',skill:'技能检定',direct:'直接结算'};
export const damageNames={fire:'火焰',cold:'冷冻',acid:'强酸',lightning:'闪电',thunder:'雷鸣',necrotic:'暗蚀',radiant:'光耀',force:'力场',psychic:'心灵',poison:'毒素',slashing:'挥砍',piercing:'穿刺',bludgeoning:'钝击',healing:'治疗',temphp:'临时生命'};

export const common=Object.keys(names).slice(0,14).map(s=>'status:'+s);
export const signed=n=>n>=0?'+'+n:String(n);
export const gm=()=>{if(!game.user?.isGM)throw Error('批量裁判仅限 GM。');};
export const active=id=>!!game.modules.get(id)?.active;
export const pref=()=>game.settings.get(ID,'batchUI');
export const saveUI=patch=>game.settings.set(ID,'batchUI',{...pref(),...patch});
export const spellDC=a=>a?.system?.attributes?.spell?.dc;
export const source=uuid=>uuid?fromUuidSync(uuid,{strict:false}):null;
export const turnActor=()=>game.combat?.combatant?.actor;
export function chatActor(){
 for(const m of [...game.messages].reverse()){
  if(m.author?.isGM||!m.speaker?.actor)continue;
  const a=ChatMessage.getSpeakerActor(m.speaker);if(a)return a;
 }
}
export const describe=c=>c.kind==='direct'?'直接结算':(c.kind==='skill'?skills[c.skill]+'检定':abilities[c.ability]+(c.kind==='save'?'豁免':'检定'))+' · DC '+c.dc;
export function defaults(){
 return {kind:'save',ability:'dex',skill:'prc',dc:pref().dc??15,origin:'',bind:false,title:'',keys:[],scope:'fail',
  damage:false,type:'fire',amount:'',success:'half',each:false,ignore:false,
  timed:false,note:'',img:'',rules:[],ac:0,expiry:'manual',rounds:1,repeat:'',link:true};
}
export async function directory(){
 const ce=active('dfreds-convenient-effects')&&game.dfreds?.effectInterface;
 let convenient=[];
 if(ce)try{convenient=await ce.findEffects();}catch(e){ui.notifications.warn('CE 目录未加载 · '+e.message);}
 const p=preferences();
 const entries=createCatalog({statuses:CONFIG.statusEffects,convenient,modules:[...game.modules],localize:s=>game.i18n.localize(s)});
 for(const e of entries){
  const alt=names[e.id];
  e.name=labelOf(e,p);
  if(e.kind==='status'&&e.name===e.originalName&&!/[\u3400-\u9fff]/.test(e.name))e.name=alt||(/^[A-Za-z0-9_-]+\./.test(e.name)?e.id:e.name);
  e.search=[e.name,e.originalName,e.id,alt,e.kind,e.source.name].join(' ').toLowerCase();
 }
 return new Map(entries.map(e=>[e.key,e]));
}
export {tokensInTemplate,scanTemplate} from './template-targets.mjs';
export function rowFor(token){
 const d=token.document??token,a=d.actor;
 if(!a||!a.system?.abilities||d.parent?.id!==canvas.scene?.id)return null;
 return {id:d.id,scene:d.parent.id,uuid:a.uuid,base:d.actorId,adv:'normal',bonus:0,override:null,result:null,manual:null,lr:false,error:''};
}
export function docFor(r){
 const d=canvas.scene?.id===r.scene&&canvas.scene.tokens.get(r.id);
 return d?.actor?.uuid===r.uuid&&d.actorId===r.base?d:null;
}
export function modFor(a,c){
 if(!a||c.kind==='direct')return '';
 const b=a.system.abilities[c.ability],s=a.system.skills?.[c.skill];
 const v=c.kind==='skill'?s?.total:c.kind==='save'?b?.save?.value:b?.check?.value??b?.mod;
 return Number.isFinite(v)?signed(v):'—';
}
export function resistance(a){
 const res=a?.system?.resources?.legres;
 if(res?.max>0)return {doc:a,path:'system.resources.legres.spent',left:res.value,spent:res.spent};
 const i=a?.items?.find(i=>(i.system.identifier==='legendary-resistance'||/^(?:传奇抗性|傳奇抗性|legendary resistance)/i.test(i.name))&&Number(i.system.uses?.max)>0);
 if(i)return {doc:i,path:'system.uses.spent',left:Number(i.system.uses.value??i.system.uses.max-i.system.uses.spent),spent:i.system.uses.spent};
}
export function passed(r,c){
 if(!r.result||c.kind==='direct')return null;
 if(r.override!==null)return r.override;
 if(game.settings.get(ID,'naturals')&&[1,20].includes(r.result.natural))return r.result.natural===20;
 return r.result.total>=c.dc;
}
export function chosen(r,c){
 if(r.manual!==null)return r.manual;
 const ok=passed(r,c);
 return c.kind==='direct'||c.scope==='all'||ok===null||ok===(c.scope==='pass');
}
export function portion(r,c){
 if(!c.damage||r.manual===false)return 0;
 if(c.kind==='direct'||!passed(r,c))return 1;
 return {none:0,half:0.5,full:1}[c.success];
}
export function immunity(a,e){
 const ci=a?.system?.traits?.ci?.value;
 return ci?.has(e.id)||[...(e.definition.statuses??[])].some(id=>ci?.has(id));
}
export function validateRoll(c){
 if(c.kind==='direct')return;
 if(!Number.isInteger(c.dc)||c.dc<0||c.dc>999)throw Error('请填写 0 到 999 的整数 DC。');
}
export function clearRoll(r){Object.assign(r,{result:null,override:null,manual:null,lr:false,error:''});}

// Only marked rolls belong to this panel. Keep the system's passive modifiers and hooks.
export function installRollHooks(){
 Hooks.on('dnd5e.preRollV2',(c,d,m)=>{
  if(!c.rolls?.[0]?.options?.lhBoardRoll)return;
  d.configure=false;m.create=false;m.rollMode='selfroll';
 });
 Hooks.on('dnd5e.postBuildRollConfig',(_c,roll)=>{
  const mode=roll.options?.lhBoardRoll;
  if(!mode||mode==='normal')return;
  const modes=CONFIG.Dice.D20Roll.ADV_MODE;
  roll.options.advantageMode=mode==='adv'?modes.ADVANTAGE:modes.DISADVANTAGE;
 });
 // Midi queues DSN even when message.create=false. Filter only this module's marked dice.
 if(active('midi-qol')&&active('dice-so-nice')&&globalThis.libWrapper){
  let installed=false;
  const install=()=>{
   if(installed||!game.dice3d?.showForRoll)return;
   try{
    libWrapper.register(ID,'game.dice3d.showForRoll',function(wrapped,roll,...rest){
     if(roll?.options?.lhBoardRoll)return Promise.resolve(false);
     return wrapped(roll,...rest);
    },'MIXED');
    installed=true;
   }catch(e){console.warn(ID,'DSN',e);}
  };
  install();Hooks.once('diceSoNiceReady',install);
 }
}
export async function rollOne(r,c){
 gm();validateRoll(c);clearRoll(r);
 const a=docFor(r)?.actor;
 if(!a)throw Error('目标已离场，请重新抓取。');
 if(!Number.isInteger(r.bonus)||Math.abs(r.bonus)>999)throw Error('临时调整须为 ±999 内的整数。');
 const config={target:c.dc,rolls:[{parts:r.bonus?[String(r.bonus)]:[],options:{lhBoardRoll:r.adv}}],
  midiOptions:{fastForward:true,simulate:true},...(c.kind==='skill'?{skill:c.skill}:{ability:c.ability})};
 const method={save:'rollSavingThrow',check:'rollAbilityCheck',skill:'rollSkill'}[c.kind];
 const rolls=await a[method](config,{configure:false},{create:false,rollMode:'selfroll'});
 const roll=Array.isArray(rolls)?rolls[0]:rolls;
 if(!Number.isFinite(roll?.total))throw Error('本次掷骰被取消，请重掷。');
 const die=roll.d20??roll.dice.find(d=>d.faces===20);
 const kept=die?.results.find(d=>d.active!==false&&!d.discarded);
 const natural=kept?.result??die?.total;
 const faces=die?.results.map(d=>d.result).join('/')||'—';
 const delta=roll.total-(natural??0);
 r.result={total:roll.total,natural,faces,delta,formula:roll.formula,
  detail:`${faces}${faces.includes('/')?'→'+natural:''} ${signed(delta)} = ${roll.total}`};
 if(pref().dice&&game.dice3d){
  const copy=Roll.fromData(JSON.parse(JSON.stringify(roll)));delete copy.options.lhBoardRoll;
  for(const d of copy.dice)for(const res of d.results)delete res.hidden;
  Promise.resolve(game.dice3d.showForRoll(copy,game.user,false)).catch(e=>console.warn(ID,e));
 }
}

// A linked Token writes the base Actor. Untouched values of synthetic siblings
// may still inherit from that Actor. Never patch an unselected Token to compensate.
export function checkLinks(ds){
 const linked=new Set(ds.filter(d=>d.actorLink).map(d=>d.actorId));
 if(!linked.size)return;
 const ids=new Set(ds.map(d=>d.id));
 const sibling=canvas.scene.tokens.find(t=>!t.actorLink&&linked.has(t.actorId)&&!ids.has(t.id));
 if(sibling)throw Error('未执行。未选中的「'+sibling.name+'」可能继承同一张角色卡的生命变化。请取消关联棋子的勾选，或将同卡的独立棋子一起选中。');
}
