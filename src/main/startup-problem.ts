import type { Question } from './ask'

/**
 * Why the daemon could not open the saved accounts, as it says it on its way
 * out: one line, `nobilis-startup-problem {...}` (nobilis/src/atrest.rs).
 */
export interface StartupProblem {
  message: string
  detail: string
  /** The button that takes the files as they are, or null when there is no such choice. */
  accept: string | null
}

/** What the daemon is started with once the person has pressed that button. */
export const ACCEPT_RESTORED = '--accept-restored'

export function startupProblemIn(line: string): StartupProblem | null {
  const said = /^nobilis-startup-problem (\{.*\})$/.exec(line.trim())
  if (!said) return null
  try {
    const { message, detail, accept } = JSON.parse(said[1])
    if (typeof message !== 'string' || typeof detail !== 'string') return null
    return { message, detail, accept: typeof accept === 'string' ? accept : null }
  } catch {
    return null
  }
}

/** The question it becomes. The first button quits, and is what Enter and Escape press. */
export function problemQuestion(problem: StartupProblem): Question {
  return {
    message: problem.message,
    detail: problem.detail,
    buttons: problem.accept ? ['Quit moho', problem.accept] : ['Quit moho'],
    safe: 0
  }
}

/** The notices in an answer to `storageNotices`, or in a `storageNotice` event, that were not shown yet. */
export function newNotices(answer: unknown, shown: Set<string>): string[] {
  const list = Array.isArray(answer) ? answer : (answer as { notices?: unknown } | null)?.notices
  if (!Array.isArray(list)) return []
  const texts: string[] = []
  for (const one of list as { id?: unknown; text?: unknown }[]) {
    if (typeof one?.id !== 'string' || typeof one.text !== 'string' || shown.has(one.id)) continue
    shown.add(one.id)
    texts.push(one.text)
  }
  return texts
}
