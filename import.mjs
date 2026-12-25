const ID='gutes-map-library',ROOT='Rise of the Runelords',CHAPTERS={1:'Chapter 1 - Burnt Offerings',2:'Chapter 2 - The Skinsaw Murders',3:'Chapter 3 - The Hook Mountain Massacre'}
const primary=()=>game.user?.isGM&&(!game.users.activeGM||game.users.activeGM.id===game.user.id)
const route=p=>foundry.utils.getRoute('modules/'+ID+'/'+p)
async function read(path){
 const r=await fetch(route(path))
 if(!r.ok)throw Error('Missing file '+path)
 return r.json()
}
function unique(list,label){
 if(list.length>1)throw Error('Multiple matches for '+label+'. Check the scene directory.')
 return list[0]
}
async function folder(name,parent=null){
 let f=unique(game.folders.filter(f=>f.type==='Scene'&&f.name===name&&(f.folder?.id??f.folder??null)===parent),name)
 if(!f){
 if(!primary())throw Error('Primary GM required')
 f=await CONFIG.Folder.documentClass.create({name,type:'Scene',folder:parent,sorting:'a'})
 }
 if(!f?.id)throw Error('Folder not created: '+name)
 return f.id
}
function existing(r){
 const s=unique(game.scenes.filter(s=>s.flags?.[ID]?.sourceId===r.id),r.name)
 if(!s&&game.scenes.get(r.documentId))throw Error('Scene ID in use: '+r.name)
 return s
}
function oldBackground(s,v,old){
 if(!old||!s)return false
 const src=v===13?s.background?.src:Array.from(s.levels??[]).find(l=>l.background?.src?.endsWith(old.image))?.background.src
 return src===old.image||src?.endsWith('/'+old.image)
}
async function upgrade(s,d,old,v){
 const current=s.toObject()
 const patch={thumb:null}
 let level
 if(v===14){
  level=current.levels.find(l=>l.background?.src?.endsWith(old.image))
  level.background.src=d.levels[0].background.src
  patch.levels=current.levels
 }else patch['background.src']=d.background.src
 const objects=['tokens','notes','tiles','drawings','regions','sounds','templates']
 const extras={}
 function changed(base,live){
  if(base&&typeof base==='object')return Object.keys(base).some(k=>changed(base[k],live?.[k]))
  if(typeof base==='string'&&base.startsWith('#'))return String(live).toLowerCase()!==base.toLowerCase()
  return base!==live
 }
 for(const key of ['walls','lights']){
  const known=new Map(old[key].map(o=>[o._id,o]))
  extras[key]=current[key].filter(o=>{
   const base=known.get(o._id)
   if(!base)return true
   const {flags,ds,...spec}=base
   return changed(spec,o)
  })
 }
 const preserve=objects.some(k=>current[k]?.length)||current.padding!==0||current.levels?.length>1||extras.walls.length||extras.lights.length
 const sx=preserve?current.width/d.width:1,sy=preserve?current.height/d.height:1
 if(!preserve)Object.assign(patch,{width:d.width,height:d.height})
 if(d.tokenVision){
  patch['grid.size']=Math.max(50,Math.round(d.grid.size*Math.min(sx,sy)))
  patch.tokenVision=true
 }
 for(const key of ['walls','lights']){
  const extra=extras[key]
  const keep=new Set(extra.map(o=>o._id))
  const fresh=d[key].filter(o=>!keep.has(o._id)).map(o=>{
   if(level)o.levels=[level._id]
   if(o.c)o.c=o.c.map((n,i)=>Math.round(n*(i%2?sy:sx)))
   else {o.x=Math.round(o.x*sx);o.y=Math.round(o.y*sy)}
   return o
  })
  patch[key]=[...extra,...fresh]
 }
 await s.update(patch,{keepEmbeddedIds:true})
 if(oldBackground(s,v,old))throw Error('Background update failed for '+d.name)
 if(s.createThumbnail){
  try{const t=await s.createThumbnail();if(t?.thumb)await s.update({thumb:t.thumb})}
  catch(e){console.warn(ID,'Thumbnail unavailable',d.name,e)}
 }
}
async function run(only){
 if(!primary())throw Error('Only the primary GM can import scenes.')
 const v=Number(game.release.generation)
 if(![13,14].includes(v))throw Error('Requires Foundry 13 or 14')
 const rows=await read('catalog.json')
 const counts=await read('chapter-counts.json')
 if(!Array.isArray(rows)||counts[1]!==32||counts[2]!==40||counts[3]!==30||rows.length!==102)throw Error('Incomplete chapter catalog')
 for(const field of ['id','key','documentId']){
   if(rows.some(r=>!r[field])||new Set(rows.map(r=>r[field])).size!==rows.length)throw Error('Invalid or duplicate '+field)
 }
 for(const r of rows){
   r.chapter??=1
   if(![1,2,3].includes(r.chapter)||!r.group||!/^[a-z0-9-]+$/.test(r.key)||!r.id.startsWith('gap.map.rotl.ch0'+r.chapter+'.'))throw Error('Invalid map entry '+r.key)
 }
 for(const n of [1,2,3])if(rows.filter(r=>r.chapter===n).length!==counts[n])throw Error('Incomplete chapter '+n)
 const selected=rows.filter(r=>!only||r.chapter===(only==='upgrade'?1:only))
 const pending=[],changes=[]
 const legacy=await read('legacy.json')
 for(const r of selected){
 const prior=existing(r)
 if(prior&&!oldBackground(prior,v,legacy[r.key]))continue
 if(!prior&&only==='upgrade')continue
 const d=await read('v'+v+'/'+r.key+'.json')
 const bg=v===13?d.background:d.levels.find(l=>l._id===d.initialLevel)?.background
 if(d.flags?.[ID]?.chapter!==r.chapter||d.grid?.type!==0||bg?.src!==r.image||d.flags?.[ID]?.sourceId!==r.id||d._id!==r.documentId||d.walls.length!==(r.walls??0)||d.lights.length!==(r.lights??0)||d.width!==r.width||d.height!==r.height)throw Error('Invalid scene: '+r.name)
 if(prior)changes.push([prior,d,legacy[r.key]])
 else pending.push([r,d])
 }
 for(const [prior,d,old] of changes){
  if(!primary())throw Error('The active GM changed. Reload to resume.')
  await upgrade(prior,d,old,v)
 }
 let made=0
 if(pending.length){
 ui.notifications.info('GutesMapLibrary - Importing '+pending.length+' maps.')
 const root=await folder(ROOT),groups=new Map()
 for(const n of [1,2,3]){
   const names=new Set(pending.filter(([r])=>r.chapter===n).map(([r])=>r.group))
   if(!names.size)continue
   const chapter=await folder(CHAPTERS[n],root)
   for(const group of [...names].sort())groups.set(n+'/'+group,await folder(group,chapter))
 }
 for(const [r,d] of pending){
 if(!primary())throw Error('The active GM changed. Reload to resume.')
 if(existing(r))continue
 d.folder=groups.get(r.chapter+'/'+r.group)
 const doc=await CONFIG.Scene.documentClass.create(d,{keepId:true,keepEmbeddedIds:true})
 if(!doc||!existing(r))throw Error('Scene not created: '+r.name)
 made++
 }
 }
 if(!only&&!game.settings.get(ID,'installed'))await game.settings.set(ID,'installed',true)
 if(made||changes.length||only!=='upgrade')ui.notifications.info('GutesMapLibrary - '+made+' created, '+changes.length+' upgraded.')
 return made
}
let job
function install(only){
 if(!job)job=run(only).catch(e=>{console.error(ID,e);ui.notifications.error('GutesMapLibrary - '+e.message,{permanent:true});throw e}).finally(()=>{job=null})
 return job
}
Hooks.once('init',()=>{
 game.settings.register(ID,'installed',{scope:'world',config:false,type:Boolean,default:false})
 game.modules.get(ID).api={importChapter1:()=>install(1),importChapter2:()=>install(2),importChapter3:()=>install(3),importAll:()=>install()}
})
Hooks.once('ready',()=>{
 if(primary())return install(game.settings.get(ID,'installed')?'upgrade':undefined).catch(()=>{})
})
Hooks.on('renderSceneDirectory',(_app,html)=>{
 if(!game.user?.isGM)return
 const el=html?.[0]??html
 const header=el?.querySelector?.('.directory-header,header')
 if(!header||header.querySelector('[data-gml]'))return
 const b=document.createElement('button')
 b.type='button';b.dataset.gml='1';b.textContent='GutesMapLibrary - Add missing maps'
 b.addEventListener('click',()=>install().catch(()=>{}))
 header.append(b)
})

