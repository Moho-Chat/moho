import { Modal } from './Modal'
import { Icon } from './Icon'
import { deepLinkAccountLabel, describeDeepLinkTarget } from '../lib/deeplink-account'
import { useChat, useStore } from '../state/hooks'

/**
 * Asks which connected account should open a deep link when more than one
 * account fits (issue 372, D19).
 */
export function DeepLinkAccountModal(): JSX.Element | null {
  const store = useStore()
  const choice = useChat((s) => s.deepLinkChoice)
  const route = useChat((s) => s.route)
  if (!choice) return null

  const target = describeDeepLinkTarget(choice.link)
  return (
    <Modal title="Choose an account" icon="link" onClose={() => store.resolveDeepLinkChoice(null)}>
      <div className="dialog-body">
        <p className="small muted">More than one connected account can open this link:</p>
        <p className="small" style={{ wordBreak: 'break-all' }}>
          {target}
        </p>
        <div className="field" style={{ gap: 6, marginTop: 10 }}>
          {choice.accounts.map((account) => {
            const suggested = account.id === choice.suggestedId
            return (
              <button
                key={account.id}
                type="button"
                className={suggested ? 'button primary' : 'button'}
                style={{ justifyContent: 'flex-start' }}
                onClick={() => store.resolveDeepLinkChoice(account.id)}
              >
                <Icon name="person" size={16} />
                <span className="ellipsis">{deepLinkAccountLabel(account, route.kind)}</span>
              </button>
            )
          })}
        </div>
      </div>
      <div className="dialog-actions">
        <button type="button" className="button quiet" onClick={() => store.resolveDeepLinkChoice(null)}>
          Cancel
        </button>
      </div>
    </Modal>
  )
}
