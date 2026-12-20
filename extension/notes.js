const {createHash}=require('node:crypto')

function parseNotes(input){
  const result=[]
  for(const match of input.matchAll(/^\/\/ @codex-note (\[.+\])\s*$/gm)){
    let fields
    try{fields=JSON.parse(match[1])}catch{continue}
    if(!Array.isArray(fields) || fields.length!==4 ||
      !fields.every(s=>typeof s==='string' && s.trim() && s.length<=1500)) continue
    const [file,name,what,why]=fields
    if(name.length>200 || name.includes('\n')) continue
    result.push({file,name,what,why})
  }
  for(const match of input.matchAll(/^\/\/ @codex-detail (\[.+\])\s*$/gm)){
    let fields
    try{fields=JSON.parse(match[1])}catch{continue}
    if(!Array.isArray(fields) || fields.length!==4) continue
    const [file,name,title,details]=fields
    const note=result.find(n=>n.file===file && n.name===name)
    if(!note || typeof title!=='string' || title.length>80 || !Array.isArray(details)) continue
    if(!details.every(row=>Array.isArray(row) && row.length>=2 && row.length<=4 &&
      row.every(s=>typeof s==='string' && s.length<1500))) continue
    Object.assign(note,{title,details})
  }
  for(const match of input.matchAll(/^\/\/ @codex-goal (\[.+\])\s*$/gm)){
    let fields
    try{fields=JSON.parse(match[1])}catch{continue}
    if(!Array.isArray(fields) || fields.length !== 3 || !fields.every(value => typeof value === 'string')){
      continue
    }
    const [file, name, text] = fields
    const goal = text.trim()
    if(!goal || goal.length > 1000) continue
    const note = result.find(note => note.file === file && note.name === name)
    if(note) note.goal = goal
  }
  for(const match of input.matchAll(/^\/\/ @codex-technical (\[.+\])\s*$/gm)){
    let fields
    try{fields=JSON.parse(match[1])}catch{continue}
    if(!Array.isArray(fields) || fields.length!==4) continue
    const [file,name,detail,docs]=fields
    const note=result.find(n=>n.file===file && n.name===name)
    if(!note || typeof detail!=='string' || !detail.trim() || detail.length>1200 ||
      !Array.isArray(docs) || docs.length>4 || docs.some(url=>typeof url!=='string' || url.length>400)) continue
    note.technical={detail:detail.trim(),docs}
  }
  return result
}

function locate(text,name){
  const lines=text.split('\n')
  if(!/^[\p{L}_$][\p{L}\d_$]*$/u.test(name)) return null
  const escaped=name.replaceAll('$','\\$')
  const declaration=new RegExp('^\\s*(?:(?:export|default|async|public|protected|private|internal|static|override|virtual|final|readonly|abstract|sealed|partial|suspend)\\s+)*(?:(?:function\\s*\\*?|def|fn|func|fun|class|const|let|var|[\\w.<>?,\\[\\]]+)\\s+)?('+escaped+')\\s*(?:<[^>]+>\\s*)?(?:\\(|[:=])')
  const hits=[]
  for(let i=0;i<lines.length;i++){
    const row=lines[i]
    if(!row.includes(name) || /^\s*(?:return|await|throw|new|yield)\s/.test(row)) continue
    const match=declaration.exec(row)
    if(!match) continue
    if(row.trimStart().startsWith(name+'(') && !row.includes('{') && lines[i+1]?.trim()!=='{') continue
    hits.push({line:i,column:row.indexOf(name)})
  }
  if(hits.length!==1) return null
  const hit=hits[0]
  const indent=lines[hit.line].search(/\S/)
  let end=hit.line
  for(let i=hit.line+1;i<lines.length;i++){
    const row=lines[i]
    if(!row.trim()) continue
    if(row.search(/\S/)<=indent && !/^\s*[{)}]/.test(row)) break
    end=i
    if(row.search(/\S/)===indent && /^\s*}/.test(row)) break
  }
  return {...hit,end}
}

function signature(text,range){
  const body=text.split('\n').slice(range.line,range.end+1).join('\n')
  return createHash('sha256').update(body).digest('hex')
}
function blocks(source,notes=[],edits){
  const starts=[0]
  for(let i=0;i<source.length;i++) if(source[i]==='\n') starts.push(i+1)
  const result=[]
  for(const edit of edits){
    const from=edit.start,to=from+edit.insert.length
    const matches=[]
    let nearest
    for(const note of notes){
      const offset=edit.insert.indexOf(note.name)
      const fn=locate(source,note.name)
      let at=offset>=0?from+offset:-1
      if(fn && starts[fn.line]<=to && (starts[fn.end+1]??source.length)>from) at=Math.max(from,starts[fn.line])
      if(at<0 && source.lastIndexOf(note.name,from)>=0 && source.indexOf(note.name)===source.lastIndexOf(note.name)){
        const line=source.slice(0,from).split('\n').length-1
        const anchor=source.lastIndexOf(note.name,from)
        if(anchor>=starts[Math.max(0,line-12)] && (!nearest || anchor>nearest.anchor)){
          nearest={note,anchor}
        }
      }
      if(at>=0)matches.push({...note,at})
    }
    if(!matches.length && nearest)matches.push({...nearest.note,at:from})
    if(!matches.length){
      const title=edit.insert.trim().split('\n')[0]||edit.removed.trim().split('\n')[0]
      // This is a status message, so it should never appear as the author's goal.
      matches.push({
        at: from,
        name: title.slice(0,60) || 'Пустая строка',
        what: edit.insert ? 'Изменён фрагмент кода.' : 'Удалён фрагмент кода.',
        why: 'К этому блоку автор не приложил пояснение.',
        goal: '',
      })
    }
    matches.sort((a,b)=>a.at-b.at)
    for(const [i,n] of matches.entries()){
      const line=source.slice(0,n.at).split('\n').length-1
      const end=Math.max(line,source.slice(0,matches[i+1]?.at??to).trimEnd().split('\n').length-1)
      const first=source.slice(0,i===0?from:n.at).split('\n').length-1
      const spans=edit.insert.trim()?[[first,end]]:[]
      const previous=result.at(-1)
      const sameExplanation = previous?.name === n.name
        && previous.what === n.what
        && previous.why === n.why
        && previous.goal === n.goal
      if(sameExplanation){
        previous.end=Math.max(previous.end,end)
        previous.spans.push(...spans)
      }else{
        result.push({...n,line,end,spans,at:i===0?from:n.at})
      }
    }
  }
  return result
}
module.exports={parseNotes,locate,signature,blocks}

