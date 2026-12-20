const api=acquireVsCodeApi()
const byId=id=>document.getElementById(id)
const search=byId('search')
const date=new Intl.DateTimeFormat('ru',{dateStyle:'medium',timeStyle:'short'})
const clock=new Intl.DateTimeFormat('ru',{timeStyle:'short'})
const previous=api.getState()??{}
search.value=previous.query??''
let entries = []
let selected = previous.selected ?? ''
let focusAfterLoad = false
let enabled = true
const labels={Add:'Добавление',Update:'Изменение',Delete:'Удаление',Move:'Перемещение'}

function element(tag,text,className){
  const node=document.createElement(tag)
  if(text!==undefined)node.textContent=text
  if(className)node.className=className
  return node
}
function counts(entry){
  const node=element('span',undefined,'counts')
  if(entry.added)node.append(element('span','+'+entry.added+' ','added'))
  if(entry.removed)node.append(element('span','−'+entry.removed,'removed'))
  return node
}

function select(id,focus=false){
  selected = id
  focusAfterLoad = focus
  api.setState({query:search.value,selected})
  for(const button of byId('sessions').querySelectorAll('button[data-id]'))button.setAttribute('aria-pressed',String(button.dataset.id===id))
  if(id)api.postMessage({type:'select',id})
}

function fileRow(entry){
  const parts = entry.file.split('/')
  const filename = parts.pop()
  const folder = parts.join('/')
  const line = element('li')
  const button = element('button',undefined,'file')
  button.dataset.id = entry.id
  button.type = 'button'
  button.setAttribute('aria-pressed',String(entry.id===selected))
  button.setAttribute('aria-controls','details')
  button.title = entry.file

  const text = element('span',filename,'file-name')
  const operation = [labels[entry.type]??'Правка',clock.format(entry.at),folder].filter(Boolean)
  text.append(element('span',operation.join(' · '),'file-meta'))
  button.append(text,counts(entry))
  button.addEventListener('click',()=>select(entry.id,matchMedia('(max-width: 700px)').matches))
  line.append(button)
  return line
}

function renderSessions(){
  const area=byId('sessions')
  const restoreFocus=document.activeElement?.dataset.id
  const query=search.value.trim().toLocaleLowerCase('ru')
  const groups=new Map()
  for(const entry of entries){
    const terms = [entry.file, entry.previous, entry.title, entry.what, entry.goal, entry.why].join(' ')
    if(query && !terms.toLocaleLowerCase('ru').includes(query)){
      continue
    }
    if(!groups.has(entry.session))groups.set(entry.session,[])
    groups.get(entry.session).push(entry)
  }
  const result=document.createDocumentFragment()
  for(const records of groups.values()){
    const section=element('div',undefined,'session')
    section.append(element('h3',date.format(records[0].started)))
    const list=element('ul')
    for(const entry of records){
      list.append(fileRow(entry))
    }
    section.append(list)
    result.append(section)
  }
  if(!groups.size){
    const message=query?'По этому запросу ничего не найдено.':enabled?'Здесь появятся правки Codex. Чтобы посмотреть прошлые чаты, импортируйте сессии.':'Запись выключена. Включите локальную историю в настройках расширения.'
    result.append(element('p',message,'muted'))
  }
  area.replaceChildren(result)
  if(restoreFocus)area.querySelector('button[data-id="'+CSS.escape(restoreFocus)+'"]')?.focus({preventScroll:true})
}

function showEntry(entry){
  const title = byId('details-title')
  const body = byId('change')
  body.replaceChildren()
  if(!entry){
    title.textContent='Правка'
    body.append(element('p','Выберите файл в списке сессий.','muted'))
    return
  }
  title.textContent=entry.file
  const metadata = element('div',undefined,'change-meta')
  metadata.append(element('span',entry.folder+' · '+date.format(entry.at),'muted'),counts(entry))
  body.append(metadata)
  if(entry.previous)body.append(element('p','Прежний путь: '+entry.previous,'muted'))
  if(entry.title)body.append(element('h3',entry.title))
  if(entry.what&&entry.what!==entry.title)body.append(element('p',entry.what))
  if(entry.goal){
    const goal = element('p', undefined, 'muted')
    goal.append(element('strong', 'Цель '), entry.goal)
    body.append(goal)
  }else if(entry.why)body.append(element('p',entry.why,'muted'))
  for(const lines of entry.hunks){
    const pre = element('pre',undefined,'diff')
    const code = element('code')
    for(const line of lines){
      const kind=line.startsWith('+')?'added':line.startsWith('-')?'removed':'context'
      code.append(element('span',line,kind))
    }
    pre.append(code)
    body.append(pre)
  }
  if(!entry.hunks.length)body.append(element('p','В журнале Codex сохранено действие с файлом без строк кода.','muted'))
  if(entry.truncated)body.append(element('p','Большой фрагмент показан частично.','muted'))
  if(focusAfterLoad)title.focus()
  focusAfterLoad=false
}

search.addEventListener('input',()=>{
  api.setState({query:search.value,selected})
  renderSessions()
})
byId('import').addEventListener('click',()=>api.postMessage({type:'import'}))
byId('clear').addEventListener('click',()=>api.postMessage({type:'clear'}))
window.addEventListener('message',event=>{
  const message=event.data
  if(message?.type==='state'){
    entries = message.entries
    enabled = message.enabled
    byId('workspace').textContent=message.workspace
    byId('feedback').textContent=message.message
    byId('import').disabled=!enabled||message.importing
    byId('clear').disabled=!entries.length||message.importing
    if(!entries.some(entry=>entry.id===selected)){
      select(entries[0]?.id??'')
      if(!selected)showEntry(null)
    }else if(byId('details-title').textContent==='Правка')select(selected)
    renderSessions()
  }
  if(message?.type==='entry'&&message.id===selected)showEntry(message.entry)
  if(message?.type==='error')byId('feedback').textContent=message.message
})
api.postMessage({type:'ready'})
