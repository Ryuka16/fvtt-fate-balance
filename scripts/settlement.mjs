import {snapshot,detail,attachTuning,correctRows} from './tuning.mjs';
import {ID,escape as h} from './catalog.mjs';
import {stateOf,changeEntry,assertOwner,setExhaustion} from './service.mjs';
import {checkLinks,active,gm,docFor,chosen,passed,portion,resistance,immunity,describe,damageNames,validateRoll,signed,source} from './checks.mjs';

export const ledger=[];
let locked=false;
export const rules={slow:'移速减半',stop:'移速归零',next:'下次攻击劣势',adv:'攻击优势',dis:'攻击劣势',grant:'受击优势',guard:'受击劣势'};
export const spans={manual:'手动解除',turnEnd:'目标下回合末',turnStart:'目标下回合初',turnEndSource:'来源下回合末',turnStartSource:'来源下回合初','1Attack':'下次攻击后',minute:'1 分钟（10 轮）',rounds:'自定轮数'};
const prop=(d,k)=>foundry.utils.getProperty(d,k);
const resolve=id=>fromUuidSync(id,{strict:false});
const marked=(e,b)=>e?.flags?.[ID]?.batch===b.id;
const err=message=>{throw Error(message);};
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const levelPath='system.attributes.exhaustion';
const valueAt=(doc,path)=>path===levelPath?prop(doc,path):prop(doc._source??doc,path)??prop(doc,path);
const writeFields=(doc,values)=>Object.hasOwn(values,levelPath)&&Object.keys(values).length===1
 ?setExhaustion(doc,values[levelPath]):doc.update({...values});
