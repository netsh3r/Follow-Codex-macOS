const fs=require('node:fs')
const path=require('node:path')
const {createInterface}=require('node:readline')
const {parse}=require('./patch')
const {parseNotes}=require('./notes')

function sessionHeader(line,name){
  let meta
  try{
    meta = JSON.parse(line)
  }catch{
    return null
  }

  const cwd = meta?.payload?.cwd
  if(meta?.type !== 'session_meta' || typeof cwd !== 'string' || !path.isAbsolute(cwd)){
    return null
  }
  const started = Date.parse(meta.payload.timestamp || meta.timestamp)
  return {cwd,id:meta.payload.id || path.basename(name),started}
}

function toolInput(payload){
  if(typeof payload.input==='string')return payload.input
  if(typeof payload.arguments!=='string')return ''
  try{
    const args=JSON.parse(payload.arguments)
    const input=args.input??args.patch??args.code
    return typeof input==='string'?input:''
  }catch{return ''}
}

function successful(payload){
  let output
  if(Array.isArray(payload.output)){
    output = payload.output.map(part=>part?.text??'').join('\n')
  }else{
    output = String(payload.output??'')
  }

  const notCompleted = /(?:Script (?:failed|running|terminated|cancelled)|verification failed|Failed to find expected lines|^Error:|"exit_code"\s*:\s*[1-9])/im
  return !!output.trim() && !payload.is_error && !notCompleted.test(output)
}

function patchReader(meta,{since=0,onTurn,onCall,onAccepted}={}){
  const pending=new Map()
  let turn
  return line=>{
    const interesting = line.includes('task_started') || line.includes('Begin Patch') || line.includes('_call_output')
    if(!interesting){
      return
    }

    let record
    try{
      record = JSON.parse(line)
    }catch{
      return
    }
    const payload = record?.payload
    const at = Date.parse(record?.timestamp)
    if(!payload||!Number.isFinite(at))return
    if(record.type==='event_msg'&&payload.type==='task_started'){
      const id=payload.turn_id||record.timestamp
      if(turn!==id&&at>=since)onTurn?.(id)
      turn=id
      return
    }
    if(at<since||record.type!=='response_item')return
    const call=payload.call_id
    const isOutput = payload.type==='custom_tool_call_output'||payload.type==='function_call_output'
    if(isOutput){
      const changes=pending.get(call)
      pending.delete(call)
      if(changes && successful(payload)){
        onAccepted?.(changes)
      }
      return
    }

    const isCall = payload.type==='custom_tool_call'||payload.type==='function_call'
    const isPatchTool = payload.name==='exec'||payload.name==='apply_patch'
    if(!isCall || !isPatchTool){
      return
    }
    const input=toolInput(payload)
    if(!input)return
    const patches=parse(input,payload.name==='apply_patch')
    if(!patches.length)return
    const notes=parseNotes(input)
    const changes=patches.map((patch,ordinal)=>{
      const file=path.resolve(meta.cwd,patch.name)
      const previousFile=patch.previousName?path.resolve(meta.cwd,patch.previousName):''
      patch.notes=notes.filter(note=>path.resolve(meta.cwd,note.file)===file||note.file===path.basename(file))
      return {
        file,
        previousFile,
        patch,
        at,
        session:meta.id,
        started:meta.started,
        call:call || record.timestamp,
        ordinal,
        turn
      }
    })
    onCall?.(changes)
    if(onAccepted&&call)pending.set(call,changes)
    if(pending.size>64)pending.delete(pending.keys().next().value)
  }
}

async function sessionFiles(roots){
  const files=[]
  async function visit(root,depth){
    let entries
    try{entries=await fs.promises.readdir(root,{withFileTypes:true})}
    catch(error){if(error.code==='ENOENT')return;throw error}
    for(const entry of entries){
      const name=path.join(root,entry.name)
      if(entry.isFile()&&/^rollout-.*\.jsonl$/.test(entry.name))files.push(name)
      if(depth<3&&entry.isDirectory())await visit(name,depth+1)
    }
  }
  for(const root of roots)await visit(root,0)
  return files.sort((a,b)=>path.basename(b).localeCompare(path.basename(a)))
}

async function importPatches(roots,acceptSession,accept,canceled=()=>false){
  for(const name of await sessionFiles(roots)){
    if(canceled())break
    const input=fs.createReadStream(name,{encoding:'utf8'})
    const lines=createInterface({input,crlfDelay:Infinity})
    let read
    const ready=[]
    try{
      for await(const line of lines){
        if(canceled())break
        if(!read){
          const meta=sessionHeader(line,name)
          if(!meta||!acceptSession(meta.cwd))break
          read=patchReader(meta,{onAccepted:changes=>ready.push(...changes)})
          continue
        }
        read(line)
        if(ready.length)await accept(ready.splice(0))
      }
    }catch(error){if(error.code!=='ENOENT')throw error}
    finally{
      lines.close()
      input.destroy()
    }
  }
}

module.exports={sessionHeader,patchReader,importPatches}
