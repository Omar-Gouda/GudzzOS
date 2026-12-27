// Copies the on-device OCR engine into public/ocr at build time so card
// scanning does not depend on a CDN. Generated files are gitignored.
import { copyFileSync, mkdirSync, readdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..')
const out = join(root, 'public', 'ocr')
mkdirSync(out, { recursive: true })

copyFileSync(join(root, 'node_modules/tesseract.js/dist/worker.min.js'), join(out, 'worker.min.js'))
for (const name of readdirSync(join(root, 'node_modules/tesseract.js-core'))) {
  if (name.startsWith('tesseract-core') && (name.endsWith('.wasm') || name.endsWith('.wasm.js'))) {
    copyFileSync(join(root, 'node_modules/tesseract.js-core', name), join(out, name))
  }
}
copyFileSync(
  join(root, 'node_modules/@tesseract.js-data/eng/4.0.0_best_int/eng.traineddata.gz'),
  join(out, 'eng.traineddata.gz'),
)
console.log('copied OCR assets to public/ocr')
