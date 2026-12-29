import {ID,VERSION,escape,validPosition,fitPosition} from './catalog.mjs';
import {preferences,savePreferences,loadEntries,changeEntry,clearPlan,clearAll,log,diagnostics,hpOnly,statusKey,providers} from './service.mjs';
import {renderBoard,renderResults} from './view.mjs';

export class StatusBoard extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS={id:'lh-status-board',tag:'div',classes:['lh-status-board'],position:{width:710,height:760},window:{title:'命运天平 · 单体状态',icon:'fa-solid fa-list-check',resizable:true}};
  constructor(actor,token=null,options={}){const position=fitPosition(preferences().position,{width:window.innerWidth,height:window.innerHeight});super({...options,position:{...position,...options.position}});this.actor=actor;this.token=token;this.entries=[];this.query='';this.filter='all';this.mode='';this.feedback='';this.error='';this.working=false;this.renameKey=null;this.diagnosticText='';this.hpHooks=[];this.generation=0;this.closed=false;this.pendingRefresh=false;this.refreshTimer=null;}
  async _renderHTML(){return renderBoard(this.model());}
  model(){const plan=clearPlan(this.actor,this.entries);return {actor:this.actor,tokenName:this.token?.name??this.actor.name,tokenImg:this.token?.texture?.src??this.actor.img,entries:this.entries,preferences:preferences(),filter:this.filter,query:this.query,mode:this.mode,renameKey:this.renameKey,diagnosticText:this.diagnosticText,working:this.working,canEdit:this.actor.canUserModify(game.user,'update'),clearCount:plan.effects.length+plan.external.length+(plan.exhaustion>0?1:0),feedback:this.feedback,error:this.error||this.catalogError};}
  async initialize(){await this.rememberTarget();await this.refresh();return this;}
  rememberTarget(){const uuid=this.token?.uuid??this.actor.uuid;return savePreferences(p=>p.lastTarget={worldId:game.world.id,uuid});}
  _onPosition(position){super._onPosition(position);const next=validPosition(position);if(JSON.stringify(next)===JSON.stringify(this.lastPosition))return;this.lastPosition=next;clearTimeout(this.positionTimer);if(next&&!this.closed)this.positionTimer=setTimeout(()=>this.persistPosition(),250);}
  persistPosition(){clearTimeout(this.positionTimer);const position=this.lastPosition??validPosition(this.position);if(!position||JSON.stringify(position)===JSON.stringify(preferences().position))return Promise.resolve();return savePreferences(p=>p.position=position).catch(error=>log('position-error',{message:error.message}));}
  async refresh(){
    if(this.closed)return;
    if(this.working){this.pendingRefresh=true;return;}
    const generation=++this.generation,actor=this.actor;
    const observed=statusKey(actor);
    try{const result=await loadEntries(actor);if(this.closed||generation!==this.generation||actor!==this.actor)return;this.entries=result.entries;this.observed=observed;this.catalogError=result.errors.join('；');await this.render({force:true});}
    catch(error){if(this.closed||generation!==this.generation||actor!==this.actor)return;this.error=error.message;log('refresh-error',{message:error.message});if(!this.closed)await this.render({force:true});}
  }
  scheduleRefresh(){if(this.closed)return;clearTimeout(this.refreshTimer);this.refreshTimer=setTimeout(()=>this.refresh(),100);}
  async setTarget(actor,token){
    if(this.closed)return;
    if(this.working){this.nextTarget={actor,token};return;}
    if(this.actor===actor&&this.token===token)return;
    this.generation++;
    this.actor=actor;this.token=token;this.entries=[];
    this.renameKey=null;this.diagnosticText='';this.feedback='';this.error='';
    // Never dispatch a click on a stale row to the newly selected actor.
    const shell=this.element?.querySelector('.lsb-shell');
    if(shell)shell.inert=true;
    try{await this.rememberTarget();}
    catch(error){log('preference-error',{message:error.message});}
    if(actor===this.actor&&token===this.token)await this.refresh();
  }
  _replaceHTML(result,content){
    const results=content.querySelector('.lsb-results'),nav=content.querySelector('.lsb-nav'),chips=content.querySelector('.lsb-chips');
    const scroll={results:results?.scrollTop??0,nav:nav?.scrollTop??0,chips:chips?.scrollTop??0};
    const active=document.activeElement,editing=content.contains(active)&&active?.name==='query';
    const selection=editing?[active.selectionStart,active.selectionEnd]:null;
    content.innerHTML=result;
    for(const [name,selector] of [['results','.lsb-results'],['nav','.lsb-nav'],['chips','.lsb-chips']]){const node=content.querySelector(selector);if(node)node.scrollTop=scroll[name];}
    if(editing){const input=content.querySelector('[name="query"]');input?.focus({preventScroll:true});if(selection&&selection[0]!==null)try{input.setSelectionRange(...selection);}catch{}}
  }
  async _onRender(context,options){
    await super._onRender(context,options);this.element.dataset.theme=preferences().theme;
    this.events?.abort();this.events=new AbortController();const signal=this.events.signal;
    this.element.dataset.pinned=String(preferences().pinned);
    this.element.addEventListener('pointerdown',e=>{if(preferences().pinned&&e.target.closest('.window-header')&&!e.target.closest('button,a,input,select,.header-control')){e.preventDefault();e.stopImmediatePropagation();}},{capture:true,signal});
    this.element.addEventListener('click',e=>this.click(e),{signal});
    this.element.addEventListener('contextmenu',e=>{const tile=e.target.closest('[data-entry]');if(!tile)return;e.preventDefault();e.stopPropagation();this.openRename(tile.dataset.entry);},{signal});
    this.element.addEventListener('input',e=>{if(e.target.name!=='query')return;this.query=e.target.value;this.updateResults();},{signal});
    this.element.addEventListener('change',e=>{if(e.target.dataset.setting==='theme')this.work(async()=>{await savePreferences(p=>p.theme=e.target.value);},'主题已切换');},{signal});
    this.element.addEventListener('submit',e=>{if(!e.target.matches('.lsb-name-editor'))return;e.preventDefault();const value=e.target.elements.displayName.value.trim();this.rename(value);},{signal});
    this.element.addEventListener('keydown',e=>{if(e.target.matches('input,select,textarea'))e.stopPropagation();},{signal});
    if(this.renameKey)this.element.querySelector('[name="displayName"]')?.select();
    if(!this.hpHooks.length)this.watch();
  }
  updateResults(){const node=this.element.querySelector('.lsb-results');if(node){node.innerHTML=renderResults(this.model());node.scrollTop=0;}}
  watch(){
    const affected=document=>document===this.actor||document?.parent===this.actor||document?.parent?.actor===this.actor||document?.actor===this.actor||document?.parent?.uuid===this.actor.uuid;
    for(const name of ['updateActor','createActiveEffect','updateActiveEffect','deleteActiveEffect','updateItem','createItem','deleteItem','updateActorDelta']){
      const id=Hooks.on(name,(document,change)=>{
        if(!affected(document))return;
        // A provider may define custom conditions based on exact HP.
        if((name==='updateActor'||name==='updateActorDelta')&&!providers.size&&
          hpOnly(change)&&this.observed===statusKey(this.actor))return;
        this.scheduleRefresh();
      });
      this.hpHooks.push([name,id]);
    }
    this.hpHooks.push(['controlToken',Hooks.on('controlToken',(token,controlled)=>{if(controlled&&token.actor?.canUserModify(game.user,'update'))this.setTarget(token.actor,token.document);})]);
    this.hpHooks.push(['deleteToken',Hooks.on('deleteToken',token=>{if(token.uuid===this.token?.uuid)this.close();})]);
  }
  async _onClose(options){this.closed=true;this.generation++;clearTimeout(this.refreshTimer);this.events?.abort();for(const [name,id] of this.hpHooks)Hooks.off(name,id);this.hpHooks=[];await this.persistPosition();await super._onClose(options);}
  async work(action,message=''){
    if(this.working)return;this.working=true;this.error='';const actor=this.actor;
    this.element?.querySelectorAll('.lsb-status,.lsb-stepper button,.lsb-chip,.lsb-clear').forEach(n=>n.disabled=true);
    try{await action();this.feedback=message;log('action',{actor:actor.uuid,message});}
    catch(error){
      log('action-error',{actor:actor.uuid,message:error.message,stack:error.stack});
      const next=this.nextTarget;
      if(this.closed||this.minimized||next&&(next.actor!==actor||next.token!==this.token))ui.notifications.error(error.message);
      else this.error=error.message;
    }
    finally{
      this.working=false;this.pendingRefresh=false;
      const pending=this.nextTarget;this.nextTarget=null;
      if(!this.closed&&pending&&pending.actor.canUserModify(game.user,'update')
        &&(!pending.token||canvas.scene?.tokens.get(pending.token.id)===pending.token&&pending.token.actor===pending.actor)
        &&(this.actor!==pending.actor||this.token!==pending.token)){
        await this.setTarget(pending.actor,pending.token);
      }else await this.refresh();
    }
  }
  async click(event){
    const button=event.target.closest('button[data-do]');if(!button)return;
    event.preventDefault();event.stopPropagation();const action=button.dataset.do,key=button.dataset.key;
    if(button.disabled||this.working)return;
    const entry=this.entries.find(e=>e.key===key),actor=this.actor;
    if(['toggle','remove','plus','minus'].includes(action)&&entry){const delta=action==='plus'?1:action==='minus'?-1:0;return this.work(()=>changeEntry(actor,entry,{delta,remove:action==='remove'}),entry.name+'已更新');}
    if(action==='batch'&&game.user.isGM)return game.modules.get(ID).api.openBatch(canvas.tokens.controlled.length?canvas.tokens.controlled:this.token?[this.token]:[]).catch(e=>ui.notifications.warn(e.message));
    if(action==='filter'){this.filter=button.dataset.filter;this.element.querySelectorAll('[data-do="filter"]').forEach(n=>{n.classList.toggle('is-on',n===button);n.setAttribute('aria-pressed',String(n===button));});this.updateResults();return;}
    if(action==='mode-favorites'||action==='mode-names'){const mode=action==='mode-favorites'?'favorites':'names';this.mode=this.mode===mode?'':mode;await this.render({force:true});return;}
    if(action==='favorite')return this.work(()=>savePreferences(p=>p.favorites=p.favorites.includes(key)?p.favorites.filter(k=>k!==key):[...p.favorites,key]),'收藏已保存');
    if(action==='rename')return this.openRename(key);
    if(action==='restore-name')return this.rename('');
    if(action==='cancel-name'){this.renameKey=null;await this.render({force:true});return;}
    if(action==='pin')return this.work(async()=>{await this.persistPosition();await savePreferences(p=>p.pinned=!p.pinned);},'面板位置已保存；仍跟随选中的 Token');
    if(action==='refresh')return this.refresh();
    if(action==='diagnostics'){this.renameKey=null;this.diagnosticText=JSON.stringify(this.diagnosticsPayload(),null,2);await this.render({force:true});return;}
    if(action==='close-diagnostics'){this.diagnosticText='';await this.render({force:true});return;}
    if(action==='copy-diagnostics'){const text=this.element.querySelector('.lsb-diagnostic-editor textarea');text.focus();text.select();text.setSelectionRange(0,text.value.length);let copied=false;try{copied=document.execCommand('copy');}catch{}this.element.querySelector('.lsb-copy-feedback').textContent=copied?'已复制诊断记录':'已选中全部文字，请按 Ctrl+C 复制';return;}
    if(action==='clear'){
      const plan=clearPlan(actor,this.entries);if(!plan.effects.length&&!plan.exhaustion&&!plan.external.length)return;
      const yes=await foundry.applications.api.DialogV2.confirm({window:{title:'取消全部状态'},content:`<p>解除 <strong>${escape(this.token?.name??actor.name)}</strong> 的 ${plan.effects.length+plan.external.length} 个状态与临时效果，并将力竭归零？</p><p>装备和职业永久被动保留；生命值、负重等自动状态仍由系统计算。</p>`,yes:{label:'取消全部'},no:{label:'保留状态'}});
      if(yes&&(this.closed||this.actor!==actor))return ui.notifications.warn('角色已切换，请重新核对要移除的状态。');
      if(yes)return this.work(()=>clearAll(actor,plan),'状态与临时效果已取消');
    }
  }
  async openRename(key){if(this.working)return;this.diagnosticText='';this.renameKey=key;await this.render({force:true});}
  async rename(name){const key=this.renameKey;if(!key)return;const value=name.trim().slice(0,80);return this.work(async()=>{await savePreferences(p=>{p.names=p.names.filter(n=>n.key!==key);if(value)p.names.push({key,name:value});});this.renameKey=null;},value?'显示名称已保存':'已恢复原本名称');}
  diagnosticsPayload(){return {module:ID,version:VERSION,world:game.world.id,foundry:game.version,system:game.system.version,actor:this.actor.uuid,token:this.token?.uuid,entries:this.entries.map(e=>({key:e.key,name:e.name,originalName:e.originalName,source:e.source,state:{active:e.state.active,count:e.state.count,layered:e.state.layered,readonly:e.state.readonly,reason:e.state.reason}})),records:diagnostics()};}
}
