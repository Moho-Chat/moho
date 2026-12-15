import { isChatKind } from './util'

/**
 * Per-account message filters (#359): a regular expression, the parts of a
 * message it is tried against, and what happens to a message it matches.
 *
 * Kept in this window's preferences rather than in the daemon. A filter
 * changes what is drawn, never what was received: the history the daemon
 * holds, the unread counts and the mentions inbox are all left as they were,
 * so turning a filter off brings everything it was hiding straight back.
 *
 * Three groups, as the settings page shows them:
 * - `hide`: the message is left out of the log altogether.
 * - `collapse`: the message is drawn as one muted line naming the filter,
 *   which opens to the message when clicked.
 * - `off`: kept, and shown in the editor, but not applied.
 *
 * Hide wins over collapse when both match, whatever order they were written
 * in: somebody who asked for a message to be gone did not ask to see a line
 * saying it was there. Within one group the first rule in the list is the
 * one named.
 */

export type FilterAction = 'hide' | 'collapse' | 'off'
export type FilterField = 'body' | 'sender'

export const FILTER_ACTIONS: readonly FilterAction[] = ['hide', 'collapse', 'off']
export const FILTER_FIELDS: readonly FilterField[] = ['body', 'sender']

export interface FilterRule {
  id: string
  pattern: string
  /** Regular-expression flags, from `ALLOWED_FLAGS` only. */
  flags: string
  /** What the collapsed line and the editor call it; the pattern when empty. */
  label?: string
  fields: FilterField[]
  action: FilterAction
}

/** Every account's rules, by account id. */
export type FilterStore = Record<string, FilterRule[]>

/** Where the rules are kept in the preferences file. */
export const FILTERS_PREF = 'messageFilters'

/**
 * The flags a rule may carry. `g` and `y` are left out on purpose: both make
 * `test` remember where it stopped, so a cached expression would match one
 * message and then miss the next identical one.
 */
export const ALLOWED_FLAGS = 'imsu'

/** Longer than any pattern a person writes by hand; past it is a paste gone wrong. */
export const MAX_PATTERN_LENGTH = 512

/**
 * How much of a field is looked at. A message body can be a pasted log of
 * hundreds of kilobytes, and even a well-behaved expression is linear in it,
 * on every render of every conversation the rule applies to.
 */
export const MAX_SUBJECT_LENGTH = 4000

export type Compiled = { ok: true; regex: RegExp } | { ok: false; error: string }

/**
 * Normalises a flag string: known flags only, each once, in a fixed order,
 * so `"ii"` and `"I"` are the same rule as `"i"` and share a cache entry.
 */
export function normalizeFlags(flags: string): string {
  const lower = (flags || '').toLowerCase()
  return [...ALLOWED_FLAGS].filter((f) => lower.includes(f)).join('')
}

/**
 * A quantified group with a quantifier inside it - `(a+)+`, `(\w*)*`,
 * `(x{1,9})+` - is the classic shape of catastrophic backtracking: on a
 * near-miss the engine tries every way of dividing the text between the two,
 * and twenty characters is enough to hang the window. JavaScript's engine has
 * no timeout to fall back on, so such a pattern is refused before it runs.
 *
 * A heuristic, not a proof: it looks for a quantifier inside a parenthesised
 * group that is itself quantified, and for an alternation of overlapping
 * branches under a quantifier (`(a|a)*`, `(\w|\d)+`). It refuses some
 * patterns that would have been fine, which is the right way round.
 */
export function looksCatastrophic(pattern: string): boolean {
  // Strip escaped characters and character classes first: `\(` is a literal
  // and `[+*]` quantifies nothing.
  const plain = pattern.replace(/\\./g, 'x').replace(/\[(?:\\.|[^\]\\])*\]/g, 'x')
  const stack: { quantified: boolean; alternation: boolean; start: number }[] = []
  const quantifierAt = (i: number): boolean => {
    const c = plain[i]
    return c === '*' || c === '+' || (c === '{' && /^\{\d+(,\d*)?\}/.test(plain.slice(i)))
  }
  for (let i = 0; i < plain.length; i++) {
    const c = plain[i]
    if (c === '(') {
      stack.push({ quantified: false, alternation: false, start: i })
    } else if (c === ')') {
      const group = stack.pop()
      if (!group) continue
      const outer = quantifierAt(i + 1)
      if (outer && (group.quantified || group.alternation)) {
        if (group.quantified) return true
        // Alternation under a quantifier only bites when branches can match the same thing.
        const body = plain.slice(group.start + 1, i).replace(/^\?(?::|<?[=!]|<[^>]*>)/, '')
        const branches = body.split('|')
        if (branches.length > 1 && overlaps(branches)) return true
      }
      // A group containing a quantified group is itself "quantified" inside.
      if (stack.length && (group.quantified || outer)) stack[stack.length - 1].quantified = true
    } else if (c === '|') {
      if (stack.length) stack[stack.length - 1].alternation = true
    } else if (quantifierAt(i) && stack.length) {
      // `x+` directly inside a group, but not the `?` of `(?:`.
      if (!(c === '{' && plain[i - 1] === '(')) stack[stack.length - 1].quantified = true
    }
  }
  return false
}

