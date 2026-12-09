import { describe, expect, it } from 'vitest'
import {
  applyFilters,
  classify,
  compilePattern,
  looksCatastrophic,
  MAX_SUBJECT_LENGTH,
  newRule,
  normalizeFlags,
  parseFilterStore,
  removeRule,
  ruleMatches,
  ruleName,
  rulesFor,
  serializeFilterStore,
  setRuleAction,
  testPattern,
  upsertRule,
  validatePattern,
  type FilterRule,
  type FilterStore
} from './messagefilters'

const msg = (id: string, from: string, body: string, extra: Partial<{ kind: string; isOwn: boolean }> = {}) => ({
  id,
  from,
  body,
  kind: 'chat',
  ...extra
})

const rule = (partial: Partial<FilterRule>): FilterRule => newRule({ pattern: 'x', ...partial })

describe('compiling a pattern', () => {
  it('builds a usable expression with the flags asked for', () => {
    const c = compilePattern('hello', 'i')
    expect(c.ok).toBe(true)
    if (c.ok) {
      expect(c.regex.flags).toBe('i')
      expect(c.regex.test('HELLO there')).toBe(true)
    }
  })

  it('is case-sensitive without the i flag', () => {
    expect(testPattern('hello', '', 'HELLO')).toBe(false)
    expect(testPattern('hello', '', 'hello')).toBe(true)
  })

  it('caches: the same pattern and flags give the same expression', () => {
    const a = compilePattern('cache-me', 'i')
    const b = compilePattern('cache-me', 'ii')
    expect(a).toBe(b)
  })

  it('reports a syntax error as a sentence instead of throwing', () => {
    const c = compilePattern('(unclosed', 'i')
    expect(c.ok).toBe(false)
    if (!c.ok) {
      expect(c.error).toMatch(/unterminated group/i)
      expect(c.error).not.toMatch(/^Invalid regular expression/)
    }
    expect(() => compilePattern('[', '')).not.toThrow()
    expect(validatePattern('a(?<', 'i')).not.toBeNull()
  })

  it('refuses an empty pattern and one that matches the empty string', () => {
    expect(validatePattern('', 'i')).toMatch(/empty/)
    expect(validatePattern('   ', 'i')).toMatch(/empty/)
    expect(validatePattern('a*', 'i')).toMatch(/everything/)
    expect(validatePattern('^', 'i')).toMatch(/everything/)
  })

  it('refuses stateful and unknown flags', () => {
    expect(validatePattern('a', 'g')).toMatch(/Unsupported flag: g/)
    expect(validatePattern('a', 'iy')).toMatch(/Unsupported flag: y/)
    expect(validatePattern('a', 'q')).toMatch(/Unsupported/)
    expect(validatePattern('a', 'imsu')).toBeNull()
  })

  it('refuses an overlong pattern', () => {
    expect(validatePattern('a'.repeat(600), 'i')).toMatch(/longer than/)
  })

  it('normalises flags to a fixed order, each once', () => {
    expect(normalizeFlags('UIi')).toBe('iu')
    expect(normalizeFlags('smi')).toBe('ims')
    expect(normalizeFlags('')).toBe('')
  })
})

describe('guarding against catastrophic backtracking', () => {
  it.each(['(a+)+', '(a*)*b', '(\\w+)*$', '(x{1,9})+', '(?:a+)+', '((a+))+', '(a|a)*', '(\\w|\\d)+', '(.|x)+'])(
    'refuses %s',
    (p) => {
      expect(looksCatastrophic(p)).toBe(true)
      expect(validatePattern(p, 'i')).toMatch(/freeze/)
    }
  )

  it.each(['spam', 'buy (cheap|discount) pills', '\\d+(\\.\\d+)?', '^(foo|bar)+$', '\\(a+\\)+', '[(a+)]+', 'https?://\\S+', '(abc)+'])(
    'allows %s',
    (p) => {
      expect(looksCatastrophic(p)).toBe(false)
      expect(validatePattern(p, 'i')).toBeNull()
    }
  )

  it('never runs a refused pattern against a message', () => {
    const evil = rule({ pattern: '(a+)+$', action: 'hide' })
    const started = Date.now()
    expect(ruleMatches(evil, msg('1', 'n', 'a'.repeat(40) + '!'))).toBe(false)
    expect(Date.now() - started).toBeLessThan(100)
  })

  it('looks only at the start of a huge message', () => {
    const r = rule({ pattern: 'needle', action: 'hide' })
    const body = 'x'.repeat(MAX_SUBJECT_LENGTH) + 'needle'
    expect(ruleMatches(r, msg('1', 'n', body))).toBe(false)
    expect(ruleMatches(r, msg('1', 'n', 'needle' + body))).toBe(true)
  })
})

