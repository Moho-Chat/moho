import { useChat, useStore } from '../state/hooks'
import { Modal } from './Modal'

/**
 * Said once a Slack sign-in is added: Slack lists somebody's workspaces for about an hour after they sign in, so one
 * joined or made later is only found by signing in afresh.
 */
export function SlackSignedIn(): JSX.Element | null {
  const store = useStore()
  const open = useChat((s) => s.slackSignedIn)
  if (!open) return null
  const close = (): void => store.setSlackSignedIn(false)
  return (
    <Modal title="Adding more Slack workspaces" icon="info" onClose={close} className="leave-confirm" mustAnswer>
      <p className="small">
        Your Slack workspaces are on the server rail. If you join or create another one later, it won&apos;t show up until
        you sign out of Slack in moho and sign in again.
      </p>
      <div className="leave-confirm-actions">
        <button type="button" className="button primary" onClick={close} autoFocus>
          Got it
        </button>
      </div>
    </Modal>
  )
}
