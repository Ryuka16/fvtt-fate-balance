export const ID='lh-status-board';
export const VERSION='2.4.3';
export const GROUPS=[
  {id:'control',name:'控制与异常',short:'控制',icon:'fa-bolt'},
  {id:'action',name:'行动与防御',short:'行动',icon:'fa-shield-halved'},
  {id:'sense',name:'感官与隐蔽',short:'感官',icon:'fa-eye'},
  {id:'health',name:'伤势与生存',short:'伤势',icon:'fa-heart-pulse'},
  {id:'movement',name:'移动与形态',short:'移动',icon:'fa-person-walking'},
  {id:'extra',name:'扩展效果',short:'扩展',icon:'fa-layer-group'}
];
const categories={
  control:['prone','grappled','restrained','stunned','paralyzed','frightened','charmed','petrified','dazed','surprised'],
  action:['concentrating','concentration','dodging','disengage','reaction','bonusaction','coverHalf','coverThreeQuarters','coverTotal','cover','flanking','flanked','marked'],
  sense:['blinded','deafened','invisible','hiding','silenced'],
  health:['poisoned','incapacitated','unconscious','sleeping','dead','exhaustion','exhausted','stable','bleeding','burning','diseased','disease','malnutrition','dehydration','suffocation','encumbered','heavilyEncumbered','exceedingCarryingCapacity','cursed'],
  movement:['flying','hovering','burrowing','ethereal','transformed','hasted','slowed']
};
export const DEFAULT_FAVORITES=['prone','restrained','stunned','poisoned','invisible','concentrating'].map(id=>'status:'+id);
export function escape(value=''){return String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));}
export function category(id){return Object.entries(categories).find(([,ids])=>ids.includes(id))?.[0]??'extra';}
export function localName(value,localize=x=>x){const name=String(value??'');return String(localize(name)??name);}
export function sourceOf(data,modules=[]){
  const path=String(data.img??data.icon??'');
  const moduleId=path.match(/(?:^|\/)modules\/([^/]+)\//)?.[1];
  if(moduleId)return {id:moduleId,name:modules.find(m=>m.id===moduleId)?.title??moduleId,extension:true};
  if(data.flags?.['midi-qol']||data.changes?.some(c=>/flags\.midi-qol\./i.test(c.key??'')))return {id:'midi-qol',name:'midi-qol',extension:true};
  if(path.startsWith('systems/'))return {id:'system',name:'D&D 5e',extension:false};
  return {id:'world',name:'世界 / 其他模块',extension:true};
}
export function createCatalog({statuses=[],convenient=[],modules=[],localize=x=>x}={}){
  const entries=[],seen=new Set();
  // 与 Actor#toggleStatusEffect 的 find 一致：同一 ID 使用第一份定义，不按名字合并。
  for(const status of statuses){
    if(!status?.id||seen.has(status.id))continue;seen.add(status.id);
    entries.push({key:'status:'+status.id,kind:'status',id:status.id,originalName:localName(status.name??status.label??status.id,localize),img:status.img??status.icon??'',source:sourceOf(status,modules),category:category(status.id),definition:status});
  }
  for(const effect of convenient){
    const id=effect.flags?.['dfreds-convenient-effects']?.ceEffectId??effect.id??effect._id;
    if(!id)continue;
    const key='ce:'+(effect.uuid??id);if(seen.has(key))continue;seen.add(key);
    entries.push({key,kind:'ce',id,originalName:localName(effect.name,localize),img:effect.img??'',category:'extra',source:{id:'dfreds-convenient-effects',name:'Convenient Effects',extension:true},definition:effect});
  }
  return entries;
}
export const statusNames={prone:'倒地',frightened:'恐慌',charmed:'魅惑',paralyzed:'麻痹',stunned:'震慑',restrained:'束缚',poisoned:'中毒',blinded:'目盲',incapacitated:'失能',invisible:'隐形',unconscious:'昏迷',petrified:'石化',grappled:'被擒抱',exhaustion:'力竭',deafened:'耳聋',dead:'死亡',concentrating:'专注',dodging:'闪避',silenced:'沉默',surprised:'受惊',bleeding:'流血',burning:'燃烧',marked:'标记',hiding:'躲藏',flying:'飞行',stable:'伤势稳定',sleeping:'睡眠',cursed:'诅咒',coverHalf:'半身掩护',coverThreeQuarters:'四分之三掩护',coverTotal:'全身掩护',burrowing:'掘穴',dehydration:'脱水',diseased:'疾病',encumbered:'负重',ethereal:'以太化',exceedingCarryingCapacity:'超出负重',falling:'坠落',heavilyEncumbered:'重度负重',hovering:'悬浮',malnutrition:'营养不良',suffocation:'窒息',transformed:'变形',flanking:'夹击',flanked:'被夹击'};
export function labelOf(entry,preferences={}){
 const alias=preferences.names?.find(n=>n.key===entry.key)?.name;
 if(alias)return alias;
 if(entry.kind==='status'&&!/[\u3400-\u9fff]/.test(entry.originalName))return statusNames[entry.id]||(/^[A-Za-z0-9_-]+\./.test(entry.originalName)?entry.id:entry.originalName);
 return entry.originalName;
}
export function filterEntries(entries,{filter='all',query='',favorites=[]}={}){
  const text=query.trim().toLocaleLowerCase(),fav=new Set(favorites);
  return entries.filter(e=>{
    if(text&&!`${e.name??e.originalName} ${e.originalName} ${e.id} ${e.source.name}`.toLocaleLowerCase().includes(text))return false;
    if(text)return true;
    if(filter==='all')return true;
    if(filter==='favorites')return fav.has(e.key);
    if(filter==='active')return e.state.active;
    if(filter==='extra')return e.source.extension||e.category==='extra'||e.kind==='applied';
    return e.category===filter;
  });
}
export function safePreferences(data={}){
  const position=validPosition(data.position),lastTarget=data.lastTarget;
  return {theme:data.theme==='blue'?'blue':'parchment',favorites:Array.isArray(data.favorites)?[...new Set(data.favorites.filter(s=>typeof s==='string'))]:DEFAULT_FAVORITES.slice(),names:Array.isArray(data.names)?data.names.filter(n=>typeof n?.key==='string'&&typeof n?.name==='string'&&n.name.trim()).map(n=>({key:n.key,name:n.name.trim().slice(0,80)})):[],pinned:Boolean(data.pinned),position,lastTarget:typeof lastTarget?.worldId==='string'&&typeof lastTarget?.uuid==='string'?{worldId:lastTarget.worldId,uuid:lastTarget.uuid}:null};
}
export function validPosition(position){
  if(!position||!['left','top','width','height'].every(k=>Number.isFinite(position[k])))return null;
  if(position.width<=0||position.height<=0)return null;
  return Object.fromEntries(['left','top','width','height'].map(k=>[k,position[k]]));
}
export function fitPosition(position,viewport){
  const saved=validPosition(position);if(!saved)return null;
  const width=Math.min(Math.max(430,saved.width),Math.max(430,viewport.width)),height=Math.min(Math.max(460,saved.height),Math.max(460,viewport.height));
  return {width,height,left:Math.max(0,Math.min(saved.left,viewport.width-width)),top:Math.max(0,Math.min(saved.top,viewport.height-height))};
}

