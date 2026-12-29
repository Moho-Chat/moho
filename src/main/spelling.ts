import { app, session } from 'electron'

/** The languages the client's windows check spelling in, while they are held back. */
let held: string[] | null = null

/**
 * Keeps Chromium from fetching spelling dictionaries on its own. It starts to as soon as a session is there, before a
 * proxy can be set on it, and asks Google directly - also when everything is to go through Tor. So this comes before
 * any session is made. Only the client's own windows are given their languages back (`releaseSpelling`): nothing is
 * written on the sign-in pages, or in the web helper, that needs checking.
 */
export function holdSpelling(): void {
  app.on('session-created', (made) => {
    if (made === session.defaultSession) held = made.getSpellCheckerLanguages()
    made.setSpellCheckerLanguages([])
  })
}

/** Checks spelling in the client's windows from here on. For when the way out of their session is settled. */
export function releaseSpelling(): void {
  const languages = held
  held = null
  if (languages && languages.length > 0) session.defaultSession.setSpellCheckerLanguages(languages)
}