/** Whether two branches could plausibly start the same way. */
function overlaps(branches: string[]): boolean {
  const firsts = branches.map((b) => b.charAt(0))
  if (firsts.some((f) => f === '' || f === '.' || f === 'x')) return true
  return new Set(firsts).size < firsts.length
}

/** Expressions already built, by flags and pattern. Bounded: an editor being typed into makes one per keystroke. */
const cache = new Map<string, Compiled>()
const CACHE_LIMIT = 256

/**
 * Builds a rule's expression, or says in a sentence why it cannot be built.
 * Never throws: whatever was typed, the answer is a value.
 */
export function compilePattern(pattern: string, flags = 'i'): Compiled {
  const f = normalizeFlags(flags)
  // Unknown flags are part of the key: `a` with `g` is an error, `a` with nothing is not.
  const stray = [...new Set([...(flags || '').toLowerCase()].filter((c) => !ALLOWED_FLAGS.includes(c)))].sort().join('')
  const key = `${f}|${stray}/${pattern}`
  const hit = cache.get(key)
  if (hit) return hit
  const result = build(pattern, flags, f)
  if (cache.size >= CACHE_LIMIT) cache.delete(cache.keys().next().value as string)
  cache.set(key, result)
  return result
}

function build(pattern: string, raw: string, flags: string): Compiled {
  if (typeof pattern !== 'string' || pattern.trim() === '') return { ok: false, error: 'The pattern is empty.' }
  if (pattern.length > MAX_PATTERN_LENGTH) {
    return { ok: false, error: `The pattern is longer than ${MAX_PATTERN_LENGTH} characters.` }
  }
  const unknown = [...new Set([...(raw || '').toLowerCase()].filter((c) => !ALLOWED_FLAGS.includes(c)))]
  if (unknown.length) {
    return { ok: false, error: `Unsupported flag${unknown.length > 1 ? 's' : ''}: ${unknown.join('')}. Use any of ${ALLOWED_FLAGS}.` }
  }
  let regex: RegExp
  try {
    regex = new RegExp(pattern, flags)
  } catch (e) {
    // The engine's message names the pattern again; the part after it is the reason.
    const message = e instanceof Error ? e.message : String(e)
    const reason = message.replace(/^Invalid regular expression: \/.*\/[a-z]*: /s, '')
    return { ok: false, error: reason.charAt(0).toUpperCase() + reason.slice(1) }
  }
  if (looksCatastrophic(pattern)) {
    return {
      ok: false,
      error: 'A repeated group with a repeat inside it, like (a+)+, can freeze the app on some messages. Simplify it.'
    }
  }
  if (regex.test('')) return { ok: false, error: 'The pattern matches an empty message, so it would match everything.' }
  return { ok: true, regex }
}

/** Only the error, for the editor: `null` when the pattern is usable. */
export function validatePattern(pattern: string, flags = 'i'): string | null {
  const c = compilePattern(pattern, flags)
  return c.ok ? null : c.error
}

/** Whether `text` matches, for the editor's test box. A broken pattern matches nothing. */
export function testPattern(pattern: string, flags: string, text: string): boolean {
  const c = compilePattern(pattern, flags)
  if (!c.ok) return false
  try {
    return c.regex.test(text.slice(0, MAX_SUBJECT_LENGTH))
  } catch {
    return false
  }
}

/** The parts of a message a rule can be tried against. */
export interface Filterable {
  from: string
  body: string
  kind?: string
  isOwn?: boolean
}

/** Whether one rule matches one message, regardless of its group. */
export function ruleMatches(rule: FilterRule, message: Filterable): boolean {
  const c = compilePattern(rule.pattern, rule.flags)
  if (!c.ok) return false
  for (const field of rule.fields) {
    const subject = field === 'sender' ? message.from : message.body
    if (!subject) continue
    try {
      if (c.regex.test(subject.slice(0, MAX_SUBJECT_LENGTH))) return true
    } catch {
      return false
    }
  }
  return false
}

/**
 * Whether a message is one filters apply to at all.
 *
 * People's messages only. Joins, topic changes and the like have their own
 * switches on each network's page, and a system line is the client talking.
 * The account's own messages are never filtered: hiding what you just sent
 * looks exactly like the send having failed.
 */
export function filterable(message: Filterable): boolean {
  return !message.isOwn && isChatKind(message.kind || 'chat')
}

export interface Verdict {
  action: 'hide' | 'collapse'
  rule: FilterRule
}

/** What the rules do to one message: hidden, collapsed (and by which rule), or nothing. */
export function classify(rules: readonly FilterRule[], message: Filterable): Verdict | null {
  if (!rules.length || !filterable(message)) return null
  let collapse: FilterRule | null = null
  for (const rule of rules) {
    if (rule.action === 'off') continue
    if (rule.action === 'collapse' && collapse) continue
    if (!ruleMatches(rule, message)) continue
    if (rule.action === 'hide') return { action: 'hide', rule }
    collapse = rule
  }
  return collapse ? { action: 'collapse', rule: collapse } : null
}

