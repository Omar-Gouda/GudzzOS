/**
 * Site-wide Spotlight search: relevance ranking, grouping and fuzzy
 * "Did you mean" suggestions across every record kind plus commands.
 * Pure helpers, unit-tested in search.test.js. No dependencies.
 */
import { notePlainText } from './notes.js'

export const SEARCH_DESTINATIONS = {
  tasks: 'Tasks', events: 'Calendar', notes: 'Notes', reminders: 'Reminders',
  income: 'Finance', debts: 'Finance', expenses: 'Finance', budgets: 'Finance',
  savings: 'Finance', wallet: 'Finance', courses: 'Learning', goals: 'Goals',
  habits: 'Habits', projects: 'Projects',
}

const GROUP_ORDER = [
  'Tasks', 'Calendar', 'Notes', 'Reminders', 'Finance',
  'Learning', 'Goals', 'Habits', 'Projects', 'Commands',
]

export const normalizeText = value => String(value ?? '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9# ]+/g, ' ')
  .replace(/\s+/g, ' ')
  .trim()

/** Classic Levenshtein edit distance, capped for short search terms. */
export function editDistance(a, b) {
  if (a === b) return 0
  if (!a.length) return b.length
  if (!b.length) return a.length
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i += 1) {
    const current = [i]
    for (let j = 1; j <= b.length; j += 1) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      )
    }
    previous = current
  }
  return previous[b.length]
}

/** True when every query character appears in order inside the text. */
export function isSubsequence(needle, haystack) {
  let index = 0
  for (const char of haystack) {
    if (char === needle[index]) index += 1
    if (index === needle.length) return true
  }
  return needle.length === 0
}

/**
 * Score one text field against the query.
 * exact 100 · prefix 80 · word-prefix 65 · substring 50 ·
 * fuzzy word (edit distance) 30 · subsequence 20 · no match 0.
 */
export function scoreText(query, text) {
  const needle = normalizeText(query)
  const haystack = normalizeText(text)
  if (!needle || !haystack) return 0
  if (haystack === needle) return 100
  if (haystack.startsWith(needle)) return 80
  const words = haystack.split(' ')
  if (words.some(word => word.startsWith(needle))) return 65
  if (haystack.includes(needle)) return 50
  // Multi-word query: every token must appear somewhere.
  const tokens = needle.split(' ')
  if (tokens.length > 1 && tokens.every(token => haystack.includes(token))) return 45
  const tolerance = needle.length <= 4 ? 1 : 2
  if (words.some(word => Math.abs(word.length - needle.length) <= tolerance
    && editDistance(needle, word) <= tolerance)) return 30
  if (needle.length >= 3 && isSubsequence(needle.replace(/ /g, ''), haystack.replace(/ /g, ''))) return 20
  return 0
}

const recordText = item => [
  item.kind === 'notes' ? notePlainText(item.description) : '',
  item.title,
  item.description,
  item.category,
  item.details?.status,
  item.details?.folder,
  item.details?.subscription ? 'subscription' : '',
  ...(Array.isArray(item.details?.tags) ? item.details.tags : []),
  ...(item.details?.subtasks || []).map(entry => entry?.title),
  ...(item.details?.milestones || []).map(entry => entry?.title),
].filter(Boolean).join(' ')

const recordMeta = item => {
  const parts = []
  if (item.date) parts.push(item.date)
  if (Number.isFinite(Number(item.amount)) && item.amount !== '' && item.amount != null) {
    parts.push(String(item.amount))
  }
  if (item.done) parts.push('Done')
  else if (item.details?.status) parts.push(item.details.status)
  if (item.category) parts.push(item.category)
  return parts.join(' · ')
}

/**
 * Search records + commands.
 * Returns { groups: [{ label, entries }], flat, didYouMean: [term] }.
 * Exact/strong matches (score >= 45) rank first; fuzzy matches follow
 * inside their groups. When nothing matches strongly, near terms are
 * offered as "Did you mean".
 */
export function searchWorkspace(data, query, commands = [], { limit = 30 } = {}) {
  const needle = normalizeText(query)
  const candidates = []
  for (const [kind, rows] of Object.entries(data || {})) {
    const page = SEARCH_DESTINATIONS[kind]
    if (!page || !Array.isArray(rows)) continue
    for (const item of rows) {
      if (item?.details?.archivedAt || item?.details?.trashedAt) continue
      candidates.push({
        ...item, kind, page, entryType: 'record',
        label: item.title || 'Untitled',
        hint: recordMeta(item) || page,
        searchText: recordText(item),
        titleText: item.title || '',
      })
    }
  }
  for (const command of commands) {
    candidates.push({
      ...command, page: 'Commands', entryType: 'command',
      searchText: `${command.label} ${command.keywords || ''} ${command.hint || ''}`,
      titleText: command.label,
    })
  }

  if (!needle) return { groups: [], flat: [], didYouMean: [] }

  const scored = candidates
    .map(entry => ({
      ...entry,
      score: Math.max(
        scoreText(needle, entry.titleText),
        // Body matches count, but never outrank a title match.
        Math.min(55, scoreText(needle, entry.searchText)),
      ),
    }))
    // Commands need a real match; subsequence-only hits are noise there.
    .filter(entry => entry.score > 0 && (entry.entryType !== 'command' || entry.score >= 30))
    .sort((a, b) => b.score - a.score || a.label.localeCompare(b.label))
    .slice(0, limit)

  const groups = GROUP_ORDER
    .map(label => ({ label, entries: scored.filter(entry => entry.page === label) }))
    .filter(group => group.entries.length)

  // "Did you mean": when the best match is weak, suggest the closest
  // real terms (titles, pages, command labels) to what was typed.
  const didYouMean = []
  const best = scored[0]?.score || 0
  if (best < 65) {
    const terms = new Map()
    const addTerm = term => {
      const clean = String(term || '').trim()
      if (clean.length < 3) return
      const key = normalizeText(clean)
      if (!key || key === needle || terms.has(key)) return
      const distance = Math.min(
        editDistance(needle, key),
        ...key.split(' ').map(word => editDistance(needle, word)),
      )
      const tolerance = needle.length <= 4 ? 1 : 2
      if (distance <= tolerance || isSubsequence(needle, key)) {
        terms.set(key, { term: clean, distance })
      }
    }
    for (const entry of candidates) {
      addTerm(entry.titleText)
      addTerm(entry.page)
      if (entry.entryType === 'command') addTerm(entry.label.replace(/^Go to /, ''))
    }
    const ranked = [...terms.values()]
      .sort((a, b) => a.distance - b.distance || a.term.length - b.term.length)
    // Drop longer phrases already covered by a shorter suggestion
    // ("Finance" covers "Finance review" and "Go to Finance").
    for (const { term } of ranked) {
      if (didYouMean.length >= 3) break
      const key = normalizeText(term)
      if (didYouMean.some(chosen => key.includes(normalizeText(chosen)))) continue
      didYouMean.push(term)
    }
  }

  return { groups, flat: groups.flatMap(group => group.entries), didYouMean }
}
