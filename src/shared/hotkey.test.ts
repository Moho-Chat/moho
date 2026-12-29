import { describe, expect, it } from 'vitest'
import { hotkeyRefusal, isHotkey } from './hotkey'

describe('the global shortcut (C8)', () => {
  it('takes ordinary combinations', () => {
    for (const a of ['Control+Shift+M', 'Control+Alt+M', 'Super+Space', 'Control+M', 'Alt+F1', 'Shift+F9', 'Control+Shift+Space', 'Alt+`', 'Control+Alt+Shift+Super+K']) expect(hotkeyRefusal(a), a).toBeNull()
  })

  it('refuses the ones other programs live by', () => {
    for (const a of ['Control+C', 'Control+V', 'Control+Z', 'Super+C', 'Alt+Tab', 'Alt+F4', 'Shift+A', 'Shift+Return', 'Control+Left', 'Control+Shift+Escape', 'Control+Alt+Delete']) {
      expect(hotkeyRefusal(a), a).not.toBeNull()
      // One recorded before this rule goes on working.
      expect(isHotkey(a), a).toBe(true)
    }
  })

  it('refuses what is not a combination', () => {
    for (const a of ['', 'A', 'F5', 'Control', 'Control+', 'Control++', 'Control+Control+M', 'Hyper+M', 'Control+Mouse1', 'MediaPlayPause', 'CommandOrControl+M', 'Control+M\n', 'Control+É', ['Control+Shift+M'], null, 7]) {
      expect(isHotkey(a), String(a)).toBe(false)
      expect(hotkeyRefusal(a), String(a)).not.toBeNull()
    }
  })
})
