const v=require('vscode')
const path=require('node:path')
const os=require('node:os')
const fs=require('node:fs/promises')
const {follow}=require('./log')
const {reverse,steps}=require('./patch')
const {registerHistory}=require('./history-view')
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
const {window,workspace,Uri}=v
const normal=s=>s.replace(/\r\n/g,'\n')

function cadence(glyph,rate,rhythm){
  const beat=1000/rate
  if(!rhythm)return beat
  if(glyph==='\n')return beat+Math.min(60,beat*2)
  if(glyph===' ' || glyph==='\t')return beat*0.68
  return /[,;:{]$/.test(glyph)?beat*1.42:beat
}

function activate(ctx){
  const output=window.createOutputChannel('Codex Replay',{log:true})
  const status=window.createStatusBarItem(v.StatusBarAlignment.Left,90)
  const updated=new v.EventEmitter()
  const snapshots=new Map()
  const provider=workspace.registerTextDocumentContentProvider('codex-replay',{
    onDidChange:updated.event,
    provideTextDocumentContent:uri=>snapshots.get(uri.toString())??''
  })
  const {glyphs,shift}=require('./typing')
  const history=new Map(), turns=new Map()
  const config=()=>workspace.getConfiguration('followCodex')
  let rate=config().get('charactersPerSecond',45)
  ctx.subscriptions.push(workspace.onDidChangeConfiguration(e=>{
    if(e.affectsConfiguration('followCodex.charactersPerSecond'))rate=config().get('charactersPerSecond',45)
  }))
  const options=window.createStatusBarItem('followCodex.settings',v.StatusBarAlignment.Left,87)
  options.command='followCodex.settings'
  options.text='$(settings-gear)';options.tooltip='Настройки показа Codex';options.show()
  ctx.subscriptions.push(options)
  const timeline=window.createStatusBarItem('followCodex.history',v.StatusBarAlignment.Left,86)
  timeline.name='История Codex'
  timeline.command='followCodex.history'
  timeline.text='$(history)'
  timeline.tooltip='История правок Codex'
  timeline.accessibilityInformation={label:'Открыть историю правок Codex'}
  timeline.show()
  ctx.subscriptions.push(timeline)
  const makeTint=()=>window.createTextEditorDecorationType({
    isWholeLine:true,
    borderWidth:'0 0 0 2px',borderStyle:'solid',
    borderColor:config().get('stripeColor','#58ac9d99'),
    backgroundColor:config().get('highlightColor','#58ac9d0b'),
    rangeBehavior:v.DecorationRangeBehavior.ClosedClosed
  })
  let tint=makeTint()
  let active
  const clear=window.createStatusBarItem('followCodex.clear',v.StatusBarAlignment.Left,89)
  clear.name='Codex · Убрать подсветку'
  clear.command='followCodex.clear'
  clear.text='$(clear-all) Убрать подсветку'
  clear.tooltip='Снять зелёную подсветку во всех файлах этого окна'
  function clearAll(){
    guide.unfocus()
    history.clear()
    if(active){active.cleared=true;clearPen(active.editor)}
    for(const editor of window.visibleTextEditors) editor.setDecorations(tint,[])
    output.info('Highlights cleared')
    refresh()
  }
  ctx.subscriptions.push(clear,
    v.commands.registerCommand(clear.command,clearAll),
    window.onDidChangeTextEditorSelection(event=>{
      if(!active && history.size && config().get('clearOnClick',true) &&
        event.kind===v.TextEditorSelectionChangeKind.Mouse &&
        event.textEditor.document.uri.scheme==='file' &&
        event.selections.length===1 && event.selections[0].isEmpty) clearAll()
    })
  )

  function redraw(editor){
    if(active?.editor===editor){
      paint(editor,active.ranges)
      return
    }
    const saved=history.get(editor.document.uri.toString())
    if(!saved) return
    paint(editor,normal(editor.document.getText())===saved.text?saved.ranges:[])
  }
  function paint(editor,ranges){
    if(active?.editor===editor && active.cleared) return
    const doc=editor.document
    const text=normal(doc.getText())
    const offsets=[0]
    if(doc.eol===v.EndOfLine.CRLF){
      for(let i=0;i<text.length;i++) if(text[i]==='\n') offsets.push(i+1)
    }
    function position(n){
      if(offsets.length===1) return doc.positionAt(n)
      let lo=0,hi=offsets.length
      while(lo+1<hi){
        const mid=(lo+hi)>>1
        if(offsets[mid]<=n) lo=mid
        else hi=mid
      }
      return new v.Position(lo,n-offsets[lo])
    }
    const marked=[]
    for(const [a,b] of ranges){
      let end=b
      while(end>a && text[end-1]==='\n')end--
      if(end>a)marked.push(new v.Range(position(a),position(end)))
    }
    editor.setDecorations(tint,marked)
  }
  function startTurn(session,id){
    turns.set(session,id)
    let cleared=0
    for(const [key,record] of history){
      if(record.session!==session) continue
      history.delete(key)
      cleared++
      for(const editor of window.visibleTextEditors){
        if(editor.document.uri.toString()===key) editor.setDecorations(tint,[])
      }
    }
    if(active?.session===session){
      active.editor.setDecorations(tint,[])
      active.editor.setDecorations(highlight,[])
      clearPen(active.editor)
    }
    if(cleared) refresh()
    if(cleared) output.info('New turn, cleared files='+cleared)
  }
  ctx.subscriptions.push(
    {dispose:()=>tint.dispose()},
    window.onDidChangeVisibleTextEditors(editors=>editors.forEach(redraw)),
    workspace.onDidChangeConfiguration(e=>{
      if(!e.affectsConfiguration('followCodex.highlightColor') && !e.affectsConfiguration('followCodex.stripeColor')) return
      tint.dispose()
      tint=makeTint()
      window.visibleTextEditors.forEach(redraw)
    })
  )
  const highlight=window.createTextEditorDecorationType({
    textDecoration:'line-through',borderRadius:'3px',
    light:{backgroundColor:'#cf374720'},dark:{backgroundColor:'#ff817b29'}
  })
  const writing=window.createTextEditorDecorationType({
    isWholeLine:true,borderWidth:'0 0 0 2px',borderStyle:'solid',
    light:{backgroundColor:'#00847613',borderColor:'#007668'},
    dark:{backgroundColor:'#62e7cc16',borderColor:'#80e5ce'}
  })
  const caret=window.createTextEditorDecorationType({
    light:{color:'#00594e'},dark:{color:'#a1ffeb'}
  })
  function clearPen(editor){
    for(const style of [writing,caret])editor.setDecorations(style,[])
  }
  ctx.subscriptions.push(writing,caret)
  let paused=!ctx.globalState.get('enabled',true), disposed=false, seq=0, queue=Promise.resolve()
  let playing='', watcher
  function report(e){if(!disposed) output.error(String(e?.message||e))}
  const codexHome=process.env.CODEX_HOME||path.join(os.homedir(),'.codex')
  const archive=registerHistory(ctx,codexHome,report)
  function refresh(){
    if(history.size || (active && !active.cleared))clear.show();else clear.hide()
    status.text=paused||reviewing?'$(play) Codex · продолжить':playing?'$(debug-pause) Codex · '+playing:'$(eye) Следить за Codex'
    status.tooltip=paused||reviewing?'Продолжить показ правок':'Приостановить показ правок'
  }

  let reviewing=false
  async function resumeGuide(){
    try{if(reviewing && active) await active.restore()}
    catch(e){report(e)}
    finally{reviewing=false;refresh()}
  }
  const guide=require('./guide').makeGuide(ctx,{
    clear:clearAll,report,
    hold(){reviewing=true;refresh()},
    resume:resumeGuide,
    snapshot:async item=>{
      const virtual=item.uri.with({scheme:'codex-replay',query:'history='+ ++seq})
      snapshots.set(virtual.toString(),item.source)
      return workspace.openTextDocument(virtual)
    }
  },output)

  async function openReplay(uri,before,after,valid,ready){
    const file = await workspace.openTextDocument(uri)
    for(let attempt=0;attempt<40 && valid() && !file.isDirty && normal(file.getText())!==after;attempt++){
      await sleep(75)
    }
    const matchesSave = normal(file.getText()) === after
    if(!valid() || file.isDirty || !matchesSave){
      output.info('Skipped replay: editor changed or task ended')
      return undefined
    }

    const virtual = uri.with({scheme:'codex-replay',query:'take='+ ++seq})
    const key = virtual.toString()
    snapshots.set(key,before)
    let opened = false
    try{
      const doc = await workspace.openTextDocument(virtual)
      if(!await ready()){
        return undefined
      }
      const editor = await window.showTextDocument(doc,{preview:true,preserveFocus:true,viewColumn:guide.column})
      opened = true
      return {file,virtual,doc,editor}
    }finally{
      if(!opened){
        snapshots.delete(key)
      }
    }
  }

  async function animate(uri, before, after, edits, session, turn, playback){
    const valid=()=>!disposed && turns.get(session)===turn
    async function ready(){
      while((paused || reviewing) && valid()) await sleep(60)
      return valid()
    }
    if(!await ready()){
      if(!disposed){
        playback.finish()
      }
      return
    }

    playback.start()
    let replay
    try{
      replay = await openReplay(uri,before,after,valid,ready)
    }finally{
      if(!replay && !disposed){
        playback.finish()
      }
    }
    if(!replay){
      return
    }

    const {file,virtual,doc} = replay
    const key = virtual.toString()
    let {editor} = replay
    const previous=history.get(uri.toString())
    let ranges=previous?.text===before && previous.session===session?previous.ranges:[]
    active={editor,session,ranges,restore:async()=>{
      editor=await window.showTextDocument(doc,{preview:true,preserveFocus:true,viewColumn:guide.column})
      if(active?.session===session) active.editor=editor
    }}
    playback.attach(editor)
    playing=path.basename(uri.fsPath)
    refresh()
    output.info('Replay started: ' + playing + ', blocks=' + edits.length)
    let frames=0, selections=0, state=before
    async function frame(text){
      if(normal(doc.getText())===text) return
      snapshots.set(key,text)
      await new Promise((resolve,reject)=>{
        const listener=workspace.onDidChangeTextDocument(event=>{
          if(event.document!==doc || normal(doc.getText())!==text) return
          clearTimeout(timer)
          listener.dispose()
          resolve()
        })
        const timer=setTimeout(()=>{
          listener.dispose()
          reject(new Error('Editor update timed out'))
        },2500)
        updated.fire(virtual)
      })
    }
    function reveal(at){
      const p=doc.positionAt(at)
      editor.revealRange(new v.Range(p,p),v.TextEditorRevealType.InCenterIfOutsideViewport)
    }
    try{
      paint(editor,ranges)
      reveal(edits[0].start)
      await sleep(250)
      for(const {start,end,insert} of edits){
        if(!await ready()) return
        playback.advance(start)
        const a=doc.positionAt(start),b=doc.positionAt(end)
        editor.selection=new v.Selection(a,b)
        reveal(start)
        if(end>start){
          selections++
          editor.setDecorations(highlight,[new v.Range(a,b)])
          await sleep(520)
          if(!await ready()) return
          editor.setDecorations(highlight,[])
          editor.selection=new v.Selection(a,a)
        }
        const left=state.slice(0,start),right=state.slice(end)
        const base=shift(ranges,start,end,0)
        let typed=''
        const rhythm=config().get('naturalRhythm',true)
        // The caret and the new glyph belong to the same read-only frame.
        async function render(){
          const at=start+typed.length
          playback.advance(at)
          const gap=right && !typed.endsWith('\n')?'\n':''
          await frame(left+typed+'▏'+gap+right)
          if(!valid()) return
          active.ranges=shift(base,start,start,typed.length+1+gap.length)
          paint(editor,active.ranges)
          if(!active.cleared){
            const tip=new v.Range(doc.positionAt(at),doc.positionAt(at+1))
            editor.setDecorations(writing,[tip])
            editor.setDecorations(caret,[tip])
          }
          reveal(at)
        }
        await render()
        if(end>start) await sleep(110)
        for(const glyph of glyphs(insert)){
          if(!await ready()) return
          const begin=Date.now()
          typed+=glyph
          await render()
          frames++
          const remaining=cadence(glyph,rate,rhythm)-(Date.now()-begin)
          if(remaining>0) await sleep(remaining)
        }
        if(!valid()) return
        clearPen(editor)
        state=left+typed+right
        await frame(state)
        if(!valid()) return
        ranges=shift(base,start,start,typed.length)
        active.ranges=ranges
        paint(editor,ranges)
      }
      if(!await ready()) return
      if(!active.cleared) history.set(uri.toString(),{session,text:after,ranges})
      const frameSummary = 'glyphs=' + frames + ', selections=' + selections + ', ranges=' + ranges.length
      const visible = window.visibleTextEditors.includes(editor)
      output.info('Replay finished: ' + playing + ', ' + frameSummary + ', visible=' + visible)
      await sleep(320)
    }finally{
      let finalEditor
      active=undefined
      playing=''
      refresh()
      try{
        if(!disposed && window.visibleTextEditors.includes(editor)){
          editor.setDecorations(tint,[])
          clearPen(editor)
          editor.setDecorations(highlight,[])
          if(!file.isDirty){
            const real = await window.showTextDocument(file, {preview: true, preserveFocus: true, viewColumn: editor.viewColumn})
            redraw(real)
            if(valid()){
              finalEditor = real
              const last = edits.at(-1)
              const pos = new v.Position(after.slice(0, last.start).split('\n').length - 1, 0)
              real.selection = new v.Selection(pos, pos)
              real.revealRange(new v.Range(pos, pos), v.TextEditorRevealType.InCenter)
            }
          }
        }
      }finally{
        if(!disposed){
          playback.finish(finalEditor)
        }
      }
    }
  }
  async function receive(file,patch,session,turn,change){
    const uri = Uri.file(file)
    const folder = workspace.getWorkspaceFolder(uri)
    if(!folder || folder.uri.scheme !== 'file' || patch.type === 'Delete'){
      return
    }
    const relativePath = path.relative(folder.uri.fsPath,file)
    const excluded = /(^|[\\/])(\.git|\.env[^\\/]*|node_modules|\.codex)([\\/]|$)/i.test(relativePath)
    if(excluded){
      return
    }
    if(!turns.has(session)) turns.set(session,turn)
    output.info('Patch detected: ' + path.basename(file))
    const base=await fs.realpath(folder.uri.fsPath)
    const oldestWrite = Number.isFinite(change?.at) ? change.at - 2000 : Date.now() - 60000
    for(let attempt=0;attempt<60;attempt++){
      if(attempt > 0)await sleep(200)
      if(disposed || turns.get(session)!==turn){
        return
      }
      try{
        const stat=await fs.stat(file)
        if(!stat.isFile() || stat.size>1048576) return
        if(stat.mtimeMs < oldestWrite)continue
        const relative=path.relative(base,await fs.realpath(file))
        if(relative.startsWith('..') || path.isAbsolute(relative)) return
        const text=normal(await fs.readFile(file,'utf8'))
        if(text.includes('\0')) return
        const result=reverse(patch,text)
        if(!result) continue
        const edits=steps(result.before,text,patch)
        if(!edits.length) continue
        if(disposed || turns.get(session) !== turn){
          return
        }
        const showNow = !paused && !reviewing
        const playback = guide.preparePlayback(session, uri, text, patch.notes, edits, showNow)
        queue = queue.then(() => animate(uri, result.before, text, edits, session, turn, playback)).catch(report)
        if(change) archive.save([change]).catch(report)
        return
      }catch(e){if(e.code!=='ENOENT') throw e}
    }
    output.warn('Patch did not match saved file')
  }
  status.command='followCodex.toggle'
  ctx.subscriptions.push(output,status,provider,updated,highlight,
    workspace.onDidCloseTextDocument(doc=>snapshots.delete(doc.uri.toString())),
    {dispose(){disposed=true;watcher?.dispose()}},
    v.commands.registerCommand(status.command,async()=>{
      if(reviewing){guide.resume();resumeGuide();return}
      paused=!paused
      refresh()
      output.info(paused?'Paused':'Resumed')
      await ctx.globalState.update('enabled',!paused)
    }))
  refresh()
  status.show()
  let retry
  function monitor(){
    if(disposed)return
    try{watcher=follow(path.join(codexHome,'sessions'),(...args)=>receive(...args).catch(report),report,startTurn,
      changes=>archive.save(changes).catch(report))}
    catch(err){
      if(err.code!=='ENOENT'){report(err);return}
      retry=setTimeout(monitor,3000)
    }
  }
  ctx.subscriptions.push({dispose(){clearTimeout(retry)}})
  monitor()
  output.info('Codex Replay '+ctx.extension.packageJSON.version+' macOS activated, paused='+paused)
}
module.exports={activate}
