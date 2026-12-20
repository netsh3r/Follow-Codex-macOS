ObjC.import('Cocoa')
const app=$.NSApplication.sharedApplication
const input=$.NSFileHandle.fileHandleWithStandardInput, output=$.NSFileHandle.fileHandleWithStandardOutput
let panel, target, scroll, body, buttons={}, keys=[]
let pending='', state=null, expanded=false
let shownPlayback
let renderedContent
const width=416, inset=20
let readingHeight=0
function send(key){output.writeData($(key+'\n').dataUsingEncoding($.NSUTF8StringEncoding))}
function button(key,label,x,y,w,symbol){
  const b=$.NSButton.alloc.initWithFrame($.NSMakeRect(x,y,w,34))
  b.title=label;b.bezelStyle=1;b.target=target;b.action='clicked:'
  if(symbol){
    b.image=$.NSImage.imageWithSystemSymbolNameAccessibilityDescription(symbol,label)
    b.imagePosition=$.NSImageOnly;b.bordered=false
    b.toolTip=label;b.setAccessibilityLabel(label)
  }
  b.tag=keys.push(key)-1;buttons[key]=b
  panel.contentView.addSubview(b)
}
function fitPanel(n){
  const controls=expanded?142:58
  const textWidth=width-2*inset
  body.layoutManager.ensureLayoutForTextContainer(body.textContainer)
  const height=Math.ceil(body.layoutManager.usedRectForTextContainer(body.textContainer).size.height)+2
  const screen=panel.screen.visibleFrame
  const frame=panel.frame, top=frame.origin.y+frame.size.height
  const limit=Math.min(480,screen.size.height-controls-90)
  readingHeight = n.expandedDetails && !n.done ? Math.max(height, readingHeight) : height
  const visible=Math.min(readingHeight,limit)
  panel.setContentSize($.NSMakeSize(width,visible+controls+14))
  panel.setFrameTopLeftPoint($.NSMakePoint(frame.origin.x,Math.max(top,screen.origin.y+panel.frame.size.height+8)))
  scroll.setFrame($.NSMakeRect(inset,controls,textWidth,visible))
  body.setFrameSize($.NSMakeSize(textWidth,Math.max(height,visible)))
}
function addParagraph(text, content, size, bold, gap, color, mono = false, block = {}){
  if(!content.length) return
  if(Number(text.length)) text.mutableString.appendString($('\n'))
  const paragraph = $.NSMutableAttributedString.alloc.init
  const runs = block.marker
    ? [{text: block.marker + '  '}, ...content]
    : content
  const style = $.NSMutableParagraphStyle.alloc.init
  style.lineSpacing = 2
  style.paragraphSpacingBefore = gap
  const indent = Math.min(block.indent ?? 0, 4) * 13
  style.firstLineHeadIndent = indent
  style.headIndent = indent + (block.marker ? 18 : 0)
  if(mono || runs.length === 1 && runs[0].code){
    style.lineBreakMode = $.NSLineBreakByCharWrapping
  }
  for(const run of runs){
    if(!run.text) continue
    const start = Number(paragraph.length)
    paragraph.mutableString.appendString($(run.text))
    const range = $.NSMakeRange(start, Number(paragraph.length) - start)
    const weight = bold || run.bold ? $.NSFontWeightSemibold : $.NSFontWeightRegular
    const fixedWidth = mono || run.code
    let font = fixedWidth
      ? $.NSFont.monospacedSystemFontOfSizeWeight(size, weight)
      : $.NSFont.systemFontOfSizeWeight(size, weight)
    if(run.italic || block.quoted){
      const italic = $.NSFontManager.sharedFontManager.convertFontToHaveTrait(font, $.NSItalicFontMask)
      if(italic) font = italic
    }
    paragraph.addAttributeValueRange($.NSFontAttributeName, font, range)
    const ink = run.url ? $.NSColor.linkColor : color || $.NSColor.labelColor
    paragraph.addAttributeValueRange($.NSForegroundColorAttributeName, ink, range)
    if(run.url){
      paragraph.addAttributeValueRange($.NSLinkAttributeName, $.NSURL.URLWithString(run.url), range)
    }
    if(run.strike) paragraph.addAttributeValueRange($.NSStrikethroughStyleAttributeName, $(1), range)
  }
  paragraph.addAttributeValueRange($.NSParagraphStyleAttributeName, style, $.NSMakeRange(0, paragraph.length))
  text.appendAttributedString(paragraph)
}

