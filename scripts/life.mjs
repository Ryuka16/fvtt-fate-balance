import {ID,escape as h} from './catalog.mjs';
import {gm,checkLinks} from './checks.mjs';
import {assertOwner,motionOnly} from './service.mjs';
import {vitals,editVital} from './vitals.mjs';

const ico=id=>`<i class="fa-solid fa-${id}" aria-hidden="true"></i>`;
const btn=(op,label,title,cls='',key='',disabled=false)=>`<button type="button" data-rail="${op}" data-value="${h(key)}" title="${h(title)}" aria-label="${h(title)}" class="${cls}" ${disabled?'disabled':''}>${label}</button>`;
const picture=d=>/\.(webm|mp4)(\?|$)/i.test(d.texture?.src??'')?d.actor.img:d.texture?.src||d.actor.img;
const face=d=>`<img alt="" loading="lazy" src="${h(picture(d)||'icons/svg/mystery-man.svg')}">`;
const picks=()=>canvas.ready?(canvas.tokens?.controlled??[]).map(t=>t.document).filter(d=>d.parent===canvas.scene&&d.actor?.system?.attributes?.hp):[];
const signature=ds=>JSON.stringify(ds.map(d=>d.parent.id+':'+d.id+':'+d.actor.uuid).sort());
const unique=ds=>[...new Map([...ds].reverse().map(d=>[d.actor.uuid,d])).values()].reverse();

