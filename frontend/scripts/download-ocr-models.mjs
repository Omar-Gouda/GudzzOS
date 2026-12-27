import { mkdir, writeFile, access, copyFile, readdir } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'ocr-models')
const base = 'https://huggingface.co/snowfluke/ppu-paddle-ocr-models/resolve/main'
const files = [
  ['det.ort', `${base}/detection/ort/PP-OCRv6_tiny_det.ort`],
  ['rec.ort', `${base}/recognition/ort/PP-OCRv6_tiny_rec.ort`],
  ['dict.txt', `${base}/recognition/ppocrv6_tiny_dict.txt`],
]
await mkdir(root, { recursive: true })
for (const [name, url] of files) {
  const target = join(root, name)
  try { await access(target); continue } catch { /* download below */ }
  const response = await fetch(url)
  if (!response.ok) throw new Error(`OCR model download failed: ${name} ${response.status}`)
  await writeFile(target, Buffer.from(await response.arrayBuffer()))
}

// Self-host ONNX Runtime WASM so scanning needs no CDN at runtime.
const ortSource = join(dirname(fileURLToPath(import.meta.url)), '..', 'node_modules', 'onnxruntime-web', 'dist')
const ortTarget = join(dirname(fileURLToPath(import.meta.url)), '..', 'public', 'ort')
await mkdir(ortTarget, { recursive: true })
for (const name of await readdir(ortSource)) {
  if (name.startsWith('ort-wasm')) await copyFile(join(ortSource, name), join(ortTarget, name))
}
