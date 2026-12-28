// Notes helpers: folders, safe Markdown rendering, formatting, voice languages.
// Note bodies stay Markdown in record.description (existing format), so old
// notes, wiki links, backup export/import and search keep working unchanged.

export const VOICE_LANGUAGES = [
  { value: 'ar-EG', label: 'العربية (Arabic)' },
  { value: 'en-US', label: 'English' },
  { value: 'ja-JP', label: '日本語 (Japanese)' },
  { value: 'de-DE', label: 'Deutsch (German)' },
  { value: 'it-IT', label: 'Italiano (Italian)' },
  { value: 'es-ES', label: 'Español (Spanish)' },
]
export const VOICE_LANGUAGE_KEY = 'gudzzos-voice-language'
export const NOTE_FOLDERS_KEY = 'gudzzos-note-folders'

export function voiceLanguage(value) {
  return VOICE_LANGUAGES.some(lang => lang.value === value) ? value : 'en-US'
}

/** A note's folder: details.folder wins, legacy category is the fallback. */
export function noteFolder(note) {
  return String(note?.details?.folder || note?.category || '').trim()
}

/** All folders: stored (possibly empty) folders plus any used by notes. */
export function noteFolders(notes = [], stored = []) {
  const names = new Map()
  for (const name of stored || []) {
    const clean = String(name || '').trim()
    if (clean) names.set(clean.toLowerCase(), clean)
  }
  for (const note of notes || []) {
    const folder = noteFolder(note)
    if (folder && !names.has(folder.toLowerCase())) names.set(folder.toLowerCase(), folder)
  }
  return [...names.values()].sort((a, b) => a.localeCompare(b))
}

export function folderCounts(notes = [], stored = []) {
  const counts = new Map(noteFolders(notes, stored).map(name => [name, 0]))
  let unfiled = 0
  for (const note of notes || []) {
    const folder = noteFolder(note)
    if (!folder) { unfiled += 1; continue }
    const key = [...counts.keys()].find(name => name.toLowerCase() === folder.toLowerCase()) || folder
    counts.set(key, (counts.get(key) || 0) + 1)
  }
  return { counts, unfiled, total: (notes || []).length }
}

export function notesInFolder(notes = [], folder) {
  if (!folder || folder === 'All') return notes
  if (folder === 'Unfiled') return notes.filter(note => !noteFolder(note))
  return notes.filter(note => noteFolder(note).toLowerCase() === String(folder).toLowerCase())
}

const escapeHtml = text => String(text ?? '')
  .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;').replace(/'/g, '&#39;')

function inlineHtml(text) {
  let html = escapeHtml(text)
  // Wiki links first so [[Title]] survives the link rule.
  html = html.replace(/\[\[([^\]]+)\]\]/g, '<span class="note-wiki-link">$1</span>')
  html = html.replace(/\[([^\]]+)\]\((https?:[^)\s]+)\)/g,
    '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
  html = html.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
  html = html.replace(/__([^_]+)__/g, '<strong>$1</strong>')
  html = html.replace(/(^|[^*])\*([^*\n]+)\*/g, '$1<em>$2</em>')
  html = html.replace(/~~([^~]+)~~/g, '<s>$1</s>')
  html = html.replace(/&lt;u&gt;(.+?)&lt;\/u&gt;/g, '<u>$1</u>')
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>')
  return html
}

/**
 * Render note Markdown to HTML. Input is escaped before any transform, so
 * raw HTML/scripts in a note can never execute.
 */
