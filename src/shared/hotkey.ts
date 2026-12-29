/**
 * Which key combinations moho may take for itself from every other program (C8).
 *
 * A global shortcut is taken away from whatever is in front, so this is a list
 * of what may be taken, not of what may not: modifiers and one key that both
 * exist, and not a combination other programs live by.
 */
const MODIFIERS: ReadonlySet<string> = new Set(['Control', 'Alt', 'Shift', 'Super'])
const NAMED: ReadonlySet<string> = new Set([
  ...['Space', 'Tab', 'Backspace', 'Delete', 'Insert', 'Return', 'Escape'],
  ...['Up', 'Down', 'Left', 'Right', 'Home', 'End', 'PageUp', 'PageDown']
])
const isF = (key: string): boolean => /^F([1-9]|1\d|2[0-4])$/.test(key)
/** One sign on a key. "+" separates the parts and cannot be one. */
const isSign = (key: string): boolean => /^[!-*,-`{-~]$/.test(key)

/** Undo, copy, paste, save, close and the rest of what Ctrl (Cmd on a Mac) with one letter means nearly everywhere. */
const COMMON_LETTERS: ReadonlySet<string> = new Set('ACFNOPQSTVWXYZ')
/** Moving through text and between windows. */
const COMMON_KEYS: ReadonlySet<string> = new Set(['Tab', 'Escape', 'Return', 'Backspace', 'Delete', 'Up', 'Down', 'Left', 'Right', 'Home', 'End'])

/** The parts of a combination, or null when it is not one. */
function partsOf(accelerator: unknown): { mods: Set<string>; key: string } | null {
  if (typeof accelerator !== 'string' || accelerator.length > 40) return null
  const parts = accelerator.split('+')
  const key = parts.pop() ?? ''
  const mods = new Set(parts)
  if (mods.size !== parts.length || parts.length === 0 || !parts.every((m) => MODIFIERS.has(m))) return null
  return NAMED.has(key) || isF(key) || isSign(key) ? { mods, key } : null
}

/** Whether this is a combination at all. What was chosen before the rule below stays in use. */
export function isHotkey(accelerator: unknown): accelerator is string {
  return partsOf(accelerator) !== null
}

/** Why a newly chosen combination is not taken, or null when it is. */
export function hotkeyRefusal(accelerator: unknown): string | null {
  const parts = partsOf(accelerator)
  if (!parts) return 'That is not a combination moho can use'
  const { mods, key } = parts
  // Shift alone types a capital, or selects.
  if (mods.size === 1 && mods.has('Shift')) return isF(key) ? null : 'Add Ctrl or Alt: with Shift alone, other programs lose that key'
  const taken = 'Other programs use that combination. Choose another'
  if (mods.size === 1 && (mods.has('Control') || mods.has('Super')) && (COMMON_LETTERS.has(key) || COMMON_KEYS.has(key))) return taken
  if (mods.size === 1 && mods.has('Alt') && (COMMON_KEYS.has(key) || key === 'F4' || key === 'Space')) return taken
  // The ways out of a stuck program.
  if (mods.has('Control') && ((mods.has('Shift') && key === 'Escape') || (mods.has('Alt') && key === 'Delete'))) return taken
  return null
}
