const v=require('vscode')
const path=require('node:path')
const {randomBytes}=require('node:crypto')
const {createHistory,makeEntry}=require('./history')
const {importPatches}=require('./session-patches')
const {historyHtml}=require('./history-html')
const {formatExplanation} = require('./rich-text')

function belongsTo(parent,child){
  const relative=path.relative(parent,child)
  return relative!=='..'&&!relative.startsWith('..'+path.sep)&&!path.isAbsolute(relative)
}

function displayText(value){
  if(typeof value !== 'string') return ''
  const {rows} = formatExplanation(value)
  return rows.map(row => row.runs.map(run => run.text).join('')).join(' ')
}

function registerHistory(ctx,codexHome,report){
  const storage=ctx.storageUri?.scheme==='file'?createHistory(path.join(ctx.storageUri.fsPath,'history-v1')):null
  const available=()=>storage&&v.workspace.isTrusted&&!v.env.remoteName
  const enabled=()=>v.workspace.getConfiguration('followCodex').get('localHistory',true)
  let panel
  let revision = 0
  let importing = false

  async function refresh(message=''){
    const target = panel
    const request = ++revision
    if(!target||!available())return
    const entries=await storage.list()
    if(panel!==target||revision!==request)return
    await target.webview.postMessage({type:'state',workspace:v.workspace.name||'Рабочая папка',
      entries:entries.map(({hunks,...summary})=>summary),enabled:enabled(),importing,message})
  }

  async function save(changes,update=true){
    if(!available()||!enabled())return 0
    const entries=[]
    for(const change of changes){
      const folder=v.workspace.getWorkspaceFolder(v.Uri.file(change.file))
      if(folder?.uri.scheme!=='file')continue
      const entry=makeEntry(change,folder.uri.fsPath,folder.name)
      if(entry)entries.push(entry)
    }
    const added=await storage.add(entries)
    if(added&&update&&!importing)await refresh()
    return added
  }

  async function importSessions(){
    if(importing||!available()||!enabled())return
    importing=true
    let message=''
    try{
      await refresh('Читаю локальные журналы Codex…')
      const result=await v.window.withProgress({location:v.ProgressLocation.Notification,title:'Импорт сессий Codex',cancellable:true},async(_,token)=>{
        let count=0
        const roots=(v.workspace.workspaceFolders??[]).filter(folder=>folder.uri.scheme==='file').map(folder=>folder.uri.fsPath)
        await importPatches([path.join(codexHome,'sessions'),path.join(codexHome,'archived_sessions')],
          cwd=>roots.some(root=>belongsTo(root,cwd)||belongsTo(cwd,root)),
          async changes=>{count+=await save(changes,false)},()=>token.isCancellationRequested||!enabled())
        return {count,canceled:token.isCancellationRequested}
      })
      message=(result.canceled?'Импорт остановлен. ':'Импорт завершён. ')+'Новых правок: '+result.count+'.'
    }catch(error){
      report(error)
      message = 'Не удалось импортировать сессии. Попробуйте ещё раз.'
    }finally{
      importing = false
      await refresh(message)
    }
  }

  async function showEntry(view, id){
    const entry = await storage.get(id)
    if(entry){
      // The history keeps searchable source text and displays it as plain text.
      entry.title = displayText(entry.title)
      entry.what = displayText(entry.what)
      entry.why = displayText(entry.why)
      entry.goal = displayText(entry.goal)
    }
    await view.webview.postMessage({type: 'entry', id, entry})
  }

  async function showHistory(){
    if(!available())return v.window.showInformationMessage('Откройте доверенную локальную папку, чтобы посмотреть историю Codex.')
    if(panel){
      panel.reveal()
      return refresh()
    }
    const media=v.Uri.joinPath(ctx.extensionUri,'media')
    const view=v.window.createWebviewPanel('followCodex.history','История Codex',v.ViewColumn.Active,
      {enableScripts:true,localResourceRoots:[media]})
    panel=view
    const uri=name=>view.webview.asWebviewUri(v.Uri.joinPath(media,name)).toString()
    view.webview.html=historyHtml({style:uri('history.css'),script:uri('history.js'),nonce:randomBytes(18).toString('hex'),cspSource:view.webview.cspSource})
    view.onDidDispose(()=>{if(panel===view)panel=undefined})
    view.webview.onDidReceiveMessage(async message=>{
      if(panel!==view||!available()||!message)return
      try{
        if(message.type==='ready')await refresh()
        if(message.type === 'select') await showEntry(view, message.id)
        if(message.type==='import')await importSessions()
        if(message.type==='clear'&&!importing){
          const confirm=await v.window.showWarningMessage('Удалить сохранённую историю правок этого проекта?',{modal:true},'Очистить')
          if(confirm!=='Очистить')return
          await storage.clear()
          await refresh('История проекта очищена.')
        }
      }catch(error){
        report(error)
        await view.webview.postMessage({type:'error',message:'Не удалось прочитать или изменить историю. Откройте вкладку ещё раз.'})
      }
    })
  }

  ctx.subscriptions.push(v.commands.registerCommand('followCodex.history',()=>showHistory().catch(report)),
    v.workspace.onDidChangeConfiguration(event=>{if(event.affectsConfiguration('followCodex.localHistory'))refresh().catch(report)}),
    {dispose:()=>panel?.dispose()})
  return {save}
}

module.exports={registerHistory}
