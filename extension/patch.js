function patchInputs(input,direct){
  if(typeof input!=='string' || (!direct && !input.includes('tools.apply_patch('))) return []
  if(direct) return [input]
  const inputs=new Set([input])
  for(const [,literal] of input.matchAll(/\btools\.apply_patch\(\s*("(?:[^"\\]|\\[^\r\n])*")\s*\)/g)){
    try{inputs.add(JSON.parse(literal))}catch{}
  }
  return inputs
}

function parse(input,direct=false) {
  const patches=[]
  for(const source of patchInputs(input,direct))
  for(const match of source.matchAll(/\*\*\* Begin Patch\r?\n([\s\S]*?)\r?\n\*\*\* End Patch/g)){
    let file, block
    for(const line of match[1].split(/\r?\n/)){
      const header=line.match(/^\*\*\* (Update|Add|Delete) File: (.+)$/)
      if(header){
        file={type:header[1],name:header[2].trim(),blocks:[]}
        patches.push(file)
        block=null
      }else if(file && line.startsWith('*** Move to: ')){
        file.previousName=file.name
        file.name=line.slice(13).trim()
      }
      else if(line.startsWith('@@')) block=null
      else if(file && /^[ +\-]/.test(line)){
        if(!block){
          block={old:[],now:[],changes:[],ops:[]}
          file.blocks.push(block)
        }
        block.ops.push(line); if(line[0]!== ' ') block.changes.push(block.now.length)
        if(line[0]!== '+') block.old.push(line.slice(1))
        if(line[0]!== '-') block.now.push(line.slice(1))
      }
    }
  }
  return patches
}

function reverse(file,text){
  const current=text.replace(/\r\n/g,'\n').split('\n')
  const before=[], lines=new Set()
  let cursor=0
  for(const b of file.blocks){
    if(!b.now.length) return null
    let at=-1
    for(let i=cursor;i<current.length;i++){
      if(current[i]!==b.now[0] || !b.now.every((v,k)=>v===current[i+k])) continue
      if(at!==-1) return null
      at=i
    }
    if(at===-1) return null
    if(file.type==='Add' && (at!==0 || current.slice(b.now.length).join('\n')!=='')) return null
    b.at=at; for(const n of b.changes) lines.add(at+n)
    before.push(...current.slice(cursor,at),...b.old)
    cursor=at+b.now.length
  }
  if(!lines.size) return null
  return {before:file.type==='Add'?'':before.concat(current.slice(cursor)).join('\n'),lines:[...lines]}
}


function steps(before,after,patch){
  if(patch.type==='Add') return [{start:0,end:0,removed:'',insert:after}]
  const offsets=[0]
  for(let i=0;i<after.length;i++) if(after[i]==='\n') offsets.push(i+1)
  const edits=[]
  let state=before
  for(const block of patch.blocks){
    let row=block.at
    for(let i=0;i<block.ops.length;){
      if(block.ops[i][0]===' '){row++;i++;continue}
      const start=offsets[row]??after.length
      let removed=''
      while(i<block.ops.length && block.ops[i][0]!==' '){
        const op=block.ops[i++]
        if(op[0]==='-') removed+=op.slice(1)+'\n'
        else row++
      }
      const insert=after.slice(start,offsets[row]??after.length)
      if(!state.startsWith(removed,start)) removed=removed.slice(0,-1)
      if(!state.startsWith(removed,start)) return []
      const end=start+removed.length
      edits.push({start,end,removed,insert})
      state=state.slice(0,start)+insert+state.slice(end)
    }
  }
  return state===after?edits:[]
}
module.exports={parse,reverse,steps}
