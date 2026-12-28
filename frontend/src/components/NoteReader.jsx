import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Bold, Check, Folder, Heading1, Heading2, Italic, Link2, List, ListChecks,
  ListOrdered, Mic, Minus, Pencil, Pin, Quote, Square, Strikethrough,
  Trash2, Underline, X,
} from 'lucide-react'
import { motion } from 'motion/react'
import CustomSelect from './ui/CustomSelect.jsx'
import { parseTags, recordTags } from '../lib/planning.js'
import { backlinksFor, linkedNotes } from '../lib/growth.js'
import {
  createDictation, editorHtmlFromMarkdown, htmlToMarkdown, noteFolder,
  renderNoteHtml, voiceLanguage, VOICE_LANGUAGES, VOICE_LANGUAGE_KEY,
} from '../lib/notes.js'

const TOOLS = [
  ['bold', Bold, 'Bold (Ctrl+B)'], ['italic', Italic, 'Italic (Ctrl+I)'],
  ['underline', Underline, 'Underline (Ctrl+U)'], ['strike', Strikethrough, 'Strikethrough'],
  ['h1', Heading1, 'Heading'], ['h2', Heading2, 'Subheading'],
  ['bullet', List, 'Bullet list'], ['numbered', ListOrdered, 'Numbered list'],
  ['checklist', ListChecks, 'Checklist'], ['quote', Quote, 'Quote'],
  ['divider', Minus, 'Divider'], ['link', Link2, 'Link'],
]

/**
 * Note reading view + editor. Opening a note is read-only; Edit switches to
 * the editor and Save returns to reading. New notes open straight in edit.
 */
