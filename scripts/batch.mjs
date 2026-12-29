import {Sidebars} from './rails.mjs';
import {ID,fitPosition,validPosition} from './catalog.mjs';
import {pref,saveUI,gm,source,spellDC,docFor,defaults,directory,clearRoll,rowFor,scanTemplate,rollOne,passed,validateRoll,installRollHooks} from './checks.mjs';
import {settle,undo,addUndo} from './settlement.mjs';
import {view,filtered,presetList} from './batch-view.mjs';
let panel,opening;
const recent=new Map();
const notify=e=>ui.notifications.warn(e.message);
const moduleAPI=()=>game.modules.get(ID).api;
const clone=v=>foundry.utils.deepClone(v);
export class BatchBoard extends foundry.applications.api.ApplicationV2 {
 static DEFAULT_OPTIONS={id:'lh-status-batch',tag:'div',classes:['lh-qs'],position:{width:1146,height:708},window:{title:'命运天平',icon:'fa-solid fa-scale-balanced',resizable:true}};
 constructor(){
  const p=pref(),extra=p.roster===false?0:268;
  const saved=fitPosition(p.position,{width:innerWidth,height:innerHeight});
  const position={...saved,width:Math.min(innerWidth-12,saved&&p.railsVersion?saved.width-(p.railsVersion===1&&p.life!==false?184:0):878+extra),
    height:Math.min(innerHeight-18,p.railsVersion&&saved?saved.height:708)};
  if(saved){position.left=Math.max(6,Math.min(saved.left,innerWidth-position.width-6));position.top=Math.max(6,Math.min(saved.top,innerHeight-position.height-6));}
  if(position.left===undefined)position.left=Math.max(6,Math.floor((innerWidth-position.width-328)/2));
  super({position});
  this.sides=new Sidebars(this,p);
  Object.assign(this,{rows:[],entries:new Map(),c:defaults(),visibility:pref().visibility??'gm',recent,busy:false,done:false,enemy:false,exclude:false,query:'',filter:'',browse:false,preset:'',editing:'',status:'',error:'',closed:false});
 }
 async init(targets){
  this.entries=await directory();
  this.follow=targets==null;
  this.grab(targets??canvas.tokens?.controlled??[],false,true);
  this.watchSelection();
  this.undoHook=Hooks.on('lhBoardUndo',id=>{
   if(this.batchId===id){this.status='已撤销本批结算，请开始新一批。';this.done=true;}
   if(!this.busy)this.paint();
  });
  this.adjustHook=Hooks.on('lhBoardAdjusted',()=>{if(!this.busy)this.paint();});
  await this.render({force:true});return this;
 }
 // Listen only while this instance is open. A box drag can release and control many tokens in one frame.
 watchSelection(){
  this.selectionHooks=[];
  const watch=(name,fn)=>this.selectionHooks.push([name,Hooks.on(name,fn)]);
  this.sides.watch(watch);
  const queue=()=>this.queueSelection();
  for(const name of ['controlToken','canvasReady','deleteToken'])watch(name,queue);
  watch('updateToken',(doc,delta)=>{
   if(doc.parent===canvas.scene&&['actorId','actorLink','disposition','hidden'].some(k=>k in delta))queue();
  });
  watch('canvasTearDown',()=>{
   if(this.closed||this.done)return;
   this.sceneChanged=true;queue();
  });
 }
 unwatchSelection(){
  if(this.frame!=null)cancelAnimationFrame(this.frame);
  for(const [name,key] of this.selectionHooks??[])Hooks.off(name,key);
  this.selectionHooks=[];this.frame=null;this.sides.stop();
 }
 queueSelection(){
  if(this.closed||this.done||(!this.follow&&!this.sceneChanged))return;
  this.pendingSelection=true;
  if(this.busy||this.frame!=null)return;
  this.frame=requestAnimationFrame(()=>{
   this.frame=null;
   if(this.closed||this.busy||!this.pendingSelection)return;
   if(this.applySelection())this.paint();
  });
 }
 applySelection(force=false){
  this.pendingSelection=false;
  if(this.closed||this.done)return false;
  if(this.sceneChanged&&!canvas.ready){
   this.rows=[];this.status='正在切换场景，已清空名单';return true;
  }
  if(this.sceneChanged){
   this.sceneChanged=false;
   if(!this.follow&&this.rows.some(r=>!docFor(r))){
    this.rows=[];this.status='场景已变化，请重新选取目标';return true;
   }
  }
  if(!this.follow)return false;
  const before=this.rows,info=this.status;
  try{
   this.grab(canvas.ready?canvas.tokens?.controlled??[]:[],false,true,true);
  }catch(e){
   this.rows=[];this.error=e.message;return true;
  }
  if(!force&&before.length===this.rows.length&&before.every((r,i)=>r===this.rows[i])){
   this.status=info;return false;
  }
  this.error='';
  const missing=this.rows.filter(r=>!r.result).length;
  this.status=[this.rows.length?'跟随框选 · '+this.rows.length+' 人':'跟随框选 · 暂无目标',
   missing&&missing<this.rows.length?'待补掷 '+missing+' 人':'',this.status].filter(Boolean).join(' · ');
  return true;
 }
 checkSelection(){
  if(this.follow&&this.applySelection())throw Error(this.error||'框选已变化，名单已更新，请核对后再操作。');
  if(!this.rows.length)throw Error('请先选择目标。');
 }
 grab(list,append=false,initial=false,retain=false){
  const rows=append?[...this.rows]:[],seen=new Set(rows.map(r=>r.uuid));
  const previous=retain?new Map(this.rows.map(r=>[r.id,r])):null;
  if(this.exclude&&!source(this.c.origin))throw Error('请先选择要排除的来源角色。');
  let dup=0,hidden=0,skipped=0;
  for(const t of list){
   const d=t.document??t,r=rowFor(t);
   if(!r||this.enemy&&d.disposition!==CONST.TOKEN_DISPOSITIONS.HOSTILE||this.exclude&&r.uuid===this.c.origin){skipped++;continue;}
   if(seen.has(r.uuid)){dup++;continue;}
   seen.add(r.uuid);
   const old=previous?.get(r.id);
   rows.push(old&&old.scene===r.scene&&old.uuid===r.uuid&&old.base===r.base?old:r);
   if(d.hidden)hidden++;
  }
  if(!initial&&rows.length===(append?this.rows.length:0))throw Error('未找到新的合格目标，保留原名单。');
  this.rows=rows;
  this.status=[hidden?'隐藏 '+hidden+' 个，公开卡省略':'',dup?'已合并 '+dup+' 个重复角色':'',skipped?'已过滤 '+skipped+' 个':''].filter(Boolean).join(' · ');
 }
 async _renderHTML(){return view(this);}
 _replaceHTML(html,container){this.root=container;container.innerHTML='<div class="ft-center">'+html+'</div>';this.sides.mount();}
 async _onRender(context,options){
  await super._onRender(context,options);
  this.events?.abort();this.events=new AbortController();
  const on=(name,f,capture=false)=>this.element.addEventListener(name,f,{signal:this.events.signal,capture});
  this.sides.listen(on);
  window.addEventListener('resize',()=>this.sides.resize(),{signal:this.events.signal});
  this.sides.resize();
  on('pointerdown',e=>{if(pref().pin&&e.target.closest('.window-header')&&!e.target.closest('button,a,.header-control')){e.preventDefault();e.stopImmediatePropagation();}},true);
  on('keydown',e=>{if(e.key==='Escape'&&(this.browse||this.extra||this.pickType||this.editing)){e.preventDefault();e.stopImmediatePropagation();this.browse=false;this.extra=false;this.pickType=false;this.editing='';this.error='';this.paint();return;}if(e.target.matches('input,select'))e.stopPropagation();});
  on('input',e=>{const t=e.target;if(!t.dataset.f||!t.matches('input:not([type=checkbox])')||this.busy)return;this.input(t);});
  on('change',e=>{const t=e.target;if(!t.dataset.f||!t.matches('select,input[type=checkbox]'))return;this.run(()=>this.change(t));});
  on('click',e=>{
   const b=e.target.closest('button[data-q]');if(!b||b.disabled)return;
   e.preventDefault();e.stopPropagation();
   this.run(()=>this.action(b.dataset.q,b.dataset.key,this.row(b)));
  });
 }
 row(t){const id=t.closest('[data-id]')?.dataset.id;return this.rows.find(r=>r.id===id);}
 _onPosition(pos){
  super._onPosition(pos);const copy=validPosition(pos);if(!copy)return;
  clearTimeout(this.posTimer);this.posTimer=setTimeout(()=>saveUI({position:copy,railsVersion:2}).catch(notify),300);
 }
 async close(options){if(this.busy||this.sides.lock){ui.notifications.warn('请等待本次操作完成。');return;}return super.close(options);}
 async _onClose(options){this.closed=true;this.unwatchSelection();this.events?.abort();Hooks.off('lhBoardUndo',this.undoHook);Hooks.off('lhBoardAdjusted',this.adjustHook);await super._onClose(options);}
 paint(){
  if(!this.root||this.closed)return;
  const scroll={};
  for(const el of this.root.querySelectorAll('[data-scroll]'))scroll[el.dataset.scroll]=[el.scrollLeft,el.scrollTop];
  const active=document.activeElement;
  const tracked=active?.dataset?.f&&this.root.contains(active)?{field:active.dataset.f,id:active.closest('[data-id]')?.dataset.id,start:active.selectionStart,end:active.selectionEnd}:null;
  this.root.querySelector('.ft-center').innerHTML=view(this);
  // The roster has its own hooks. Repainting the center only replaces the HUD toggle.
  this.sides.syncToggle();
  if(this.done)this.root.querySelectorAll('.q-body button:not([data-q=locate]),.q-body select,.q-body input,.q-tools [data-f=preset],.q-tools [data-q=edit]').forEach(t=>t.disabled=true);
  for(const el of this.root.querySelectorAll('[data-scroll]'))if(scroll[el.dataset.scroll])el.scrollTo(...scroll[el.dataset.scroll]);
  const modal=this.root.querySelector('.q-shade');
  if(modal){
   for(const n of modal.parentElement.children)if(n!==modal)n.inert=true;
   if(!this.focusKey)modal.querySelector('button')?.focus({preventScroll:true});
  }
  if(tracked&&!this.focusKey){
   const selector=(tracked.id?'[data-id="'+tracked.id+'"] ':'')+'[data-f="'+tracked.field+'"]';
   const next=this.root.querySelector(selector);
   if(next&&!next.disabled){next.focus({preventScroll:true});if(tracked.start!=null)next.setSelectionRange(tracked.start,tracked.end);}
  }
  if(this.focusKey){
   const el=this.root.querySelector(`[data-f="${this.focusKey}"]`);el?.focus();el?.select?.();this.focusKey=null;
  }
 }
 async run(fn){
  if(this.busy||this.sides.lock)return;this.busy=true;this.error='';this.status='';
  const core=this.root?.querySelector('.q-root');if(core)core.inert=true;
  try{gm();await fn();}
  catch(e){this.error=e.message;console.warn(ID,e);}
  finally{
   this.busy=false;
   const failure=this.error;
   if(this.pendingSelection)this.applySelection();
   if(failure)this.error=failure;
   if(this.error&&(this.minimized||this.closed||!this.root?.isConnected)){
    ui.notifications.warn(this.error);this.error='';
   }
   this.paint();
  }
 }
 input(t){
  if(this.done){this.status='本批已完成，请点「新一批」。';this.paint();return;}
  const k=t.dataset.f,r=this.row(t),v=t.type==='number'?(t.value===''?(k==='dc'?null:0):Number(t.value)):t.value;
  if(k==='query'){this.query=v;this.root.querySelector('.q-library').innerHTML=filtered(this);return;}
  if(k==='presetName'){this.presetName=v;return;}
  if(k==='bonus'){
   r.bonus=v;
   if(r.result){clearRoll(r);this.dirty(t);}
   return;
  }
  if(k==='dc'){
   this.c.bind=false;this.root.querySelector('[data-f=bind]').checked=false;
   if(this.rows.some(r=>r.result)){
    this.rows.forEach(r=>{r.override=null;r.lr=false;r.manual=null;});
    this.c.dc=v;this.dirty(t);return;
   }
  }
  this.c[k]=v;
 }
 dirty(t){
  // Retain the input itself (including partially typed minus signs).
  const id=t.closest('[data-id]')?.dataset.id;
  const q=id?`[data-id="${id}"] [data-f="${t.dataset.f}"]`:`[data-f="${t.dataset.f}"]`;
  this.paint();const next=this.root.querySelector(q);if(next){next.replaceWith(t);t.focus({preventScroll:true});}
 }
 reset(){this.rows.forEach(clearRoll);}
 bind(){
  if(!this.c.bind)return;
  const dc=spellDC(source(this.c.origin));
  if(!Number.isFinite(dc))throw Error('绑定的来源已不在场，请重新选择来源角色。');
  if(this.c.dc!==dc){this.c.dc=dc;this.reset();}
 }
 async change(t){
  const c=this.c,k=t.dataset.f,r=this.row(t),v=t.type==='checkbox'?t.checked:t.value;
  if(this.done&&k!=='visibility')throw Error('本批已完成，请点「新一批」。');
  switch(k){
   case 'preset':{
    this.preset=v;this.editing='';
    const data=presetList().find(p=>p.id===v);if(!data)return;
    this.c={...defaults(),...clone(data.config)};
    if(!this.c.origin){this.c.bind=false;this.exclude=false;}
    this.reset();this.browse=false;this.extra=false;this.pickType=false;this.bind();
    if(this.follow)this.applySelection(true);return;
   }
   case 'visibility':this.visibility=v;return saveUI({visibility:v});
   case 'targets':if(!this.done&&v){this.grab(game.users.get(v).targets,false,true);this.follow=false;this.status='名单已固定 · 玩家标靶';}return;
   case 'filter':this.filter=v;return;
   case 'enemy':case 'exclude':
    if(k==='exclude'&&v&&!source(c.origin))throw Error('请先选择要排除的来源角色。');
    this[k]=v;if(this.follow)this.applySelection(true);else this.status='筛选将在下次抓取时应用';return;
   case 'adv':r.adv=v;clearRoll(r);return;
   case 'apply':r.manual=v;return;
   case 'origin':c.origin=v;if(!v){c.bind=false;this.exclude=false;}this.bind();if(this.follow)this.applySelection(true);return;
   case 'bind':if(v&&!c.origin)throw Error('请先选择来源角色。');c.bind=v;this.bind();return;
   case 'skill':this.reset();break;
   case 'scope':this.rows.forEach(r=>r.manual=null);break;
  }
  c[k]=v;
  if(k==='damage'&&v)this.focusKey='amount';
  if(k==='timed')this.extra=false;
 }
 async presets(op){
  const list=clone(presetList()),i=list.findIndex(x=>x.id===this.preset);
  if(op==='save'||op==='edit'){
   this.editing=op==='save'?'new':'edit';this.confirmDelete=false;
   this.presetName=this.editing==='new'?this.c.title:list[i]?.name;this.focusKey='presetName';return;
  }
  if(op==='cancel'){this.editing='';return;}
  if(op==='delete'&&!this.confirmDelete){this.confirmDelete=true;return;}
  const name=this.presetName?.trim();
  if(['store','rename'].includes(op)&&!name)throw Error('请输入预设名称。');
  if(this.editing==='edit'&&i<0)throw Error('这份预设已被移除。');
  if(op==='store'){
   validateRoll(this.c);
   if(this.editing==='new'){this.preset=foundry.utils.randomID();list.push({id:this.preset,name,config:clone(this.c)});}
   else Object.assign(list[i],{name,config:clone(this.c)});
  }else if(op==='rename')list[i].name=name;
  else if(op==='delete'){list.splice(i,1);this.preset='';}
  else if(op==='up'||op==='down'){
   const j=i+(op==='up'?-1:1);if(list[j])[list[i],list[j]]=[list[j],list[i]];
  }
  await game.settings.set(ID,'presets',list);
  if(!['up','down'].includes(op))this.editing='';
  this.status='世界预设已更新';
 }
 async dice(rows){
  this.bind();validateRoll(this.c);
  await saveUI({dc:this.c.dc});
  for(const [i,r] of rows.entries()){
   this.root.querySelector('.q-info').textContent=`正在掷骰 · ${i+1} / ${rows.length}`;
   try{await rollOne(r,this.c);}catch(e){r.error=e.message;this.error=e.message;}
  }
  if(!this.error)this.status='可改判或重掷，确认后发一张汇总卡。';
 }
 async action(op,k,r){
  const c=this.c;
  if(this.done&&!['new','undo','pin','locate','single','dice'].includes(op))throw Error('本批已完成，请点「新一批」。');
  switch(op){
   case 'single':{
    const d=canvas.tokens?.controlled?.[0]??docFor(this.rows[0]??{});
    if(d)await moduleAPI().open(d);return;
   }
   case 'pin':case 'dice':return saveUI({[op]:!pref()[op]});
   case 'kind':if(c.kind===k)return;c.kind=k;if(k!=='save')c.repeat='';this.reset();return;
   case 'skill':if(c.skill!==k){c.skill=k;this.reset();}return;
   case 'type':c.type=k;c.damage=true;this.pickType=false;this.focusKey='amount';return;
   case 'pick-type':this.pickType=!this.pickType;return;
   case 'close-extra':this.extra=false;return;
   case 'extra':this.extra=c.timed&&!this.extra;if(this.extra)this.focusKey='note';return;
   case 'ability':if(c.ability!==k){c.ability=k;this.reset();}return;
   case 'last':case 'dc':c.dc=op==='last'?(pref().dc??15):spellDC(source(k));c.bind=false;if(k){c.origin=k;if(this.follow&&this.exclude)this.applySelection(true);}
    for(const row of this.rows){row.lr=false;row.manual=null;row.override=null;}return;
   case 'grab':{
    if(k==='controlled'){
     this.follow=!this.follow;
     if(this.follow)this.applySelection(true);
     else this.status='名单已固定 · 点「框选」恢复跟随';
     return;
    }
    if(k!=='template'){
     this.grab(k==='scene'?canvas.tokens.placeables:canvas.tokens.controlled,k==='add',k==='scene');
     this.follow=false;this.status=['名单已固定',this.status].filter(Boolean).join(' · ');return;
    }
    const {list,label}=scanTemplate();
    this.grab(list,false,true);this.follow=false;
    this.status=[label,this.rows.length?'命中 '+this.rows.length+' 人':'未命中合格目标，名单已清空',this.status].filter(Boolean).join(' · ');
    return;
   }
   case 'clear':this.rows=[];this.follow=false;this.status='名单已清空 · 点「框选」恢复跟随';return;
   case 'remove':this.rows=this.rows.filter(x=>x!==r);this.follow=false;this.status='已移除 · 点「框选」恢复跟随';return;
   case 'locate':{
    const token=docFor(r)?.object;if(!token)throw Error('目标已离场。');
    await canvas.animatePan({...token.center,duration:240});canvas.ping(token.center,{broadcast:false});return;
   }
   case 'roll':{
    this.checkSelection();
    const missing=this.rows.filter(x=>!x.result);
    return this.dice(missing.length?missing:this.rows);
   }
   case 'reroll':this.checkSelection();if(!this.rows.includes(r))throw Error('该目标已离开名单。');return this.dice([r]);
   case 'reset':this.reset();return;
   case 'legend':r.lr=!r.lr;r.override=r.lr?true:null;r.manual=null;return;
   case 'judge':r.lr=false;r.override=r.override!==null?null:!passed(r,c);r.manual=null;return;
   case 'all':case 'none':case 'auto':this.rows.forEach(x=>x.manual=op==='auto'?null:op==='all');return;
   case 'directory':this.browse=!this.browse;if(this.browse){this.entries=await directory();this.focusKey='query';}return;
   case 'refresh':this.entries=await directory();return;
   case 'clear-status':c.keys=[];return;
   case 'status':c.keys=c.keys.includes(k)?c.keys.filter(key=>key!==k):[...c.keys,k];return;
   case 'rule':{
    const conflicts=[['slow','stop'],['adv','dis','next'],['grant','guard']].find(l=>l.includes(k))??[];
    c.rules=c.rules.includes(k)?c.rules.filter(x=>x!==k):[...c.rules.filter(x=>!conflicts.includes(x)),k];return;
   }
   case 'new':this.extra=false;this.pickType=false;this.done=false;this.batchId=null;this.exclude=false;this.c=defaults();this.preset='';this.browse=false;this.editing='';this.query='';this.filter='';this.reset();
    this.follow=true;this.grab(canvas.tokens.controlled,false,true);
    this.status='新一批 · 请核对名单';return;
   case 'settle':{
    this.checkSelection();
    if(c.kind!=='direct'&&this.rows.every(row=>!row.result)&&!c.damage&&!c.keys.length&&!c.timed){
     await this.dice(this.rows);
     if(this.error)return;
     this.checkSelection();
    }
    this.root.querySelector('.q-info').textContent='正在结算…';
    const b=await settle(this);
    this.done=true;this.batchId=b.id;this.browse=false;this.status='已汇总到聊天栏 · '+b.rows.length+' 人';return;
   }
   case 'undo':await undo();this.status='已撤销上次结算';return;
   default:return this.presets(op);
  }
 }
}
export async function openBatch(targets){
 gm();if(opening)return opening;
 if(panel&&!panel.closed){
  if(panel.minimized)await panel.maximize();panel.bringToFront();
  if(!panel.busy){
   await panel.run(async()=>{
    panel.entries=await directory();
    const selection=targets??canvas.tokens.controlled;
    if(panel.done)await panel.action('new');
    if(targets!=null){panel.grab(selection,false,true);panel.follow=false;}
    else if(panel.follow)panel.applySelection(true);
    else panel.status='保留固定名单 · 点「框选」恢复跟随';
   });
  }
  return panel;
 }
 panel=new BatchBoard();
 opening=panel.init(targets);
 try{return await opening;}catch(e){panel.closed=true;panel.unwatchSelection();if(panel.adjustHook)Hooks.off('lhBoardAdjusted',panel.adjustHook);if(panel.undoHook)Hooks.off('lhBoardUndo',panel.undoHook);throw e;}finally{opening=null;}
}
export function registerBatch(){
 game.settings.register(ID,'batchUI',{scope:'client',type:Object,config:false,default:{visibility:'gm',dc:15,dice:false,pin:false}});
 game.settings.register(ID,'presets',{scope:'world',type:Array,config:false,default:[]});
 game.settings.register(ID,'naturals',{scope:'world',type:Boolean,config:true,default:false,name:'批量裁判 · 天然 20 / 1 自动成败',hint:'房规。关闭时仅按总值与 DC 判断。'});
 game.keybindings.register(ID,'batch',{name:'打开命运天平',editable:[{key:'KeyQ',modifiers:['Alt']}],restricted:true,onDown:()=>{openBatch().catch(notify);return true;}});
}
function mount(){
 const controls=document.querySelector('#chat-controls');
 if(!controls||controls.querySelector('.lh-quick-button'))return;
 const button=document.createElement('button');
 button.type='button';button.className='ui-control icon fa-solid fa-scale-balanced lh-quick-button';
 button.title='命运天平 · 批量检定、豁免与结算';button.setAttribute('aria-label',button.title);
 button.addEventListener('click',e=>{e.stopPropagation();e.preventDefault();openBatch().catch(notify);});
 controls.insertBefore(button,controls.querySelector('.control-buttons'));
}
export function readyBatch(){
 if(!game.user.isGM)return;
 installRollHooks();
 Hooks.on('targetToken',u=>recent.set(u.id,Date.now()));
 Hooks.on('renderChatMessageHTML',addUndo);
 Hooks.on('renderChatInput',mount);Hooks.on('renderChatLog',mount);Hooks.on('renderSidebar',mount);
 mount();
 const watch=new MutationObserver(records=>{
  if(document.getElementById('chat-controls')?.querySelector('.lh-quick-button'))return;
  if(records.some(r=>[...r.addedNodes].some(n=>n.nodeType===1&&(n.id==='chat-controls'||n.querySelector?.('#chat-controls')))))mount();
 });
 watch.observe(document.body,{subtree:true,childList:true});
}
