const {docLink}=require('./reading')

const js=/\.(?:[cm]?[jt]s|jsx|tsx)$/i
const rules=[
  [js,/\bObject\.entries\s*\(/,
    'Object.entries создаёт массив пар [ключ, значение] для собственных перечислимых свойств со строковыми ключами. Унаследованные, скрытые и символьные свойства в список не попадут.',
    'https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Global_Objects/Object/entries'],
  [js,/\bawait\s+/,
    'await приостанавливает текущую асинхронную функцию до расчёта промиса. При отклонении промиса выполнение продолжится как при исключении в этой точке.',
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

function technicalFor(item,row){
  const file=item.uri?.fsPath??item.file??''
  const code=row?.code?.trim()??''
  const rule=/^(?:\/\/|#|\/\*|\*)/.test(code)?undefined:rules.find(([language,syntax])=>language.test(file)&&syntax.test(code))
  const authored=item.technical
  const details=[...new Set([authored?.detail,rule?.[2]].filter(Boolean))]
  const urls=[row?.url,rule?.[3],...(authored?.docs??[])]
  const docs=[...new Set(urls.map(docLink).filter(Boolean))]
  return {details:details.length?details:['Для этой правки пока доступно только краткое пояснение.'],docs}
}

module.exports={technicalFor}
