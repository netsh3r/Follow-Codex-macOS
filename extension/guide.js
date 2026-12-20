const v=require('vscode')
const path=require('node:path')
const {blocks}=require('./notes')
const {technicalFor}=require('./technical')
const {formatExplanation}=require('./rich-text')

function makeGuide(ctx,controls,output){
  const focus=v.window.createTextEditorDecorationType({isWholeLine:true,borderWidth:'0 0 0 3px',borderStyle:'solid',borderColor:'#53bffc'})
  const unfocus=()=>{for(const e of v.window.visibleTextEditors){e.setDecorations(focus,[]);e.setDecorations(lineFocus,[])}}
  const status=v.window.createStatusBarItem('followCodex.explain',v.StatusBarAlignment.Left,88)
  status.name='Пояснения Codex'
  status.command='followCodex.explain'
  status.tooltip='Снова показать пояснение над кодом'
  const entries=[]
  let index=-1,session,column,browsing=false,printing=false,anchor,timer,liveEditor
  let detailsExpanded = false
  let currentPlayback
  let playbackSequence = 0
  let latestPlaybackId = 0
  const {rowsFor,placement,titleOf}=require('./reading')
  const lineFocus=v.window.createTextEditorDecorationType({
    isWholeLine:true,backgroundColor:'#eaba5530',
    borderStyle:'solid',borderColor:'#edbb55',borderWidth:'0 0 0 3px'
  })
  const changed=new v.EventEmitter()
  let row=-1, revision=0
  const allowed=['prev','next','done','live','detail','block','earlier','later','explain','history','backLine','forwardLine'].map(k=>'followCodex.'+k)
  const selectors=[{scheme:'file'},{scheme:'codex-replay'}]
  const link=(text,id)=>'['+text+'](command:followCodex.'+id+')'
  const lenses=v.languages.registerCodeLensProvider(selectors,{
    onDidChangeCodeLenses:changed.event,
    provideCodeLenses(doc){
      const out=[]
      const source=doc.uri.scheme==='file'?doc.getText().replace(/\r\n/g,'\n'):null
      const seen=new Set()
      const currentLines=source?.split('\n')
      for(let i=entries.length-1;i>=0;i--){
        const item=entries[i]
        if(item.uri.fsPath!==doc.uri.fsPath || item.line>=doc.lineCount || seen.has(item.line))continue
        if(source!==null && item.source!==source && currentLines[item.line]!==item.source.split('\n')[item.line])continue
        if(source===null && i!==index)continue
        seen.add(item.line)
        const point=new v.Position(item.line,0)
        out.push(new v.CodeLens(new v.Range(point,point),{
          title:'$(comment-discussion)  '+item.title,
          tooltip:'Открыть пояснение блока',command:'followCodex.readBlock',arguments:[i]
        }))
      }
      return out
    }
  })
  function updateTitle(){
    const item=entries[index]
    if(!item)return
    status.text='$(comment-discussion) Пояснения '+(index+1)+'/'+entries.length
    status.tooltip=item.title
    status.show()
    v.commands.executeCommand('setContext','followCodex.hasNotes',true)
    v.commands.executeCommand('setContext','followCodex.reviewing',browsing)
    changed.fire()
  }
  function formatted(item, text){
    if(!item.markup.has(text)){
      item.markup.set(text, formatExplanation(text))
    }
    return item.markup.get(text)
  }

  function currentLine(item){
    if(row >= 0 && item.rows[row]) return row
    if(printing && !browsing && liveRow >= 0) return liveRow
    return 0
  }

  function presentation(item){
    const config=settings()
    const autoLines=config.get('liveLineNotes',true)
    const showCode = config.get('showCodeLine', true)
    const lineIndex = currentLine(item)
    const codeRow = detailsExpanded ? item.rows[lineIndex] : undefined
    const line = row >= 0 || autoLines || !printing ? codeRow : undefined
    const rawCode = showCode ? codeRow?.code ?? '' : ''
    const code = rawCode.length > 1200 ? rawCode.slice(0,1200) + '…' : rawCode
    const showTechnical = config.get('technicalExplanations', false)
    const tech = detailsExpanded && showTechnical ? technicalFor(item, codeRow) : null
    const lineMeta = codeRow && (line || code || tech)
      ? 'Строка ' + (codeRow.line + 1) + ' · ' + (lineIndex + 1) + ' из ' + item.rows.length
      : ''
    const goal = item.goal ?? item.why
    const reason = detailsExpanded && item.why !== goal ? item.why : ''
    const text = {
      what: formatted(item, item.what),
      goal: formatted(item, goal),
      reason: formatted(item, reason),
      lineWhat: formatted(item, line?.what),
      lineWhy: formatted(item, line?.why === goal ? '' : line?.why),
      hint: formatted(item, line?.hint),
      technical: (tech?.details ?? []).map(detail => formatted(item, detail)),
    }
    const sections = Object.values(text).flat()
    const docs = [...new Set([...(tech?.docs ?? []), line?.url, ...sections.flatMap(section => section.docs)].filter(Boolean))]
    const hasReason = item.goal && item.goal !== item.why
    const hasTechnical = showTechnical && item.technical
    const hasDetails = detailsExpanded || Boolean(item.rows.length || hasTechnical || hasReason)
    const lineNavigation = detailsExpanded && item.rows.length > 0
    const contentRows = sections.flatMap(section => section.rows)
    const characters = contentRows.flatMap(row => row.runs).reduce((total, run) => total + run.text.length, code.length)
    const size = characters + contentRows.length * 20
    return {
      code, showCode, showTechnical, autoLines, lineMeta, docs, text, size, hasDetails, lineNavigation,
      prev: lineNavigation ? lineIndex > 0 : index > 0,
      next: lineNavigation ? lineIndex + 1 < item.rows.length : index + 1 < entries.length,
    }
  }

  function docTitle(url){
    const parsed=new URL(url)
    const label=parsed.pathname.split('/').filter(Boolean).at(-1)
    return (label||parsed.hostname).replace(/[_-]/g,' ').slice(0,80)
  }

  function appendFormatted(md, field, title){
    if(!field.html) return
    if(title) md.appendMarkdown('\n\n**' + title + '**')
    md.appendMarkdown('\n\n' + field.html + '\n\n')
  }

  function message(){
    const item = entries[index]
    const view = presentation(item)
    const md=new v.MarkdownString()
    md.supportHtml = true
    md.appendMarkdown('**')
    md.appendText(item.title)
    md.appendMarkdown('**　')
    md.appendText(path.basename(item.uri.fsPath) + ' · ' + (index + 1) + ' / ' + entries.length)
    appendFormatted(md, view.text.what)
    appendFormatted(md, view.text.goal, 'Цель')
    appendFormatted(md, view.text.reason)
    if(view.lineMeta){
      md.appendMarkdown('\n\n**' + view.lineMeta + '**')
    }
    if(view.code){
      const fence = '`'.repeat(Math.max(3, ...Array.from(view.code.matchAll(/`+/g), match => match[0].length + 1)))
      md.appendMarkdown('\n\n' + fence + '\n' + view.code + '\n' + fence)
    }
    appendFormatted(md, view.text.lineWhat)
    appendFormatted(md, view.text.lineWhy)
    appendFormatted(md, view.text.hint, 'Проверка')
    for(const [index, detail] of view.text.technical.entries()){
      appendFormatted(md, detail, index === 0 ? 'Технический разбор' : '')
    }
    if(detailsExpanded){
      for(const url of view.docs) md.appendMarkdown('\n\n[Документация · ' + docTitle(url) + '](' + url + ')')
    }
    const buttons=[link('История','history')]
    if(view.prev){
      buttons.push(view.lineNavigation ? link('← Строка', 'backLine') : link('← Блок', 'prev'))
    }
    if(view.next){
      buttons.push(view.lineNavigation ? link('Строка →', 'forwardLine') : link('Блок →', 'next'))
    }
    if(view.hasDetails) buttons.push(link(detailsExpanded ? 'Свернуть' : 'Подробнее', 'detail'))
    if(browsing)buttons.push(link('К печати','live'))
    else if(!printing)buttons.push(link('Готово','done'))
    // Keep commands separate from the Markdown supplied by a session.
    const actionsMarkdown = new v.MarkdownString()
    actionsMarkdown.isTrusted = {enabledCommands: allowed}
    actionsMarkdown.appendMarkdown(buttons.join('　 '))
    return [md, actionsMarkdown]
  }
  const provider=v.languages.registerHoverProvider(selectors,{
    provideHover(doc,pos){
      if(!anchor || anchor.doc!==doc || !entries[index]) return
      if(anchor.line!==pos.line || anchor.character!==pos.character)return
      output.info('Explanation displayed '+(index+1)+(row<0?'':' row '+(row+1)))
      return new v.Hover(message(),new v.Range(pos,pos))
    }
  })
  function hide(){
    clearTimeout(timer)
    const here=anchor && v.window.activeTextEditor?.document===anchor.doc
    anchor=undefined
    if(here) return v.commands.executeCommand('editor.action.hideHover')
  }
  let child,failed=false,dismissed=false,liveRow=-1,currentDocs=[]
  const settings=()=>v.workspace.getConfiguration('followCodex')
  async function openDocs(urls){
    if(!urls.length)return
    const selected=urls.length===1?{url:urls[0]}:await v.window.showQuickPick(
      urls.map(url=>({label:docTitle(url),description:new URL(url).hostname,url})),{title:'Документация к правке'})
    if(selected)await v.env.openExternal(v.Uri.parse(selected.url))
  }
  async function changeSetting(key){
    const c=settings()
    if(key==='settings')return v.commands.executeCommand('workbench.action.openSettings','@ext:local-dmitr.follow-codex')
    if(key==='lines')return c.update('liveLineNotes',!c.get('liveLineNotes',true),true)
    if(key==='code')return c.update('showCodeLine',!c.get('showCodeLine',true),true)
    if(key==='technical')return c.update('technicalExplanations',!c.get('technicalExplanations',false),true)
    const speed=c.get('charactersPerSecond',45)+(key==='faster'?5:-5)
    await c.update('charactersPerSecond',Math.min(120,Math.max(5,speed)),true)
  }
  if(v.workspace.onDidChangeConfiguration)ctx.subscriptions.push(v.workspace.onDidChangeConfiguration(e=>{
    if(e.affectsConfiguration('followCodex') && entries[index])show(printing&&!browsing?liveEditor:v.window.activeTextEditor)
  }))
  function stopDialog(){
    const panel=child
    child=undefined
    if(!panel)return
    panel.stdin.end()
    const timeout=setTimeout(()=>{
      if(panel.exitCode===null && !panel.signalCode)panel.kill()
    },500)
    panel.once('exit',()=>clearTimeout(timeout))
  }
  function floatingFolder(uri){
    const localMac = process.platform === 'darwin' && !v.env.remoteName
    const enabled = settings().get('floatingDialog', true)
    if(failed || !localMac || !v.workspace.isTrusted || !enabled){
      return
    }
    const folder = v.workspace.getWorkspaceFolder(uri)
    return folder?.uri.scheme === 'file' ? folder : undefined
  }
  function floating(explicit){
    const item = entries[index]
    const folder = floatingFolder(item.uri)
    if(!folder){
      stopDialog()
      return false
    }
    if(explicit)dismissed=false;else if(dismissed)return true
    if(!child){
      const p=child=require('node:child_process').spawn('/usr/bin/osascript',['-l','JavaScript',path.join(__dirname,'Panel.js')],{stdio:['pipe','pipe','ignore']})
      const fallback = ()=>{
        if(child !== p){
          return
        }
        failed = true
        stopDialog()
        output.warn('Dialog unavailable')
        const editor = printing && !browsing ? liveEditor : v.window.activeTextEditor
        show(editor)
      }
      const deadline=setTimeout(()=>{if(child===p){fallback();p.kill()}},10000)
      p.once('exit',()=>clearTimeout(deadline))
      p.on('error',fallback);p.on('close',fallback);p.stdin.on('error',fallback)
      require('node:readline').createInterface({input:p.stdout}).on('line',event=>{
        if(child !== p || !entries[index]) return
        const [key, renderedId] = event.split(' ')
        if(key === 'shown') clearTimeout(deadline)
        const shownItem = entries[index]
        if(Number(renderedId) !== shownItem.playbackId) return
        if(key === 'shown'){
          output.info('Floating dialog visible: ' + path.basename(shownItem.uri.fsPath))
          return
        }
        if(key==='done'){actions.done();return}
        if(key==='dismiss'){dismissed=true;p.stdin.write('{"hide":true}\n');return}
        if(['slower','faster','lines','code','technical','settings'].includes(key)){changeSetting(key).catch(controls.report);return}
        if(key==='doc'){openDocs(currentDocs).catch(controls.report);return}
        if(key==='history'){
          dismissed = true
          p.stdin.write('{"hide":true}\n')
          v.commands.executeCommand('followCodex.history').catch(controls.report)
          return
        }
        if(!['prev','next','block','detail','live','backBlock','forwardBlock','backLine','forwardLine'].includes(key))return
        const lineCommand = {prev: 'backLine', next: 'forwardLine'}[key]
        const lineNavigation = detailsExpanded && shownItem.rows.length > 0
        const action = lineNavigation && lineCommand ? lineCommand : key
        v.commands.executeCommand('followCodex.'+action).catch(controls.report)
      })
    }
    const view = presentation(item)
    currentDocs = view.docs
    const data={title:item.title,workspace:v.workspace.name||folder.name,
      playbackId: item.playbackId,
      meta:path.basename(item.uri.fsPath)+'   ·   Блок '+(index+1)+' из '+entries.length,
      what: view.text.what.rows,
      goal: view.text.goal.rows,
      reason: view.text.reason.rows,
      autoLines: view.autoLines, showCode: view.showCode, showTechnical: view.showTechnical,
      speed:settings().get('charactersPerSecond',45)+' зн/с',
      lineMeta: view.lineMeta, lineCode: view.code,
      lineWhat: view.text.lineWhat.rows,
      lineWhy: view.text.lineWhy.rows,
      hint: view.text.hint.rows,
      doc: detailsExpanded ? view.docs.length : 0,
      technical: view.text.technical.flatMap(detail => detail.rows),
      docLabels: detailsExpanded ? view.docs.map(docTitle) : [],
      rows: view.lineNavigation, detail: view.hasDetails, expandedDetails: detailsExpanded, live:browsing,done:!printing,
      prev: view.prev, next: view.next,
      light:[1,4].includes(v.window.activeColorTheme.kind)}
    child.stdin.write(JSON.stringify(data).replace(/[^\x20-\x7e]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))+'\n')
    return true
  }
  function show(editor,explicit=false){
    clearTimeout(timer)
    const item=entries[index]
    if(!item)return
    if(floating(explicit))return
    if(editor?.document.uri.fsPath !== item.uri.fsPath) return
    const token=++revision
    timer=setTimeout(async()=>{
      try{
        const current=()=>token===revision && entries[index]===item && editor===v.window.activeTextEditor
        if(!current())return
        await hide()
        if(!current())return
        const part=item.rows[row]
        const view=presentation(item)
        const start=part?.line??item.line
        const end=part?.line??item.end
        const live=printing && !browsing
        const visible=editor.visibleRanges?.find(r=>r.start.line<=start && r.end.line>=start)
        const cursor=editor.selection.active
        let pos=cursor
        if(visible){
          const above=v.workspace.getConfiguration('editor',editor.document.uri).get('hover.above',true)
          const height = 6 + Math.ceil(view.size / 50) + (detailsExpanded ? view.docs.length * 2 : 0)
          const side=placement(start,end,visible.start.line,visible.end.line,height,above)
          if(live){
            // Keep the replay caret untouched. A lens occupies its own row if the hover cannot fit.
            if(side!=='above' || cursor.line>start || cursor.line-visible.start.line<height){
              output.info('Inline heading during replay')
              return
            }
          }else{
            if(side==='inline' && !explicit){
              output.info('Inline heading in compact viewport')
              return
            }
            const preferred=side==='above'?start-1:side==='below'?end+1:start
            const line=Math.min(editor.document.lineCount-1,Math.max(0,preferred))
            pos=new v.Position(line,0)
            if(cursor.line!==line || cursor.character!==0)editor.selection=new v.Selection(pos,pos)
          }
        }else if(editor.visibleRanges?.length && live)return
        anchor={doc:editor.document,line:pos.line,character:pos.character}
        await v.commands.executeCommand('editor.action.showHover',{focus:'noAutoFocus'})
      }catch(e){controls.report(e)}
    },230)
  }

  function resetGuide(){
    dismissed=false
    hide()
    unfocus()
    status.hide()
    v.commands.executeCommand('setContext','followCodex.hasNotes',false)
    v.commands.executeCommand('setContext','followCodex.reviewing',false)
    entries.length=0
    row=-1
    changed.fire()
    index=-1
    session=undefined
    column=undefined
    liveEditor=undefined
    currentPlayback = undefined
    printing = false
    detailsExpanded = false
    liveRow = -1
    if(browsing){browsing=false;controls.resume()}
  }
  function close(){
    stopDialog()
    resetGuide()
  }
  async function jump(delta,step=-1){
    const target=index+delta
    if(target<0 || target>=entries.length)return
    const item=entries[target]
    if(printing && !browsing){
      controls.hold()
      browsing=true
    }
    index=target
    row=step>=0 && step<item.rows.length?step:-1
    if(row >= 0) detailsExpanded = true
    updateTitle()
    await hide()
    let doc=await v.workspace.openTextDocument(item.uri)
    if(doc.getText().replace(/\r\n/g,'\n')!==item.source)doc=await controls.snapshot(item)
    const editor=await v.window.showTextDocument(doc,{viewColumn:column,preview:false,preserveFocus:false})
    if(entries[index]!==item)return
    const line=Math.min(item.rows[row]?.line??item.line,doc.lineCount-1)
    const pos=new v.Position(line,0)
    const end=doc.lineAt(Math.min(row<0?item.end:line,doc.lineCount-1)).range.end
    unfocus()
    editor.setDecorations(row<0?focus:lineFocus,[new v.Range(pos,end)])
    editor.selection=new v.Selection(pos,pos)
    editor.revealRange(new v.Range(pos,pos),v.TextEditorRevealType.InCenter)
    show(editor,true)
    output.info('Explanation opened '+(index+1))
  }
  function resume(){
    if(!browsing)return
    browsing=false
    index=entries.length-1
    row=-1
    updateTitle()
    unfocus()
    show(liveEditor)
  }
  function moveLine(delta){
    const item = entries[index]
    const rows = item?.rows
    if(!rows?.length)return
    const formerBase = printing && !browsing && settings().get('liveLineNotes', true) ? liveRow : -1
    const base = detailsExpanded ? currentLine(item) : formerBase
    const target=base<0?(delta>0?0:rows.length-1):Math.max(0,Math.min(rows.length-1,base+delta))
    return jump(0,target)
  }
  function toggleDetails(){
    const item = entries[index]
    if(!item || (!detailsExpanded && !presentation(item).hasDetails)) return
    detailsExpanded = !detailsExpanded
    if(!detailsExpanded) row = -1
    const editor = printing && !browsing ? liveEditor : v.window.activeTextEditor
    show(editor, true)
  }
  const actions={
    backBlock:()=>jump(-1),
    forwardBlock:()=>jump(1),
    backLine:()=>moveLine(-1),
    forwardLine:()=>moveLine(1),
    settings:()=>changeSetting('settings'),
    readBlock:i=>Number.isInteger(i)?jump(i-index):undefined,
    detail:toggleDetails,
    earlier:()=>row>0?jump(0,row-1):undefined,
    later:()=>row+1<(entries[index]?.rows.length||0)?jump(0,row+1):undefined,
    block:()=>jump(0),
    prev:()=>jump(-1),
    next:()=>jump(1),
    async live(){
      if(!browsing)return
      resume()
      await controls.resume()
      liveEditor=v.window.activeTextEditor
      show(liveEditor)
    },
    done(){if(!printing){close();controls.clear()}},
    explain(){
      return jump(0,row)
    }
  }
  ctx.subscriptions.push({dispose:close},focus,lineFocus,status,provider,lenses,changed)
  for(const [name,action] of Object.entries(actions)){
    ctx.subscriptions.push(v.commands.registerCommand('followCodex.'+name,async(...args)=>{
      try{await action(...args)}catch(e){controls.report(e)}
    }))
  }
  function preparePlayback(sessionId, uri, source, notes, edits, showNow){
    const id = ++playbackSequence
    const pending = blocks(source, notes, edits)
    const offsets = [0]
    for(let i = 0; i < source.length; i++){
      if(source[i] === '\n'){
        offsets.push(i + 1)
      }
    }

    function saveExplanation(note){
      const item = {...note, uri, source, playbackId: id, markup: new Map()}
      const firstParagraph = formatted(item, item.what).rows[0]
      const action = firstParagraph?.runs.map(run => run.text).join('') || item.what
      item.title = titleOf(item, action)
      item.rows = rowsFor(item)
      entries.push(item)
    }

    function rememberRemaining(){
      for(const note of pending){
        saveExplanation(note)
      }
      pending.length = 0
    }

    function start(){
      if(id <= latestPlaybackId){
        return
      }
      if(session && session !== sessionId){
        resetGuide()
      }else{
        currentPlayback?.rememberRemaining()
      }
      unfocus()
      session = sessionId
      latestPlaybackId = id
      currentPlayback = playback
      dismissed = false
      liveRow = -1
      printing = true
      detailsExpanded = false
      browsing = false
      liveEditor = undefined
      advance(edits[0].start)
    }

    function advance(at){
      if(currentPlayback !== playback || browsing){
        return
      }
      const prior = index
      while(pending.length && pending[0].at <= at){
        saveExplanation(pending.shift())
        row = -1
        index = entries.length - 1
        updateTitle()
        output.info('Explanation shown ' + entries.length + ' lines=' + entries[index].rows.length)
        liveRow = -1
      }
      const item = entries[index]
      if(item?.playbackId !== id){
        return
      }
      let next = liveRow
      while(next + 1 < item.rows.length && offsets[item.rows[next + 1].line] <= at){
        next++
      }
      const blockChanged = prior !== index
      const lineChanged = next !== liveRow
      if(!blockChanged && !lineChanged){
        return
      }
      liveRow = next
      const config = settings()
      const followsLine = detailsExpanded && (config.get('liveLineNotes', true)
        || config.get('showCodeLine', true)
        || config.get('technicalExplanations', false))
      if(blockChanged || followsLine){
        show(liveEditor)
      }
    }

    const playback = {
      start,
      advance,
      rememberRemaining,
      attach(editor){
        if(currentPlayback !== playback) return
        column = editor.viewColumn
        liveEditor = editor
        if(!child) show(editor)
      },
      finish(editor){
        if(currentPlayback !== playback) return
        printing = false
        liveEditor = undefined
        updateTitle()
        show(editor)
      }
    }
    if(showNow && floatingFolder(uri)){
      start()
    }
    return playback
  }

  return {
    unfocus,
    resume,
    preparePlayback,
    get column(){return column}
  }
}
module.exports={makeGuide}