export function renderNoteHtml(markdown = '') {
  const lines = String(markdown || '').replace(/\r\n/g, '\n').split('\n')
  const out = []
  let list = null // 'ul' | 'ol' | 'check'
  const closeList = () => { if (list) { out.push(list === 'ol' ? '</ol>' : '</ul>'); list = null } }
  for (const raw of lines) {
    const line = raw.trimEnd()
    const check = line.match(/^\s*[-*]\s+\[( |x|X)\]\s+(.*)$/)
    const bullet = line.match(/^\s*[-*]\s+(.*)$/)
    const numbered = line.match(/^\s*\d+[.)]\s+(.*)$/)
    if (check) {
      if (list !== 'check') { closeList(); out.push('<ul class="note-checklist">'); list = 'check' }
      const done = check[1].toLowerCase() === 'x'
      out.push(`<li class="${done ? 'done' : ''}"><span class="note-check-box" aria-hidden="true">${done ? '✓' : ''}</span>${inlineHtml(check[2])}</li>`)
      continue
    }
    if (bullet) {
      if (list !== 'ul') { closeList(); out.push('<ul>'); list = 'ul' }
      out.push(`<li>${inlineHtml(bullet[1])}</li>`)
      continue
    }
    if (numbered) {
      if (list !== 'ol') { closeList(); out.push('<ol>'); list = 'ol' }
      out.push(`<li>${inlineHtml(numbered[1])}</li>`)
      continue
    }
    closeList()
    if (!line.trim()) continue
    const heading = line.match(/^(#{1,4})\s+(.*)$/)
    if (heading) { out.push(`<h${heading[1].length + 1}>${inlineHtml(heading[2])}</h${heading[1].length + 1}>`); continue }
    if (/^\s*(-{3,}|\*{3,}|_{3,})\s*$/.test(line)) { out.push('<hr>'); continue }
    const quote = line.match(/^\s*>\s?(.*)$/)
    if (quote) { out.push(`<blockquote>${inlineHtml(quote[1])}</blockquote>`); continue }
    out.push(`<p>${inlineHtml(line)}</p>`)
  }
  closeList()
  return out.join('\n')
}

/** Plain text of a note body, for excerpts and search. */
export function notePlainText(markdown = '') {
  return String(markdown || '')
    .replace(/\[\[([^\]]+)\]\]/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]+>/g, ' ')
    .replace(/[#>*`~_-]{1,3}/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

export function noteExcerpt(note, length = 160) {
  const text = notePlainText(note?.description || '')
  return text.length > length ? `${text.slice(0, length).trimEnd()}…` : text
}

/**
 * Apply a formatting action to a textarea value/selection.
 * Returns { text, start, end } with the new selection.
 */
export function applyNoteFormat(text, start, end, action) {
  const value = String(text || '')
  const sel = value.slice(start, end)
  const wrap = (before, after, placeholder) => {
    const inner = sel || placeholder
    const next = value.slice(0, start) + before + inner + after + value.slice(end)
    return { text: next, start: start + before.length, end: start + before.length + inner.length }
  }
  const linePrefix = prefix => {
    const lineStart = value.lastIndexOf('\n', Math.max(0, start - 1)) + 1
    const next = value.slice(0, lineStart) + prefix + value.slice(lineStart)
    return { text: next, start: start + prefix.length, end: end + prefix.length }
  }
  const block = snippet => {
    const needsBreak = start > 0 && !value.slice(0, start).endsWith('\n')
    const insert = `${needsBreak ? '\n' : ''}${snippet}\n`
    const next = value.slice(0, start) + insert + value.slice(end)
    const cursor = start + insert.length
    return { text: next, start: cursor, end: cursor }
  }
  switch (action) {
    case 'bold': return wrap('**', '**', 'bold text')
    case 'italic': return wrap('*', '*', 'italic text')
    case 'underline': return wrap('<u>', '</u>', 'underlined text')
    case 'strike': return wrap('~~', '~~', 'struck text')
    case 'code': return wrap('`', '`', 'code')
    case 'link': return wrap('[', '](https://)', sel || 'link text')
    case 'wiki': return wrap('[[', ']]', 'Note title')
    case 'h1': return linePrefix('# ')
    case 'h2': return linePrefix('## ')
    case 'h3': return linePrefix('### ')
    case 'bullet': return linePrefix('- ')
    case 'numbered': return linePrefix('1. ')
    case 'checklist': return linePrefix('- [ ] ')
    case 'quote': return linePrefix('> ')
    case 'divider': return block('---')
    default: return { text: value, start, end }
  }
}

/** Insert dictated/typed text at the cursor with sensible spacing. */
export function insertNoteText(text, start, end, insert) {
  const value = String(text || '')
  const clean = String(insert || '').trim()
  if (!clean) return { text: value, start, end }
  const before = value.slice(0, start)
  const after = value.slice(end)
  const lead = before && !/[\s\n]$/.test(before) ? ' ' : ''
  const trail = after && !/^[\s\n.,!?;:]/.test(after) ? ' ' : ''
  const next = before + lead + clean + trail + after
  const cursor = before.length + lead.length + clean.length
  return { text: next, start: cursor, end: cursor }
}

/* ---------- WYSIWYG editor: HTML <-> Markdown ---------- */

const decodeEntities = text => String(text || '')
  .replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, '&')

/** Tiny HTML tree parser for the editor's known tag set (no DOM needed). */
function parseHtmlTree(html) {
  const root = { tag: 'root', attrs: {}, children: [] }
  const stack = [root]
  const token = /<!--[\s\S]*?-->|<(\/?)([a-zA-Z][a-zA-Z0-9]*)((?:\s+[^<>]*?)?)(\/?)>|([^<]+)/g
  let match
  while ((match = token.exec(String(html || '')))) {
    if (match[5] !== undefined) {
      stack[stack.length - 1].children.push({ text: decodeEntities(match[5]) })
      continue
    }
    const [, closing, rawTag, rawAttrs, selfClose] = match
    if (!rawTag) continue
    const tag = rawTag.toLowerCase()
    if (closing) {
      for (let i = stack.length - 1; i > 0; i -= 1) {
        if (stack[i].tag === tag) { stack.length = i; break }
      }
      continue
    }
    const attrs = {}
    for (const attr of String(rawAttrs || '').matchAll(/([a-zA-Z-]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+)))?/g)) {
      attrs[attr[1].toLowerCase()] = decodeEntities(attr[2] ?? attr[3] ?? attr[4] ?? '')
    }
    const node = { tag, attrs, children: [] }
    stack[stack.length - 1].children.push(node)
    if (!selfClose && !['br', 'hr', 'img', 'input'].includes(tag)) stack.push(node)
  }
  return root
}

