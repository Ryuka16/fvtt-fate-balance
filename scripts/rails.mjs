import {lifeHud} from './life.mjs';
import {escape as h,statusNames} from './catalog.mjs';
import {gm,saveUI} from './checks.mjs';
import {assertOwner,setExhaustion,hpOnly,statusKey,motionOnly} from './service.mjs';
import {directEffect} from './vitals.mjs';

const effects=['sleeping','unconscious','restrained','prone','stunned','poisoned','frightened','grappled','paralyzed','charmed','incapacitated','blinded','deafened','petrified','silenced','cursed','diseased','bleeding','burning','dazed','surprised','suffocation','exhaustion','dead'];
const names={...statusNames,dazed:'晕眩'};
const ico=id=>`<i class="fa-solid fa-${id}" aria-hidden="true"></i>`;
const btn=(op,label,title,cls='',key='',disabled=false)=>`<button type="button" data-rail="${op}" data-value="${h(key)}" title="${h(title)}" aria-label="${h(title)}" class="${cls}" ${disabled?'disabled':''}>${label}</button>`;
const picture=d=>/\.(webm|mp4)(\?|$)/i.test(d.texture?.src??'')?d.actor.img:d.texture?.src||d.actor.img;
const face=d=>`<img alt="" loading="lazy" src="${h(picture(d)||'icons/svg/mystery-man.svg')}">`;
const eligible=d=>d?.actor?.type==='npc';
function conditions(a){
 const out=[];
 for(const id of effects){
  if(id==='exhaustion'){
   const level=a.system.attributes?.exhaustion;
   if(Number.isInteger(level)&&level>0&&a._source.system.attributes?.exhaustion===level)
    out.push({id,label:'力竭 '+level,img:CONFIG.statusEffects.find(s=>s.id===id)?.img,key:'exhaustion:'+level});
   continue;
  }
  const e=directEffect(a,id);
  if(e)out.push({id,label:names[id],img:e.img,key:id+':'+e.id+':'+(e._stats?.createdTime??0)});
 }
 return out;
}
function badge(d,s){
 const label='解除'+d.name+'的'+s.label;
 return `<span class="ft-badge" data-kind="${s.id}">${s.img?`<img src="${h(s.img)}" alt="">`:''}${h(s.label)}${btn('drop','×',label,'ft-x',s.key)}</span>`;
}
const heading=(title,icon,kind)=>`<header>${ico(icon)}<b>${title}</b><em></em>${kind==='roster'?btn('find',ico('magnifying-glass'),'查找怪物或状态','ft-i'):''}${btn('fold',ico(kind==='roster'?'angles-right':'angles-left'),'收起'+title,'ft-i',kind)}</header>`;
const picks=()=>canvas.ready?(canvas.tokens?.controlled??[]).map(t=>t.document).filter(d=>d.parent===canvas.scene&&d.actor?.system?.attributes?.hp):[];
export class Sidebars{
 constructor(app,p){
  this.app=app;this.roster=p.roster!==false;
  this.only=false;this.query='';
 }
 get width(){return this.roster?268:0;}
 syncToggle(){lifeHud.syncButton();}
 get lock(){return this.pending||lifeHud.lock;}
 set lock(value){this.pending=value;}
 mount(){
  const root=this.app.root;
  root.classList.add('ft-layout');
  root.insertAdjacentHTML('beforeend',`<aside class="ft-side ft-roster">${heading('场景怪物','skull','roster')}
   <div class="ft-tabs">${btn('all','全部 <b></b>','全部怪物')}${btn('only','有状态 <b></b>','只显示有负面状态的怪物')}</div>
   <div class="ft-search" hidden><input data-search type="search" placeholder="查找名字或状态" aria-label="查找名字或状态"></div>
   <div class="ft-ledger"></div><div class="ft-footer"></div></aside>`);
  this.ledger=root.querySelector('.ft-ledger');
  this.lastMarkup=null;this.lastFooter=null;this.observed=new Map();
  root.querySelector('[data-search]').value=this.query;
  root.querySelector('.ft-search').hidden=!this.query;
  this.render();
 }
 watch(watch){
  watch('controlToken',()=>this.schedule(true));
  watch('updateToken',(_,change)=>{if(!motionOnly(change))this.schedule();});
  for(const evt of ['updateActor','updateActorDelta']){
   watch(evt,(doc,change)=>{
    if(!this.roster)return;
    const a=evt==='updateActor'?doc:doc.parent?.actor;
    if(a&&hpOnly(change)&&(a.type!=='npc'||this.observed?.get(a.uuid)===statusKey(a)))return;
    this.schedule();
   });
  }
  for(const evt of ['createToken','deleteToken','canvasReady','canvasTearDown','createActiveEffect','deleteActiveEffect','updateActiveEffect','updateCombat','deleteCombat'])
   watch(evt,()=>this.schedule());
 }
 schedule(selectionOnly=false){
  if(!this.roster||this.app.closed)return;
  if(!selectionOnly)this.dirty=true;
  if(this.frame!=null)return;
  this.frame=requestAnimationFrame(()=>{
   this.frame=null;
   if(this.dirty)this.render();else this.markSelection();
  });
 }
 stop(){if(this.frame!=null)cancelAnimationFrame(this.frame);clearTimeout(this.timer);}
 listen(on){
  on('click',e=>{
   const el=e.target.closest('button[data-rail]');if(!el||el.disabled)return;
   e.preventDefault();e.stopPropagation();
   this.handle(el,e).catch(err=>ui.notifications.warn(err.message));
  });
  on('dblclick',e=>{
   const el=e.target.closest('[data-rail=pick]');if(!el)return;
   e.preventDefault();e.stopPropagation();
   try{const d=this.token(el);this.sheet(d);}catch(err){ui.notifications.warn(err.message);}
  });
  on('input',e=>{
   const t=e.target;
   if(t.hasAttribute('data-search')){this.query=t.value;this.ledger.scrollTop=0;this.render();}
  });
 }
 render(){
  if(this.app.closed||!this.ledger)return;
  const root=this.app.root;
  root.querySelector('.ft-roster').hidden=!this.roster;
  this.dirty=false;
  lifeHud.syncButton();
  if(!this.roster)return;
  const list=canvas.ready?canvas.scene.tokens.filter(eligible).map(d=>({d,tags:conditions(d.actor)})):[];
  this.observed=new Map(list.map(({d})=>[d.actor.uuid,statusKey(d.actor)]));
  const tab=(key,num,yes)=>{
   const el=root.querySelector('[data-rail="'+key+'"]');
   const count=el.querySelector('b');
   if(count.textContent!==String(num))count.textContent=String(num);
   if(el.getAttribute('aria-pressed')!==String(yes))el.setAttribute('aria-pressed',String(yes));
  };
  tab('all',list.length,!this.only);tab('only',list.filter(x=>x.tags.length).length,this.only);
  const q=this.query.trim().toLowerCase();
  const html=list.map(({d,tags})=>{
   if(this.only&&!tags.length||q&&![d.name,...tags.map(t=>t.label)].join(' ').toLowerCase().includes(q))return '';
   const title='选中 '+d.name+' · Shift 多选 · 双击打开角色卡';
   return `<article class="ft-beast" data-token="${d.id}" data-scene="${d.parent.id}" data-uuid="${h(d.actor.uuid)}">
    ${btn('pick',face(d),title,'ft-face')}<div><div class="ft-head">${btn('pick',(d.hidden?ico('eye-slash')+' ':'')+'<strong>'+h(d.name)+'</strong>',title,'ft-name')}${btn('toggle',ico('check'),'加选或取消 '+d.name,'ft-mark')}</div>
    <div class="ft-tags">${tags.length?tags.map(s=>badge(d,s)).join(''):'<small>无异常</small>'}</div></div></article>`;
  }).join('')||'<p class="ft-empty">没有符合条件的怪物</p>';
  if(this.lastMarkup!==html){
   this.lastMarkup=html;const top=this.ledger.scrollTop;
   this.ledger.innerHTML=html;this.ledger.scrollTop=top;
  }
  this.markSelection();
 }
 markSelection(){
  if(!this.ledger||this.app.closed||!this.roster)return;
  const ids=new Set(picks().map(t=>t.id));
  for(const row of this.ledger.children)if(row.dataset.token){
   const active=ids.has(row.dataset.token);
   if(row.dataset.selected===String(active))continue;
   row.dataset.selected=String(active);row.classList.toggle('current',active);
   for(const b of row.querySelectorAll('[data-rail=pick],[data-rail=toggle]'))b.setAttribute('aria-pressed',String(active));
  }
  const footer=this.removed?`<span>${h(this.removed.info)}</span>${btn('restore','撤销','恢复刚解除的状态')}`:
    `<span>已选 ${ids.size} · Shift 多选</span>${btn('release','清选','取消当前画布选择')}`;
  if(footer!==this.lastFooter){
   this.app.root.querySelector('.ft-footer').innerHTML=footer;
   this.lastFooter=footer;
  }
 }
 token(el){
  const box=el.closest('[data-token]'),d=canvas.scene?.tokens.get(box?.dataset.token);
  if(!canvas.ready||!d?.actor||box.dataset.scene!==canvas.scene.id||d.actor.uuid!==box.dataset.uuid)throw Error('目标已改变，请重新选择。');
  return d;
 }
 sheet(d){return d.actor.sheet.render(true);}
 async drop(el,key){
  const d=this.token(el),a=d.actor;assertOwner(a);
  const s=conditions(a).find(t=>t.key===key);
  if(!s)throw Error('状态已变化，请重试。');
  const item={id:s.id,uuid:a.uuid,scene:d.parent.id,token:d.id,info:d.name+' · 已解除'+s.label};
  if(s.id==='exhaustion'){
   item.level=a.system.attributes.exhaustion;
   await setExhaustion(a,0);
  }else{
   const effect=directEffect(a,s.id);
   item.data=effect.toObject();
   await effect.delete();
   if(a.effects.has(effect.id))throw Error('该状态仍受其他模组管理。');
  }
  clearTimeout(this.timer);this.removed=item;
  this.timer=setTimeout(()=>{this.removed=null;this.schedule();},10000);
 }
 async restore(){
  const x=this.removed,a=x&&canvas.scene?.tokens.get(x.token)?.actor;
  if(!a||canvas.scene.id!==x.scene||a.uuid!==x.uuid||a.statuses.has(x.id))throw Error('目标或状态已变化，未覆盖新状态。');
  assertOwner(a);
  if(x.level){
   if(a.system.attributes.exhaustion)throw Error('力竭等级已改变。');
   await setExhaustion(a,x.level);
  }else{
   if(a.effects.has(x.data._id))throw Error('该效果已经存在。');
   await a.createEmbeddedDocuments('ActiveEffect',[x.data],{keepId:true});
  }
  this.removed=null;clearTimeout(this.timer);
 }
 async handle(el,event){
  gm();
  const op=el.dataset.rail,k=el.dataset.value,app=this.app;
  if(this.lock||app.busy||app.closed)return;
  if(op==='pick'||op==='toggle'){
   if(event.detail>1)return;
   const d=this.token(el),t=d.object;if(!t)return;
   if(canvas.activeLayer!==canvas.tokens)canvas.tokens.activate();
   const multi=op==='toggle'||event.shiftKey;
   if(multi&&t.controlled)t.release();
   else{if(!multi&&t.controlled){for(const other of [...canvas.tokens.controlled])if(other!==t)other.release();}else t.control({releaseOthers:!multi});}
   this.schedule(true);return;
  }
  if(op==='life')return lifeHud.toggle();
  if(op==='fold'&&k==='roster'){
   const diff=this.width;this[k]=!this[k];
   this.resize(this.width-diff);this.render();app.paint();
   await saveUI({roster:this.roster,railsVersion:2});return;
  }
  if(op==='find'){
   const box=app.root.querySelector('.ft-search');box.hidden=!box.hidden;
   if(box.hidden){box.firstElementChild.value='';this.query='';this.render();}else box.firstElementChild.focus();
   return;
  }
  if(op==='all'||op==='only'){this.only=op==='only';this.ledger.scrollTop=0;this.render();return;}
  if(op==='release'){canvas.tokens.releaseAll();return;}
  this.lock=true;
  try{
   if(op==='drop')return await this.drop(el,k);
   if(op==='restore')return await this.restore();
  }finally{this.lock=false;this.render();}
 }
 resize(delta=0){
  const app=this.app;if(!app.element||app.closed)return;
  const min=Math.min(innerWidth-12,798+this.width);
  app.element.style.setProperty('--ft-min',min+'px');
  const w=Math.min(innerWidth-12,Math.max(min,app.position.width+delta));
  app.setPosition({width:w,left:Math.max(5,Math.min(app.position.left,innerWidth-w-6))});
 }
}