describe('matching a message', () => {
  it('tries the body by default', () => {
    const r = rule({ pattern: 'crypto' })
    expect(r.fields).toEqual(['body'])
    expect(ruleMatches(r, msg('1', 'cryptobro', 'hi'))).toBe(false)
    expect(ruleMatches(r, msg('1', 'alice', 'buy Crypto now'))).toBe(true)
  })

  it('tries the sender when asked', () => {
    const r = rule({ pattern: '^bot_', fields: ['sender'] })
    expect(ruleMatches(r, msg('1', 'bot_news', 'hi'))).toBe(true)
    expect(ruleMatches(r, msg('1', 'alice', 'bot_news says hi'))).toBe(false)
  })

  it('matches on either field when both are chosen', () => {
    const r = rule({ pattern: 'troll', fields: ['body', 'sender'] })
    expect(ruleMatches(r, msg('1', 'TrollFace', 'hi'))).toBe(true)
    expect(ruleMatches(r, msg('1', 'alice', 'you troll'))).toBe(true)
    expect(ruleMatches(r, msg('1', 'alice', 'hi'))).toBe(false)
  })

  it('a broken rule matches nothing', () => {
    expect(ruleMatches(rule({ pattern: '(' }), msg('1', 'a', '('))).toBe(false)
  })

  it('names a rule by its label, or by its pattern', () => {
    expect(ruleName(rule({ pattern: 'abc', flags: 'i', label: 'Spoilers' }))).toBe('Spoilers')
    expect(ruleName(rule({ pattern: 'abc', flags: 'i', label: '  ' }))).toBe('/abc/i')
  })
})

describe('hide, collapse and off', () => {
  const hide = rule({ id: 'h', pattern: 'spam', action: 'hide' })
  const collapse = rule({ id: 'c', pattern: 'spoiler', action: 'collapse' })
  const off = rule({ id: 'o', pattern: 'anything', action: 'off' })

  it('hides, collapses, or does nothing', () => {
    expect(classify([hide, collapse, off], msg('1', 'a', 'spam here'))).toEqual({ action: 'hide', rule: hide })
    expect(classify([hide, collapse, off], msg('1', 'a', 'spoiler: he dies'))).toEqual({ action: 'collapse', rule: collapse })
    expect(classify([hide, collapse, off], msg('1', 'a', 'anything at all'))).toBeNull()
  })

  it('hide wins over collapse whatever the order', () => {
    const m = msg('1', 'a', 'spam spoiler')
    expect(classify([collapse, hide], m)?.action).toBe('hide')
    expect(classify([hide, collapse], m)?.action).toBe('hide')
  })

  it('within one group the first matching rule is the one named', () => {
    const first = rule({ id: 'c1', pattern: 'a', action: 'collapse' })
    const second = rule({ id: 'c2', pattern: 'b', action: 'collapse' })
    expect(classify([first, second], msg('1', 'x', 'ab'))?.rule.id).toBe('c1')
  })

  it('leaves the account’s own messages and non-chat lines alone', () => {
    expect(classify([hide], msg('1', 'me', 'spam', { isOwn: true }))).toBeNull()
    expect(classify([hide], msg('1', 'srv', 'spam', { kind: 'system' }))).toBeNull()
    expect(classify([hide], msg('1', 'a', 'spam', { kind: 'join' }))).toBeNull()
    expect(classify([hide], msg('1', 'a', 'spam', { kind: 'notice' }))?.action).toBe('hide')
  })

  it('applies a conversation’s worth without touching the input', () => {
    const messages = [msg('1', 'a', 'hello'), msg('2', 'a', 'spam'), msg('3', 'b', 'spoiler!'), msg('4', 'c', 'bye')]
    const before = JSON.stringify(messages)
    const out = applyFilters(messages, [hide, collapse, off])
    expect(out.shown.map((m) => m.id)).toEqual(['1', '3', '4'])
    expect([...out.collapsed.entries()]).toEqual([['3', collapse]])
    expect(out.hiddenCount).toBe(1)
    expect(JSON.stringify(messages)).toBe(before)
  })

  it('gives back the same array when nothing is active, or nothing is hidden', () => {
    const messages = [msg('1', 'a', 'spoiler'), msg('2', 'a', 'hello')]
    expect(applyFilters(messages, []).shown).toBe(messages)
    expect(applyFilters(messages, [off]).shown).toBe(messages)
    const out = applyFilters(messages, [collapse])
    expect(out.shown).toBe(messages)
    expect(out.collapsed.has('1')).toBe(true)
  })
})

