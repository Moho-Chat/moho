import { useEffect, useMemo, useState } from 'react'
import { useChat, usePref } from '../../state/hooks'
import { ConfirmButton } from '../ConfirmButton'
import { Icon, ServiceMark } from '../Icon'
import { SettingsSection } from './controls'
import { serviceIcon } from '../../lib/util'
import {
  compilePattern,
  FILTERS_PREF,
  MAX_SUBJECT_LENGTH,
  newRule,
  normalizeFlags,
  parseFilterStore,
  removeRule,
  ruleName,
  rulesFor,
  serializeFilterStore,
  setRuleAction,
  upsertRule,
  type FilterAction,
  type FilterField,
  type FilterRule,
  type FilterStore
} from '../../lib/messagefilters'

/**
 * Message filters (#359): each account's rules, in the three groups they
 * act as, with the editor opening where it was asked for - under the rule
 * being edited, or at the head of the group a new one was added to.
 */

const GROUPS: { action: FilterAction; title: string; description: string }[] = [
  {
    action: 'hide',
    title: 'Hide',
    description: 'Matching messages are left out of the conversation. They are still received, counted and searchable.'
  },
  {
    action: 'collapse',
    title: 'Collapse',
    description: 'Matching messages are folded to one line naming the filter, which opens to the message when clicked.'
  },
  {
    action: 'off',
    title: 'Off',
    description: 'Kept here for later, but not applied to anything.'
  }
]

const ACTION_LABELS: { value: FilterAction; label: string }[] = [
  { value: 'hide', label: 'Hide' },
  { value: 'collapse', label: 'Collapse' },
  { value: 'off', label: 'Off' }
]

const FLAG_LABELS: { flag: string; label: string; title: string }[] = [
  { flag: 'i', label: 'Ignore case', title: 'i - "Spam" matches spam' },
  { flag: 'm', label: 'Multiline', title: 'm - ^ and $ match at every line' },
  { flag: 's', label: 'Dot matches newline', title: 's - . also matches a line break' },
  { flag: 'u', label: 'Unicode', title: 'u - full Unicode, \\p{…} classes' }
]

const FIELD_LABELS: { field: FilterField; label: string }[] = [
  { field: 'body', label: 'Message text' },
  { field: 'sender', label: 'Sender name' }
]

const EMPTY = {}

export function FilterSettings(): JSX.Element {
  const accounts = useChat((s) => s.accounts)
  const [stored, setStored] = usePref<unknown>(FILTERS_PREF, EMPTY)
  const filters = useMemo(() => parseFilterStore(stored), [stored])
  const [accountId, setAccountId] = useState('')
  /** The rule open in the editor, by id; `new:<action>` for one being added to that group. */
  const [editing, setEditing] = useState<string | null>(null)

  // The first account until one is chosen, and again if the chosen one goes away.
  useEffect(() => {
    if (!accounts.some((a) => a.id === accountId)) setAccountId(accounts[0]?.id ?? '')
  }, [accounts, accountId])
  useEffect(() => setEditing(null), [accountId])

  const save = (next: FilterStore): void => setStored(serializeFilterStore(next))
  const rules = rulesFor(filters, accountId)

  if (accounts.length === 0) {
    return (
      <SettingsSection
        title="Message filters"
        description="Filters belong to an account. Add an account, and its filters can be set up here."
      />
    )
  }

  return (
    <>
      <SettingsSection
        title="Account"
        description="Each account has its own filters, tried against messages in that account's conversations only. Your own messages and joins, parts and other notices are never filtered."
      >
        <div className="setting-row">
          <div className="setting-text">
            <div>Filters for</div>
            <div className="small muted">
              {rules.length === 0
                ? 'No filters yet.'
                : `${rules.length} filter${rules.length === 1 ? '' : 's'}, ${rules.filter((r) => r.action !== 'off').length} in use.`}
            </div>
          </div>
          <div className="setting-actions filter-account">
            {(() => {
              const current = accounts.find((a) => a.id === accountId)
              return current ? <ServiceMark icon={serviceIcon(current.service)} size={16} /> : null
            })()}
            <select
              className="text-field"
              aria-label="Account"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
            >
              {accounts.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.displayName || a.id} ({a.service})
                </option>
              ))}
            </select>
          </div>
        </div>
      </SettingsSection>

      {GROUPS.map((group) => {
        const inGroup = rules.filter((r) => r.action === group.action)
        const adding = editing === `new:${group.action}`
        return (
          <div key={group.action} className="settings-section filter-group">
            <div className="filter-group-head">
              <h4 className="settings-section-title section-label">
                {group.title}
                {inGroup.length > 0 && <span className="filter-count">{inGroup.length}</span>}
              </h4>
              {!adding && (
                <button type="button" className="button quiet small" onClick={() => setEditing(`new:${group.action}`)}>
                  <Icon name="add" size={16} />
                  Add filter
                </button>
              )}
            </div>
            <p className="small muted settings-section-desc">{group.description}</p>
            {(adding || inGroup.length > 0) && (
              <div className="card settings-card">
                {adding && (
                  <RuleEditor
                    initial={newRule({ action: group.action })}
                    isNew
                    onCancel={() => setEditing(null)}
                    onSave={(rule) => {
                      save(upsertRule(filters, accountId, rule))
                      setEditing(null)
                    }}
                  />
                )}
                {inGroup.map((rule) =>
                  editing === rule.id ? (
                    <RuleEditor
                      key={rule.id}
                      initial={rule}
                      onCancel={() => setEditing(null)}
                      onSave={(next) => {
                        save(upsertRule(filters, accountId, next))
                        setEditing(null)
                      }}
                    />
                  ) : (
                    <RuleRow
                      key={rule.id}
                      rule={rule}
                      onEdit={() => setEditing(rule.id)}
                      onMove={(action) => save(setRuleAction(filters, accountId, rule.id, action))}
                      onDelete={() => save(removeRule(filters, accountId, rule.id))}
                    />
                  )
                )}
              </div>
            )}
          </div>
        )
      })}
    </>
  )
}

