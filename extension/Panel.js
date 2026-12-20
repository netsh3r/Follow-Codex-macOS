ObjC.import('Cocoa')
const app=$.NSApplication.sharedApplication
const input=$.NSFileHandle.fileHandleWithStandardInput, output=$.NSFileHandle.fileHandleWithStandardOutput
let panel, target, scroll, body, buttons={}, keys=[]
let pending='', state=null, expanded=false, shown=false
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
  const controls=expanded?100:58
  const textWidth=width-2*inset
  body.layoutManager.ensureLayoutForTextContainer(body.textContainer)
  const height=Math.ceil(body.layoutManager.usedRectForTextContainer(body.textContainer).size.height)+2
  const screen=panel.screen.visibleFrame
  const frame=panel.frame, top=frame.origin.y+frame.size.height
  const limit=Math.min(480,screen.size.height-controls-90)
  readingHeight=n.done||n.rows?height:Math.max(height,readingHeight)
  const visible=Math.min(readingHeight,limit)
  panel.setContentSize($.NSMakeSize(width,visible+controls+14))
  panel.setFrameTopLeftPoint($.NSMakePoint(frame.origin.x,Math.max(top,screen.origin.y+panel.frame.size.height+8)))
  scroll.setFrame($.NSMakeRect(inset,controls,textWidth,visible))
  body.setFrameSize($.NSMakeSize(textWidth,Math.max(height,visible)))
}
function render(){
  const n=state
  if(!n || n.hide){panel.orderOut(null);return}
  panel.appearance=$.NSAppearance.appearanceNamed(n.light?'NSAppearanceNameAqua':'NSAppearanceNameDarkAqua')
  const text=$.NSMutableAttributedString.alloc.init
  function paragraph(value,size,bold,gap,color){
    if(!value)return
    const font=bold?$.NSFont.boldSystemFontOfSize(size):$.NSFont.systemFontOfSize(size)
    const s=$.NSMutableAttributedString.alloc.init
    if(Number(text.length))text.mutableString.appendString($('\n'))
    s.mutableString.appendString($(value))
    const range=$.NSMakeRange(0,s.length)
    const style=$.NSMutableParagraphStyle.alloc.init
    style.lineSpacing=2;style.paragraphSpacingBefore=gap
    s.addAttributeValueRange($.NSParagraphStyleAttributeName,style,range)
    s.addAttributeValueRange($.NSFontAttributeName,font,range)
    s.addAttributeValueRange($.NSForegroundColorAttributeName,color||$.NSColor.labelColor,range)
    text.appendAttributedString(s)
  }
  const secondary=$.NSColor.colorWithSRGBRedGreenBlueAlpha(...(n.light?[0.33,0.34,0.37,1]:[0.73,0.74,0.77,1]))
  paragraph(n.meta,12,false,0,secondary)
  paragraph(n.title,20,true,5)
  paragraph(n.what,15,false,12);paragraph(n.why,14,false,6,secondary)
  paragraph(n.lineMeta,13,true,18,$.NSColor.linkColor)
  paragraph(n.lineWhat,15,true,5);paragraph(n.lineWhy,14,false,5,secondary)
  paragraph(n.hint,13,false,8,secondary)
  body.textStorage.setAttributedString(text);body.scrollRangeToVisible($.NSMakeRange(0,0))
  fitPanel(n)
  buttons.prev.enabled=!!n.prev;buttons.next.enabled=!!n.next
  buttons.detail.enabled=!!(n.rows||n.detail)
  buttons.detail.title=n.rows?'К блоку':'Подробнее'
  buttons.doc.hidden=!n.doc
  buttons.done.title=n.live?'К печати':'Готово'
  buttons.done.hidden=!(n.live||n.done)
  for(const key of ['slower','speed','faster','lines','settings'])buttons[key].hidden=!expanded
  buttons.speed.stringValue=n.speed
  buttons.lines.title=n.autoLines?'✓ Строки':'Строки'
  if(!panel.isVisible)panel.orderFrontRegardless
  if(!shown){shown=true;send('shown')}
}
ObjC.registerSubclass({
  name:'FollowTarget',superclass:'NSObject',methods:{
    'clicked:':{types:['void',['id']],implementation:function(sender){
      let key=keys[sender.tag]
      if(key==='options'){expanded=!expanded;render();return}
      if(key==='detail'&&state.rows)key='block'
      if(key==='done' && state.live)key='live'
      if(key==='done'){
        panel.orderOut(null)
        send('done')
        app.terminate(null)
        return
      }
      send(key)
    }},
    'windowShouldClose:':{types:['bool',['id']],implementation:function(win){
      send('dismiss');win.orderOut(null);return false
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
  button('doc','Документация',206,12,36,'book')
  button('options','Настройки показа',256,12,40,'slider.horizontal.3')
  button('done','Готово',304,12,98)
  buttons.done.bordered=false;buttons.done.wantsLayer=true
  buttons.done.layer.cornerRadius=17
  buttons.done.layer.backgroundColor=$.NSColor.colorWithSRGBRedGreenBlueAlpha(0.06,0.36,0.78,1).CGColor
  buttons.done.contentTintColor=$.NSColor.whiteColor
  buttons.done.keyEquivalent='\r'
  button('slower','Медленнее',8,54,36,'minus')
  buttons.speed=$.NSTextField.labelWithString(' ')
  buttons.speed.setFrame($.NSMakeRect(46,61,96,19))
  buttons.speed.alignment=$.NSTextAlignmentCenter
  panel.contentView.addSubview(buttons.speed)
  button('faster','Быстрее',144,54,36,'plus')
  button('lines','Строки',187,54,104)
  button('settings','В VS Code',300,54,102)
  $.NSNotificationCenter.defaultCenter.addObserverSelectorNameObject(target,'receive:',$.NSFileHandleDataAvailableNotification,input)
  input.waitForDataInBackgroundAndNotify
  app.run
}