const board=()=>foundry.applications.instances.get('lh-status-batch');
const labelOf=v=>v.dead?'已死亡':v.stable?'已稳定':v.hp<=0?'濒死':'';
// Keep layout decisions separate from the mutable numbers. Never retain live
// document references in the previous snapshot used for comparisons.
function snapshot(d,targets,last,expanded,pinned){
 if(!targets.length)return {layout:'idle'};
 const group=!d,a=d?.actor;
 const members=group?targets.map(x=>({x,v:vitals(x.actor)})):[];
 const sum=key=>members.reduce((s,m)=>s+m.v[key],0);
 const shared=key=>members.every(m=>m.v[key]===members[0].v[key])?members[0].v[key]:'';
 const v=group?{hp:sum('hp'),max:sum('max'),temp:shared('temp'),tempmax:shared('tempmax')}:vitals(a);
 const reserve=group?sum('temp'):v.temp;
 const label=group?'':labelOf(v);
 const percent=Math.max(0,Math.min(100,100*v.hp/(v.max||1)));
 const hue=v.hp<=0?'empty':percent<=25?'low':percent<=50?'worn':'good';
 const layout=JSON.stringify([targets[0].parent.id,d?.id,expanded,pinned,label,!!reserve,
  expanded&&[v.dies,v.dead,v.success,v.failure,v.used,v.block,!!v.hp],
  targets.map((x,i)=>[x.id,x.actor.uuid,x.name,picture(x),group&&expanded&&!!members[i].v.temp])]);
 return {layout,v,last,percent,hue,reserve,expanded,rows:expanded?members.map(m=>m.v):[]};
}
function patchNumbers(box,prev,next){
 if(!next.v)return;
 const {v,reserve,percent,hue,expanded,rows}=next,old=prev.v;
 const meter=box.querySelector('.fl-meter');
 if(v.hp!==old.hp){
  box.querySelector('.fl-numbers b').firstChild.data=String(v.hp);
  meter.setAttribute('aria-valuenow',v.hp);
 }
 if(v.max!==old.max)box.querySelector('.fl-numbers span').firstChild.data='/ '+v.max;
 if(Math.max(1,v.max,v.hp)!==Math.max(1,old.max,old.hp))
  meter.setAttribute('aria-valuemax',Math.max(1,v.max,v.hp));
 if(percent!==prev.percent)meter.querySelector('i').style.width=percent+'%';
 if(hue!==prev.hue)meter.className='fl-meter '+hue;
 if(reserve!==prev.reserve)box.querySelector('.fl-numbers em').firstChild.data='+'+reserve;
 if(reserve&&(reserve!==prev.reserve||v.max!==old.max))
  meter.querySelector('u').style.width=Math.min(100,100*reserve/(v.max||1))+'%';
 if(next.last!==prev.last)box.querySelector('[data-rail=undo-hp]').disabled=!next.last;
 if(!expanded)return;
 for(const key of ['temp','tempmax'])if(old[key]!==v[key]){
  const field=box.querySelector('[data-temp="'+key+'"]');
  field.defaultValue=field.value=String(v[key]);
 }
 let cells;
 rows.forEach((row,i)=>{
  const before=prev.rows[i];
  if(before.hp===row.hp&&before.max===row.max&&before.temp===row.temp)return;
  cells??=box.querySelectorAll('.fl-person b');
  if(before.hp!==row.hp||before.max!==row.max)cells[i].firstChild.data=row.hp+' / '+row.max;
  if(before.temp!==row.temp)cells[i].querySelector('small').firstChild.data=' +'+row.temp;
 });
}
function markup(d,targets,last,expanded,pinned,state){
 const tools=(show=true)=>`<div class="fl-tools">
  ${show?btn('expand',ico(expanded?'chevron-up':'chevron-down'),expanded?'收起详细操作':'展开临时生命、上限与死亡豁免'):''}
  ${btn('dismiss',ico('xmark'),'关闭生命浮窗，在命运天平顶部点心跳图标恢复')}</div>`;
 if(!targets.length)return `<div class="fl-head fl-empty" data-drag title="拖动浮窗 · 选中场景角色后自动展开">${ico('grip-vertical')}${ico('heart-pulse')}<strong>生命管理</strong>${tools(false)}</div>`;
 const group=!d,a=d?.actor;
 const {v,reserve,percent,hue}=state;
 const label=group?'':labelOf(v);
 const opt=`<option value="all" ${group?'selected':''}>全体 · ${targets.length} 名</option>`+targets.map(x=>`<option value="${x.id}" ${x===d?'selected':''}>${h(x.name)}</option>`).join('');
 const stat=(op,label,count)=>`<div class="fl-pips ${op}"><span>${label}</span>${[1,2,3].map(i=>btn(op,'',label+' '+i+' 次，重复点末格减一',i<=count?'marked':'',i,!!v.hp)).join('')}</div>`;
 const temp=(op,label)=>`<div class="fl-addon"><label>${label}</label><div>${btn('minus',ico('minus'),label+'减去输入点数','',op)}<input type="number" data-temp="${op}" step="1" value="${v[op]}" placeholder="各异" title="直接填写${label}后回车或点勾" aria-label="${label}">${btn('plus',ico('plus'),label+'加上输入点数','',op)}${btn('set',ico('check'),'设定'+label,'ft-i',op)}</div></div>`;
 const title=group?'全体 · '+targets.length+' 名':d.name;
 const list=state.rows.map((v,i)=>{
  const x=targets[i];
  return btn('individual',`${face(x)}<span>${h(x.name)}</span><b>${v.hp} / ${v.max}${v.temp?`<small> +${v.temp}</small>`:''}</b>`,'仅调整 '+x.name,'fl-person',x.id);
 }).join('');
 const badge=group?`<span class="fl-avatar">${ico('users')}</span>`:btn('sheet',face(d),'打开'+d.name+'角色卡','fl-avatar');
 const picker=targets.length>1?`<div class="fl-picker"><select data-life title="${h(title)} · 切换调整对象" aria-label="生命调整对象">${opt}</select>${ico('caret-down')}</div>`:`<strong title="${h(title)}">${h(title)}</strong>`;
 return `<div class="fl-shell" data-uuid="${h(a?.uuid||'')}" data-token="${d?.id??'all'}" data-scene="${targets[0].parent.id}">
  <div class="fl-head" data-drag>
   <i class="fa-solid fa-grip-vertical" title="拖动生命浮窗"></i>${badge}
   <div class="fl-info">
    <div class="fl-line">${picker}
     ${label?`<span class="fl-state">${label}</span>`:''}
     <div class="fl-numbers" aria-live="polite" title="${group?'合计生命':'当前生命'} / 有效上限${reserve?'，蓝色为临时生命':''}">
      <b>${v.hp}</b><span>/ ${v.max}</span>${reserve?`<em>+${reserve}</em>`:''}
     </div>
    </div>
    <div class="fl-meter ${hue}" role="meter" aria-label="${group?'合计生命':'当前生命'}" aria-valuemin="0" aria-valuemax="${Math.max(1,v.max,v.hp)}" aria-valuenow="${v.hp}">
     <i style="width:${percent}%"></i>${reserve?`<u style="width:${Math.min(100,100*reserve/(v.max||1))}%"></u>`:''}
    </div>
   </div>${tools()}
  </div>
  <div class="fl-actions">
   ${btn('hurt',ico('angles-down')+' 扣血',group?'每人扣除输入点数':'优先抵扣临时生命','fl-hurt')}
   <div class="fl-amount">${btn('step',ico('minus'),'点数减一','',-1)}<input type="number" data-points min="1" max="99999" step="1" placeholder="1" aria-label="${group?'每人点数':'调整点数'}" title="默认每人 1 点，可输入其他点数或用滚轮微调">${btn('step',ico('plus'),'点数加一','',1)}</div>
   ${btn('heal',ico('angles-up')+' 治疗',group?'每人恢复输入点数':'按点数恢复生命','fl-heal')}
   ${btn('full',ico('heart'),group?'全体满血':'恢复至有效上限并重置死亡豁免','fl-full')}
   ${btn('undo-hp',ico('rotate-left'),group?'撤销整组上次修改':'撤销上次生命修改','fl-undo','',!last)}
  </div>
  ${expanded?`<div class="fl-detail">
   <section>${temp('temp','临时生命')}${temp('tempmax','临时上限修正')}</section>
   ${v.dies?`<section>
    <div class="fl-caption"><b>死亡豁免</b>${btn('reset-death',ico('rotate-left'),'重置死亡豁免','fl-reset','',!!v.hp)}
     ${btn('death-roll',ico('dice-d20')+' 投豁免',v.block||'投一次系统死亡豁免','fl-roll','',!!v.block)}
    </div>
    <div class="fl-row">${stat('success','成功',v.success)}${stat('failure','失败',v.failure)}</div>
    ${v.used?'<small>本回合已投或正在投掷</small>':''}
   </section>`:''}
   ${group?`<section class="fl-members"><div class="fl-caption"><b>调整对象 · ${targets.length} 名</b><small>点名字单独调整</small></div><div>${list}</div></section>`:''}
   <div class="fl-end">
    ${btn('pin-life',ico('thumbtack')+' 常驻',pinned?'取消选择时自动隐藏':'未选中时也保留标题栏',pinned?'fl-pinned':'')}
    ${group?'<span>按每人点数结算</span>':btn('zero','生命归零','清空生命、临时生命和豁免计数','fl-zero')+btn('kill',ico('skull')+' 立即死亡','当前角色生命归零并标记死亡','fl-kill','',v.dead&&!v.hp)}
   </div>
  </div>`:''}
 </div>`;
}

