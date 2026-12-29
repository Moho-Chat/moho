import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Modal } from './Modal'
import { Icon, IconButton } from './Icon'
import { deepLinkAccountLabel, type DeepLinkPrompt } from '../lib/deeplink-account'
import { useEscapeLayer } from '../lib/layers'
import { classes } from '../lib/util'
import { useChat, useStore } from '../state/hooks'

/**
 * One confirmation and account-choice question for deep links and Meet/invite
 * cards (issue 372: C3, C15, D19).
 *
 * When opened from a click inside the window (`choice.anchor`), sits right next
 * to the click as a compact popover card. When triggered by an OS protocol
 * handler (no anchor), opens centered as a modal dialog.
 */
export function DeepLinkAccountModal(): JSX.Element | null {
  const store = useStore()
  const choice = useChat((s) => s.deepLinkChoice)
  const route = useChat((s) => s.route)
  const [selectedId, setSelectedId] = useState('')

  useEffect(() => {
    if (!choice) return
    if (choice.accounts.length === 0 && choice.allowGuest) {
      setSelectedId('guest')
    } else {
      setSelectedId(choice.suggestedId ?? choice.accounts[0]?.id ?? '')
    }
  }, [choice])

  if (!choice) return null

  const cancel = (): void => store.resolveDeepLinkChoice(null)
  const confirm = (): void => {
    if (!selectedId) return
    store.resolveDeepLinkChoice(selectedId)
  }

  const content = (
    <PromptBody
      choice={choice}
      routeKind={route.kind}
      selectedId={selectedId}
      onSelect={setSelectedId}
      onCancel={cancel}
      onConfirm={confirm}
    />
  )

  if (choice.anchor) {
    return (
      <AnchoredConfirm choice={choice} onCancel={cancel}>
        {content}
      </AnchoredConfirm>
    )
  }

  return (
    <Modal title={choice.title} icon={choice.icon} onClose={cancel}>
      {content}
    </Modal>
  )
}

function PromptBody({
  choice,
  routeKind,
  selectedId,
  onSelect,
  onCancel,
  onConfirm
}: {
  choice: DeepLinkPrompt
  routeKind?: 'tor' | 'proxy'
  selectedId: string
  onSelect: (id: string) => void
  onCancel: () => void
  onConfirm: () => void
}): JSX.Element {
  return (
    <>
      <div className="dialog-body deeplink-confirm-body">
        <div className="deeplink-target small selectable">{choice.target}</div>
        {choice.note && <p className="small muted deeplink-note">{choice.note}</p>}

        {choice.accounts.length === 1 && !choice.allowGuest && (
          <div className="deeplink-account-row small">
            <span className="muted">Account</span>
            <span className="deeplink-account-name ellipsis">
              {deepLinkAccountLabel(choice.accounts[0], routeKind)}
            </span>
          </div>
        )}

        {choice.accounts.length === 0 && choice.allowGuest && (
          <div className="deeplink-account-row small">
            <span className="muted">Account</span>
            <span className="deeplink-account-name ellipsis">Guest (no Google Chat account)</span>
          </div>
        )}

        {choice.accounts.length > 1 && (
          <div className="deeplink-account-section">
            <div className="small muted">Account</div>
            <div className="deeplink-account-list" role="radiogroup" aria-label="Account">
              {choice.accounts.map((account) => {
                const active = account.id === selectedId
                return (
                  <button
                    key={account.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    className={classes('deeplink-account-option', active && 'active')}
                    onClick={() => onSelect(account.id)}
                  >
                    <Icon name={active ? 'radio_button_checked' : 'radio_button_unchecked'} size={16} />
                    <span className="ellipsis">{deepLinkAccountLabel(account, routeKind)}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>

      <div className="dialog-actions">
        <button type="button" className="button quiet" autoFocus onClick={onCancel}>
          Cancel
        </button>
        <button type="button" className="button primary" disabled={!selectedId} onClick={onConfirm}>
          {choice.confirmLabel}
        </button>
      </div>
    </>
  )
}

function AnchoredConfirm({
  choice,
  onCancel,
  children
}: {
  choice: DeepLinkPrompt
  onCancel: () => void
  children: React.ReactNode
}): JSX.Element {
  const box = useRef<HTMLDivElement>(null)
  const [pos, setPos] = useState<{ left: number; top: number } | null>(null)
  const anchor = choice.anchor!

  useEscapeLayer(onCancel)

  useLayoutEffect(() => {
    const el = box.current
    if (!el) return
    const place = (): void => {
      const { width, height } = el.getBoundingClientRect()
      const margin = 8
      const vw = window.innerWidth
      const vh = window.innerHeight
      const left = Math.min(Math.max(margin, anchor.x), Math.max(margin, vw - width - margin))
      const below = anchor.y + anchor.h + 6
      const above = anchor.y - height - 6
      const top = below + height <= vh - margin ? below : Math.max(margin, Math.min(above, vh - height - margin))
      setPos({ left, top })
    }
    place()
    window.addEventListener('resize', place)
    return () => window.removeEventListener('resize', place)
  }, [anchor, choice])

  useEffect(() => {
    const away = (e: MouseEvent): void => {
      if (!box.current?.contains(e.target as Node)) onCancel()
    }
    window.addEventListener('mousedown', away, true)
    return () => window.removeEventListener('mousedown', away, true)
  }, [onCancel])

  return createPortal(
    <div
      ref={box}
      className="deeplink-confirm"
      role="dialog"
      aria-label={choice.title}
      style={pos ? { left: pos.left, top: pos.top } : { visibility: 'hidden' }}
    >
      <div className="deeplink-confirm-head">
        <Icon name={choice.icon} size={18} />
        <span className="deeplink-confirm-title ellipsis">{choice.title}</span>
        <IconButton name="close" size={16} title="Cancel" onClick={onCancel} />
      </div>
      {children}
    </div>,
    document.body
  )
}