function render(){
  const n=state
  if(!n || n.hide){
    panel.orderOut(null)
    shownPlayback = undefined
    readingHeight = 0
    renderedContent = undefined
    return
  }
  panel.appearance=$.NSAppearance.appearanceNamed(n.light?'NSAppearanceNameAqua':'NSAppearanceNameDarkAqua')
  const text=$.NSMutableAttributedString.alloc.init
  function paragraph(value,size,bold,gap,color,mono=false){
    if(value) addParagraph(text, [{text: value}], size, bold, gap, color, mono)
  }
  function rich(rows, size, gap, color, bold = false){
    for(const [index, row] of rows.entries()){
      const heading = row.kind === 'heading'
      const spacing = index === 0 ? gap : (row.marker ? 3 : 6)
      addParagraph(text, row.runs, heading ? size + 1 : size, bold || heading, spacing, color, false, row)
    }
  }
  const secondary=$.NSColor.colorWithSRGBRedGreenBlueAlpha(...(n.light?[0.33,0.34,0.37,1]:[0.73,0.74,0.77,1]))
  paragraph(n.meta,12,false,0,secondary)
  paragraph(n.title,20,true,5)
  rich(n.what, 15, 11)
  if(n.goal.length){
    paragraph('Цель', 12, true, 12, secondary)
    rich(n.goal, 14, 4)
  }
  rich(n.reason, 14, 10, secondary)
  paragraph(n.lineMeta,13,true,18,$.NSColor.linkColor)
  paragraph(n.lineCode,13,false,6,$.NSColor.labelColor,true)
  rich(n.lineWhat, 15, 5, undefined, true)
  rich(n.lineWhy, 14, 5, secondary)
  rich(n.hint, 13, 8, secondary)
  if(n.technical?.length){
    paragraph('Технический разбор',13,true,14)
    rich(n.technical, 13, 5)
    if(n.docLabels?.length)paragraph('Документация · '+n.docLabels.join(' · '),12,false,7,secondary)
  }
  const content = [n.playbackId, n.meta, n.expandedDetails].join('|')
  body.textStorage.setAttributedString(text)
  if(content !== renderedContent){
    body.scrollRangeToVisible($.NSMakeRange(0,0))
    renderedContent = content
  }
  fitPanel(n)
  buttons.prev.enabled=!!n.prev;buttons.next.enabled=!!n.next
  const previousLabel = n.rows ? 'Предыдущая строка' : 'Предыдущий блок'
  const nextLabel = n.rows ? 'Следующая строка' : 'Следующий блок'
  buttons.prev.toolTip = previousLabel
  buttons.next.toolTip = nextLabel
  buttons.prev.setAccessibilityLabel(previousLabel)
  buttons.next.setAccessibilityLabel(nextLabel)
  buttons.detail.enabled = !!n.detail
  const detailTitle = $.NSMutableAttributedString.alloc.init
  const detailLabel = n.expandedDetails ? 'Свернуть' : 'Подробнее'
  buttons.detail.setAccessibilityLabel(detailLabel)
  detailTitle.mutableString.appendString($(detailLabel))
  const detailInk = buttons.detail.enabled ? $.NSColor.labelColor : secondary
  detailTitle.addAttributeValueRange($.NSForegroundColorAttributeName,detailInk,$.NSMakeRange(0,detailTitle.length))
  buttons.detail.attributedTitle = detailTitle
  const detailFill = n.light ? [0.90,0.91,0.93,1] : [0.20,0.20,0.22,1]
  buttons.detail.layer.backgroundColor = $.NSColor.colorWithSRGBRedGreenBlueAlpha(...detailFill).CGColor
  buttons.doc.hidden=!n.doc
  buttons.doc.toolTip=n.docLabels?.length?n.docLabels.join('\n'):'Открыть документацию'
  buttons.done.title=n.live?'К печати':'Готово'
  buttons.done.hidden=!(n.live||n.done)
  for(const key of ['slower','speed','faster','lines','settings','code','technical'])buttons[key].hidden=!expanded
  buttons.speed.stringValue=n.speed
  buttons.lines.title=n.autoLines?'✓ Строки':'Строки'
  buttons.code.title=n.showCode?'✓ Код строки':'Код строки'
  buttons.technical.title=n.showTechnical?'✓ Технический разбор':'Технический разбор'
  if(!panel.isVisible){
    panel.orderFrontRegardless
  }
  if(panel.isVisible && n.playbackId !== shownPlayback){
    shownPlayback = n.playbackId
    send('shown ' + shownPlayback)
  }
}
ObjC.registerSubclass({
  name:'FollowTarget',superclass:'NSObject',methods:{
    'clicked:':{types:['void',['id']],implementation:function(sender){
      let key=keys[sender.tag]
      if(key==='options'){expanded=!expanded;render();return}
      if(key==='done' && state.live)key='live'
      send(key + ' ' + state.playbackId)
    }},
    'windowShouldClose:':{types:['bool',['id']],implementation:function(win){
      win.orderOut(null)
      if(state) send('dismiss ' + state.playbackId)
      return false
    }},
    'receive:':{types:['void',['id']],implementation:function(notification){
      try{
        const data=input.availableData
        if(Number(data.length)===0){app.terminate(null);return}
        pending+=ObjC.unwrap($.NSString.alloc.initWithDataEncoding(data,$.NSUTF8StringEncoding))
        input.waitForDataInBackgroundAndNotify
        const lines=pending.split('\n');pending=lines.pop()
        if(lines.length){state=JSON.parse(lines.pop());render()}
      }catch(error){app.terminate(null)}
    }}
  }})