const warn=e=>ui.notifications.warn(e.message);
export class LifeHud{
 constructor(){
  this.amount='1';this.changes=new Map();this.lock=false;
 }
 register(){
  game.settings.register(ID,'lifeHud',{scope:'client',type:Object,config:false,default:{}});
  game.settings.register(ID,'lifeAuto',{scope:'client',type:Boolean,config:true,default:true,
   name:'生命管理 · 启用独立浮窗',hint:'仅 GM。选择角色后显示，也可以在命运天平顶部点击心跳图标切换。',onChange:value=>this.enable(value)});
  game.settings.register(ID,'lifeReplace',{scope:'client',type:Boolean,config:true,default:true,
   name:'生命管理 · 避免双血条',hint:'启用生命浮窗后，暂时隐藏本机 Always HP 的血条。',onChange:()=>this.render()});
  game.keybindings.register(ID,'life',{name:'显示或隐藏生命浮窗',restricted:true,editable:[],onDown:()=>{this.toggle().catch(warn);return true;}});
 }
 start(){
  if(this.lifeBox||!game.user.isGM)return;
  const p=game.settings.get(ID,'lifeHud');
  this.pinned=p.pinned!==false;this.expanded=!!p.expanded;
  this.position=Number.isFinite(p.x)&&Number.isFinite(p.y)?{x:p.x,y:p.y}:null;
  const box=this.lifeBox=document.createElement('aside');
  box.id='lh-life-hud';box.hidden=true;
  box.setAttribute('aria-label','命运天平 · 生命管理');
  document.body.append(box);
  this.listen(box);
  for(const event of ['controlToken','deleteToken','canvasReady'])Hooks.on(event,()=>this.schedule());
  Hooks.on('updateToken',(doc,change)=>{
   if(this.enabled&&!motionOnly(change)&&canvas.tokens?.controlled?.some(t=>t.document===doc))this.schedule();
  });
  for(const event of ['updateActor','updateActorDelta','createActiveEffect','deleteActiveEffect','updateActiveEffect']){
   Hooks.on(event,doc=>{
    if(!this.enabled||!canvas.tokens?.controlled?.length)return;
    const parent=event==='updateActor'?doc:doc.parent;
    const actor=parent?.documentName==='Actor'?parent:parent?.actor;
    // Base actor changes can propagate to synthetic actors on the same sheet.
    if(!actor||canvas.tokens.controlled.some(t=>t.actor===actor||t.actor?.uuid===actor.uuid||
     !actor.isToken&&t.document.actorId===actor.id))this.schedule();
   });
  }
  for(const event of ['updateCombat','deleteCombat'])Hooks.on(event,()=>{
   if(canvas.tokens?.controlled?.length)this.schedule();
  });
  Hooks.on('canvasTearDown',()=>{this.cancelDrag();this.lifeSignature=null;this.showEmpty=false;this.changes.clear();this.groupUndo=null;this.conceal();});
  window.addEventListener('resize',()=>this.place());
  if(typeof ResizeObserver==='function'){
   this.sizeObserver=new ResizeObserver(()=>{if(!this.drag&&!box.hidden)this.place();});
   this.sizeObserver.observe(box);
  }
  this.enable(game.settings.get(ID,'lifeAuto'));
 }
 enable(value){
  this.enabled=!!value;
  if(!this.lifeBox)return;
  this.showEmpty=false;
  if(!value)this.cancelDrag();
  this.render();this.syncButton();
 }
 syncButton(){
  const el=board()?.root?.querySelector('[data-rail=life]');
  if(!el)return;
  const title=this.enabled?'隐藏独立生命浮窗':'显示独立生命浮窗';
  el.classList.toggle('on',this.enabled);el.title=title;el.setAttribute('aria-label',title);
  el.setAttribute('aria-pressed',String(this.enabled));
 }
 async toggle(value=!this.enabled){
  gm();if(this.lock)return;
  await game.settings.set(ID,'lifeAuto',value);
  if(this.enabled!==value)this.enable(value);
  if(value){this.showEmpty=true;this.render();}
 }
 remember(){
  game.settings.set(ID,'lifeHud',{...this.position,expanded:this.expanded,pinned:this.pinned}).catch(warn);
 }
 schedule(){
  if(this.frame!=null||!this.enabled)return;
  this.frame=requestAnimationFrame(()=>{this.frame=null;this.render();});
 }
 render(){
  const box=this.lifeBox;
  if(!box)return;
  if(!this.enabled||!game.user.isGM){this.conceal();box.classList.remove('fl-replace');this.snapshot=null;return;}
  box.classList.toggle('fl-replace',game.settings.get(ID,'lifeReplace')&&!!game.modules.get('always-hp')?.active);
  if(this.drag||this.lock)return;
  const selected=picks(),targets=unique(selected),key=signature(selected);
  const changed=key!==this.lifeSignature;
  if(changed||this.current!=='all'&&!targets.some(x=>x.id===this.current))
   this.current=targets.length>1?'all':targets[0]?.id;
  if(selected.length)this.showEmpty=false;
  this.lifeSignature=key;
  if(!selected.length&&!this.pinned&&!this.showEmpty){this.conceal();this.snapshot=null;return;}
  const d=targets.find(t=>t.id===this.current);
  const last=d?this.changes.has(d.actor.uuid):this.groupUndo?.key===key;
  const state=snapshot(d,targets,last,this.expanded,this.pinned);
  const rebuild=box.hidden||state.layout!==this.snapshot?.layout;
  if(!rebuild){
   patchNumbers(box,this.snapshot,state);this.snapshot=state;
   if(!box.hasAttribute('popover')||box.matches(':popover-open'))return;
  }
  if(!this.position){
   const old=document.getElementById('always-hp')?.getBoundingClientRect();
   this.position=old?.width?{x:old.left,y:old.top}:{x:Math.max(110,Math.round(innerWidth*.13)),y:80};
  }
  if(rebuild){
   const field=box.querySelector('[data-points]'),focus=document.activeElement===field;
   const list=box.querySelector('.fl-members>div+div'),top=list?.scrollTop||0;
   box.innerHTML=markup(d,targets,last,this.expanded,this.pinned,state);
   const points=box.querySelector('[data-points]');
   if(points){points.value=this.amount||'1';if(focus&&!changed)points.focus({preventScroll:true});}
   const scroll=box.querySelector('.fl-members>div+div');if(scroll&&!changed)scroll.scrollTop=top;
  }
  this.snapshot=state;
  box.classList.toggle('fl-idle',!selected.length);
  box.hidden=false;
  // A manual, non-modal popover stays above Foundry windows without swallowing canvas input.
  // Use the maximum stacking level on hosts without the Popover API.
  if(box.isConnected&&typeof box.showPopover==='function'){
   try{
    if(box.popover!=='manual')box.popover='manual';
    if(!box.matches(':popover-open'))box.showPopover();
   }catch{box.removeAttribute('popover');}
  }
  this.place();
 }
 conceal(){
  const box=this.lifeBox;
  if(box?.hasAttribute('popover')&&box.matches(':popover-open'))box.hidePopover();
  box.hidden=true;
 }
 place(x=this.position?.x,y=this.position?.y){
  const box=this.lifeBox;if(!box||box.hidden)return;
  const left=Math.max(6,Math.min(x,innerWidth-box.offsetWidth-6));
  const top=Math.max(6,Math.min(y,innerHeight-box.offsetHeight-6));
  box.style.left=Math.round(left)+'px';box.style.top=Math.round(top)+'px';
 }
 cancelDrag(){
  if(!this.drag)return;
  const id=this.drag.id;this.drag=null;
  this.lifeBox.classList.remove('fl-drag');
  if(this.lifeBox.hasPointerCapture(id))this.lifeBox.releasePointerCapture(id);
 }
 listen(box){
  const on=(type,fn,options)=>box.addEventListener(type,fn,options);
  on('pointerdown',e=>{
   e.stopPropagation();
   if(e.button!==0||!e.isPrimary||!e.target.closest('[data-drag]')||e.target.closest('button,input,select')||this.lock)return;
   e.preventDefault();box.setPointerCapture(e.pointerId);
   this.drag={id:e.pointerId,x:e.clientX-box.offsetLeft,y:e.clientY-box.offsetTop};
   box.classList.add('fl-drag');
  });
  on('pointermove',e=>{
   if(this.drag?.id!==e.pointerId)return;
   e.stopPropagation();this.place(e.clientX-this.drag.x,e.clientY-this.drag.y);
  });
  const end=e=>{
   if(this.drag?.id!==e.pointerId)return;
   e.stopPropagation();this.position={x:box.offsetLeft,y:box.offsetTop};
   this.cancelDrag();this.remember();this.render();
  };
  for(const type of ['pointerup','lostpointercapture','pointercancel'])on(type,end);
  for(const type of ['mousedown','mouseup','dblclick','keyup','contextmenu'])on(type,e=>e.stopPropagation());
  on('wheel',e=>{
   e.stopPropagation();if(!e.target.hasAttribute('data-points'))return;
   e.preventDefault();if(e.deltaY)this.step(e.deltaY<0?1:-1);
  },{passive:false});
  on('click',e=>{
   e.stopPropagation();
   const el=e.target.closest('button[data-rail]');if(!el||el.disabled)return;
   e.preventDefault();this.handle(el).catch(warn);
  });
  on('focusin',e=>{if(e.target.hasAttribute('data-points'))e.target.select();});
  on('input',e=>{if(e.target.hasAttribute('data-points'))this.amount=e.target.value;});
  on('change',e=>{if(e.target.hasAttribute('data-life')){this.current=e.target.value;this.render();}});
  on('keydown',e=>{
   e.stopPropagation();
   if(e.key==='Escape'){e.preventDefault();e.target.blur();return;}
   if(e.key==='Enter'&&e.target.dataset.temp){
    e.preventDefault();e.target.parentElement.querySelector('[data-rail=set]').click();
   }
  });
 }
 step(n){
  const field=this.lifeBox.querySelector('[data-points]');if(!field)return;
  this.amount=String(Math.max(1,Math.min(99999,(Number(field.value)||0)+n)));field.value=this.amount;
 }
 token(el){
  const box=el.closest('[data-token]'),d=canvas.scene?.tokens.get(box?.dataset.token);
  if(!canvas.ready||!d?.actor||box.dataset.scene!==canvas.scene.id||d.actor.uuid!==box.dataset.uuid)throw Error('目标已改变，请重新选择。');
  return d;
 }
 sheet(d){return d.actor.sheet.render(true);}

