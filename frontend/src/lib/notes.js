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
