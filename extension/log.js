const fs=require('node:fs')
const path=require('node:path')
const {parse}=require('./patch')
const {parseNotes}=require('./notes')

async function read(handle,start,length){
  const buf=Buffer.alloc(length)
  const {bytesRead}=await handle.read(buf,0,length,start)
  return buf.subarray(0,bytesRead)
}

function follow(root,emit,fail,onTurn){
  const since=Date.now(), logs=new Map(), pending=new Set()
  let stopped=false, busy=false
  async function tail(name){
    const handle=await fs.promises.open(name,'r')
    try{
      const {size}=await handle.stat()
      let log=logs.get(name)
      if(!log || size<log.pos){
        const header=await read(handle,0,Math.min(size,1048576))
        const end=header.indexOf(10)
        if(end<0) return
        const meta=JSON.parse(header.toString('utf8',0,end))
        if(meta.type!=='session_meta' || !path.isAbsolute(meta.payload.cwd)) return
        log={cwd:meta.payload.cwd,pos:Math.max(end+1,size-4194304)}
        logs.set(name,log)
      }
      if(size<=log.pos) return
      const buf=await read(handle,log.pos,Math.min(size-log.pos,4194304))
      const end=buf.lastIndexOf(10)
      if(end<0){
        if(buf.length===4194304){log.pos+=buf.length;pending.add(name)}
        return
      }
      log.pos+=end+1
      if(buf.length===4194304) pending.add(name)
      for(const line of buf.toString('utf8',0,end).split('\n')){
        if(!line.includes('task_started') && (!line.includes('apply_patch') || !line.includes('Begin Patch'))) continue
        let record
        try{record=JSON.parse(line)}catch{continue}
        const p=record.payload
        if(record.type==='event_msg' && p?.type==='task_started'){
          const id=p.turn_id||record.timestamp
          if(log.turn!==id && Date.parse(record.timestamp)>=since && !stopped) onTurn?.(name,id)
          log.turn=id
          continue
        }
        if(record.type!=='response_item' || p?.type!=='custom_tool_call' ||
           !['exec','apply_patch'].includes(p.name) || !(Date.parse(record.timestamp)>=since)) continue
        const notes=parseNotes(p.input)
        for(const patch of parse(p.input,p.name==='apply_patch')){
          const target=path.resolve(log.cwd,patch.name)
          patch.notes=notes.filter(n=>path.resolve(log.cwd,n.file)===target || n.file===path.basename(target))
          if(!stopped) emit(path.resolve(log.cwd,patch.name),patch,name,log.turn)
        }
      }
    }finally{await handle.close()}
  }
  const watcher=fs.watch(root,{recursive:true},(_,file)=>{
    if(file && /^rollout-.*\.jsonl$/.test(path.basename(file))) pending.add(path.join(root,file))
  })
  watcher.on('error',fail)
  let nextScan=0
  async function discover(){
    if(Date.now()<nextScan) return
    nextScan=Date.now()+1500
    const now=new Date()
    const dirs=new Set([now.toISOString().slice(0,10),new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10)])
    for(const date of dirs){
      const dir=path.join(root,...date.split('-'))
      let files
      try{files=await fs.promises.readdir(dir)}catch{continue}
      for(const f of files){
        if(!/^rollout-.*\.jsonl$/.test(f)) continue
        const name=path.join(dir,f)
        const stat=await fs.promises.stat(name).catch(()=>null)
        if(stat && stat.mtimeMs>=since-1000 && stat.size!==logs.get(name)?.pos) pending.add(name)
      }
    }
  }
  const timer=setInterval(async()=>{
    if(busy || stopped) return
    busy=true
    try{
      await discover(); for(const name of [...pending]){
        pending.delete(name)
        try{await tail(name)}catch(e){if(e.code!=='ENOENT') fail(e)}
      }
    }finally{busy=false}
  },250)
  return {dispose(){stopped=true;clearInterval(timer);watcher.close()}}
}
module.exports={follow}

