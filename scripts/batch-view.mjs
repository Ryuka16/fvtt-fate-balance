import {ID,escape as h} from './catalog.mjs';
import {preferences} from './service.mjs';
import {abilities,skills,kinds,damageNames,common,pref,spellDC,source,turnActor,chatActor,docFor,modFor,resistance,passed,chosen,portion,immunity,describe} from './checks.mjs';
import {latest,rules,spans} from './settlement.mjs';

const ico=name=>`<i class="fa-solid fa-${name}" aria-hidden="true"></i>`;
const options=(items,value)=>Object.entries(items).map(([k,n])=>`<option value="${h(k)}" ${String(value)===k?'selected':''}>${h(n)}</option>`).join('');
const sel=(key,items,value,title='',cls='')=>`<select data-f="${key}" class="${cls}" title="${h(title)}" aria-label="${h(title||key)}">${options(items,value)}</select>`;
const btn=(act,label,k='',cls='',title='',disabled=false)=>`<button type="button" data-q="${act}" data-key="${h(k)}" class="${cls}" ${['ability','kind','type','status','rule','skill','pin','dice'].includes(act)?`aria-pressed="${cls.split(' ').includes('on')}"`:''} ${title?`title="${h(title)}" aria-label="${h(title)}"`:''} ${disabled?'disabled':''}>${label}</button>`;
const input=(key,val,placeholder,more='')=>`<input data-f="${key}" value="${h(val)}" placeholder="${h(placeholder)}" aria-label="${h(placeholder)}" autocomplete="off" ${more}>`;
const check=(key,on,label,disabled=false)=>`<label class="q-check" ${disabled?'title="请先选择来源角色"':''}><input data-f="${key}" type="checkbox" ${on?'checked':''} ${disabled?'disabled':''}>${label}</label>`;
const art={str:'strength',dex:'dexterity',con:'constitution',int:'intelligence',wis:'wisdom',cha:'charisma'};
const sigil=(dir,id)=>`<img src="systems/dnd5e/icons/svg/${dir}/${id}.svg" alt="">`;
const abilityGrid=c=>`<div class="q-abilities">${Object.entries(abilities).map(([k,v])=>btn('ability',sigil('abilities',art[k])+`<span>${v}</span>`,k,k===c.ability?'on':'' )).join('')}</div>`;
const skillGrid=c=>`<div class="q-skills">${Object.entries(skills).map(([k,v])=>btn('skill',h(v),k,k===c.skill?'on':'')).join('')}</div>`;
const tabs=(key,names,value)=>`<div class="q-tabs">${Object.entries(names).map(([k,v])=>btn(key,h(v),k,k===value?'on':'')).join('')}</div>`;
export const presetList=()=>game.settings.get(ID,'presets');
export function origins(c){
 const list=new Map();
 const add=(a,name=a?.name)=>{if(a&&Number.isFinite(spellDC(a)))list.set(a.uuid,name+' · DC '+spellDC(a));};
 for(const u of game.users)add(u.character);
 for(const t of canvas.tokens?.placeables??[])add(t.actor,t.name);
 add(turnActor());add(chatActor());add(source(c.origin));
 return {'':'选择来源角色',...Object.fromEntries(list)};
}
function targets(app){
 const {c,rows}=app;
 const users={'':'玩家标靶'};
 for(const u of [...game.users].filter(u=>u.active&&u.targets.size).sort((a,b)=>Number(b.character?.uuid===turnActor()?.uuid)-Number(a.character?.uuid===turnActor()?.uuid)||(app.recent.get(b.id)??0)-(app.recent.get(a.id)??0)))users[u.id]=u.name+' · '+u.targets.size;
 return `<div class="q-line q-targets"><strong>目标 <b>${rows.length}</b></strong>
 ${btn('grab',app.follow&&!app.done?'跟随框选':'框选','controlled',app.follow&&!app.done?'on':'',app.follow?'正在同步画布选择，点击固定名单':'点击跟随当前画布选择')}${btn('grab','全场','scene')}${btn('grab',ico('plus')+'追加','add','', '追加当前框选')}${sel('targets',users,'','抓取在线用户当前标靶')}
 ${btn('grab','最近模板','template','','取最近放置的模板 · 按楼层筛选，3D 模式同时判断体积和高度')}<span class="q-space"></span>${check('enemy',app.enemy,'仅敌对')}${check('exclude',app.exclude,'排除来源',!app.exclude&&!source(c.origin))}
 ${btn('clear',ico('xmark'),'','icon','清空名单')}</div>`;
}
function row(r,i,app){
 const {c}=app,d=docFor(r),a=d?.actor;
 const direct=c.kind==='direct',v=r.result,lr=resistance(a),pass=passed(r,c);
 const hasLR=c.kind==='save'&&v&&(r.lr||(!pass&&lr?.left>0));
 const warn=c.keys.map(k=>app.entries.get(k)).filter(e=>e&&immunity(a,e)).map(e=>e.name);
 if(c.damage&&!c.ignore&&a?.system?.traits?.di?.value?.has(c.type))warn.push(damageNames[c.type]);
 const amount=portion(r,c);
 const hpText=c.damage?(amount===1?'全额':amount?'减半':'免除'):'';
 const tokenName=d?.name??'目标已离场';
 const img=d?.texture?.src&&!/\.(webm|mp4)(\?|$)/i.test(d.texture.src)?d.texture.src:a?.img;
 return `<div class="q-row ${direct?'direct':''}" data-id="${r.id}">
  <input type="checkbox" data-f="apply" aria-label="${h(tokenName)} 应用状态" title="勾选施加状态与定时效果。手动取消同时跳过伤害，可点按规则恢复。" ${chosen(r,c)?'checked':''}>
  ${btn('locate',`${img?`<img src="${h(img)}" alt="">`:''}<span><b>${d?.hidden?ico('eye-slash')+' ':''}${h(tokenName)}</b>${warn.length?`<small>免疫 · ${h(warn.join('、'))}</small>`:''}</span>`,'','q-name',`#${i+1} ${tokenName}${game.Levels3DPreview?._active&&d?' · 标高 '+Number(d.elevation.toFixed(2))+(canvas.scene.grid.units||''):''} · 定位画布`)}
  ${direct?`<span>${a?'生命 '+a.system.attributes.hp?.value+' / '+a.system.attributes.hp?.max:'—'}</span>`:`
  <b class="q-mod">${modFor(a,c)}</b>
  <span class="q-die ${[1,20].includes(v?.natural)?'crit':''}" title="${h(r.error||(v?v.detail+' · '+v.formula:'等待掷骰'))}">${v?`<b>${v.total}${v.natural===20?'★':v.natural===1?'!':''}</b> <small>${h(v.detail.split(' = ')[0].split('→').at(-1))}</small>`:r.error?'掷骰失败':'—'}${r.override!==null?`<em>${r.lr?'传抗':'改判'}</em>`:''}</span>
  ${sel('adv',{normal:'常',adv:'优',dis:'劣'},r.adv,'正常 / 优势 / 劣势')}
  ${input('bonus',r.bonus,'临时修正','type="number" min="-999" max="999" title="临时加减值"')}
  <div class="q-rowtools">${btn('reroll',ico('rotate-right'),'','icon',v?'重掷':'仅掷此行',!a)}
  ${v?btn('judge',r.override!==null?'还原':pass?'改失败':'改通过','','',r.override!==null?'恢复原掷骰结果':'手动改判'):''}
  ${hasLR?btn('legend',r.lr?'撤传抗':'传抗 '+lr.left,'','gold','结算时消耗一次传奇抗性'):''}</div>`}
  <small class="q-portion">${hpText}</small>
  ${btn('remove',ico('xmark'),'','icon','移出名单')}
 </div>`;
}
function groups(app){
 const {c,rows}=app;
 if(!rows.length)return `<div class="q-empty">${ico('object-group')}<b>${app.follow?'请在画布或右侧选中角色':'在画布选中角色，再点「框选」'}</b><span>也可以抓取全场、玩家标靶或最近的测量模板</span></div>`;
 const group=(key,label,list)=>list.length?`<div class="q-band ${key}"><span>${label}　${list.length}</span>${key==='waiting'&&c.kind!=='direct'?'<span>加值</span><span>骰果</span><span>优劣</span><span>修正</span><span>操作</span>':''}</div>${list.map(r=>row(r,rows.indexOf(r),app)).join('')}`:'';
 if(c.kind==='direct')return group('direct','直接结算',rows);
 return group('waiting','待掷',rows.filter(r=>!r.result))+group('fail','未通过',rows.filter(r=>passed(r,c)===false))+group('pass','通过',rows.filter(r=>passed(r,c)===true));
}
function chip(app,k){
 const e=app.entries.get(k);
 return btn('status',`<span class="q-art">${e?.img?`<img src="${h(e.img)}" alt="" loading="lazy">`:ico('wand-sparkles')}</span><span>${h(e?.name??'缺失 · '+k)}</span>${app.c.keys.includes(k)?ico('check'):''}`,k,'q-chip '+(app.c.keys.includes(k)?'on':''),e?e.name+' · '+e.source.name+' · '+e.id:'点击移除');
}
export function filtered(app){
 const str=app.query.trim().toLowerCase();
 const all=[...app.entries.values()].filter(e=>(!app.filter||e.kind===app.filter)&&e.search.includes(str));
 return all.map(e=>chip(app,e.key)).join('')||'<span>没有匹配的效果</span>';
}
function extras(app){
 const {c}=app;
 return `<div class="q-line">
 ${input('note',c.note,'效果名称或提醒内容','maxlength="64" class="grow"')}${input('img',c.img,'图标路径（可选）','class="grow"')}
 <label>AC ${input('ac',c.ac,'AC 调整','type="number" class="q-short"')}</label></div>
 <div class="q-line wrap">${Object.entries(rules).map(([k,v])=>btn('rule',v,k,c.rules.includes(k)?'on':'')).join('')}</div>
 <div class="q-line wrap">持续 ${sel('expiry',spans,c.expiry,'效果持续时间')}
 ${c.expiry==='rounds'?input('rounds',c.rounds,'轮数','type="number" min="1" class="q-short"')+' 轮':''}
 ${c.kind==='save'?sel('repeat',{'':'不重复豁免',start:'回合初重过，成功解除',end:'回合末重过，成功解除'},c.repeat,'重过本次豁免'):''}
 ${check('link',c.link,'同步解除本次新挂状态')}</div>
 <small>留空规则可作便签。力竭、叠层和原有状态单独管理。自动到期需 Times Up，攻击与重豁免需 Midi / DAE。</small>`;
}
function overlays(app){
 const {c}=app;
 function overlay(title,close,body,wide=false){
 return `<div class="q-shade"><section role="dialog" aria-modal="true" aria-label="${title}" class="q-sheet ${wide?'wide':''}">
 <div class="q-line q-sheet-head"><strong>${title}</strong><span class="q-space"></span>${btn(close,ico('xmark'),'','icon','关闭')}</div>${app.error?`<div class="danger q-dialog-error" role="alert">${h(app.error)}</div>`:''}${body}</section></div>`;
 }
 if(app.editing)return overlay('常用预设','cancel',`<div class="q-line">${input('presetName',app.presetName,'预设名称','maxlength="48" class="grow"')}${btn('store',app.editing==='new'?'保存':'覆盖配置','','primary')}</div>${app.editing==='edit'?`<div class="q-line">${btn('rename','仅改名')+btn('up','上移')+btn('down','下移')}<span class="q-space"></span>${btn('delete',app.confirmDelete?'确认删除':'删除','','danger')}</div>`:''}`);
 if(app.browse)return overlay('状态图鉴','directory',`<div class="q-line">${ico('magnifying-glass')}${input('query',app.query,'搜索中文别名、原名、状态 ID 或 CE','class="grow" type="search"')}${sel('filter',{'':'全部来源',status:'注册状态',ce:'CE 效果'},app.filter,'目录来源')}${btn('refresh',ico('rotate'),'','icon','刷新目录')}</div>
 <div class="q-library" data-scroll="library">${filtered(app)}</div>
 <div class="q-line"><span>已选 ${c.keys.length} 项</span>${c.keys.length?btn('clear-status','清空选择','','text'):''}<span class="q-space"></span>${btn('directory','完成','','primary')}</div>`,true);
 if(app.pickType)return overlay('伤害与恢复类型','pick-type',`<div class="q-types">${Object.entries(damageNames).map(([k,v])=>btn('type',sigil('damage',k)+v,k,c.type===k?'on':'')).join('')}</div>`);
 if(app.extra&&c.timed)return overlay('定时效果','close-extra',extras(app)+`<div class="q-line"><span class="q-space"></span>${btn('close-extra','完成','','primary')}</div>`);
 return '';
}
function settlement(app){
 const {c}=app,direct=c.kind==='direct',fav=preferences().favorites;
 const shortcuts=[...new Set([...c.keys,...fav,...common])].filter(k=>app.entries.has(k)||c.keys.includes(k));
 const selectedType=btn('pick-type',sigil('damage',c.type)+damageNames[c.type]+ico('angle-down'),'','q-type');
 const timedSummary=[c.note||c.title||'临场效果',spans[c.expiry],c.repeat?'重过豁免':''].filter(Boolean).join(' · ');
 return `<section class="q-bottom">
 <div class="q-status">
 <div class="q-line q-label"><strong>常用状态${c.keys.length?' · '+c.keys.length:''}</strong>
 ${direct?'':sel('scope',{fail:'仅失败者',pass:'仅成功者',all:'所有目标'},c.scope,'状态与定时效果的默认对象')}
 ${c.keys.length?btn('clear-status','清空选择','','text'):''}<span class="q-space"></span>
 ${btn('directory',ico('book-open')+' 状态图鉴','','text','搜索全部 '+app.entries.size+' 个状态与 CE 效果')}</div>
 <div class="q-quick" data-scroll="chips">${shortcuts.map(k=>chip(app,k)).join('')}</div>
 </div>
 <div class="q-effects">
 <div class="q-line q-label">${check('damage',c.damage,'伤害与治疗')}<span class="q-space"></span>${c.damage?check('each',c.each,'各自掷骰'):''}</div>
 ${c.damage?`<div class="q-line">${selectedType}${input('amount',c.amount,'数值或骰式，如 4d6','maxlength="90" class="grow"')}</div>
 <div class="q-line">${direct?'':sel('success',{half:'成功减半',none:'成功免除',full:'成功全额'},c.success,'成功时处理')}${check('ignore',c.ignore,'忽略抗性与免疫')}</div>`:
 `<div class="q-line q-start">${['fire','cold','lightning','healing','temphp'].map(k=>btn('type',sigil('damage',k)+'<span>'+({temphp:'临时生命'}[k]??damageNames[k])+'</span>',k,'',damageNames[k])).join('')}${btn('pick-type',ico('ellipsis')+'<span>更多</span>')}</div>`}
 <div class="q-line q-timer">${check('timed',c.timed,'定时效果')}<span class="q-space"></span>${c.timed?btn('extra',ico('pen')+' 编辑','','text',timedSummary):'<span>移速、优劣、AC 与重过豁免</span>'}</div>
 ${c.timed?`<small title="${h(timedSummary)}">${h(timedSummary)}</small>`:''}
 </div></section>`;
}
export function view(app){
 const {rows,c}=app,p=pref(),direct=c.kind==='direct',ready=direct||rows.every(r=>r.result);
 const list=presetList(),saved=Object.fromEntries(list.map(e=>[e.id,e.name]));
 const mods=app.preset!==''&&Object.hasOwn(saved,app.preset);
 const dcBtn=(title,a)=>btn('dc',title+' '+(spellDC(a)??'—'),a?.uuid??'','mini',a?.name||'暂无可用角色',!Number.isFinite(spellDC(a)));
 const count=rows.filter(r=>chosen(r,c)).length;
 const num=rows.filter(r=>portion(r,c)>0).length;
 const quick=!direct&&rows.length&&rows.every(r=>!r.result)&&!c.keys.length&&!c.timed&&!c.damage;
 const btnText=app.done?'本批已完成':quick?'掷骰并汇总':direct||c.keys.length||c.timed||c.damage||rows.some(r=>r.lr)?'结算并汇总':'发送汇总';
 const latestBatch=latest(),pending=rows.filter(r=>!r.result).length;
 const modal=overlays(app),error=modal?'':app.error;
 return `<div class="q-root" aria-busy="${app.busy}">
 <header class="q-line q-tools">
 ${app.sides?'<button type="button" class="icon" data-rail="life" title="生命浮窗" aria-label="生命浮窗">'+ico('heart-pulse')+'</button>':''}
 ${btn('single',ico('list-check')+' 单体状态','','text','打开单体状态',!rows.length&&!canvas.tokens?.controlled?.length)}
 <span class="q-divider"></span>${ico('feather-pointed')}${input('title',c.title,'填写来源名称','maxlength="60" class="grow"')}
 ${sel('preset',{'':'常用预设',...saved},app.preset,'套用预设','q-presets')}${btn('save',ico('floppy-disk'),'','icon','存为预设',app.done)}
 ${mods?btn('edit',ico('pen'),'','icon','编辑与排序'):''}
 <span class="q-divider"></span>${ico(app.visibility==='gm'?'lock':'eye')}${sel('visibility',{gm:'仅 GM 可见',brief:'公开简报',full:'完全公开'},app.visibility,'聊天卡公开度')}
 ${btn('dice',ico('dice-d20'),'','icon '+(p.dice?'on':''),p.dice?'关闭本机 3D 骰子':'开启本机 3D 骰子')}
 ${btn('pin',ico('thumbtack'),'','icon '+(p.pin?'on':''),'固定窗口位置')}${app.sides&&!app.sides.roster?'<button type="button" class="icon" data-rail="fold" data-value="roster" title="展开场景怪物" aria-label="展开场景怪物">'+ico('skull')+'</button>':''}</header>
 <div class="q-body" data-scroll="body">
 <div class="q-page">
 <section class="q-setup">
 ${tabs('kind',{save:'豁免',check:'属性',skill:'技能',direct:'直接结算'},c.kind)}
 ${direct?`<div class="q-direct">${ico('wand-magic-sparkles')}<strong>直接结算</strong><span>勾选右侧角色，选择状态、伤害或治疗即可应用。</span></div>`:c.kind==='skill'?skillGrid(c):abilityGrid(c)}
 ${direct?'':`<div class="q-dc"><label>难度等级 <b>DC</b>${input('dc',c.dc,'DC','type="number" min="0" max="999"')}</label>
 <div class="q-line">${dcBtn('回合',turnActor())}${dcBtn('玩家',chatActor())}${btn('last','上次 '+(p.dc??15),'','mini')}</div></div>`}
 <div class="q-line q-source">${sel('origin',origins(c),c.origin,'来源角色','q-origin')}${direct?'':check('bind',c.bind,'跟随 DC',!c.bind&&!Number.isFinite(spellDC(source(c.origin))))}</div>
 ${direct?'':`<div class="q-line q-action">${btn('roll',ico('dice-d20')+' '+(pending===rows.length?'批量掷骰':pending?'补掷':'重掷全部')+' · '+(pending||rows.length),'','primary','',!rows.length||app.done)}${btn('reset',ico('arrow-rotate-left'),'','icon','重置骰果')}</div>`}
 </section>
 <section class="q-roster">${targets(app)}
 <section class="q-rows" data-scroll="rows">${groups(app)}</section>
 <div class="q-line q-summary"><span>${direct?'已选':'状态对象'} <b>${count} / ${rows.length}</b>${c.damage?'　'+damageNames[c.type]+'结算 '+num+' 人':''}</span><span class="q-space"></span>
 ${btn('all','全选','','text')}${btn('none','全不选','','text')}${direct?'':btn('auto','按规则','','text','清除手动勾选，恢复默认对象和成功减半等规则')}</div></section></div>
 ${settlement(app)}</div>
 <footer class="q-line">${btn('undo',ico('rotate-left')+' 撤销上次','','text',latestBatch?.title??'暂无可撤销的结算',!latestBatch)}
 <span class="q-info ${error?'danger':''}" role="status" title="${h(error||app.status)}">${h(error||app.status||describe(c))}</span>
 ${btn('new','新一批','','secondary')}${btn('settle',ico(quick?'dice-d20':'check')+' '+btnText,'','primary','',!rows.length||(!ready&&!quick)||app.done)}</footer>${modal}</div>`;
}