const fields=(d,keys)=>Object.fromEntries(keys.map(k=>[k,valueAt(d,k)]));
const hpFields=['system.attributes.hp.value','system.attributes.hp.temp'];
function remember(b,d,keys,before,label){
 const after=fields(d,keys);
 if(!same(before,after))b.ops.push({doc:d.uuid,before,after,label});
}
async function patch(b,d,values,label){
 const keys=Object.keys(values),before=fields(d,keys);
 try{await writeFields(d,values);}finally{remember(b,d,keys,before,label);}
 if(!keys.every(k=>valueAt(d,k)===values[k]))err(label+'写入未生效');
}
function added(b,e,label){
 b.ops.push({doc:e.uuid,created:true,stamp:e._stats?.createdTime,label,batch:marked(e,b)});
}
function validate(board){
 const {c,rows,entries}=board;
 gm();validateRoll(c);
 if(!rows.length)err('请先选择目标。');
 if(c.kind!=='direct'&&rows.some(r=>!r.result))err('还有未掷骰的目标，请重掷或移除。');
 if(c.kind==='direct'&&!c.keys.length&&!c.damage&&!c.timed)err('请先选择状态、伤害或定时效果。');
 if(c.kind==='direct'&&!rows.some(r=>chosen(r,c)))err('没有勾选结算对象。');
 if(c.keys.some(k=>!entries.has(k)))err('预设中的状态已不在目录中，请移除缺失项。');
 if(c.damage){
  const f=c.amount.trim().toLowerCase().replace(/\s+/g,'');
  if(!/^(?:\d*d\d+|\d+)(?:[+-](?:\d*d\d+|\d+))*$/.test(f)||f.length>90||
   [...f.matchAll(/(\d*)d(\d+)/g)].some(m=>Number(m[1]||1)>200||Number(m[2])<1||Number(m[2])>10000)||!Roll.validate(f))
   err('伤害请输入非负整数或普通骰式，如 4d6+3。');
  if(!damageNames[c.type])err('请选择伤害类型。');
 }
 if(c.timed){
  if(c.expiry.endsWith('Source')&&!source(c.origin))err('请指定效果来源角色。');
  if(c.expiry==='rounds'&&(!Number.isInteger(c.rounds)||c.rounds<1||c.rounds>999))err('轮数应为 1 到 999。');
  if(c.repeat&&c.kind!=='save')err('每回合重过豁免需要先选择豁免。');
  if(c.repeat||c.rules.some(k=>!['slow','stop'].includes(k))||c.expiry==='1Attack'){
   if(!active('midi-qol')||!active('dae'))err('该自动效果需要启用 Midi-QOL 和 DAE。');
  }
  if((c.expiry.startsWith('turn')||['rounds','minute'].includes(c.expiry))&&!active('times-up'))err('自动按时结束需要启用 Times Up，或选择手动解除。');
  if(!Number.isInteger(c.ac)||Math.abs(c.ac)>100)err('AC 调整须为 ±100 内的整数。');
  if(c.img&&!/^(?:icons|systems|modules|worlds|assets|[^:/\\]+)\/[^<>"]+\.(?:webp|svg|png|jpg|jpeg|gif)$/iu.test(c.img))err('请填写游戏内图片相对路径，或留空。');
 }
 const ids=new Set();
 for(const r of rows){
  const a=docFor(r)?.actor;
  if(!a)err('有目标已离场或换卡，请重新抓取。');
  assertOwner(a);
  if(ids.has(a.uuid))err('同一关联角色不能重复结算。');ids.add(a.uuid);
  if(r.lr&&!(resistance(a)?.left>0))err(a.name+' 的传奇抗性已耗尽。');
  if(portion(r,c)&&!a.system.attributes.hp)err(a.name+' 没有生命值属性。');
 }
}
async function rollAmount(c){
 const r=await new Roll(c.amount.toLowerCase().replace(/\s+/g,'')).evaluate();
 if(!Number.isSafeInteger(r.total)||r.total>1000000)err('伤害点数超出上限。');
 return Math.max(0,r.total);
}
async function damage(b,out,a,c,raw,factor){
 const value=Math.floor(raw*factor),before=fields(a,hpFields),index=b.ops.length;
 try{
  if(value)await a.applyDamage([{value,type:c.type,properties:new Set()}],c.ignore?{ignore:{immunity:true,resistance:true}}:{});
 }finally{remember(b,a,hpFields,before,out.name+' · 生命');}
 out.tune=snapshot(a,c,raw,factor,before,b.ops[index]);
 out.tune.immune=!!a.system.traits?.di?.value?.has(c.type);
}
async function applyEntry(b,out,a,e){
 const label=out.name+' · '+e.name;
 if(immunity(a,e)){out.notes.push('免疫 '+e.name);return;}
 const state=stateOf(a,e);
 if(state.readonly||state.active&&!state.layered){out.notes.push((state.active?'已有 ':'系统管理 ')+e.name);return;}
 if(e.id==='exhaustion'&&e.kind==='status'){
  if(state.count>=state.max){out.notes.push('力竭已满');return;}
  await patch(b,a,{'system.attributes.exhaustion':state.count+1},label);
  out.visible.push(e.name+' +1');return;
 }
 if(state.disabled||state.effects?.some(x=>x.disabled)){out.notes.push('已有停用项 '+e.name);return;}
 const prior=new Map([...a.effects].map(x=>[x.id,x.flags.dae?.stackCount??1]));
 let result,newEffects=[];
 try{result=await changeEntry(a,e,{delta:state.layered?1:0});}
 finally{
  const updated=stateOf(a,e);
  for(const effect of updated.effects??[]){
   if(!prior.has(effect.id)){
    added(b,effect,label);newEffects.push(effect);
   }else if((effect.flags.dae?.stackCount??1)!==prior.get(effect.id)){
    remember(b,effect,['flags.dae.stackCount'],{'flags.dae.stackCount':prior.get(effect.id)},label);
   }
  }
  if(result?.documentName==='ActiveEffect'&&result.parent?.uuid===a.uuid&&!prior.has(result.id)&&!newEffects.some(x=>x.id===result.id)){
   added(b,result,label);newEffects.push(result);
  }
 }
 if(!newEffects.length&&!stateOf(a,e).active){out.notes.push('未生效 '+e.name);return;}
 out.visible.push(e.name+(state.layered?' +1':''));
 return newEffects;
}
function effectData(c,b,nextOnly=false){
 const changes=[],specialDuration=[],duration={};
 const change=(key,mode,v,priority=20)=>changes.push({key,mode,value:String(v),priority});
 const modes=CONST.ACTIVE_EFFECT_MODES;
 const name=(c.note||c.title||'临场效果').trim().slice(0,64)||'临场效果';
 const midi={adv:'advantage',dis:'disadvantage',next:'disadvantage',grant:'grants.advantage',guard:'grants.disadvantage'};
 const keys=nextOnly?['next']:c.rules.filter(k=>k!=='next');
 for(const k of keys){
  if(['slow','stop'].includes(k)){
   for(const move of ['walk','fly','swim','climb','burrow'])change('system.attributes.movement.'+move,modes.MULTIPLY,k==='slow'?0.5:0,30);
  }else if(midi[k])change('flags.midi-qol.'+midi[k]+'.attack.all',modes.CUSTOM,1);
 }
 if(!nextOnly&&c.ac)change('system.attributes.ac.bonus',modes.ADD,c.ac);
 if(!nextOnly&&c.repeat){
  const clean=name.replace(/[,=@#;\r\n"]/g,' ').trim()||'重过豁免';
  change('flags.midi-qol.OverTime',modes.CUSTOM,`turn=${c.repeat},saveDC=${c.dc},saveAbility=${c.ability},saveCount=1-,label=${clean}`);
 }
 if(nextOnly)specialDuration.push('1Attack');
 if(c.expiry==='minute'||c.expiry==='rounds'){
  const n=c.expiry==='minute'?10:c.rounds;
  if(game.combat?.started)Object.assign(duration,{rounds:n,startRound:game.combat.round,startTurn:game.combat.turn});
  else Object.assign(duration,{seconds:n*6,startTime:game.time.worldTime});
 }else if(c.expiry!=='manual'&&!specialDuration.includes(c.expiry))specialDuration.push(c.expiry);
 if(specialDuration.length&&game.combat?.started)Object.assign(duration,{startRound:game.combat.round,startTurn:game.combat.turn});
 return {name:name+(nextOnly?' · 下次攻击劣势':''),img:c.img||'icons/svg/aura.svg',transfer:false,disabled:false,
  origin:source(c.origin)?.uuid??null,changes,duration,flags:{dae:{specialDuration,stackable:'multi'},[ID]:{batch:b.id}}};
}
async function timed(b,out,a,c,children){
 const separate=c.rules.includes('next');
 const main=!separate||c.rules.length>1||c.ac||c.repeat||children.length;
 const data=[...(main?[effectData(c,b)]:[]),...(separate?[effectData(c,b,true)]:[])];
 const created=await a.createEmbeddedDocuments('ActiveEffect',data);
 for(const e of created){added(b,e,out.name+' · '+e.name);out.visible.push(e.name);}
 if(created.length!==data.length)err('定时效果创建不完整。');
 if(main){
  const parent=created[0];
  for(const dep of [...(c.link?children:[]),...created.slice(1)]){
   if(!dep.flags.dnd5e?.dependentOn)await dep.setFlag('dnd5e','dependentOn',parent.uuid);
  }
 }
}
function renderCard(b){
 const brief=b.visibility==='brief';
 const rows=b.rows.filter(r=>!r.hidden||b.visibility==='gm');
 const lines=[];
 for(const [key,label] of [['fail','未通过'],['pass','通过'],['direct','直接结算']]){
  const group=rows.filter(r=>r.group===key);
  if(!group.length)continue;
  const list=group.map(r=>{
   const changes=[...r.visible,...(!brief&&r.tune?[detail(r.tune)]:[]),...(brief?[]:r.notes)];
   return `<div class="lqs-result"><div><b>${h(r.name)}</b>${brief?'':`<span>${h(r.detail)}</span>`}</div>${changes.length?`<small>${h(changes.join(' · '))}</small>`:''}</div>`;
  }).join('');
  lines.push(`<div class="lqs-group ${key}">${label} · ${group.length}</div>${list}`);
 }
 return `<section class="lqs-card"><header><strong>${h(b.title)}</strong><div>${h(b.test)}</div>${!brief&&b.summary?`<small>${h(b.summary)}</small>`:''}</header>${lines.join('')||'无公开目标'}${b.undone?'<footer>本次结算已撤销</footer>':b.partial?'<footer>部分撤销 · 仍有冲突</footer>':''}</section>`;
}
async function reverse(b){
 const conflicts=[];
 // Delete children first. Deleting a parent launches asynchronous dependent cleanup in dnd5e.
 const ops=[...b.ops].reverse();
 const child=op=>op.created&&resolve(op.doc)?.flags?.dnd5e?.dependentOn?1:0;
 ops.sort((x,y)=>child(y)-child(x));
 for(const op of ops){
  if(op.done)continue;
  try{
   const d=resolve(op.doc);
   if(op.created){
    if(d){
     if((op.stamp&&d._stats?.createdTime!==op.stamp)||(op.batch&&!marked(d,b)))err('同 ID 效果已被替换');
     await d.delete();
     if(resolve(op.doc))err('效果未删除');
    }
   }else{
    if(!d)err('目标不存在');
    const now=fields(d,Object.keys(op.after));
    if(!same(now,op.before)){
     if(!same(now,op.after))err('数值已有后续变动');
     await writeFields(d,op.before);
     if(!same(fields(d,Object.keys(op.before)),op.before))err('未完整恢复');
    }
   }
   op.done=true;
  }catch(e){conflicts.push(op.label+'（'+e.message+'）');}
 }
 b.partial=!!conflicts.length;b.undone=!b.partial;
 return conflicts;
}
function retain(b){ledger.unshift(b);if(ledger.length>10)ledger.pop();}
export async function settle(board){
 gm();if(locked)err('另一次结算正在处理。');
 locked=true;
 const {c,rows,entries,visibility}=board;
 const b={id:foundry.utils.randomID(),visibility,title:c.title.trim()||'批量裁判',test:describe(c),rows:[],ops:[]};
 try{
  validate(board);
  // Match the life sidebar. An unchecked or fully spared sibling must not
  // inherit damage from a linked actor. Keep the GM's ordering on the card.
  const plan=rows.map((row,index)=>({row,index,linked:!!docFor(row).actorLink}));
  const recipients=rows.filter(row=>portion(row,c)>0);
  const verifyLinks=()=>{
   const docs=recipients.map(docFor);
   if(docs.some(d=>!d))err('目标已离场或换卡，请重新抓取。');
   checkLinks(docs);
  };
  if(c.damage){verifyLinks();plan.sort((a,b)=>Number(a.linked)-Number(b.linked));}
  const shared=c.damage&&!c.each?await rollAmount(c):null;
  if(c.damage)b.summary=damageNames[c.type]+' '+c.amount+(c.each?' · 各自掷骰':/d/i.test(c.amount)?' = '+shared:'')+(c.kind==='direct'?'':' · 成功'+({half:'减半',full:'全额',none:'免除'}[c.success]));
  for(const {row:r,index,linked} of plan){
   if(c.damage&&linked&&portion(r,c)>0)verifyLinks();
   const d=docFor(r),a=d?.actor;if(!a)err('目标已离场，结算取消。');
   const out={name:d.name,hidden:d.hidden,group:c.kind==='direct'?'direct':passed(r,c)?'pass':'fail',
    detail:(r.result?.detail??'')+(r.lr?' · 传抗 −1':r.override!==null?' · 改判':''),visible:[],notes:[]};
   b.rows[index]=out;
   if(r.lr){
    const lr=resistance(a);if(!(lr?.left>0))err(d.name+' 传奇抗性已耗尽');
    await patch(b,lr.doc,{[lr.path]:lr.spent+1},d.name+' · 传奇抗性');
   }
   const factor=portion(r,c);
   if(c.damage&&r.manual!==false&&a.system.attributes.hp)await damage(b,out,a,c,shared??await rollAmount(c),factor);
   if(!chosen(r,c))continue;
   const children=[];
   for(const k of c.keys)children.push(...(await applyEntry(b,out,a,entries.get(k))??[]));
   if(c.timed)await timed(b,out,a,c,children);
  }
  const whisper=visibility==='gm'?ChatMessage.getWhisperRecipients('GM').map(u=>u.id):[];
  if(visibility==='gm'&&!whisper.length)err('未找到 GM 收件人。');
  const m=await ChatMessage.create({speaker:{alias:'命运天平'},content:renderCard(b),whisper,flags:{[ID]:{batch:b.id}}});
  if(!m)err('汇总卡发送失败。');
  b.message=m.id;retain(b);
  for(const el of document.querySelectorAll(`[data-message-id="${m.id}"]`))addUndo(m,el);
  return b;
 }catch(e){
  if(!b.ops.length)throw e;
  b.rows=b.rows.filter(Boolean);
  const failures=await reverse(b);
  if(failures.length){retain(b);board.done=true;}
  err(e.message+(failures.length?' · 待恢复 '+failures.join('、'):' · 已回滚本次改动'));
 }finally{locked=false;}
}
export const latest=()=>ledger.find(b=>!b.undone&&b.ops.some(op=>!op.done));
export async function undo(b=latest()){
 gm();if(locked)err('正在处理，请稍候。');
 if(!b||b.undone||!ledger.includes(b))err('找不到可撤销记录。');
 locked=true;
 try{
  const failed=await reverse(b);
  const m=game.messages.get(b.message);
  if(m)await m.update({content:renderCard(b)});
  Hooks.callAll('lhBoardUndo',b.id);
  if(failed.length)err('已跳过冲突项 · '+failed.join('、'));
 }finally{locked=false;}
}
async function revise(b,scope,reverseHP){
 gm();if(locked)err('正在处理，请稍候。');
 if(!ledger.includes(b)||b.undone||b.partial)err('本批记录已失效。');
 const m=game.messages.get(b.message);
 if(!m||m.flags?.[ID]?.batch!==b.id)err('原汇总卡已移除。');
 locked=true;
 try{
  const result=await correctRows(b,scope,reverseHP);
  // Render only in this GM's controls, never in the shared message.
  b.tuneSummary=scope==='all'&&!result.failures.length
   ?(reverseHP?'已撤回':'已应用')+' · 变化 '+result.changed+' 人，未变化 '+result.unchanged+' 人':'';
  const content=renderCard(b);
  if(m.content!==content)await m.update({content});
  // A public brief does not change when only HP changes. Refresh local controls in both chat surfaces.
  for(const el of document.querySelectorAll(`[data-message-id="${m.id}"]`)){
   const card=el.querySelector('.lqs-card');
   if(!card)continue;
   const template=document.createElement('template');template.innerHTML=content;
   card.replaceWith(template.content.firstElementChild);addUndo(m,el);
  }
  Hooks.callAll('lhBoardAdjusted',b.id);
  if(result.failures.length)err('已跳过 '+result.failures.join('、'));
 }finally{locked=false;}
}
export function addUndo(message,el){
 if(!game.user.isGM||!el)return;
 const id=message.flags?.[ID]?.batch;if(!id)return;
 const b=ledger.find(x=>x.id===id&&x.message===message.id);
 const card=el.querySelector('.lqs-card');
 if(!b||!card||b.undone||card.dataset.lqsMounted)return;
 card.dataset.lqsMounted='1';
 attachTuning(card,b,revise);
 if(!b.ops.some(op=>!op.done))return;
 const btn=document.createElement('button');btn.type='button';btn.className='lqs-undo';btn.textContent=b.partial?'重试冲突项':'撤销本次结算';
 btn.onclick=async e=>{e.stopPropagation();btn.disabled=true;
  try{await undo(b);}catch(e){ui.notifications.warn(e.message);}finally{btn.disabled=false;}
 };
 card.append(btn);
}
