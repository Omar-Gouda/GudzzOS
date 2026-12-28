import assert from 'node:assert/strict'
import test from 'node:test'
import {
  applyNoteFormat, folderCounts, insertNoteText, noteExcerpt, noteFolder,
  noteFolders, notesInFolder, renderNoteHtml, voiceLanguage, VOICE_LANGUAGES,
} from './notes.js'

test('folders come from stored list and legacy note categories', () => {
  const notes = [
    { title: 'A', category: 'Work' },
    { title: 'B', details: { folder: 'Ideas' } },
    { title: 'C' },
    { title: 'D', category: 'work' },
  ]
  assert.deepEqual(noteFolders(notes, ['Empty folder']), ['Empty folder', 'Ideas', 'Work'])
  const { counts, unfiled, total } = folderCounts(notes, ['Empty folder'])
  assert.equal(counts.get('Work'), 2)
  assert.equal(counts.get('Empty folder'), 0)
  assert.equal(unfiled, 1)
  assert.equal(total, 4)
  assert.equal(notesInFolder(notes, 'Work').length, 2)
  assert.equal(notesInFolder(notes, 'Unfiled').length, 1)
  assert.equal(noteFolder({ category: 'Old', details: { folder: 'New' } }), 'New')
})

test('markdown renders styling and never executes raw HTML', () => {
  const html = renderNoteHtml('# Title\n\n**bold** *italic* <u>under</u>\n\n- one\n- [x] done\n- [ ] todo\n\n1. first\n\n> quote\n\n---\n\n[[Other note]] [site](https://example.com)\n\n<script>alert(1)</script>')
  assert.match(html, /<h2>Title<\/h2>/)
  assert.match(html, /<strong>bold<\/strong>/)
  assert.match(html, /<em>italic<\/em>/)
  assert.match(html, /<u>under<\/u>/)
  assert.match(html, /<ul>\s*<li>one<\/li>\s*<\/ul>/)
  assert.match(html, /note-checklist/)
  assert.match(html, /<ol>\s*<li>first<\/li>\s*<\/ol>/)
  assert.match(html, /<blockquote>quote<\/blockquote>/)
  assert.match(html, /<hr>/)
  assert.match(html, /note-wiki-link">Other note/)
  assert.match(html, /href="https:\/\/example\.com"/)
  assert.doesNotMatch(html, /<script>/)
  assert.match(html, /&lt;script&gt;/)
})

test('excerpt strips markdown for cards and search', () => {
  assert.equal(noteExcerpt({ description: '## Hello\n**world** [[Link]]' }), 'Hello world Link')
})

test('formatting wraps selection and prefixes lines', () => {
  assert.equal(applyNoteFormat('hello world', 6, 11, 'bold').text, 'hello **world**')
  assert.equal(applyNoteFormat('hello', 0, 5, 'italic').text, '*hello*')
  assert.equal(applyNoteFormat('Title\nbody', 0, 0, 'h2').text, '## Title\nbody')
  assert.equal(applyNoteFormat('task', 0, 0, 'checklist').text, '- [ ] task')
  assert.match(applyNoteFormat('a', 1, 1, 'divider').text, /---/)
})

test('voice text inserts at cursor with spacing', () => {
  assert.equal(insertNoteText('Hello', 5, 5, 'world').text, 'Hello world')
  assert.equal(insertNoteText('Hello world', 5, 5, 'big').text, 'Hello big world')
})

test('voice languages cover Omar list with safe fallback', () => {
  assert.deepEqual(VOICE_LANGUAGES.map(l => l.value),
    ['ar-EG', 'en-US', 'ja-JP', 'de-DE', 'it-IT', 'es-ES'])
  assert.equal(voiceLanguage('ar-EG'), 'ar-EG')
  assert.equal(voiceLanguage('xx-XX'), 'en-US')
})

test('WYSIWYG round-trip: markdown opens styled and saves back as markdown', async () => {
  const { editorHtmlFromMarkdown, htmlToMarkdown, sanitizeNoteHtml } = await import('./notes.js')
  const md = '# Title\n\n**bold** *italic* <u>under</u> ~~struck~~\n\n- one\n- [x] done\n- [ ] todo\n\n1. first\n\n> quote\n\n---\n\n[[Other note]] [site](https://example.com)'
  const html = editorHtmlFromMarkdown(md)
  assert.match(html, /<h1>Title<\/h1>/)
  assert.match(html, /<strong>bold<\/strong>/)
  assert.doesNotMatch(html, /\*\*/)
  assert.equal(htmlToMarkdown(html), md.replace('- [ ] todo\n\n1. first\n\n> quote', '- [ ] todo\n1. first\n> quote'))
  // Browser-produced HTML variants
  assert.equal(
    htmlToMarkdown('<h1>Head</h1><p>some <b>bold</b> and <i>italic</i></p><ul><li>a</li><li>b</li></ul>'),
    '# Head\n\nsome **bold** and *italic*\n\n- a\n- b')
  assert.equal(htmlToMarkdown('<p>مرحبا <strong>بالعالم</strong></p>'), 'مرحبا **بالعالم**')
  const dirty = sanitizeNoteHtml('<p onclick="alert(1)">hi<script>alert(2)</script><a href="javascript:alert(3)">x</a><img src=x onerror=alert(4)></p>')
  assert.doesNotMatch(dirty, /script|onclick|onerror|javascript:/)
  assert.match(dirty, /<p>hi<a>x<\/a><\/p>/)
})

test('dictation auto-restarts when desktop Chrome ends the session', async () => {
  const { createDictation } = await import('./notes.js')
  const instances = []
  class MockRecognition {
    constructor() { instances.push(this) }
    start() { this.started = true }
    stop() { this.onend?.() }
    emitFinal(text) {
      this.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: text } }] })
    }
  }
  const timers = []
  const finals = []
  const states = []
  const dictation = createDictation({
    Recognition: MockRecognition, lang: 'ar-EG',
    onFinal: text => finals.push(text),
    onInterim: () => {},
    onState: value => states.push(value),
    onError: () => {},
    setTimer: fn => { timers.push(fn); return timers.length },
    clearTimer: () => {},
  })
  dictation.start()
  assert.equal(instances.length, 1)
  instances[0].emitFinal('مرحبا')
  // Browser ends session on pause, then no-speech error + end again
  instances[0].onend()
  assert.equal(dictation.listening, true)
  timers.shift()()
  assert.equal(instances.length, 2)
  instances[1].onerror({ error: 'no-speech' })
  instances[1].onend()
  timers.shift()()
  assert.equal(instances.length, 3)
  instances[2].emitFinal('hello again')
  assert.deepEqual(finals, ['مرحبا', 'hello again'])
  dictation.stop()
  assert.equal(dictation.listening, false)
  instances[2].onend()
  assert.equal(timers.length, 0)
  assert.equal(states.at(-1), false)
})

test('dictation gives up only on permission denial or repeated network failure', async () => {
  const { createDictation } = await import('./notes.js')
  const instances = []
  class MockRecognition {
    constructor() { instances.push(this) }
    start() {}
    stop() {}
  }
  const errors = []
  const timers = []
  const dictation = createDictation({
    Recognition: MockRecognition, lang: 'en-US',
    onFinal: () => {}, onInterim: () => {}, onState: () => {},
    onError: message => errors.push(message),
    setTimer: fn => { timers.push(fn); return 1 }, clearTimer: () => {},
  })
  dictation.start()
  instances[0].onerror({ error: 'not-allowed' })
  assert.equal(dictation.listening, false)
  assert.match(errors[0], /permission was denied/)
})
