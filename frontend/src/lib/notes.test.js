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
