// Generates the PWA PNG icons from the GudzzOS Glass G logo mark at build time,
// so no binary icons live in git. Runs automatically via `prebuild`.
import { Resvg } from '@resvg/resvg-js'
import { writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const publicDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'public')
const G = '<path d="M26.8 14.3a9.2 9.2 0 1 0 1.4 9.6h-7.1v-5.1h12.2v2.7c0 7.5-5.4 12.6-13 12.6a14.2 14.2 0 1 1 10.4-24l-3.9 4.2Z" fill="#ffffff" transform="translate(-.5 -1.2) scale(.9)"/>'
const glass = '<rect x="6.5" y="6.5" width="27" height="27" rx="8.5" fill="none" stroke="#737373" stroke-width="1.1"/><rect x="9.5" y="9.5" width="21" height="21" rx="6.5" fill="none" stroke="#525252" stroke-width=".8"/>'
const rounded = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect x="2.5" y="2.5" width="35" height="35" rx="11" fill="#262626"/>${glass}${G}</svg>`
const fullBleed = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40"><rect width="40" height="40" fill="#262626"/><g transform="translate(4 4) scale(.8)">${glass}${G}</g></svg>`

for (const [name, svg, size] of [
  ['icon-192.png', rounded, 192],
  ['icon-512.png', rounded, 512],
  ['icon-maskable-512.png', fullBleed, 512],
  ['apple-touch-icon.png', fullBleed, 180],
]) {
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng()
  writeFileSync(join(publicDir, name), png)
  console.log('generated', name)
}
