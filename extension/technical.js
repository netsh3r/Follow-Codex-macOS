const {docLink}=require('./reading')

const js=/\.(?:[cm]?[jt]s|jsx|tsx)$/i
const rules=[
  [js,/\bnew\s+(?:(?:v|vscode)\.)?TestRunRequest\s*\(/,
    'TestRunRequest описывает запуск тестов. Аргумент include задаёт список TestItem, а profile передаёт профиль запуска. Если в include один элемент, запрос относится к выбранному тесту.',
    'https://code.visualstudio.com/api/extension-guides/testing', 'vscode'],
  [js,/\basync\s+function\b/,
    'Вызов async function возвращает промис. Внутри функции await позволяет дождаться следующего результата перед продолжением, а необработанное исключение отклоняет возвращённый промис.',
    'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/async_function'],
  [js,/\bObject\.entries\s*\(/,
    'Object.entries создаёт массив пар [ключ, значение] для собственных перечислимых свойств со строковыми ключами. Унаследованные, скрытые и символьные свойства в список не попадут.',
    'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/entries'],
  [js,/\bawait\s+/,
    'await приостанавливает текущую асинхронную функцию до завершения промиса. При отклонении промиса await выбрасывает причину отклонения в точке ожидания.',
    'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Operators/await'],
  [js,/\baddEventListener\s*\(/,
    'addEventListener регистрирует функцию на конкретной цели и типе события. Чтобы снять подписку, сохраните ссылку на функцию и используйте тот же тип события и режим capture.',
    'https://developer.mozilla.org/en-US/docs/Web/API/EventTarget/addEventListener'],
  [js,/\brequestAnimationFrame\s*\(/,
    'requestAnimationFrame планирует один вызов перед ближайшей отрисовкой. Для непрерывного движения следующий кадр запрашивают отдельно, а положение рассчитывают по времени кадра.',
    'https://developer.mozilla.org/en-US/docs/Web/API/Window/requestAnimationFrame'],
  [/\.pyw?$/i,/^\s*(?:async\s+)?with\s+/,
    'with передаёт вход в блок и завершение работы менеджеру контекста. Например, открытый этим способом файл закрывается при выходе из блока, в том числе при исключении.',
    'https://docs.python.org/3/reference/compound_stmts.html#the-with-statement'],
  [/\.css$/i,/\bminmax\s*\(/,
    'minmax задаёт нижнюю и верхнюю границы размера дорожки CSS Grid. В пределах этих границ браузер распределяет место между дорожками в зависимости от размера сетки и её содержимого.',
    'https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/minmax']
]

const blockCache = new WeakMap()

function rulesAt(applicable, row){
  const code = row?.code?.trim()
  if(!code || /^(?:\/\/|#|\/\*|\*)/.test(code)){
    return []
  }
  return applicable.filter(([, syntax]) => syntax.test(code))
}

function describeSteps(item){
  const seen = new Set([item.what?.trim(), item.why?.trim()])
  const steps = []
  let remaining = 650
  for(const [what, why] of item.details ?? []){
    for(const raw of [what, why]){
      const text = raw.trim()
      if(!text || seen.has(text)) continue
      const sentence = /[.!?…]$/.test(text) ? text : text + '.'
      if(sentence.length > remaining) continue
      seen.add(text)
      steps.push(sentence)
      remaining -= sentence.length + 1
    }
  }
  return steps.join(' ')
}

function inspectBlock(item){
  const file = item.uri?.fsPath ?? item.file ?? ''
  const usesVSCode = /(?:\brequire\s*\(\s*|\bfrom\s*)['"]vscode['"]/.test(item.source ?? '')
  const applicable = rules.filter(([language, , , , dependency]) => language.test(file) && (!dependency || usesVSCode))
  const rows = item.rows ?? []
  const matched = new Set(rows.flatMap(row => rulesAt(applicable, row)))
  return {
    applicable,
    recognized: applicable.filter(rule => matched.has(rule)),
    steps: describeSteps(item),
    urls: [...(item.details ?? []).map(detail => detail[3]), ...rows.map(row => row.url)],
  }
}

function technicalFor(item, row){
  let block = blockCache.get(item)
  if(!block){
    block = inspectBlock(item)
    blockCache.set(item, block)
  }
  const focused = rulesAt(block.applicable, row)
  const recognized = [...new Set([...focused, ...block.recognized])]
  const authored = item.technical
  const main = authored?.detail || block.steps
  const facts = recognized.slice(0, 3).map(rule => rule[2])
  const details = [main, ...facts].filter(Boolean)
  const urls = [...(authored?.docs ?? []), row?.url, ...recognized.map(rule => rule[3]), ...block.urls]
  const docs = [...new Set(urls.map(docLink).filter(Boolean))].slice(0, 4)
  return details.length || docs.length ? {details, docs} : null
}

module.exports={technicalFor}
