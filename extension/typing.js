const segmenter=new Intl.Segmenter('ru',{granularity:'grapheme'})
function* glyphs(text){
  for(const entry of segmenter.segment(text)) yield entry.segment
}

// Ranges are half-open offsets in the LF-normalized version of the file.
function shift(ranges,start,end,length){
  const next=[]
  const delta=length-(end-start)
  function add(a,b){
    if(a>=b) return
    const prev=next.at(-1)
    if(prev && prev[1]>=a) prev[1]=Math.max(prev[1],b)
    else next.push([a,b])
  }
  for(const [a,b] of ranges) add(a,Math.min(start,b))
  add(start,start+length)
  for(const [a,b] of ranges) add(Math.max(a,end)+delta,b+delta)
  return next
}
module.exports={glyphs,shift}