function RuleRow({
  rule,
  onEdit,
  onMove,
  onDelete
}: {
  rule: FilterRule
  onEdit: () => void
  onMove: (action: FilterAction) => void
  onDelete: () => void
}): JSX.Element {
  const compiled = compilePattern(rule.pattern, rule.flags)
  return (
    <div className="setting-row filter-rule">
      <div className="setting-text">
        <div className="ellipsis">{ruleName(rule)}</div>
        <div className="small muted filter-rule-meta">
          {rule.label?.trim() && <code className="filter-pattern">/{rule.pattern}/{normalizeFlags(rule.flags)}</code>}
          <span>
            {rule.fields.map((f) => FIELD_LABELS.find((x) => x.field === f)?.label).join(' or ')}
          </span>
        </div>
        {!compiled.ok && (
          <div className="small filter-error" role="alert">
            <Icon name="error" size={14} /> {compiled.error} This filter matches nothing until it is fixed.
          </div>
        )}
      </div>
      <div className="setting-segmented" role="group" aria-label="Group">
        {ACTION_LABELS.map((opt) => (
          <button
            key={opt.value}
            type="button"
            className={rule.action === opt.value ? 'active' : undefined}
            onClick={() => rule.action !== opt.value && onMove(opt.value)}
          >
            {opt.label}
          </button>
        ))}
      </div>
      <div className="setting-actions">
        <button type="button" className="button subtle" onClick={onEdit}>
          Edit
        </button>
        <ConfirmButton label="Delete" question="Delete this filter?" confirmLabel="Delete" danger onConfirm={onDelete} />
      </div>
    </div>
  )
}

/**
 * The regex editor: pattern, flags, what it is tried against, its group,
 * and a box to try it on before saving. Validated as it is typed, and a
 * pattern that will not compile - or that could freeze the window - cannot
 * be saved.
 */
