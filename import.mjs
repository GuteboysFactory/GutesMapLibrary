const ID='gutes-map-library',ROOT='Rise of the Runelords',CHAPTER='Chapter 1 - Burnt Offerings'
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
async function run(){
 if(!primary())throw Error('Only the primary GM can import scenes.')
 const v=Number(game.release.generation)
 if(![13,14].includes(v))throw Error('Requires Foundry 13 or 14')
 const rows=await read('catalog.json')
 if(rows.length!==32||new Set(rows.map(r=>r.id)).size!==32)throw Error('Incomplete chapter catalog')
 const pending=[]
 for(const r of rows){
 if(existing(r))continue
 const d=await read('v'+v+'/'+r.key+'.json')
 const bg=v===13?d.background:d.levels.find(l=>l._id===d.initialLevel)?.background
 if(bg?.src!==r.image||d.flags?.[ID]?.sourceId!==r.id||d._id!==r.documentId||d.walls.length!==(r.walls??0)||d.lights.length!==(r.lights??0)||d.width!==r.width||d.height!==r.height)throw Error('Invalid scene: '+r.name)
 pending.push([r,d])
 }
 let made=0
 if(pending.length){
 ui.notifications.info('GutesMapLibrary - Importing '+pending.length+' maps.')
 const chapter=await folder(CHAPTER,await folder(ROOT)),groups=new Map()
 for(const group of [...new Set(pending.map(([r])=>r.group))].sort())groups.set(group,await folder(group,chapter))
 for(const [r,d] of pending){
 if(!primary())throw Error('The active GM changed. Reload to resume.')
 if(existing(r))continue
 d.folder=groups.get(r.group)
 const doc=await CONFIG.Scene.documentClass.create(d,{keepId:true,keepEmbeddedIds:true})
 if(!doc||!existing(r))throw Error('Scene not created: '+r.name)
 made++
 }
 }
 if(!game.settings.get(ID,'installed'))await game.settings.set(ID,'installed',true)
 ui.notifications.info('GutesMapLibrary - '+made+' created, '+(rows.length-made)+' already present.')
 return made
}
let job
function install(){
 if(!job)job=run().catch(e=>{console.error(ID,e);ui.notifications.error('GutesMapLibrary - '+e.message,{permanent:true});throw e}).finally(()=>{job=null})
 return job
}
Hooks.once('init',()=>{
 game.settings.register(ID,'installed',{scope:'world',config:false,type:Boolean,default:false})
 game.modules.get(ID).api={importChapter1:install}
})
Hooks.once('ready',()=>{
 if(primary()&&!game.settings.get(ID,'installed'))install().catch(()=>{})
})
Hooks.on('renderSceneDirectory',(_app,html)=>{
 if(!game.user?.isGM)return
 const el=html?.[0]??html
 const header=el?.querySelector?.('.directory-header,header')
 if(!header||header.querySelector('[data-gml]'))return
 const b=document.createElement('button')
 b.type='button';b.dataset.gml='1';b.textContent='GutesMapLibrary � Add missing maps'
 b.addEventListener('click',()=>install().catch(()=>{}))
 header.append(b)
})
