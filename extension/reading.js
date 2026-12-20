const hosts=new Set(['developer.mozilla.org','learn.microsoft.com','code.visualstudio.com',
  'react.dev','www.typescriptlang.org','nodejs.org','docs.python.org','www.postgresql.org',
  'redux.js.org','redux-toolkit.js.org','developer.chrome.com','www.w3.org','web.dev','developer.apple.com'])

function docLink(s){
  if(typeof s!=='string' || /[\s()[\]<>\\]/.test(s)) return ''
  try{
    const u=new URL(s)
    if(u.protocol!=='https:' || !hosts.has(u.hostname) || u.username || u.password || u.port) return ''
    return u.href
  }catch{return ''}
}

function placement(start,end,top,bottom,needed,above=true){
  const before=start-top,after=bottom-end
  if(above && before>=needed+1) return 'above'
  if(!above && after>=needed+1) return 'below'
  if(before<4 && end-top<5 && after>=needed+1) return 'below'
  if(after<4 && bottom-start<5 && before>=needed+1) return 'above'
  return 'inline'
}

function titleOf(item, action = item.what){
  if(item.title) return item.title
  const label = action.split(/[.!?]/)[0].trim()
  if(label.length<=54 && /[А-Яа-яЁё]/.test(label)) return label
  if(item.name.startsWith('@media')) return 'Адаптация под размер экрана'
  if(item.name.startsWith('<')) return 'Разметка страницы'
  if(item.name.startsWith('.')) return 'Оформление элемента'
  return 'Изменение кода'
}

function fallback(code,item){
  const s=code.trim()
  if(/^[}\]);,]+$/.test(s))return ['Завершает вложенный блок.', 'Проверь, какие инструкции остаются за его пределами.']
  if(s.startsWith('return '))return ['Возвращает результат и завершает выполнение функции.', 'Проверь, какой код получает это значение.']
  if(/^if\s*\(/.test(s))return ['Проверяет условие перед выполнением действия.', 'Сравни оба случая, когда условие истинно и когда ложно.']
  if(/^(?:const|let|var) /.test(s))return ['Задаёт значение для '+s.split(/\s+/)[1]+'.',item.why]
  if(/^function /.test(s))return ['Объявляет функцию '+s.slice(9).split('(')[0]+'.',item.why]
  if(s.includes('addEventListener('))return ['Подключает обработчик события.',item.why,'Проверь, не дублируется ли подписка при повторном вызове.','https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener']
  if(s.includes('requestAnimationFrame('))return ['Планирует отрисовку следующего кадра.',item.why,'Проверь работу после паузы.','https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame']
  return [item.what,item.why,'Для этой строки доступно только пояснение всего блока.']
}

function rowsFor(item){
  const lines=item.source.split('\n')
  const rows=[]
  for(const [start,end] of item.spans??[[item.line,item.end]]){
    for(let line=start;line<=end && line<lines.length;line++){
      const code=lines[line]
      if(!code.trim() || line===rows.at(-1)?.line) continue
      rows.push({line,code})
    }
  }
  const exact=rows.length===item.details?.length
  return rows.map(({line,code},i)=>{
    const [what,why,hint,url]=exact?item.details[i]:fallback(code,item)
    return {line,code,what,why,hint,url:docLink(url)}
  })
}
module.exports={docLink,rowsFor,placement,titleOf}
