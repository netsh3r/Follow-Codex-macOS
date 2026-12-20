const fs=require('node:fs')
const path=require('node:path')
const {sessionHeader,patchReader}=require('./session-patches')

async function read(handle,start,length){
  const buf=Buffer.alloc(length)
  const {bytesRead}=await handle.read(buf,0,length,start)
  return buf.subarray(0,bytesRead)
}

function follow(root,emit,fail,onTurn,onAccepted){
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
        const meta=sessionHeader(header.toString('utf8',0,end),name)
        if(!meta)return
        log={pos:Math.max(end+1,size-4194304),read:patchReader(meta,{
          since,
          onTurn:id=>{if(!stopped)onTurn?.(name,id)},
          onCall:changes=>{
            if(stopped)return
            for(const change of changes)emit(change.file,change.patch,name,change.turn,change)
          },
          onAccepted:changes=>{if(!stopped)onAccepted?.(changes)}
        })}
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
      for(const line of buf.toString('utf8',0,end).split('\n'))log.read(line)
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

