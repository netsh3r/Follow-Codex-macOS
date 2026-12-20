const {Marked} = require('./vendor/marked.cjs')
const {docLink} = require('./reading')

function escapeHtml(value){
  return value.replace(/[&<>"']/g, character => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  })[character])
}

// Keep content from session logs inert, including images and command links.
const markdown = new Marked({
  renderer: {
    html(token){return escapeHtml(token.text)},
    image(token){return escapeHtml(token.text)},
    link(token){
      const url = docLink(token.href)
      const label = this.parser.parseInline(token.tokens)
      if(!url){
        return label
      }
      return '<a href="' + escapeHtml(url) + '">' + label + '</a>'
    },
  },
})

function plainText(value){
  const entities = {amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: '\u00a0'}
  return value.replace(/\n/g, ' ').replace(/&(#x[\da-f]+|#\d+|amp|lt|gt|quot|apos|nbsp);/gi, (original, entity) => {
    if(entity[0] !== '#'){
      return entities[entity.toLowerCase()]
    }
    const hexadecimal = entity[1].toLowerCase() === 'x'
    const point = Number.parseInt(entity.slice(hexadecimal ? 2 : 1), hexadecimal ? 16 : 10)
    const inRange = point > 0 && point <= 0x10ffff
    const surrogate = point >= 0xd800 && point <= 0xdfff
    return inRange && !surrogate ? String.fromCodePoint(point) : original
  })
}

function inlineRuns(tokens, style = {}){
  const flags = {strong: 'bold', em: 'italic', del: 'strike'}
  return tokens.flatMap(token => {
    const flag = flags[token.type]
    if(flag){
      return inlineRuns(token.tokens, {...style, [flag]: true})
    }
    if(token.type === 'link'){
      const url = docLink(token.href)
      return inlineRuns(token.tokens, {...style, url})
    }
    if(token.type === 'br') return [{...style, text: '\n'}]
    if(token.type === 'codespan') return [{...style, text: token.text, code: true}]
    if(token.type === 'text' && token.tokens) return inlineRuns(token.tokens, style)
    return [{...style, text: plainText(token.text ?? token.raw ?? '')}]
  })
}

function paragraphRows(tokens, indent = 0, quoted = false, marker = ''){
  const rows = []
  for(const token of tokens){
    if(token.type === 'space') continue
    if(token.type === 'list'){
      for(const [index, item] of token.items.entries()){
        const bullet = token.ordered ? (token.start + index) + '.' : '•'
        rows.push(...paragraphRows(item.tokens, indent + 1, quoted, bullet))
      }
    }else if(token.type === 'blockquote'){
      rows.push(...paragraphRows(token.tokens, indent + 1, true, marker))
    }else if(token.type === 'table'){
      for(const [index, cells] of [token.header, ...token.rows].entries()){
        const runs = cells.flatMap((cell, index) => [...(index ? [{text: '  ·  '}] : []), ...inlineRuns(cell.tokens)])
        rows.push({kind: index ? 'text' : 'heading', indent, quoted, marker, runs})
      }
    }else{
      const code = token.type === 'code'
      const kind = token.type === 'heading' ? 'heading' : 'text'
      const runs = code ? [{text: token.text, code: true}] : inlineRuns(token.tokens ?? [token])
      rows.push({kind, indent, quoted, marker, runs})
    }
    marker = ''
  }
  return rows
}

function formatExplanation(value){
  const source = value?.trim()
  if(!source) return {html: '', rows: [], docs: []}
  try{
    const tokens = markdown.lexer(source)
    const rows = paragraphRows(tokens)
    const docs = [...new Set(rows.flatMap(row => row.runs.map(run => run.url)).filter(Boolean))]
    return {html: markdown.parser(tokens), rows, docs}
  }catch{
    return {html: '<p>' + escapeHtml(source) + '</p>', rows: [{runs: [{text: source}]}], docs: []}
  }
}

module.exports = {formatExplanation}