export interface Applied<T> {
  /** The messages to draw: every one but the hidden, in order. The input itself when nothing was hidden. */
  shown: T[]
  /** Which of `shown` are drawn collapsed, by message id, with the rule that did it. */
  collapsed: Map<string, FilterRule>
  hiddenCount: number
}

/** Runs one account's rules over a conversation's messages. */
export function applyFilters<T extends Filterable & { id: string }>(messages: T[], rules: readonly FilterRule[]): Applied<T> {
  const collapsed = new Map<string, FilterRule>()
  if (!rules.some((r) => r.action !== 'off')) return { shown: messages, collapsed, hiddenCount: 0 }
  const shown: T[] = []
  for (const m of messages) {
    const verdict = classify(rules, m)
    if (verdict?.action === 'hide') continue
    if (verdict) collapsed.set(m.id, verdict.rule)
    shown.push(m)
  }
  return { shown: shown.length === messages.length ? messages : shown, collapsed, hiddenCount: messages.length - shown.length }
}

/** What a rule is called on screen. */
export function ruleName(rule: FilterRule): string {
  return rule.label?.trim() || `/${rule.pattern}/${normalizeFlags(rule.flags)}`
}

/* ----- the stored form ----- */

let counter = 0
/** A fresh id for a rule. Unique within a session and across sessions in practice. */
export function newRuleId(): string {
  counter += 1
  return `f${Date.now().toString(36)}${counter.toString(36)}${Math.random().toString(36).slice(2, 6)}`
}

export function newRule(partial: Partial<FilterRule> = {}): FilterRule {
  return {
    id: partial.id || newRuleId(),
    pattern: partial.pattern ?? '',
    flags: normalizeFlags(partial.flags ?? 'i'),
    label: partial.label ?? '',
    fields: partial.fields?.length ? [...new Set(partial.fields)] : ['body'],
    action: partial.action ?? 'collapse'
  }
}

function parseRule(raw: unknown): FilterRule | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.id !== 'string' || !r.id || typeof r.pattern !== 'string') return null
  const fields = Array.isArray(r.fields)
    ? [...new Set(r.fields.filter((f): f is FilterField => FILTER_FIELDS.includes(f as FilterField)))]
    : []
  return {
    id: r.id,
    pattern: r.pattern.slice(0, MAX_PATTERN_LENGTH),
    flags: normalizeFlags(typeof r.flags === 'string' ? r.flags : 'i'),
    label: typeof r.label === 'string' ? r.label : '',
    fields: fields.length ? fields : ['body'],
    // Something unrecognised is kept, but switched off rather than guessed at.
    action: FILTER_ACTIONS.includes(r.action as FilterAction) ? (r.action as FilterAction) : 'off'
  }
}

/**
 * Reads the stored rules back, whatever is in the file. A hand-edited or
 * half-written preferences file loses the entries that make no sense and
 * keeps the rest; it never takes the window down.
 */
export function parseFilterStore(raw: unknown): FilterStore {
  const out: FilterStore = {}
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return out
  for (const [account, list] of Object.entries(raw as Record<string, unknown>)) {
    if (!account || !Array.isArray(list)) continue
    const seen = new Set<string>()
    const rules: FilterRule[] = []
    for (const item of list) {
      const rule = parseRule(item)
      if (!rule || seen.has(rule.id)) continue
      seen.add(rule.id)
      rules.push(rule)
    }
    if (rules.length) out[account] = rules
  }
  return out
}

/** The form written to the preferences file: plain JSON, empty accounts dropped. */
export function serializeFilterStore(filters: FilterStore): FilterStore {
  return parseFilterStore(JSON.parse(JSON.stringify(filters)))
}

/** One account's rules. Never another account's: rules are per account, and an account with none has none. */
export function rulesFor(filters: FilterStore, accountId: string): FilterRule[] {
  return (accountId && filters[accountId]) || []
}

/** Adds a rule, or replaces the one with its id, leaving every other account alone. */
export function upsertRule(filters: FilterStore, accountId: string, rule: FilterRule): FilterStore {
  const list = rulesFor(filters, accountId)
  const at = list.findIndex((r) => r.id === rule.id)
  const next = at >= 0 ? list.map((r, i) => (i === at ? rule : r)) : [...list, rule]
  return { ...filters, [accountId]: next }
}

export function removeRule(filters: FilterStore, accountId: string, ruleId: string): FilterStore {
  const next = rulesFor(filters, accountId).filter((r) => r.id !== ruleId)
  const out = { ...filters }
  if (next.length) out[accountId] = next
  else delete out[accountId]
  return out
}

/** Moves a rule to another group, which is how one is switched off and on again. */
export function setRuleAction(filters: FilterStore, accountId: string, ruleId: string, action: FilterAction): FilterStore {
  const rule = rulesFor(filters, accountId).find((r) => r.id === ruleId)
  return rule ? upsertRule(filters, accountId, { ...rule, action }) : filters
}
