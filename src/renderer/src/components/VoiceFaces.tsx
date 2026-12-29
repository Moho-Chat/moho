import { Avatar } from './Avatar'

/** How many faces fit in the row. */
const MOST = 8

/** Who is in a voice channel whose heading is folded: their faces in a row, in place of the list of them. */
export function VoiceFaces({ people, accountId }: { people: { userId: string; name: string; avatarUrl?: string | null }[]; accountId: string }): JSX.Element {
  return (
    <div className="voice-faces" title={people.map((p) => p.name).join(', ')}>
      {people.slice(0, MOST).map((p) => (
        <Avatar key={p.userId} name={p.name} url={p.avatarUrl ?? undefined} size={20} accountId={accountId} />
      ))}
      {people.length > MOST && <span className="small muted">+{people.length - MOST}</span>}
    </div>
  )
}