const ALLOWED_TAGS = new Set(['p', 'div', 'br', 'h1', 'h2', 'h3', 'h4', 'strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'code', 'a', 'ul', 'ol', 'li', 'blockquote', 'hr', 'span'])

/** Strip scripts, handlers and unknown tags/attrs from editor HTML. */
export function sanitizeNoteHtml(html) {
  const render = node => {
    if (node.text !== undefined) return escapeHtml(node.text)
    if (['script', 'style', 'iframe', 'object', 'embed', 'form'].includes(node.tag)) return ''
    const inner = node.children.map(render).join('')
    if (!ALLOWED_TAGS.has(node.tag)) return inner
    if (node.tag === 'br') return '<br>'
    if (node.tag === 'hr') return '<hr>'
    let attrs = ''
    if (node.tag === 'a' && /^https?:/i.test(node.attrs.href || '')) {
      attrs = ` href="${escapeHtml(node.attrs.href)}" target="_blank" rel="noreferrer"`
    }
    if ((node.tag === 'ul' || node.tag === 'li' || node.tag === 'span') && node.attrs.class) {
      const safe = node.attrs.class.split(/\s+/).filter(name =>
        ['note-checklist', 'done', 'note-check-box', 'note-wiki-link'].includes(name)).join(' ')
      if (safe) attrs += ` class="${safe}"`
    }
    if (node.tag === 'span' && (node.attrs.class || '').includes('note-check-box')) attrs += ' contenteditable="false"'
    return `<${node.tag}${attrs}>${inner}</${node.tag}>`
  }
  return parseHtmlTree(html).children.map(render).join('')
}

/** Markdown -> HTML for the contentEditable editor (headings at editor scale). */
export function editorHtmlFromMarkdown(markdown = '') {
  const html = renderNoteHtml(markdown)
    .replace(/<h5>/g, '<h4>').replace(/<\/h5>/g, '</h4>')
    .replace(/<h4>/g, '<h3>').replace(/<\/h4>/g, '</h3>')
    .replace(/<h3>/g, '<h2>').replace(/<\/h3>/g, '</h2>')
    .replace(/<h2>/g, '<h1>').replace(/<\/h2>/g, '</h1>')
    .replace(/class="note-check-box"/g, 'class="note-check-box" contenteditable="false"')
  return html || '<p><br></p>'
}

function inlineMarkdown(node) {
  if (node.text !== undefined) return node.text
  if (['script', 'style'].includes(node.tag)) return ''
  if (node.tag === 'br') return '\n'
  if (node.tag === 'span' && (node.attrs.class || '').includes('note-check-box')) return ''
  const inner = node.children.map(inlineMarkdown).join('')
  if (!inner.trim() && !['strong', 'b', 'em', 'i', 'u', 's', 'strike', 'del', 'code'].includes(node.tag)) return inner
  switch (node.tag) {
    case 'strong': case 'b': return `**${inner}**`
    case 'em': case 'i': return `*${inner}*`
    case 'u': return `<u>${inner}</u>`
    case 's': case 'strike': case 'del': return `~~${inner}~~`
    case 'code': return `\`${inner}\``
    case 'a': return /^https?:/i.test(node.attrs.href || '') ? `[${inner}](${node.attrs.href})` : inner
    case 'span': return (node.attrs.class || '').includes('note-wiki-link') ? `[[${inner}]]` : inner
    default: return inner
  }
}

function blockMarkdown(node, listType = null) {
  if (node.text !== undefined) return node.text.trim() ? [node.text.trim()] : []
  if (['script', 'style'].includes(node.tag)) return []
  const inline = () => node.children.map(inlineMarkdown).join('').trim()
  switch (node.tag) {
    case 'h1': return [`# ${inline()}`]
    case 'h2': return [`## ${inline()}`]
    case 'h3': return [`### ${inline()}`]
    case 'h4': return [`#### ${inline()}`]
    case 'hr': return ['---']
    case 'blockquote': {
      const inner = node.children.flatMap(child => blockMarkdown(child))
      const text = inner.length ? inner.join('\n') : inline()
      return [text.split('\n').map(line => `> ${line}`).join('\n')]
    }
    case 'ul': case 'ol': {
      const checklist = (node.attrs.class || '').includes('note-checklist')
      return node.children.filter(child => child.tag === 'li')
        .flatMap((li, index) => blockMarkdown(li, checklist ? 'check' : node.tag === 'ol' ? `ol${index + 1}` : 'ul'))
    }
    case 'li': {
      const done = (node.attrs.class || '').includes('done')
      const prefix = listType === 'check' ? `- [${done ? 'x' : ' '}] `
        : listType?.startsWith('ol') ? `${listType.slice(2)}. ` : '- '
      return [`${prefix}${inline()}`]
    }
    case 'p': case 'div': {
      const hasBlock = node.children.some(child =>
        ['p', 'div', 'ul', 'ol', 'h1', 'h2', 'h3', 'h4', 'blockquote', 'hr'].includes(child.tag))
      if (hasBlock) return node.children.flatMap(child => blockMarkdown(child))
      const text = inline()
      return text ? [text] : []
    }
    default: {
      const text = inlineMarkdown(node).trim()
      return text ? [text] : []
    }
  }
}

/** Editor HTML -> Markdown for storage in record.description. */
export function htmlToMarkdown(html = '') {
  const blocks = parseHtmlTree(sanitizeNoteHtml(html)).children
    .flatMap(node => blockMarkdown(node)).filter(block => block.trim())
  const isListLine = block => /^(- |\d+\. |> )/.test(block)
  return blocks.reduce((out, block) => {
    if (!out) return block
    return out + (isListLine(block) && isListLine(out.split('\n').at(-1)) ? '\n' : '\n\n') + block
  }, '').trim()
}

/* ---------- Resilient dictation (desktop Chrome ends sessions on pauses) ---------- */

/**
 * Dictation controller: auto-restarts recognition when the browser ends the
 * session (pause / no-speech) until the user explicitly stops. Only
 * permission denial or repeated network failures give up, with a message.
 */
export function createDictation({ Recognition, lang, onFinal, onInterim, onState, onError, setTimer = setTimeout, clearTimer = clearTimeout }) {
  let recognition = null
  let wanted = false
  let restarts = 0
  let networkFailures = 0
  let timer = null

  const scheduleRestart = () => {
    if (!wanted || timer) return
    restarts += 1
    if (restarts > 60) {
      wanted = false
      onState?.(false)
      onError?.('Voice input kept stopping. Tap the mic to try again.')
      return
    }
    const delay = Math.min(250 * restarts, 2000)
    timer = setTimer(() => { timer = null; if (wanted) launch() }, delay)
  }

  const launch = () => {
    recognition = new Recognition()
    recognition.lang = lang
    recognition.interimResults = true
    recognition.continuous = true
    recognition.onresult = event => {
      restarts = 0
      networkFailures = 0
      let interimText = ''
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i]
        if (result.isFinal) onFinal?.(result[0].transcript)
        else interimText += result[0].transcript
      }
      onInterim?.(interimText)
    }
    recognition.onerror = event => {
      if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
        wanted = false
        onState?.(false)
        onInterim?.('')
        onError?.('Microphone permission was denied. Allow it in the browser to dictate.')
      } else if (event.error === 'network') {
        networkFailures += 1
        if (networkFailures >= 5) {
          wanted = false
          onState?.(false)
          onInterim?.('')
          onError?.('Voice input lost its connection. Check your internet and tap the mic again.')
        }
        // otherwise onend will restart us
      }
      // 'no-speech' / 'aborted' / 'audio-capture' transients: onend restarts
    }
    recognition.onend = () => {
      onInterim?.('')
      if (wanted) scheduleRestart()
      else onState?.(false)
    }
    try {
      recognition.start()
      onState?.(true)
    } catch {
      scheduleRestart()
    }
  }

  return {
    start() {
      if (wanted) return
      wanted = true
      restarts = 0
      networkFailures = 0
      launch()
    },
    stop() {
      wanted = false
      if (timer) { clearTimer(timer); timer = null }
      onInterim?.('')
      onState?.(false)
      try { recognition?.stop() } catch { /* already stopped */ }
    },
    get listening() { return wanted },
  }
}
