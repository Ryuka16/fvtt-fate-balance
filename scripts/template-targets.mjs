// Canvas x/y are pixels. Elevations, template distances and Levels heights are scene units.
// Query the placed shape only. VolumetricTemplates.compute3Dtemplate also changes user targets.
const MOD='levels-3d-preview', VOLUME='levelsvolumetrictemplates';
const finite=v=>v!=null&&v!==''&&Number.isFinite(Number(v));
const number=(v,fallback=0)=>finite(v)?Number(v):fallback;
const eps=0.05; // Same tolerance as the 3D floor manager for tokens on a floor surface.

export function readFloors(scene,engine){
 const manager=engine?.lh?.floors;
 const current=manager?.getFloors?.(scene);
 const native=scene.flags?.levels?.sceneLevels,custom=scene.flags?.[MOD]?.lhFloors;
 const source=Array.isArray(current)&&current.length?current:
  Array.isArray(native)&&native.length?native:custom;
 if(!Array.isArray(source))return [];
 return source.map(f=>Array.isArray(f)?{bottom:f[0],top:f[1],name:f[2]}:f)
  .filter(f=>finite(f?.bottom)&&finite(f?.top)&&+f.top>+f.bottom)
  .map(f=>({bottom:+f.bottom,top:+f.top,name:String(f.name??'')}))
  .sort((a,b)=>a.bottom-b.bottom||a.top-b.top);
}

// Use foot elevation for floor membership, even when a large token extends into the storey above.
// Do not collapse unassigned gaps, basements and rooftops into a single "no floor" bucket.
export function floorAt(floors,z){
 for(let i=floors.length-1;i>=0;i--){
  const f=floors[i];
  if(z>=f.bottom-eps&&z<f.top-eps)return f;
 }
 return -1-floors.filter(f=>z>=f.top-eps).length;
}

function planar(token,doc,grid){
 const t=doc.object;
 if(grid.isGridless)return t.testPoint(token.center);
 const offsets=token.document.getOccupiedGridSpaceOffsets();
 if(!offsets.length)return t.testPoint(token.center);
 return offsets.some(o=>{
  const c=grid.getCenterPoint(o);
  return Math.max(Math.abs(c.x-doc.x),Math.abs(c.y-doc.y))<1||t.testPoint(c);
 });
}

function volumeSettings(){
 const get=(key,otherwise)=>{
  try{return game.modules.get(VOLUME)?.active?game.settings.get(VOLUME,key):otherwise;}
  catch{return otherwise;}
 };
 return {percent:Math.min(100,Math.max(0,number(get('volPercent',25),25))),collision:!!get('checkCollision',false)};
}

function makeShape(engine,doc,scale,z){
 if(engine._ready===false||engine._builtScene&&engine._builtScene!==canvas.scene)
  throw Error('3D 场景还在加载，请稍后重试。');
 const shape=engine.templates?.[doc.id]??engine.templates?.get?.(doc.id);
 if(!shape||shape._destroyed||shape.isPreview||shape.template?.document&&shape.template.document!==doc)
  throw Error('最近模板的 3D 形状尚未就绪，请稍后重试。');
 const radius=number(doc.distance)*scale;
 if(!(radius>0))throw Error('最近模板的范围为零。');
 // Exact round solids avoid faceted-mesh edge errors. A Levels circle with special height is a cylinder.
 if(shape.shape==='sphere'||(shape.shape==='cylinder'&&!number(shape.tilt))){
  const sphere=shape.shape==='sphere',height=number(shape.special,number(doc.flags?.levels?.special));
  if(!sphere&&!(height>0))throw Error('圆柱模板没有可用的高度。');
  return p=>{
   const xy=(p.x-doc.x)**2+(p.y-doc.y)**2;
   if(sphere)return xy+((p.z-z)*scale)**2<=radius**2;
   return p.z>=z&&p.z<z+height&&xy<=radius**2;
  };
 }
 // The installed engine understands tilted rays, boxes and the chest-height horizontal cone.
 if(typeof shape.contains!=='function'||!shape.mesh)throw Error('无法读取模板的 3D 边界。');
 return point=>shape.contains(point,true);
}

function savedPoint(token){
 const {x,y}=token.document?._source??token.document??token;
 return {x:number(x,token.x),y:number(y,token.y)};
}
export function coversVolume(token,base,top,test,percent){
 // Interior samples, so touching the floor/ceiling or an adjacent occupied square is not a hit.
 const n=4,total=n**3,required=Math.max(1,Math.ceil(total*percent/100));
 let hits=0,remaining=total;
 const {x,y}=savedPoint(token),{w,h}=token;
 for(let k=0;k<n;k++)for(let i=0;i<n;i++)for(let j=0;j<n;j++){
  const point={x:x+(i+0.5)*w/n,y:y+(j+0.5)*h/n,z:base+(k+0.5)*(top-base)/n};
  if(test(point)&&++hits>=required)return true;
  remaining--;
  if(hits+remaining<required)return false;
 }
 return false;
}

function blocked(engine,doc,z,token,base,top,checkWalls,unmapped){
 const point=savedPoint(token),x=point.x+token.w/2,y=point.y+token.h/2;
 const levels=globalThis.CONFIG?.Levels?.API;
 if(checkWalls&&levels?.testCollision?.({x:doc.x,y:doc.y,z},{x,y,z:(base+top)/2},'collision'))return true;
 if(!unmapped||Math.abs(base-z)<=eps)return false;
 // Without labelled floors, test the vertical column at the upper endpoint for a solid floor.
 // The small lift keeps both endpoints above their supporting surface.
 const xy=base>z?{x,y}:{x:doc.x,y:doc.y};
 const lo={...xy,z:Math.min(base,z)+eps},hi={...xy,z:Math.max(base,z)+eps};
 if(engine.interactionManager?.computeSightCollision?.(lo,hi,'collision'))return true;
 return !!(game.modules.get('levels')?.active&&levels?.testCollision?.(lo,hi,'collision'));
}

export function scanTemplate(){
 const scene=canvas.scene;
 if(!canvas.ready||!scene)throw Error('请先等场景加载完成。');
 const doc=[...scene.templates].sort((a,b)=>(a._stats?.createdTime??0)-(b._stats?.createdTime??0)).at(-1);
 if(!doc)throw Error('本场景没有测量模板。');
 const engine=game.Levels3DPreview,three=!!engine?._active;
 if(!three&&!doc.object?.shape)throw Error('最近的模板还没绘制好。');
 const floors=readFloors(scene,engine),z=number(doc.elevation),floor=floorAt(floors,z);
 const units=number(scene.dimensions?.distance,5),scale=number(scene.dimensions?.size,100)/units;
 const test=three?makeShape(engine,doc,scale,z):null;
 const settings=three?volumeSettings():null;
 const list=canvas.tokens.placeables.filter(token=>{
  const base=number(token.document._source?.elevation??token.document.elevation);
  if(floors.length&&floorAt(floors,base)!==floor)return false;
  if(!three)return planar(token,doc,canvas.grid);
  const eye=number(token.losHeight,base);
  const top=eye>base?eye:base+Math.max(units/2,Math.max(token.w,token.h)/scale);
  if(!coversVolume(token,base,top,test,settings.percent))return false;
  return !blocked(engine,doc,z,token,base,top,settings.collision,typeof floor==='number');
 });
 const label=[three?'3D 模板':'最近模板',floor.name,three||floors.length?'标高 '+Number(z.toFixed(2))+(scene.grid?.units||''):''].filter(Boolean).join(' · ');
 return {list,label};
}

export function tokensInTemplate(){return scanTemplate().list;}