function run(){
  app.setActivationPolicy(1)
  target=$.FollowTarget.alloc.init
  const screen=$.NSScreen.mainScreen.visibleFrame
  const rect=$.NSMakeRect(screen.origin.x+screen.size.width-width-20,screen.origin.y+screen.size.height-280,width,220)
  panel=$.NSPanel.alloc.initWithContentRectStyleMaskBackingDefer(rect,1|2|128,2,false)
  panel.titlebarAppearsTransparent=true
  panel.title='Пояснения Codex';panel.delegate=target;panel.releasedWhenClosed=false
  panel.floatingPanel=true;panel.hidesOnDeactivate=false;panel.level=$.NSFloatingWindowLevel
  const textWidth=width-inset*2
  scroll=$.NSScrollView.alloc.initWithFrame($.NSMakeRect(inset,58,textWidth,148))
  scroll.drawsBackground=false;scroll.hasVerticalScroller=true;scroll.autohidesScrollers=true
  body=$.NSTextView.alloc.initWithFrame($.NSMakeRect(0,0,textWidth,148))
  body.editable=false;body.selectable=true;body.drawsBackground=false
  body.textContainerInset=$.NSMakeSize(0,0)
  body.textContainer.lineFragmentPadding=0
  body.verticallyResizable=true;body.autoresizingMask=2;body.textContainer.widthTracksTextView=true
  scroll.documentView=body;panel.contentView.addSubview(scroll)
  button('prev','Назад',8,12,36,'chevron.left')
  button('next','Вперёд',46,12,36,'chevron.right')
  button('detail','Подробнее',88,12,112)
  buttons.detail.bordered = false
  buttons.detail.wantsLayer = true
  buttons.detail.layer.cornerRadius = 9
  button('doc','Документация',202,12,34,'book')
  button('history','История изменений',236,12,34,'clock.arrow.circlepath')
  button('options','Настройки показа',270,12,36,'slider.horizontal.3')
  // Return remains available to the VS Code command palette.
  button('done','Готово',310,12,92)
  buttons.done.bordered=false;buttons.done.wantsLayer=true
  buttons.done.layer.cornerRadius=17
  buttons.done.layer.backgroundColor=$.NSColor.colorWithSRGBRedGreenBlueAlpha(0.06,0.36,0.78,1).CGColor
  buttons.done.contentTintColor=$.NSColor.whiteColor
  button('slower','Медленнее',8,54,36,'minus')
  buttons.speed=$.NSTextField.labelWithString(' ')
  buttons.speed.setFrame($.NSMakeRect(46,61,96,19))
  buttons.speed.alignment=$.NSTextAlignmentCenter
  panel.contentView.addSubview(buttons.speed)
  button('faster','Быстрее',144,54,36,'plus')
  button('lines','Строки',187,54,104)
  button('settings','В VS Code',300,54,102)
  button('code','Код строки',12,96,184)
  button('technical','Технический разбор',208,96,194)
  $.NSNotificationCenter.defaultCenter.addObserverSelectorNameObject(target,'receive:',$.NSFileHandleDataAvailableNotification,input)
  input.waitForDataInBackgroundAndNotify
  app.run
}
