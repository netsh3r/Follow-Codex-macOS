const v=require('vscode')
const path=require('node:path')
const {blocks}=require('./notes')

function makeGuide(ctx,controls,output){
  const focus=v.window.createTextEditorDecorationType({isWholeLine:true,borderWidth:'0 0 0 3px',borderStyle:'solid',borderColor:'#53bffc'})
  const unfocus=()=>{for(const e of v.window.visibleTextEditors){e.setDecorations(focus,[]);e.setDecorations(lineFocus,[])}}
  const status=v.window.createStatusBarItem('followCodex.explain',v.StatusBarAlignment.Left,88)
  status.name='Пояснения Codex'
  status.command='followCodex.explain'
  status.tooltip='Снова показать пояснение над кодом'
  const entries=[]
  let index=-1,session,column,browsing=false,printing=false,anchor,timer,liveEditor
  const {rowsFor,placement,titleOf}=require('./reading')
  const lineFocus=v.window.createTextEditorDecorationType({
    isWholeLine:true,backgroundColor:'#eaba5530',
    borderStyle:'solid',borderColor:'#edbb55',borderWidth:'0 0 0 3px'
  })
  const changed=new v.EventEmitter()
  let row=-1, revision=0
  const allowed=['prev','next','done','live','detail','block','earlier','later','explain'].map(k=>'followCodex.'+k)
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
  function message(){
    const item=entries[index],part=item.rows[row]
    const md=new v.MarkdownString()
    md.isTrusted={enabledCommands:allowed}
    md.appendMarkdown('**')
    md.appendText(item.title)
    md.appendMarkdown('**　')
    md.appendText(part?'Строка '+(part.line+1)+' · '+(row+1)+' / '+item.rows.length:
      path.basename(item.uri.fsPath)+' · '+(index+1)+' / '+entries.length)
    md.appendMarkdown('\n\n')
    md.appendText(part?.what||item.what)
    md.appendMarkdown('\n\n**Зачем**　')
    md.appendText(part?.why||item.why)
    const buttons=[]
    if(part){
      if(part.hint){
        md.appendMarkdown('\n\n**Проверка**　')
        md.appendText(part.hint)
      }
      if(part.url)md.appendMarkdown('\n\n[Документация · '+new URL(part.url).hostname+']('+part.url+')')
      if(row>0)buttons.push(link('← Строка','earlier'))
      if(row+1<item.rows.length)buttons.push(link('Строка →','later'))
      buttons.push(link('К блоку','block'))
    }else{
      if(index>0)buttons.push(link('← Назад','prev'))
      if(index+1<entries.length)buttons.push(link('Вперёд →','next'))
      if(item.rows.length)buttons.push(link('Подробнее','detail'))
    }
    if(browsing)buttons.push(link('К печати','live'))
    else if(!printing)buttons.push(link('Готово','done'))
    if(buttons.length)md.appendMarkdown('\n\n---\n\n'+buttons.join('　 '))
    return md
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
  let child,failed=false,dismissed=false,liveRow=-1,currentUrl=''
  const settings=()=>v.workspace.getConfiguration('followCodex')
  async function changeSetting(key){
    const c=settings()
    if(key==='settings')return v.commands.executeCommand('workbench.action.openSettings','@ext:local-dmitr.follow-codex')
    if(key==='lines')return c.update('liveLineNotes',!c.get('liveLineNotes',true),true)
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
  function floating(editor,explicit){
    if(failed || process.platform!=='darwin' || !v.workspace.isTrusted || v.env.remoteName || !v.workspace.getConfiguration('followCodex').get('floatingDialog',true)){stopDialog();return false}
    const item=entries[index],part=item.rows[row]
    if(explicit)dismissed=false;else if(dismissed)return true
    if(!child){
      const p=child=require('node:child_process').spawn('/usr/bin/osascript',['-l','JavaScript',path.join(__dirname,'Panel.js')],{stdio:['pipe','pipe','ignore']})
      const fallback=()=>{if(child===p){failed=true;stopDialog();output.warn('Dialog unavailable');show(v.window.activeTextEditor)}}
      const deadline=setTimeout(()=>{if(child===p){fallback();p.kill()}},10000)
      p.once('exit',()=>clearTimeout(deadline))
      p.on('error',fallback);p.on('close',fallback);p.stdin.on('error',fallback)
      require('node:readline').createInterface({input:p.stdout}).on('line',key=>{
        if(child!==p || !entries[index])return
        if(key==='done'){actions.done();return}
        if(key==='dismiss'){dismissed=true;p.stdin.write('{"hide":true}\n');return}
        if(key==='shown'){clearTimeout(deadline);output.info('Floating dialog visible');return}
        if(['slower','faster','lines','settings'].includes(key)){changeSetting(key).catch(controls.report);return}
        if(key==='doc'){const url=currentUrl;if(url)v.env.openExternal(v.Uri.parse(url));return}
        if(!['prev','next','block','detail','live','backBlock','forwardBlock','backLine','forwardLine'].includes(key))return
        const action=row>=0 && key==='prev'?'earlier':row>=0 && key==='next'?'later':key
        v.commands.executeCommand('followCodex.'+action).catch(controls.report)
      })
    }
    const autoLines=settings().get('liveLineNotes',true)
    const current=part || (printing && !browsing && autoLines ? item.rows[liveRow]:null)
    currentUrl=current?.url||''
    const data={title:item.title,workspace:v.workspace.name||path.basename(v.workspace.getWorkspaceFolder(item.uri).uri.fsPath),
      meta:path.basename(item.uri.fsPath)+'   ·   Блок '+(index+1)+' из '+entries.length,
      what:item.what,why:item.why,
      autoLines,speed:settings().get('charactersPerSecond',45)+' зн/с',
      lineMeta:current?'Строка '+(current.line+1)+'   ·   '+((part?row:liveRow)+1)+' из '+item.rows.length:'',
      lineWhat:current?.what||'',lineWhy:current?.why||'',
      hint:current?.hint||'',doc:currentUrl,
      rows:!!part,detail:!part && !!item.rows.length,live:browsing,done:!printing,
      prev:part?row>0:index>0,next:part?row+1<item.rows.length:index+1<entries.length,
      light:[1,4].includes(v.window.activeColorTheme.kind)}
    child.stdin.write(JSON.stringify(data).replace(/[^\x20-\x7e]/g,c=>'\\u'+c.charCodeAt(0).toString(16).padStart(4,'0'))+'\n')
    return true
  }
  function show(editor,explicit=false){
    clearTimeout(timer)
    const item=entries[index]
    if(!item || !editor)return
    if(floating(editor,explicit))return
    const token=++revision
    timer=setTimeout(async()=>{
      try{
        const current=()=>token===revision && entries[index]===item && editor===v.window.activeTextEditor
        if(!current())return
        await hide()
        if(!current())return
        const part=item.rows[row]
        const start=part?.line??item.line
        const end=part?.line??item.end
        const live=printing && !browsing
        const visible=editor.visibleRanges?.find(r=>r.start.line<=start && r.end.line>=start)
        const cursor=editor.selection.active
        let pos=cursor
        if(visible){
          const above=v.workspace.getConfiguration('editor',editor.document.uri).get('hover.above',true)
          const size=(part?.what||item.what).length+(part?.why||item.why).length+(part?.hint?.length||0)
          const height=(part?12:9)+Math.ceil(size/50)+(part?.url?2:0)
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

  function close(){
    stopDialog()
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
    if(browsing){browsing=false;controls.resume()}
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
    const rows=entries[index]?.rows
    if(!rows?.length)return
    const base=row>=0?row:printing && !browsing && settings().get('liveLineNotes',true)?liveRow:-1
    const target=base<0?(delta>0?0:rows.length-1):Math.max(0,Math.min(rows.length-1,base+delta))
    return jump(0,target)
  }
  const actions={
    backBlock:()=>jump(-1),
    forwardBlock:()=>jump(1),
    backLine:()=>moveLine(-1),
    forwardLine:()=>moveLine(1),
    settings:()=>changeSetting('settings'),
    readBlock:i=>Number.isInteger(i)?jump(i-index):undefined,
    detail:()=>jump(0,0),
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
  return {
    unfocus,resume,
    get column(){return column},
    finish(editor){
      printing=false
      liveEditor=undefined
      updateTitle()
      show(editor)
    },
    start(s,uri,source,notes,editor,edits){
      if(session && session!==s)close()
      unfocus()
      session=s
      dismissed=false
      const offsets=[0]
      for(let i=0;i<source.length;i++)if(source[i]==='\n')offsets.push(i+1)
      liveRow=-1
      column=editor.viewColumn
      printing=true
      browsing=false
      liveEditor=editor
      const pending=blocks(source,notes,edits).map(note=>({...note,uri,source}))
      return at=>{
        const prior=index
        while(pending.length && pending[0].at<=at){
          const item=pending.shift()
          item.title=titleOf(item)
          item.rows=rowsFor(item)
          entries.push(item)
          row=-1
          index=entries.length-1
          updateTitle()
          output.info('Explanation shown '+entries.length+' lines='+item.rows.length)
          liveRow=-1
        }
        const item=entries[index]
        if(!item || browsing || item.source!==source)return
        let next=liveRow
        while(next+1<item.rows.length && offsets[item.rows[next+1].line]<=at)next++
        if(prior!==index || next!==liveRow){
          liveRow=next
          if(prior!==index)show(liveEditor)
          else if(child && settings().get('liveLineNotes',true))floating(liveEditor,false)
        }
      }
    }
  }
}
module.exports={makeGuide}