function RuleEditor({
  initial,
  isNew,
  onSave,
  onCancel
}: {
  initial: FilterRule
  isNew?: boolean
  onSave: (rule: FilterRule) => void
  onCancel: () => void
}): JSX.Element {
  const [draft, setDraft] = useState<FilterRule>(initial)
  const [sample, setSample] = useState('')
  const compiled = compilePattern(draft.pattern, draft.flags)
  const error = draft.pattern === '' ? null : compiled.ok ? null : compiled.error
  const canSave = compiled.ok && draft.fields.length > 0
  const patch = (p: Partial<FilterRule>): void => setDraft((d) => ({ ...d, ...p }))

  const toggleFlag = (flag: string): void =>
    patch({ flags: normalizeFlags(draft.flags.includes(flag) ? draft.flags.replace(flag, '') : draft.flags + flag) })
  const toggleField = (field: FilterField): void =>
    patch({ fields: draft.fields.includes(field) ? draft.fields.filter((f) => f !== field) : [...draft.fields, field] })

  const submit = (): void => {
    if (!canSave) return
    onSave({ ...draft, label: draft.label?.trim() ?? '', flags: normalizeFlags(draft.flags) })
  }

  return (
    <form
      className="filter-editor"
      onSubmit={(e) => {
        e.preventDefault()
        submit()
      }}
      onKeyDown={(e) => {
        if (e.key === 'Escape') {
          e.stopPropagation()
          onCancel()
        }
      }}
    >
      <label className="filter-editor-field">
        <span className="small muted">Pattern</span>
        <div className={`filter-pattern-input${error ? ' invalid' : ''}`}>
          <span className="filter-slash">/</span>
          <input
            className="text-field filter-mono"
            value={draft.pattern}
            autoFocus
            spellCheck={false}
            placeholder="buy (cheap|discount) \w+"
            aria-invalid={!!error}
            aria-describedby={error ? `filter-error-${draft.id}` : undefined}
            onChange={(e) => patch({ pattern: e.target.value })}
          />
          <span className="filter-slash">/{normalizeFlags(draft.flags)}</span>
        </div>
      </label>
      {error && (
        <div id={`filter-error-${draft.id}`} className="small filter-error" role="alert">
          <Icon name="error" size={14} /> {error}
        </div>
      )}

      <div className="filter-editor-options">
        {FLAG_LABELS.map((f) => (
          <label key={f.flag} className="small checkbox-row" title={f.title}>
            <input type="checkbox" checked={draft.flags.includes(f.flag)} onChange={() => toggleFlag(f.flag)} />
            {f.label}
          </label>
        ))}
      </div>

      <div className="filter-editor-options">
        <span className="small muted">Match against</span>
        {FIELD_LABELS.map((f) => (
          <label key={f.field} className="small checkbox-row">
            <input type="checkbox" checked={draft.fields.includes(f.field)} onChange={() => toggleField(f.field)} />
            {f.label}
          </label>
        ))}
        {draft.fields.length === 0 && <span className="small filter-error">Choose at least one.</span>}
      </div>

      <label className="filter-editor-field">
        <span className="small muted">Name (optional) - shown on collapsed messages</span>
        <input
          className="text-field"
          value={draft.label ?? ''}
          placeholder="Spoilers"
          onChange={(e) => patch({ label: e.target.value })}
        />
      </label>

      <div className="filter-editor-field">
        <span className="small muted">Group</span>
        <div className="setting-segmented filter-editor-group" role="group" aria-label="Group">
          {ACTION_LABELS.map((opt) => (
            <button
              key={opt.value}
              type="button"
              className={draft.action === opt.value ? 'active' : undefined}
              onClick={() => patch({ action: opt.value })}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <label className="filter-editor-field">
        <span className="small muted">Try it</span>
        <textarea
          className="text-field filter-mono filter-sample"
          rows={2}
          value={sample}
          spellCheck={false}
          placeholder="Paste a message to test the pattern against"
          onChange={(e) => setSample(e.target.value)}
        />
      </label>
      {sample && <SampleResult pattern={draft.pattern} flags={draft.flags} text={sample} />}

      <div className="button-row filter-editor-buttons">
        <button type="submit" className="button primary" disabled={!canSave}>
          {isNew ? 'Add filter' : 'Save'}
        </button>
        <button type="button" className="button subtle" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  )
}

/** Whether the sample matches, with the matched part marked. */
function SampleResult({ pattern, flags, text }: { pattern: string; flags: string; text: string }): JSX.Element {
  const compiled = compilePattern(pattern, flags)
  if (!compiled.ok) return <div className="small muted filter-sample-result">Fix the pattern to test it.</div>
  const subject = text.slice(0, MAX_SUBJECT_LENGTH)
  let match: RegExpExecArray | null = null
  try {
    match = compiled.regex.exec(subject)
  } catch {
    match = null
  }
  if (!match) {
    return (
      <div className="small filter-sample-result" role="status">
        <Icon name="close" size={14} /> No match
      </div>
    )
  }
  const start = match.index
  const end = start + match[0].length
  return (
    <div className="small filter-sample-result matched" role="status">
      <div>
        <Icon name="check" size={14} /> Matches
      </div>
      <div className="filter-mono filter-sample-preview">
        {subject.slice(0, start)}
        <mark>{subject.slice(start, end)}</mark>
        {subject.slice(end)}
      </div>
    </div>
  )
}
