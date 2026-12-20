const fs=require('node:fs/promises')
const path=require('node:path')
const {createHash,randomUUID}=require('node:crypto')

const entryName=/^\d{15}-[a-f0-9]{64}\.json$/
const maxCode=16000

function projectFile(root,file){
  const relative = path.relative(root,file)
  const outsideProject = !relative || relative === '..'
    || relative.startsWith('..' + path.sep)
    || path.isAbsolute(relative)
  if(outsideProject){
    return ''
  }

  const parts = relative.split(path.sep)
  const excludedPath = /^(?:\.git|\.codex|node_modules|\.env(?:\..*)?|\.npmrc|\.pypirc|\.netrc|id_(?:rsa|ed25519|ecdsa)(?:\.pub)?)$/i
  const privateKey = /\.(?:pem|key|p12|pfx)$/i
  if(parts.some(part=>excludedPath.test(part)||privateKey.test(part))){
    return ''
  }
  return parts.join('/')
}

function makeEntry(change,root,folder){
  const file = projectFile(root,change.file)
  const validTime = Number.isSafeInteger(change.at) && change.at >= 0
  if(!file || !validTime){
    return null
  }

  const identity = JSON.stringify([change.session,change.call,change.ordinal,file])
  const hash = createHash('sha256').update(identity).digest('hex')
  let added = 0
  let removed = 0
  let remaining = maxCode
  let truncated = false
  const hunks=[]
  for(const block of change.patch.blocks){
    const lines=[]
    for(const text of block.ops){
      if(text.startsWith('+')){
        added++
      }else if(text.startsWith('-')){
        removed++
      }

      const length = Math.min(text.length,remaining,2000)
      if(length > 0){
        lines.push(text.slice(0,length))
      }
      truncated = truncated || length < text.length
      remaining = Math.max(0,remaining - length - 1)
    }
    if(lines.length){
      hunks.push(lines)
    }
  }
  const note=change.patch.notes?.[0]
  return {
    id:String(change.at).padStart(15,'0')+'-'+hash,
    session:String(change.session).slice(0,180),
    at:change.at,
    started:Number.isFinite(change.started)?change.started:change.at,
    folder,file,
    previous:change.previousFile?projectFile(root,change.previousFile):'',
    type:change.patch.previousName?'Move':change.patch.type,
    title:(note?.title||note?.what||'').trim().slice(0,160),
    what:(note?.what||'').trim().slice(0,600),
    why:(note?.why||'').trim().slice(0,600),
    goal: (note?.goal || '').trim().slice(0,600),
    added,removed,truncated,hunks
  }
}

function createHistory(root,limit=500){
  let writes=Promise.resolve()
  function enqueue(task){
    const next=writes.then(task)
    writes=next.catch(()=>{})
    return next
  }
  async function names(){
    try{return (await fs.readdir(root)).filter(name=>entryName.test(name)).sort().reverse()}
    catch(error){if(error.code==='ENOENT')return [];throw error}
  }
  async function read(name){
    if(!entryName.test(name))return null
    try{
      const entry=JSON.parse(await fs.readFile(path.join(root,name),'utf8'))
      return entry?.id+'.json'===name&&Number.isFinite(entry.at)&&Array.isArray(entry.hunks)?entry:null
    }catch(error){if(error instanceof SyntaxError||error.code==='ENOENT')return null;throw error}
  }
  return {
    add(entries){return enqueue(async()=>{
      if(!entries.length)return 0
      await fs.mkdir(root,{recursive:true,mode:0o700})
      const existing=await names()
      const saved=new Set(existing)
      const cutoff=existing[limit-1]
      let written=0
      for(const entry of entries){
        const name=entry.id+'.json'
        if(!entryName.test(name)||saved.has(name)||(cutoff&&name<cutoff))continue
        const temp = path.join(root,'.' + randomUUID() + '.tmp')
        try{
          await fs.writeFile(temp,JSON.stringify(entry),{flag:'wx',mode:0o600})
          await fs.link(temp,path.join(root,name))
          saved.add(name)
          written++
        }catch(error){
          if(error.code!=='EEXIST'){
            throw error
          }
        }finally{
          await fs.rm(temp,{force:true})
        }
      }
      const stale=(await names()).slice(limit)
      for(const name of stale)await fs.rm(path.join(root,name),{force:true})
      return written
    })},
    async list(){
      await writes
      const files=(await names()).slice(0,limit)
      const entries=[]
      for(let offset=0;offset<files.length;offset+=16){
        entries.push(...(await Promise.all(files.slice(offset,offset+16).map(read))).filter(Boolean))
      }
      return entries
    },
    async get(id){
      await writes
      return read(String(id)+'.json')
    },
    clear(){return enqueue(()=>fs.rm(root,{recursive:true,force:true}))}
  }
}

module.exports={projectFile,makeEntry,createHistory}