describe('per-account rules', () => {
  const a = rule({ id: 'ra', pattern: 'alpha', action: 'hide' })
  const b = rule({ id: 'rb', pattern: 'beta', action: 'collapse' })
  const store: FilterStore = { 'irc:1': [a], 'discord:2': [b] }

  it('reads only the account asked for', () => {
    expect(rulesFor(store, 'irc:1')).toEqual([a])
    expect(rulesFor(store, 'discord:2')).toEqual([b])
    expect(rulesFor(store, 'matrix:3')).toEqual([])
    expect(rulesFor(store, '')).toEqual([])
  })

  it('a rule on one account does nothing on another', () => {
    const m = msg('1', 'x', 'alpha beta')
    expect(classify(rulesFor(store, 'irc:1'), m)?.action).toBe('hide')
    expect(classify(rulesFor(store, 'discord:2'), m)?.action).toBe('collapse')
    expect(classify(rulesFor(store, 'matrix:3'), m)).toBeNull()
  })

  it('adds, edits, moves and removes without touching other accounts', () => {
    const c = rule({ id: 'rc', pattern: 'gamma', action: 'hide' })
    let next = upsertRule(store, 'irc:1', c)
    expect(rulesFor(next, 'irc:1').map((r) => r.id)).toEqual(['ra', 'rc'])
    expect(next['discord:2']).toBe(store['discord:2'])
    expect(rulesFor(store, 'irc:1')).toEqual([a])

    next = upsertRule(next, 'irc:1', { ...c, pattern: 'delta' })
    expect(rulesFor(next, 'irc:1').map((r) => r.pattern)).toEqual(['alpha', 'delta'])

    next = setRuleAction(next, 'irc:1', 'ra', 'off')
    expect(rulesFor(next, 'irc:1')[0].action).toBe('off')
    expect(setRuleAction(next, 'irc:1', 'nope', 'hide')).toBe(next)

    next = removeRule(next, 'irc:1', 'ra')
    next = removeRule(next, 'irc:1', 'rc')
    expect('irc:1' in next).toBe(false)
    expect(next['discord:2']).toEqual([b])
  })
})

describe('the stored form', () => {
  it('round-trips through JSON', () => {
    const store: FilterStore = {
      'irc:1': [rule({ id: 'a', pattern: 'x+y', flags: 'is', label: 'XY', fields: ['body', 'sender'], action: 'collapse' })]
    }
    const written = JSON.parse(JSON.stringify(serializeFilterStore(store)))
    expect(parseFilterStore(written)).toEqual(store)
  })

  it('survives anything in the file', () => {
    expect(parseFilterStore(undefined)).toEqual({})
    expect(parseFilterStore(null)).toEqual({})
    expect(parseFilterStore('nonsense')).toEqual({})
    expect(parseFilterStore([1, 2])).toEqual({})
    expect(parseFilterStore({ 'irc:1': 'not a list' })).toEqual({})
  })

  it('drops broken entries, keeps the rest, and repairs what it can', () => {
    const parsed = parseFilterStore({
      'irc:1': [
        null,
        { pattern: 'no id' },
        { id: 'k', pattern: 'keep', flags: 'gIx', fields: ['nick', 'sender', 'sender'], action: 'explode' },
        { id: 'k', pattern: 'duplicate id' },
        { id: 'd', pattern: 'defaults' }
      ],
      'empty:2': []
    })
    expect(parsed).toEqual({
      'irc:1': [
        { id: 'k', pattern: 'keep', flags: 'i', label: '', fields: ['sender'], action: 'off' },
        { id: 'd', pattern: 'defaults', flags: 'i', label: '', fields: ['body'], action: 'off' }
      ]
    })
  })

  it('makes new rules with sensible defaults and unique ids', () => {
    const one = newRule()
    const two = newRule()
    expect(one.id).not.toBe(two.id)
    expect(one).toMatchObject({ pattern: '', flags: 'i', fields: ['body'], action: 'collapse' })
  })
})
