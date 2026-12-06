// Checks that the segments of shared/veneer-map.mjs cover the rewrite, and that each "same"
// segment has the same text in the rewrite and in the source.
import { readFileSync } from 'node:fs'
import { rewrite } from './veneer-map.mjs'
let failures = 0
for (const file of process.argv.slice(2)) {
  const source = readFileSync(file, 'utf8')
  const r = rewrite(source, file)
  if (!r) { console.log(`${file}: no change`); continue }
  let at = 0
  for (const seg of r.segments) {
    if (seg.g !== at) { failures++; console.log(`${file}: gap at ${at}..${seg.g}`) }
    at = seg.g + seg.gLength
    if (seg.same && r.code.slice(seg.g, seg.g + seg.gLength) !== source.slice(seg.s, seg.s + seg.sLength)) { failures++; console.log('text differs', seg) }
  }
  if (at !== r.code.length) { failures++; console.log(`${file}: end ${at} != ${r.code.length}`) }
  const changed = r.segments.filter(s => !s.same).map(s => `${JSON.stringify(source.slice(s.s, s.s + s.sLength))} -> ${JSON.stringify(r.code.slice(s.g, s.g + s.gLength))}`)
  console.log(`${file}: ${r.segments.length} segments; edits:`, changed.join(' | '))
}
process.exit(failures ? 1 : 0)