export default function NoteReader({ note, folders = [], allNotes = [], initialFolder = '', onClose, onSave, onDelete, onOpenNote }) {
  const isNew = !note
  const [mode, setMode] = useState(isNew ? 'edit' : 'read')
  const draftKey = `gudzzos-note-draft-${note?.id || 'new'}`
  const [draft, setDraft] = useState(() => {
    try {
      const saved = JSON.parse(localStorage.getItem(draftKey) || 'null')
      if (saved && typeof saved.body === 'string') return saved
    } catch { /* fresh draft below */ }
    return {
      title: note?.title || '',
      body: note?.description || '',
      folder: note ? noteFolder(note) : initialFolder,
      tags: recordTags(note || {}).join(', '),
      pinned: Boolean(note?.details?.pinned),
    }
  })
  const [lang, setLang] = useState(() => voiceLanguage(localStorage.getItem(VOICE_LANGUAGE_KEY)))
  const [listening, setListening] = useState(false)
  const [interim, setInterim] = useState('')
  const [voiceError, setVoiceError] = useState('')
  const bodyRef = useRef(null)
  const dictationRef = useRef(null)
  const [editSession, setEditSession] = useState(0)

  const folderOptions = useMemo(() => {
    const names = [...new Set([...folders, draft.folder].filter(Boolean))]
    return [{ value: '', label: 'No folder' }, ...names.map(name => ({ value: name, label: name }))]
  }, [folders, draft.folder])
  const links = note ? linkedNotes(note, allNotes) : []
  const backs = note ? backlinksFor(note, allNotes) : []

  useEffect(() => () => { dictationRef.current?.stop() }, [])

  const updateDraft = patch => setDraft(current => {
    const next = { ...current, ...patch }
    try { localStorage.setItem(draftKey, JSON.stringify(next)) } catch { /* storage full */ }
    return next
  })

  const syncBodyFromEditor = () => {
    if (!bodyRef.current) return draft.body
    const markdown = htmlToMarkdown(bodyRef.current.innerHTML)
    updateDraft({ body: markdown })
    return markdown
  }

  const exec = (command, value = null) => {
    bodyRef.current?.focus()
    document.execCommand(command, false, value)
    syncBodyFromEditor()
  }

  const applyFormat = action => {
    const commands = {
      bold: () => exec('bold'),
      italic: () => exec('italic'),
      underline: () => exec('underline'),
      strike: () => exec('strikeThrough'),
      h1: () => exec('formatBlock', 'h1'),
      h2: () => exec('formatBlock', 'h2'),
      bullet: () => exec('insertUnorderedList'),
      numbered: () => exec('insertOrderedList'),
      quote: () => exec('formatBlock', 'blockquote'),
      divider: () => exec('insertHorizontalRule'),
      checklist: () => exec('insertHTML',
        '<ul class="note-checklist"><li><span class="note-check-box" contenteditable="false"></span>To do</li></ul><p><br></p>'),
      link: () => {
        const url = window.prompt('Link address', 'https://')
        if (url && /^https?:/i.test(url)) exec('createLink', url)
      },
    }
    commands[action]?.()
  }

  // Markdown-style typing shortcuts that render styled immediately:
  // "# " heading, "## " subheading, "- " bullet, "1. " numbered, "> " quote.
  const handleEditorKeyDown = event => {
    if ((event.ctrlKey || event.metaKey)) {
      const key = event.key.toLowerCase()
      if (['b', 'i', 'u'].includes(key)) {
        event.preventDefault()
        applyFormat({ b: 'bold', i: 'italic', u: 'underline' }[key])
      }
      return
    }
    if (event.key !== ' ') return
    const selection = window.getSelection()
    const node = selection?.anchorNode
    const block = node?.nodeType === 3 ? node.parentElement : node
    const text = block?.textContent || ''
    const shortcuts = [
      [/^#$/, () => exec('formatBlock', 'h1')],
      [/^##$/, () => exec('formatBlock', 'h2')],
      [/^-$/, () => exec('insertUnorderedList')],
      [/^1\.$/, () => exec('insertOrderedList')],
      [/^>$/, () => exec('formatBlock', 'blockquote')],
    ]
    const hit = shortcuts.find(([pattern]) => pattern.test(text.trim()))
    if (!hit || selection.anchorOffset !== text.length) return
    event.preventDefault()
    const range = document.createRange()
    range.selectNodeContents(block)
    selection.removeAllRanges()
    selection.addRange(range)
    document.execCommand('delete')
    hit[1]()
  }

  const insertDictated = text => {
    const clean = String(text || '').trim()
    if (!clean || !bodyRef.current) return
    bodyRef.current.focus()
    const selection = window.getSelection()
    if (!selection?.rangeCount || !bodyRef.current.contains(selection.anchorNode)) {
      const range = document.createRange()
      range.selectNodeContents(bodyRef.current)
      range.collapse(false)
      selection?.removeAllRanges()
      selection?.addRange(range)
    }
    const before = selection.anchorNode?.textContent?.slice(0, selection.anchorOffset) || ''
    const lead = before && !/[\s\n]$/.test(before) ? ' ' : ''
    document.execCommand('insertText', false, `${lead}${clean} `)
    syncBodyFromEditor()
  }

  const stopVoice = () => { dictationRef.current?.stop(); setListening(false); setInterim('') }
  const startVoice = () => {
    setVoiceError('')
    const Recognition = window.SpeechRecognition || window.webkitSpeechRecognition
    if (!Recognition) {
      setVoiceError('Voice input needs Chrome or Edge on this device.')
      return
    }
    // Desktop Chrome ends recognition on every pause; the controller
    // auto-restarts until Omar taps stop, so dictation keeps going.
    dictationRef.current = createDictation({
      Recognition,
      lang,
      onFinal: insertDictated,
      onInterim: setInterim,
      onState: setListening,
      onError: setVoiceError,
    })
    dictationRef.current.start()
  }

  const save = () => {
    stopVoice()
    const body = mode === 'edit' ? syncBodyFromEditor() : draft.body
    const firstLine = body.split('\n').map(line => line.replace(/^#+\s*/, '').trim()).find(Boolean)
    const title = draft.title.trim() || firstLine?.slice(0, 80) || 'Untitled note'
    const details = { ...(note?.details || {}), pinned: draft.pinned, folder: draft.folder || undefined }
    if (!draft.folder) delete details.folder
    const tags = parseTags(draft.tags)
    if (tags.length) details.tags = tags
    else delete details.tags
    try { localStorage.removeItem(draftKey) } catch { /* ignore */ }
    onSave({ title, description: body, category: draft.folder, details }, note?.id)
    setMode('read')
  }

  const savedNote = note ? { ...note, title: draft.title || note.title, description: draft.body } : null

  return (
    <motion.div className="modal-backdrop" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={onClose}>
      <motion.div
        className="item-modal note-sheet" role="dialog" aria-label={isNew ? 'New note' : draft.title || 'Note'}
        initial={{ opacity: 0, y: 14, scale: .98 }} animate={{ opacity: 1, y: 0, scale: 1 }}
        exit={{ opacity: 0, y: 8, scale: .98 }} onClick={event => event.stopPropagation()}
      >
        <div className="note-sheet-head">
          <span className="note-sheet-folder">
            <Folder size={14} />{draft.folder || 'Notes'}
            {draft.pinned && <Pin size={13} fill="currentColor" />}
          </span>
          <span className="note-sheet-actions">
            {mode === 'read' && (
              <button type="button" className="primary-btn note-edit-btn" onClick={() => { setEditSession(session => session + 1); setMode('edit') }}>
                <Pencil size={14} />Edit
              </button>
            )}
            <button type="button" className="icon-btn" aria-label="Close note" onClick={onClose}><X size={17} /></button>
          </span>
        </div>

        {mode === 'read' && savedNote ? (
          <article className="note-reading">
            <h2>{savedNote.title}</h2>
            {recordTags(note).length > 0 && (
              <div className="record-tags">{recordTags(note).map(tag => <i key={tag}>#{tag}</i>)}</div>
            )}
            {draft.body.trim()
              ? <div className="note-body" dangerouslySetInnerHTML={{ __html: renderNoteHtml(draft.body) }} />
              : <p className="note-empty-body">This note is empty. Tap Edit to write.</p>}
            {(links.length > 0 || backs.length > 0) && (
              <div className="note-links">
                {links.length > 0 && <div><b>Links</b>{links.map(linked => (
                  <button type="button" key={linked.id} onClick={() => onOpenNote?.(linked)}>{linked.title}</button>
                ))}</div>}
                {backs.length > 0 && <div><b>Linked from</b>{backs.map(linked => (
                  <button type="button" key={linked.id} onClick={() => onOpenNote?.(linked)}>{linked.title}</button>
                ))}</div>}
              </div>
            )}
          </article>
        ) : (
          <div className="note-editor">
            <input
              className="note-title-input" aria-label="Note title" placeholder="Title (optional)"
              maxLength={240} value={draft.title} autoFocus={isNew}
              onChange={event => updateDraft({ title: event.target.value })}
            />
            <div className="note-toolbar" role="toolbar" aria-label="Text styling">
              {TOOLS.map(([action, Icon, label]) => (
                <button type="button" key={action} title={label} aria-label={label}
                  onMouseDown={event => event.preventDefault()} onClick={() => applyFormat(action)}>
                  <Icon size={15} />
                </button>
              ))}
              <span className="note-toolbar-sep" />
              <CustomSelect
                ariaLabel="Voice language" value={lang} options={VOICE_LANGUAGES}
                onChange={value => { setLang(value); localStorage.setItem(VOICE_LANGUAGE_KEY, value) }}
              />
              <button
                type="button" className={`note-mic ${listening ? 'listening' : ''}`}
                title={listening ? 'Stop voice input' : 'Voice input'}
                aria-label={listening ? 'Stop voice input' : 'Start voice input'}
                aria-pressed={listening}
                onClick={() => (listening ? stopVoice() : startVoice())}
              >
                {listening ? <Square size={14} /> : <Mic size={15} />}
              </button>
            </div>
            {(listening || interim) && (
              <p className="note-voice-status" role="status">
                <span className="note-voice-dot" />Listening…{interim ? ` ${interim}` : ''}
              </p>
            )}
            {voiceError && <p className="account-error" role="alert">{voiceError}</p>}
            <div
              key={editSession}
              ref={node => {
                bodyRef.current = node
                if (node && !node.dataset.ready) {
                  node.innerHTML = editorHtmlFromMarkdown(draft.body)
                  node.dataset.ready = '1'
                }
              }}
              className="note-body-input note-rich-editor note-body"
              role="textbox" aria-multiline="true" aria-label="Note text"
              contentEditable suppressContentEditableWarning dir="auto"
              data-placeholder="Write your note…"
              onInput={syncBodyFromEditor}
              onKeyDown={handleEditorKeyDown}
              onPaste={event => {
                event.preventDefault()
                const text = event.clipboardData.getData('text/plain')
                document.execCommand('insertText', false, text)
                syncBodyFromEditor()
              }}
              onClick={event => {
                const box = event.target.closest?.('.note-check-box')
                if (!box) return
                const item = box.closest('li')
                item?.classList.toggle('done')
                box.textContent = item?.classList.contains('done') ? '✓' : ''
                syncBodyFromEditor()
              }}
            />
            <div className="note-editor-meta">
              <label className="form-field"><span>Folder</span>
                <CustomSelect ariaLabel="Note folder" value={draft.folder} options={folderOptions}
                  onChange={value => updateDraft({ folder: value })} />
              </label>
              <label className="form-field"><span>Tags</span>
                <input placeholder="work, ideas" value={draft.tags}
                  onChange={event => updateDraft({ tags: event.target.value })} />
              </label>
              <label className="note-pin-toggle">
                <input type="checkbox" checked={draft.pinned}
                  onChange={event => updateDraft({ pinned: event.target.checked })} />
                <Pin size={14} />Pin note
              </label>
            </div>
            <div className="modal-footer">
              {note && onDelete && (
                <button type="button" className="danger-btn modal-delete" onClick={() => onDelete(note)}>
                  <Trash2 size={14} />Delete note
                </button>
              )}
              <button type="button" className="secondary-btn"
                onClick={() => (isNew ? onClose() : setMode('read'))}>Cancel</button>
              <button type="button" className="primary-btn" onClick={save}>
                <Check size={15} />{isNew ? 'Save note' : 'Save changes'}
              </button>
            </div>
          </div>
        )}
      </motion.div>
    </motion.div>
  )
}
