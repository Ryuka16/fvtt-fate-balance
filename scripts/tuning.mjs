import {escape as h} from './catalog.mjs';
import {damageNames,gm,signed} from './checks.mjs';

export const hpKeys=['system.attributes.hp.value','system.attributes.hp.temp'];
const [HP,TEMP]=hpKeys;
const modes={calc:'原判',full:'×1',half:'½ 半伤',quarter:'¼ 伤害',double:'×2',triple:'×3',quad:'×4',zero:'免除',heal:'转治疗'};
const factors={full:1,half:0.5,quarter:0.25,double:2,triple:3,quad:4,zero:0,heal:1};
const eq=(one,two)=>hpKeys.every(k=>one[k]===two[k]);
export const readHP=a=>Object.fromEntries(hpKeys.map(k=>[k,foundry.utils.getProperty(a._source,k)??foundry.utils.getProperty(a,k)]));
const original=()=>({mode:'calc',offset:0});
const equal=(a,b)=>a.mode===b.mode&&a.offset===b.offset;
const format=m=>modes[m.mode]+(m.offset?' '+signed(m.offset):'');

// Raw rolls and original health live only in the issuing GM's in-memory ledger.
export function snapshot(a,c,raw,factor,before,op){
 const after=readHP(a);
 return {uuid:a.uuid,base:a.id,raw,factor,type:c.type,ignore:c.ignore,before,after,originalAfter:{...after},
  op,originalMax:a.system.attributes.hp.effectiveMax,applied:original(),draft:original(),off:false};
}
export function correctedInput(t,s){
 if(!Object.hasOwn(modes,s.mode)||!Number.isSafeInteger(s.offset)||Math.abs(s.offset)>9999)throw Error('修正值须为 −9999 至 +9999 的整数。');
 const mult=s.mode==='calc'?t.factor:factors[s.mode];
 return {type:s.mode==='heal'?'healing':t.type,value:s.mode==='zero'?0:Math.max(0,Math.floor(t.raw*mult)+s.offset)};
}
function healthAt(a,t,s){
 if(equal(s,original()))return {...t.originalAfter};
 const {type,value}=correctedInput(t,s);
 if(!value)return {...t.before};
 const options=t.ignore?{ignore:{immunity:true,resistance:true}}:{};
 const result=a.calculateDamage([{type,value,properties:new Set()}],options);
 if(!result||!Number.isFinite(result.amount)||result.tempMax)throw Error('系统未能计算该次调整');
 const hp=t.before[HP],temp=t.before[TEMP]??0;
 const amount=result.amount;
 const absorbed=amount>0?Math.min(temp,amount):0;
 return {[HP]:Math.max(0,Math.min(t.originalMax,hp-amount+absorbed)),
  [TEMP]:Math.max(temp-absorbed,result.temp??0)};
}
export function detail(t){
 if(t.off)return '本次生命变化已撤回';
 const {type,value}=correctedInput(t,t.applied);
 const delta=t.after[HP]-t.before[HP],temp=t.after[TEMP]-t.before[TEMP];
 const change=[delta?'生命 '+signed(delta):'',temp?'临时 '+signed(temp):''].filter(Boolean).join('，');
 const note=equal(t.applied,original())?'':'（'+format(t.applied)+'）';
 return damageNames[type]+' '+value+note+' → '+(change||((t.immune&&!t.ignore&&type===t.type&&value)?'免疫':'无变化'));
}
export async function correctRows(b,scope,reverse){
 gm();
 const failures=[];
 let changed=0,unchanged=0;
 for(const [index,row] of b.rows.entries()){
  const t=row.tune;if(!t||scope!=='all'&&scope!==String(index))continue;
  try{
   const a=fromUuidSync(t.uuid,{strict:false});
   if(!a||a.id!==t.base||!a.canUserModify(game.user,'update'))throw Error('目标已离场或角色已更换');
   if(!eq(readHP(a),t.after)||a.system.attributes.hp.effectiveMax!==t.originalMax)throw Error('生命或临时生命发生后续变化');
   const next=reverse?{...t.before}:healthAt(a,t,t.draft);
   if(!eq(next,t.after)){
    // A correction replaces this batch's result, without applying the same hit and its reactions twice.
    await a.update({...next});
    const actual=readHP(a);
    if(!eq(actual,next))throw Error('系统未按预期更新生命');
    changed++;
   }else unchanged++;
   t.after={...next};t.off=reverse;
   if(!reverse)t.applied={...t.draft};
   if(!t.op&&!eq(t.before,next)){
    t.op={doc:a.uuid,before:{...t.before},label:row.name+' · 生命'};
    b.ops.push(t.op);
   }
   if(t.op){t.op.after={...next};t.op.done=eq(t.before,next);}
  }catch(e){failures.push(row.name+'（'+e.message+'）');}
 }
 return {changed,unchanged,failures};
}
const control=(key,draft,off=false)=>{
 const all=key==='all',who=all?'全部目标':'此目标';
 const options=Object.entries(modes).map(([k,n])=>`<option value="${k}" ${draft.mode===k?'selected':''}>${n}</option>`).join('');
 return `<div class="lqs-adjust" data-scope="${key}">
 <div class="lqs-strip">
 <select data-tune="mode" title="${who} · 选择倍率，原判使用该目标的成败规则" aria-label="${who}倍率">${options}</select>
 <div class="lqs-step">
 <button type="button" data-adjust="minus" title="减 1" aria-label="减 1"><i class="fa-solid fa-minus"></i></button>
 <input type="number" step="1" min="-9999" max="9999" value="${draft.offset}" data-tune="offset" title="倍率计算后再加减，可输入负数" aria-label="${who}加减值">
 <button type="button" data-adjust="plus" title="加 1" aria-label="加 1"><i class="fa-solid fa-plus"></i></button>
 </div>
 <button type="button" data-adjust="apply" title="应用到${who}" aria-label="应用到${who}">${all?'应用':'<i class="fa-solid fa-check"></i>'}</button>
 <button type="button" data-adjust="reverse" title="仅撤回${who}的生命变化，保留状态" aria-label="撤回${who}的生命变化" ${off?'disabled':''}><i class="fa-solid fa-rotate-left"></i></button>
 </div>
 ${all?'':'<div class="lqs-preview"></div>'}</div>`;
};
function preview(el,t){
 const node=el.querySelector('.lqs-preview');if(!node)return;
 const dirty=t.off||!equal(t.draft,t.applied);
 el.classList.toggle('pending',dirty);
 const hp=`生命 ${t.before[HP]}→${t.after[HP]}`;
 const temp=t.before[TEMP]||t.after[TEMP]?`　临时 ${t.before[TEMP]??0}→${t.after[TEMP]??0}`:'';
 try{
  const v=correctedInput(t,t.draft);
  node.textContent=dirty?`待应用　${t.raw} → ${v.value} ${damageNames[v.type]}（抗性前）`:hp+temp;
 }catch(e){node.textContent=e.message;}
}
const instruction='全体设置 · 调整后点「应用」';
function setDraft(b,key,patch){
 b.tuneSummary='';
 const list=key==='all'?b.rows:[b.rows[Number(key)]];
 if(key==='all')Object.assign(b.allDraft,patch);
 for(const row of list)if(row?.tune)Object.assign(row.tune.draft,patch);
}
export function attachTuning(card,b,commit){
 const editable=b.rows.filter(r=>r.tune);
 if(!editable.length||b.partial||b.undone)return;
 b.allDraft??=original();
 card.classList.add('lqs-tunable');
 card.classList.toggle('lqs-folded',!!b.folded);
 const header=card.querySelector('header');
 const toolbar=document.createElement('section');toolbar.className='lqs-all';
 toolbar.innerHTML=`<button type="button" class="lqs-toggle" aria-expanded="${!b.folded}"><i class="fa-solid fa-sliders"></i> 调整生命 · ${editable.length} 人 <i class="fa-solid fa-angle-${b.folded?'down':'up'}"></i></button>
 <div class="lqs-all-controls"><div class="lqs-instruction" role="status"></div>${control('all',b.allDraft)}</div>`;
 header.after(toolbar);
 const displayed=b.rows.filter(r=>!r.hidden||b.visibility==='gm');
 const els=card.querySelectorAll('.lqs-result');
 for(const [i,r] of b.rows.entries()){
  const t=r.tune;if(!t)continue;
  let target=els[displayed.indexOf(r)];
  if(!target&&r.hidden){
   target=document.createElement('div');target.className='lqs-result lqs-private';
   target.innerHTML=`<div><b>${h(r.name)}</b><span>隐藏 · GM</span></div>`;
   card.append(target);
  }
  if(!target)continue;
  target.insertAdjacentHTML('beforeend',control(i,t.draft,t.off));
 }
 const refresh=editing=>{
  const tip=toolbar.querySelector('.lqs-instruction');
  tip.textContent=b.tuneSummary||instruction;
  for(const el of card.querySelectorAll('[data-scope]')){
   const key=el.dataset.scope,all=key==='all',t=all?null:b.rows[Number(key)].tune;
   const draft=all?b.allDraft:t.draft;
   const field=el.querySelector('input');
   if(field!==editing&&document.activeElement!==field)field.value=String(draft.offset);
   el.querySelector('select').value=draft.mode;
   if(!all)preview(el,t);
  }
  // Keep an invalid group offset out of each row and explain it only once.
  const invalid=card.querySelector('[data-tune="offset"]:invalid');
  for(const apply of card.querySelectorAll('[data-adjust="apply"]'))apply.disabled=!!invalid;
  if(invalid)tip.textContent='修正值须为 −9999 至 +9999 的整数。';
 };
 refresh();
 toolbar.querySelector('.lqs-toggle').onclick=e=>{
  e.preventDefault();e.stopPropagation();b.folded=!b.folded;card.classList.toggle('lqs-folded',b.folded);
  e.currentTarget.setAttribute('aria-expanded',String(!b.folded));
  e.currentTarget.lastElementChild.className='fa-solid fa-angle-'+(b.folded?'down':'up');
 };
 for(const el of card.querySelectorAll('[data-scope]')){
  const key=el.dataset.scope;
  el.onkeydown=e=>{e.stopPropagation();if(e.key==='Enter'&&e.target.matches('input')){e.preventDefault();el.querySelector('[data-adjust=apply]').click();}};
  el.oninput=e=>{
   const k=e.target.dataset.tune;if(!k)return;e.stopPropagation();
   if(k==='offset'&&!e.target.validity.valid){refresh(e.target);return;}
   const value=k==='mode'?e.target.value:e.target.value===''?0:Number(e.target.value);
   setDraft(b,key,{[k]:value});refresh();
  };
  el.onclick=async e=>{
   e.stopPropagation();
   const op=e.target.closest('[data-adjust]')?.dataset.adjust;
   if(!op)return;e.preventDefault();
   if(op==='plus'||op==='minus'){
    const d=key==='all'?b.allDraft:b.rows[Number(key)].tune.draft;
    setDraft(b,key,{offset:Math.min(9999,Math.max(-9999,d.offset+(op==='plus'?1:-1)))});refresh();return;
   }
   card.inert=true;
   try{await commit(b,key,op==='reverse');}catch(error){ui.notifications.warn(error.message);}
   finally{card.inert=false;}
  };
 }
}
