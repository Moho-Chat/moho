import { dialog, type BrowserWindow, type MessageBoxOptions } from 'electron'
import { visibleName } from '../shared/filenames'
import { log } from './log'

/**
 * Questions the main process puts itself, in a dialog of the system's.
 *
 * For what the window must not decide alone: it draws what strangers send, so
 * a yes that comes from it is not known to be the person's.
 */
export interface Question {
  message: string
  detail: string
  /** The buttons, in order. One of them is the safe one, which Enter presses. */
  buttons: string[]
  safe: number
  /** What Escape and closing the dialog mean, where that is not the safe button. */
  cancel?: number
}

/** Text from outside, as it goes into a question: on one line, with nothing hidden, and not so long that the question is pushed away. */
export function quoted(text: unknown, most = 80): string {
  const line = visibleName(String(text ?? '')).replace(/\s+/g, ' ').trim()
  const signs = [...line]
  if (signs.length <= most) return line
  // The end is kept: on a file name it is the part that says what the file is.
  const tail = Math.min(24, Math.floor(most / 3))
  return `${signs.slice(0, most - tail - 1).join('')}…${signs.slice(-tail).join('')}`
}

/** Which button was pressed. */
export async function askPerson(parent: BrowserWindow | null, question: Question): Promise<number> {
  const options: MessageBoxOptions = {
    type: 'warning',
    title: 'moho',
    message: question.message,
    detail: question.detail,
    buttons: question.buttons,
    defaultId: question.safe,
    cancelId: question.cancel ?? question.safe,
    noLink: true
  }
  // For the check scripts, which run with no screen to answer on. Only ever the safe answer.
  if (process.env.MOHO_UI_SHOTS === '1' && process.env.MOHO_DIALOG_ANSWERS === 'cancel') {
    log.info(`[ask] ${question.message} | ${question.detail.replace(/\n+/g, ' / ')} | ${question.buttons.join(', ')}`)
    return question.cancel ?? question.safe
  }
  const { response } = parent && !parent.isDestroyed() ? await dialog.showMessageBox(parent, options) : await dialog.showMessageBox(options)
  return response
}
