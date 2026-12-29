import {lifeHud} from './life.mjs';
import {openBatch,registerBatch,readyBatch} from './batch.mjs';
import {ID,VERSION} from './catalog.mjs';
import {StatusBoard} from './panel.mjs';
import {assertOwner,registerProvider,loadEntries,diagnostics} from './service.mjs';

let panel=null,opening;
export async function open(target=canvas.tokens.controlled[0]){
  const token=target?.documentName==='Token'?target:target?.document?.documentName==='Token'?target.document:null;
  const actor=token?.actor??(target?.documentName==='Actor'?target:null);
  if(!actor)throw new Error('请先选中一枚有角色卡的 Token。');assertOwner(actor);
  if(opening)await opening;
  if(panel&&!panel.closed){
    const current=panel;
    await current.setTarget(actor,token);
    if(!current.closed){if(current.minimized)await current.maximize();current.bringToFront();}
    return current;
  }
  const current=panel=new StatusBoard(actor,token);
  opening=current.initialize();
  try{return await opening;}
  catch(error){if(panel===current)panel=null;throw error;}
  finally{opening=null;}
}
Hooks.once('init',()=>{
  registerBatch();lifeHud.register();
  game.settings.register(ID,'preferences',{scope:'client',config:false,type:Object,default:{theme:'parchment'}});
  game.keybindings.register(ID,'open',{name:'打开单体状态',hint:'管理选中 Token 的状态',editable:[],onDown:()=>{open().catch(e=>ui.notifications.warn(e.message));return true;}});
});
Hooks.on('renderTokenHUD',(hud,html)=>{
  const actor=hud.object?.actor;if(!actor?.canUserModify(game.user,'update'))return;
  const element=html instanceof HTMLElement?html:html?.[0];if(!element||element.querySelector('.lsb-hud-button'))return;
  const button=document.createElement('button');button.type='button';button.className='control-icon lsb-hud-button';button.title='命运天平 · 单体状态';button.setAttribute('aria-label','命运天平 · 单体状态');button.innerHTML='<i class="fa-solid fa-list-check" inert></i>';
  const activate=event=>{event.preventDefault();event.stopPropagation();open(hud.object).catch(error=>ui.notifications.error(error.message));};
  // HUD 可能在按下与抬起之间重绘，主指针按下即打开；detail=0 保留键盘激活。
  button.addEventListener('pointerdown',event=>{if(event.button===0&&event.isPrimary!==false)activate(event);});
  button.addEventListener('click',event=>{event.preventDefault();event.stopPropagation();if(event.detail===0)activate(event);});
  element.querySelector('.col.right')?.prepend(button);
});
Hooks.once('ready',()=>{
  game.modules.get(ID).api={version:VERSION,open,openBatch,toggleLife:value=>lifeHud.toggle(value),registerProvider,inspect:async(target=canvas.tokens.controlled[0])=>{const actor=target?.actor??target?.document?.actor??target;return {catalog:await loadEntries(actor),records:diagnostics()};}};
  readyBatch();lifeHud.start();
  Hooks.callAll('lhStatusBoardReady',game.modules.get(ID).api);
  console.info(`${ID} ${VERSION} ready`);
});