 async handle(el){
  gm();
  const op=el.dataset.rail,k=el.dataset.value,app=board();
  if(this.lock||app?.busy||app?.sides?.lock||!this.enabled)return;
  if(op==='dismiss')return this.toggle(false);
  if(op==='expand'||op==='pin-life'){
   const prop=op==='expand'?'expanded':'pinned';this[prop]=!this[prop];this.remember();this.render();return;
  }
  if(op==='step')return this.step(Number(k));
  this.lock=true;this.lifeBox.setAttribute('aria-busy','true');
  try{
   const current=picks();
   if(!current.length||signature(current)!==this.lifeSignature)throw Error('当前选择已变化，请核对角色。');
   if(op==='individual'){
    if(current.some(d=>d.id===k))this.current=k;
    return;
   }
   const group=this.current==='all';
   if(el.closest('[data-token]')?.dataset.token!==this.current)throw Error('请核对调整对象。');
   if(group){
    if(!['hurt','heal','full','set','minus','plus','undo-hp'].includes(op))throw Error('请先选择单个角色。');
    return await this.groupEdit(unique(current),op,k);
   }
   const d=this.token(el),a=d.actor;
   if(!d.object?.controlled)throw Error('当前选择已变化，请核对角色。');
   if(op==='sheet')return this.sheet(d);
   checkLinks([d]);
   const {action,value}=this.plan(a,op,k);
   const next=await editVital(a,action,value,this.changes.get(a.uuid));
   if(next)this.changes.set(a.uuid,next);else this.changes.delete(a.uuid);
  }finally{
   this.lock=false;this.lifeBox.removeAttribute('aria-busy');this.render();
   const field=this.lifeBox.querySelector('[data-points]');
   if(field&&field.value===''&&!field.validity.badInput)field.value=this.amount='1';
  }
 }
 points(){
  // A number input can also report an empty value for incomplete text like "-".
  const field=this.lifeBox?.querySelector?.('[data-points]');
  const input=field?.value??this.amount;
  const value=input===''?'1':String(input);
  if(field?.validity?.badInput||!/^\d+$/.test(value)||Number(value)<1||Number(value)>99999)
   throw Error('请填写 1 到 99999 之间的整数点数。');
  return Number(value);
 }
 plan(a,op,k){
  assertOwner(a);
  let value=['hurt','heal'].includes(op)?this.points():k,action=op;
  const v=vitals(a);
  if(op==='full'&&v.max<1)throw Error('请先设置生命上限。');
  if(['set','minus','plus'].includes(op)){
   action=k;
   if(op==='set')value=this.lifeBox.querySelector('[data-temp="'+k+'"]').value;
   else{
    const n=this.points();
    value=v[k]+(op==='plus'?n:-n);
    if(k==='temp')value=Math.max(0,value);
   }
   if(!/^-?\d+$/.test(String(value))||Math.abs(value)>99999||k==='temp'&&value<0)throw Error('请核对临时数值。');
   if(k==='tempmax'&&v.max+Number(value)-v.tempmax<1)throw Error('调整后有角色生命上限不足 1。');
  }
  return {action,value};
 }
 async groupEdit(targets,op,k){
  const key=this.lifeSignature,undo=op==='undo-hp';
  if(undo&&this.groupUndo?.key!==key)throw Error('请选中原来整组角色再撤销。');
  checkLinks(targets);
  // Resolve independent Actors first so a base update cannot count twice.
  targets.sort((x,y)=>Number(x.actorLink)-Number(y.actorLink));
  const records=undo?this.groupUndo.records:new Map();
  const plans=targets.filter(d=>!undo||records.has(d.actor.uuid)).map(d=>{
   const a=d.actor;
   return {d,a,scene:d.parent,uuid:a.uuid,...this.plan(a,op,k)};
  });
  const errors=[];
  let changed=0;
  const failed=new Set();
  this.lifeBox.inert=true;
  try{
   for(const {d,a,scene,uuid,action,value} of plans){
    try{
     if(!canvas.ready||canvas.scene!==scene||scene.tokens.get(d.id)?.actor?.uuid!==uuid)throw Error('目标已改变');
     if(d.actorLink){
      if(failed.has(d.actorId))throw Error('同卡的独立棋子未成功更新');
      checkLinks(targets);
     }
     const rec=await editVital(a,action,value,undo?records.get(uuid):null);
     if(undo){records.delete(uuid);this.changes.delete(uuid);}
     else if(rec){records.set(uuid,rec);this.changes.set(uuid,rec);}
     else continue;
     changed++;
    }catch(err){failed.add(d.actorId);errors.push(d.name+' · '+err.message);}
   }
   if(records.size)this.groupUndo={key,records};
   else if(undo)this.groupUndo=null;
   const msg=(undo?'已撤销 ':'已调整 ')+changed+' 名角色';
   if(errors.length)ui.notifications.warn(msg+'，跳过 '+errors.length+' 名。'+errors[0]);
  }finally{this.lifeBox.inert=false;}
 }
}
export const lifeHud=new LifeHud();
