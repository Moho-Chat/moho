# Changelog

Every release of moho, newest first. The release page for a version is its
section here, copied by the release workflow - a version tagged without one
is not published.

Versions are MAJOR.FEATURE.FIX: the first number is a major release, the
middle one counts protocols added and major features, the last counts
bug and security fixes. 1.1.0 would add a protocol; 1.0.5 is the fifth fix
release of 1.0.

Each section has two parts:

- **Major features** - new protocols and features too large for one commit,
  without links.
- **Fixes, patches and changes** - one short line each, linked to the commit
  that made it, including dependency updates
  (`node scripts/changelog-deps.mjs <previous tag>` lists those).

## [1.7.4]

### Fixes, patches and changes

- A server's channel list can be arranged as you like. Any channel, text or voice, can be dragged under any category and to any place in it, any category can be removed, Discord's own included, and "Use Discord's Arrangement" puts everything back. Discord's layout is only where the list starts, and nothing is changed on the server (#375) ([moho `443663f`](https://github.com/Moho-Chat/moho/commit/443663f), [moho `c01b00b`](https://github.com/Moho-Chat/moho/commit/c01b00b), [moho `f659cdc`](https://github.com/Moho-Chat/moho/commit/f659cdc))
- Sneedchat: rooms and side rooms are up a second or two after signing in ([moho `09a4143`](https://github.com/Moho-Chat/moho/commit/09a4143), [nobilis `db6c123`](https://github.com/Moho-Chat/nobilis/commit/db6c123))

## [1.7.3]

### Fixes, patches and changes

- Sneedchat: signing in is in a browser window only. The username, password and TOTP form is gone, along with moho's own answering of the forum's captcha and gate, which changed too often to follow. An account added with a password stays connected while its session lasts, then asks you to use "Sign in with a browser"; the saved password is no longer read (#340) ([moho `03fe5eb`](https://github.com/Moho-Chat/moho/commit/03fe5eb), [nobilis `072f8d1`](https://github.com/Moho-Chat/nobilis/commit/072f8d1))
- Sneedchat: a new account's first room, #general, now shows as joined under Add or join, so switching another room on no longer closes it and deletes its history ([moho `1b163ee`](https://github.com/Moho-Chat/moho/commit/1b163ee), [nobilis `68dcf7e`](https://github.com/Moho-Chat/nobilis/commit/68dcf7e))
- Signing in to a disconnected account shows it and its rooms again ([moho `ab7dcbf`](https://github.com/Moho-Chat/moho/commit/ab7dcbf), [nobilis `79c44f4`](https://github.com/Moho-Chat/nobilis/commit/79c44f4))
- A sign-in window no longer closes itself when its page reloads, as the forum's browser check does ([moho `78d68f9`](https://github.com/Moho-Chat/moho/commit/78d68f9))
- Windows high contrast themes: whatever is pointed at is plain white, rows, options, icon buttons and drop-down lists included ([moho `ef69ddf`](https://github.com/Moho-Chat/moho/commit/ef69ddf))
- Building from the PKGBUILD: cmake and clang are named as build dependencies ([moho `353e1c1`](https://github.com/Moho-Chat/moho/commit/353e1c1))

## [1.7.2]

### Fixes, patches and changes

- Security: a web page, a link or a frame can no longer take over one of moho's windows. Links go to the browser, and the microphone, camera and screen are granted only to moho's own pages; sign-in pages used to be granted everything (#372) ([moho `ffdeb9e`](https://github.com/Moho-Chat/moho/commit/ffdeb9e), [moho `3694e3c`](https://github.com/Moho-Chat/moho/commit/3694e3c))
- Security: moho asks before Tor or a proxy is turned off or loosened for anything, before an XMPP certificate is trusted, before the logs are uploaded to paste.gg, and before anything but a picture, video, sound or text file is opened. Global hotkeys are limited to combinations other programs do not rely on (#372) ([moho `ea9720e`](https://github.com/Moho-Chat/moho/commit/ea9720e), [moho `7cf73aa`](https://github.com/Moho-Chat/moho/commit/7cf73aa), [moho `1b25b62`](https://github.com/Moho-Chat/moho/commit/1b25b62), [moho `15e958e`](https://github.com/Moho-Chat/moho/commit/15e958e))
- Security: a link or an invitation that would join, subscribe or call (moho links, invite cards, Meet cards) asks first, naming where it goes and which account does it, with no account chosen for you when several fit (#372) ([moho `1ae1ea1`](https://github.com/Moho-Chat/moho/commit/1ae1ea1), [moho `1da518b`](https://github.com/Moho-Chat/moho/commit/1da518b))
- Security: accounts that go through Tor or a proxy keep to it for pictures, saved files, notification faces, sign-ins, re-sign-ins (Slack, Discord and others) and at startup. Google Chat's browser sign-in is refused for them, and the spelling dictionary is no longer fetched outside it (#372) ([moho `5021faa`](https://github.com/Moho-Chat/moho/commit/5021faa), [moho `6903eaf`](https://github.com/Moho-Chat/moho/commit/6903eaf), [moho `7550d6f`](https://github.com/Moho-Chat/moho/commit/7550d6f), [moho `177b47d`](https://github.com/Moho-Chat/moho/commit/177b47d), [moho `e562c4e`](https://github.com/Moho-Chat/moho/commit/e562c4e), [nobilis `e28dadd`](https://github.com/Moho-Chat/nobilis/commit/e28dadd), [nobilis `5331adf`](https://github.com/Moho-Chat/nobilis/commit/5331adf))
- Security: the GIF picker and links never use an account you did not pick or one that is disconnected. Outside Discord, the picker asks once which Discord account to search with and has a Change button (#372) ([moho `c5ca26f`](https://github.com/Moho-Chat/moho/commit/c5ca26f), [moho `a8865de`](https://github.com/Moho-Chat/moho/commit/a8865de), [nobilis `bf0657f`](https://github.com/Moho-Chat/nobilis/commit/bf0657f))
- Security: what others send is held to limits. Answers and files are read only up to a size, links in messages cannot reach this computer or your local network (servers you have accounts on still work), and Sneedchat's cookies and sign-in stay with its site (#372) ([moho `be4293c`](https://github.com/Moho-Chat/moho/commit/be4293c), [moho `0ea6df7`](https://github.com/Moho-Chat/moho/commit/0ea6df7), [nobilis `88fb1f2`](https://github.com/Moho-Chat/nobilis/commit/88fb1f2), [nobilis `2fbf81e`](https://github.com/Moho-Chat/nobilis/commit/2fbf81e), [nobilis `227fe32`](https://github.com/Moho-Chat/nobilis/commit/227fe32), [nobilis `26c2237`](https://github.com/Moho-Chat/nobilis/commit/26c2237))
- Security: received files show and save their names without hidden or direction-changing characters, the daemon's cache keeps only picture, sound and video endings, and on Windows what arrives is marked as coming from the internet (#372) ([moho `7cf73aa`](https://github.com/Moho-Chat/moho/commit/7cf73aa), [nobilis `aaf5dfb`](https://github.com/Moho-Chat/nobilis/commit/aaf5dfb), [nobilis `e45485b`](https://github.com/Moho-Chat/nobilis/commit/e45485b))
- Security, DCC: a resumed transfer continues only its own part file and only for the sender it came from, a finished file never replaces one that is there, and more local addresses are refused. Part files from earlier versions are not resumed (#372) ([moho `d3e1e3a`](https://github.com/Moho-Chat/moho/commit/d3e1e3a), [nobilis `dc6acc8`](https://github.com/Moho-Chat/nobilis/commit/dc6acc8), [nobilis `a4b7daa`](https://github.com/Moho-Chat/nobilis/commit/a4b7daa))
- Security: a malformed message can no longer blank the window; a message that cannot be drawn is shown as plain text. A preference cannot be named to reach into moho itself, and only a real YouTube link gets a YouTube card (#372) ([moho `af17927`](https://github.com/Moho-Chat/moho/commit/af17927), [moho `b4a6665`](https://github.com/Moho-Chat/moho/commit/b4a6665), [moho `a66f9ed`](https://github.com/Moho-Chat/moho/commit/a66f9ed))
- Security: more of what is kept on disk is encrypted: Discord's saved session and the keys of cached media, and the Matrix and Signal stores. An existing Matrix or Signal store stays as it is until you next sign in to or link that account (#372) ([moho `247862f`](https://github.com/Moho-Chat/moho/commit/247862f), [nobilis `902939a`](https://github.com/Moho-Chat/nobilis/commit/902939a), [nobilis `7a2a7af`](https://github.com/Moho-Chat/nobilis/commit/7a2a7af), [nobilis `f629ba0`](https://github.com/Moho-Chat/nobilis/commit/f629ba0), [nobilis `736dfd0`](https://github.com/Moho-Chat/nobilis/commit/736dfd0))
- Security: the app and its daemon check each other. On Windows the connection between them is yours alone and the daemon proves who it is, and an accounts file that was swapped for an unencrypted one is not loaded until you say so (#372) ([moho `4587c64`](https://github.com/Moho-Chat/moho/commit/4587c64), [nobilis `3f92585`](https://github.com/Moho-Chat/nobilis/commit/3f92585), [nobilis `0a677cb`](https://github.com/Moho-Chat/nobilis/commit/0a677cb))
- Security: logs, including the ones you export, no longer carry names, file names, message text or the paths in addresses, and nothing logged can pass as a line of its own (#372) ([moho `e7ff26a`](https://github.com/Moho-Chat/moho/commit/e7ff26a), [moho `13612bc`](https://github.com/Moho-Chat/moho/commit/13612bc), [moho `a56c8a9`](https://github.com/Moho-Chat/moho/commit/a56c8a9), [moho `1a12680`](https://github.com/Moho-Chat/moho/commit/1a12680), [moho `f67011e`](https://github.com/Moho-Chat/moho/commit/f67011e), [nobilis `60ddfe8`](https://github.com/Moho-Chat/nobilis/commit/60ddfe8))
- Security: exported conversations copy only files that belong to them and no longer say where files are on your computer. Custom emoji are copied into the export, and every attachment is listed under the name it was sent with (#372) ([moho `581ae1a`](https://github.com/Moho-Chat/moho/commit/581ae1a), [nobilis `8312562`](https://github.com/Moho-Chat/nobilis/commit/8312562))
- Security: a Slack message link or a Stoat short invite is recognised only on their own domains (#372) ([moho `f67011e`](https://github.com/Moho-Chat/moho/commit/f67011e), [nobilis `394e17e`](https://github.com/Moho-Chat/nobilis/commit/394e17e))
- Kick and Twitch: a channel now connects when you open it or write in it, and lets go an hour after nobody is viewing it. Each channel can be set to join automatically or to notify you when it goes live, and each service to join every channel automatically, as before (#373) ([moho `592cf94`](https://github.com/Moho-Chat/moho/commit/592cf94), [moho `d5b5a55`](https://github.com/Moho-Chat/moho/commit/d5b5a55), [nobilis `f4eb5ee`](https://github.com/Moho-Chat/nobilis/commit/f4eb5ee), [nobilis `590d988`](https://github.com/Moho-Chat/nobilis/commit/590d988))
- Discord: server settings for those allowed to change them: name, description and icon, channels and categories, roles, bans, invites and the audit log. When Discord asks for a captcha or a two-factor code, moho stops and sends you to discord.com. Still new: most of it has not been used on a real server (#375) ([moho `6d122f1`](https://github.com/Moho-Chat/moho/commit/6d122f1), [moho `dbb2726`](https://github.com/Moho-Chat/moho/commit/dbb2726), [moho `2acee58`](https://github.com/Moho-Chat/moho/commit/2acee58), [moho `712c8ad`](https://github.com/Moho-Chat/moho/commit/712c8ad), [moho `054b789`](https://github.com/Moho-Chat/moho/commit/054b789), [nobilis `7fcf3a1`](https://github.com/Moho-Chat/nobilis/commit/7fcf3a1), [nobilis `6f840a8`](https://github.com/Moho-Chat/nobilis/commit/6f840a8), [nobilis `dedf020`](https://github.com/Moho-Chat/nobilis/commit/dedf020))
- Discord: whoever may delete others' messages in a server is offered it (#375) ([moho `02ff7c3`](https://github.com/Moho-Chat/moho/commit/02ff7c3))
- Discord: servers in the rail follow the order and folders your account has on Discord, until you move them yourself; the account's menu switches back and forth (#375) ([moho `3be08c6`](https://github.com/Moho-Chat/moho/commit/3be08c6), [moho `2107aa9`](https://github.com/Moho-Chat/moho/commit/2107aa9), [nobilis `c637b88`](https://github.com/Moho-Chat/nobilis/commit/c637b88))
- Voice channels are listed under their own headings on Discord, Stoat and Fluxer, and one with people in it stays in sight when its heading is folded (#375) ([moho `bf538a9`](https://github.com/Moho-Chat/moho/commit/bf538a9), [moho `2107aa9`](https://github.com/Moho-Chat/moho/commit/2107aa9), [nobilis `e4ac912`](https://github.com/Moho-Chat/nobilis/commit/e4ac912), [nobilis `c637b88`](https://github.com/Moho-Chat/nobilis/commit/c637b88))
- Renaming a channel or server no longer breaks its settings window, and on Discord no longer closes the conversation and leaves its history under the old name (#375) ([moho `8911a66`](https://github.com/Moho-Chat/moho/commit/8911a66), [nobilis `4747b18`](https://github.com/Moho-Chat/nobilis/commit/4747b18), [nobilis `a37ce17`](https://github.com/Moho-Chat/nobilis/commit/a37ce17))
- Choosing an account or server in the rail closes Settings, Downloads or the add-account page and shows what was chosen (#374) ([moho `e1b7d6f`](https://github.com/Moho-Chat/moho/commit/e1b7d6f))
- Windows high contrast themes: buttons have an edge, the shown tab of a settings window and the row pointed at in a menu are marked, and role colours show (#375) ([moho `309b99e`](https://github.com/Moho-Chat/moho/commit/309b99e))

## [1.7.1]

### Fixes, patches and changes

- Windows high contrast themes: switches, the chosen option of a row, the selected page and channel, checkboxes, sliders, service logos and status dots can be seen again. What is chosen is marked in the theme's text colour, white on a black theme ([moho `6ddc7f7`](https://github.com/Moho-Chat/moho/commit/6ddc7f7), [moho `bb0c76c`](https://github.com/Moho-Chat/moho/commit/bb0c76c))

## [1.7.0]

### Major features

- **Telegram calls**: one-to-one voice and video calls with a contact, with the emoji to compare and a card in the conversation for each (missed, declined or how long); and cameras and shared screens in a group's voice chat. Not yet tried on a live Telegram call.
- **Google Chat calls**: voice calls, video calls and screen sharing from a direct message's or a space's header, held in moho on Google Meet, with names, who is speaking, people asking to be let in, and ringing for a one-to-one call. Not yet tried on a live Google call. Huddles (Google Workspace) are shown, joined and ended as Google says, untested for want of a Workspace account. Refused for an account that goes through Tor or a proxy.
- **Rocket.Chat calls**: a call button where the server has a conference provider (Jitsi, BigBlueButton, Google Meet, Pexip...), a direct call that rings with accept and decline, and a room's call in the conversation with Join. The call itself opens in the browser; an account on Tor or a proxy is asked first.

### Fixes, patches and changes

- Telegram secret chats: two messages sent at once no longer end the chat, messages after a lost one wait for it and are shown in order, pictures, videos, stickers and voice messages from the official apps are shown, and timers go on after a restart (#26) ([moho `701a1a3`](https://github.com/Moho-Chat/moho/commit/701a1a3), [nobilis `34b85da`](https://github.com/Moho-Chat/nobilis/commit/34b85da))
- Telegram groups with topics: muting a topic no longer mutes the group, stickers and polls and voice messages go to the topic they were sent in, a link to a topic opens it, and search finds what was said in it (#26) ([moho `b91e9d9`](https://github.com/Moho-Chat/moho/commit/b91e9d9), [nobilis `efc0605`](https://github.com/Moho-Chat/nobilis/commit/efc0605))
- Telegram: an edited message shows its new formatting and keeps its picture, a link's card appears when Telegram has read the page, and scrolling back no longer skips messages sent in the same second (#26) ([moho `b91e9d9`](https://github.com/Moho-Chat/moho/commit/b91e9d9), [nobilis `46e2c09`](https://github.com/Moho-Chat/nobilis/commit/46e2c09))
- Telegram: closing a group to its members leaves their other rights alone, a picture over 10 MB is sent as a file, a session ended from another device is noticed, and a poll's tally is right after voting (#26) ([moho `b91e9d9`](https://github.com/Moho-Chat/moho/commit/b91e9d9), [nobilis `dbdb441`](https://github.com/Moho-Chat/nobilis/commit/dbdb441))
- Google Chat: a Workspace space's permissions are shown in its settings, and a space only its managers may post in is read-only for the rest (#30) ([moho `e4e34aa`](https://github.com/Moho-Chat/moho/commit/e4e34aa), [nobilis `52d4503`](https://github.com/Moho-Chat/nobilis/commit/52d4503))
- Google Chat: the settings page shows the status and Do Not Disturb the account has, where Save used to clear a status it had not shown (#30) ([moho `e4e34aa`](https://github.com/Moho-Chat/moho/commit/e4e34aa))
- Google Chat: an account Google answers with 403 asks to sign in again and stops reconnecting, as with 401 (#30) ([nobilis `9f29787`](https://github.com/Moho-Chat/nobilis/commit/9f29787))
- Google Chat: the session a call is held with is no longer left on disk (#30) ([moho `b43b31b`](https://github.com/Moho-Chat/moho/commit/b43b31b), [nobilis `52d4503`](https://github.com/Moho-Chat/nobilis/commit/52d4503))
- Calls: the ring around whoever is speaking shows over their picture, on every service; it was drawn behind it (#30) ([moho `b43b31b`](https://github.com/Moho-Chat/moho/commit/b43b31b))
- Security, Matrix: the encryption library is updated for four advisories about verifying devices and people (RUSTSEC-2026-0699 to -0702). An identity a dishonest server had tampered with is removed and fetched again, and has to be verified again; while you compare emoji, another request waits its turn (#371) ([moho `391cde6`](https://github.com/Moho-Chat/moho/commit/391cde6), [moho `7d4a9d1`](https://github.com/Moho-Chat/moho/commit/7d4a9d1), [moho `452e1c6`](https://github.com/Moho-Chat/moho/commit/452e1c6), [nobilis `8c9569d`](https://github.com/Moho-Chat/nobilis/commit/8c9569d), [nobilis `af8ec4d`](https://github.com/Moho-Chat/nobilis/commit/af8ec4d), [nobilis `a3beada`](https://github.com/Moho-Chat/nobilis/commit/a3beada), [nobilis `4129607`](https://github.com/Moho-Chat/nobilis/commit/4129607))
- Signal: a group message that missed somebody says who and why and can be sent again to them; edits keep their files, quote and styles; disappearing messages go while offline; blocked people's calls and stories stay out; messages are acknowledged only once stored; logs no longer carry message content (#35) ([moho `4d22ab8`](https://github.com/Moho-Chat/moho/commit/4d22ab8), [moho `8939a0e`](https://github.com/Moho-Chat/moho/commit/8939a0e), [nobilis `a215fb1`](https://github.com/Moho-Chat/nobilis/commit/a215fb1), [nobilis `3dcdd59`](https://github.com/Moho-Chat/nobilis/commit/3dcdd59), [nobilis `c24c276`](https://github.com/Moho-Chat/nobilis/commit/c24c276), [nobilis `65341d8`](https://github.com/Moho-Chat/nobilis/commit/65341d8))
- Security, Matrix: after your other device (or another person's) scans moho's QR code, moho asks whether it says the scan worked before trusting it, where it used to trust the scan by itself ([moho `572bb41`](https://github.com/Moho-Chat/moho/commit/572bb41), [nobilis `2d30acd`](https://github.com/Moho-Chat/nobilis/commit/2d30acd))
- Signal: a message can be deleted for everyone for a day after it was sent, as in Signal's own apps, which ignore a later one; after that it is "Delete on this computer". Note to Self is not held to the day ([moho `572bb41`](https://github.com/Moho-Chat/moho/commit/572bb41), [nobilis `2d30acd`](https://github.com/Moho-Chat/nobilis/commit/2d30acd))
- Security: Electron 44.13.3, Signal's call library (ringrtc) 2.79.0, and tar, semver and undici, for the advisories `npm audit` listed against what moho ships ([moho `572bb41`](https://github.com/Moho-Chat/moho/commit/572bb41))
- Security: the tools moho is built and tested with are updated (vite 8, electron-vite 6, vitest 5, happy-dom 21, electron-builder 27 alpha), so `npm audit` lists nothing at all; the old ones had four critical advisories. None of them is part of the app ([moho `93cc73e`](https://github.com/Moho-Chat/moho/commit/93cc73e), [moho `158a232`](https://github.com/Moho-Chat/moho/commit/158a232))
- Signal calls: whoever places a call is heard from its start, not only after muting and unmuting; others in a call link's call can decrypt you; and a call answered at once is no longer left unanswered (#35) ([moho `792a769`](https://github.com/Moho-Chat/moho/commit/792a769))
- Signal: an opened view-once picture shows in the viewer again (#369) ([moho `403630e`](https://github.com/Moho-Chat/moho/commit/403630e))
- Mentions: the list of names stays open past a space, so a name of several words can be typed in full ([moho `4c2cb8f`](https://github.com/Moho-Chat/moho/commit/4c2cb8f))
- Exports no longer leave out messages sent in the same second as the last of a page ([moho `2ce417c`](https://github.com/Moho-Chat/moho/commit/2ce417c), [nobilis `8c21375`](https://github.com/Moho-Chat/nobilis/commit/8c21375))
- Matrix: "Whose members may join" shows the space the room names, not always the first one ([moho `2ce417c`](https://github.com/Moho-Chat/moho/commit/2ce417c))
- Stoat and Fluxer: saving permissions keeps the ones moho has no name for ([moho `54e1072`](https://github.com/Moho-Chat/moho/commit/54e1072), [nobilis `d2cd2d4`](https://github.com/Moho-Chat/nobilis/commit/d2cd2d4))
- Steam groups: changing a role keeps the power moho does not show, a role Steam left out of its answer is an error and not a role that may do nothing, and you are no longer offered to remove yourself ([moho `c5550dd`](https://github.com/Moho-Chat/moho/commit/c5550dd), [nobilis `d208eca`](https://github.com/Moho-Chat/nobilis/commit/d208eca))
- Rocket.Chat: messages deleted in bulk go from the window and the scrollback ([moho `6336155`](https://github.com/Moho-Chat/moho/commit/6336155), [nobilis `f48053d`](https://github.com/Moho-Chat/nobilis/commit/f48053d))
- Mattermost: a page a command answers with opens in the browser; a team's webhooks are shown on Mattermost 12 and newer, with who made each ([moho `6336155`](https://github.com/Moho-Chat/moho/commit/6336155), [moho `a5c3b66`](https://github.com/Moho-Chat/moho/commit/a5c3b66), [nobilis `fade9a7`](https://github.com/Moho-Chat/nobilis/commit/fade9a7), [nobilis `05a8c93`](https://github.com/Moho-Chat/nobilis/commit/05a8c93))
- IRC: a conversation read to its end in another client is marked read ([moho `6336155`](https://github.com/Moho-Chat/moho/commit/6336155))
- IRC: after a lost connection the channels that were open are joined again, not only the ones joined on connecting, and `/join #channel key` joins a channel that has a key ([moho `be04d13`](https://github.com/Moho-Chat/moho/commit/be04d13), [nobilis `a30afec`](https://github.com/Moho-Chat/nobilis/commit/a30afec))
- XMPP calls: a third change to a running call (camera, then screen, then camera again) no longer fails ([moho `32d522f`](https://github.com/Moho-Chat/moho/commit/32d522f), [nobilis `04482cb`](https://github.com/Moho-Chat/nobilis/commit/04482cb))
- Mattermost calls: the microphone is heard from the start, whoever joins sees who is not muted, and a direct call ends when the other person leaves ([moho `32d522f`](https://github.com/Moho-Chat/moho/commit/32d522f), [nobilis `06545fe`](https://github.com/Moho-Chat/nobilis/commit/06545fe))
- Signal calls: a hang-up goes from the right account, two calls placed at once settle on one, and a call that failed to start no longer blocks the next ([moho `566fe2b`](https://github.com/Moho-Chat/moho/commit/566fe2b))
- Telegram: a slow mode of any length can be shown and kept ([moho `701a1a3`](https://github.com/Moho-Chat/moho/commit/701a1a3))
- Sneedchat: a chat session taken back (by a forum page open elsewhere) is admitted again at once, without a reconnecting banner ([nobilis `b1ed030`](https://github.com/Moho-Chat/nobilis/commit/b1ed030))
- Sneedchat: files still processing, dropped by the uploads host, finished while you were away or large enough to take minutes are fetched, asked for again if they fail, and hold their place in the conversation at the right size ([nobilis `dcc4867`](https://github.com/Moho-Chat/nobilis/commit/dcc4867), [nobilis `64e012b`](https://github.com/Moho-Chat/nobilis/commit/64e012b), [nobilis `ddea725`](https://github.com/Moho-Chat/nobilis/commit/ddea725), [nobilis `84a7659`](https://github.com/Moho-Chat/nobilis/commit/84a7659), [nobilis `9016f7b`](https://github.com/Moho-Chat/nobilis/commit/9016f7b), [nobilis `98404ab`](https://github.com/Moho-Chat/nobilis/commit/98404ab))
- Discord: a YouTube share link and its embed are one video, not two links ([nobilis `89df013`](https://github.com/Moho-Chat/nobilis/commit/89df013))
- Logging: the daemon can keep its own log file (`--log-file`), so what it says is not lost once the window that started it has gone ([nobilis `639d110`](https://github.com/Moho-Chat/nobilis/commit/639d110))
- Added Rust crate ctr 0.9.2 ([nobilis `66b9f99`](https://github.com/Moho-Chat/nobilis/commit/66b9f99))
- Updated Rust crate arti-client from 0.47.0 to 0.49.0 ([nobilis `8c9569d`](https://github.com/Moho-Chat/nobilis/commit/8c9569d))
- Updated Rust crate futures from 0.3.33 to 0.3.34 ([nobilis `8c9569d`](https://github.com/Moho-Chat/nobilis/commit/8c9569d))
- Updated Rust crate libc from 0.2.189 to 0.2.192 ([nobilis `8c9569d`](https://github.com/Moho-Chat/nobilis/commit/8c9569d))
- Updated Rust crate matrix-sdk-common from 0.19.1 to 0.20.1 ([nobilis `8c9569d`](https://github.com/Moho-Chat/nobilis/commit/8c9569d))
- Updated Rust crate matrix-sdk-crypto from 0.19.1 to 0.20.1 ([nobilis `8c9569d`](https://github.com/Moho-Chat/nobilis/commit/8c9569d))
- Updated Rust crate matrix-sdk-sqlite from 0.19.1 to 0.20.1 ([nobilis `8c9569d`](https://github.com/Moho-Chat/nobilis/commit/8c9569d))
- Updated Rust crate regex from 1.13.1 to 1.13.2 ([nobilis `8c9569d`](https://github.com/Moho-Chat/nobilis/commit/8c9569d))
- Updated Rust crate ruma-client-api from 0.25.0 to 0.26.0 ([nobilis `8c9569d`](https://github.com/Moho-Chat/nobilis/commit/8c9569d))
- Updated Rust crate ruma-common from 0.20.0 to 0.21.0 ([nobilis `8c9569d`](https://github.com/Moho-Chat/nobilis/commit/8c9569d))
- Updated Rust crate ruma-events from 0.35.0 to 0.36.0 ([nobilis `8c9569d`](https://github.com/Moho-Chat/nobilis/commit/8c9569d))
- Updated Rust crate rusqlite from 0.40.2 to 0.41.1 ([nobilis `8c9569d`](https://github.com/Moho-Chat/nobilis/commit/8c9569d))
- Updated Rust crate tokio from 1.53.3 to 1.55.0 ([nobilis `8c9569d`](https://github.com/Moho-Chat/nobilis/commit/8c9569d))
- Updated Rust crate tokio-util from 0.7.19 to 0.7.20 ([nobilis `8c9569d`](https://github.com/Moho-Chat/nobilis/commit/8c9569d))
- Updated Rust crate tor-rtcompat from 0.47.0 to 0.49.0 ([nobilis `8c9569d`](https://github.com/Moho-Chat/nobilis/commit/8c9569d))
- Updated Rust crate zeroize from 1.9.0 to 1.9.2 ([nobilis `8c9569d`](https://github.com/Moho-Chat/nobilis/commit/8c9569d))
- Added Rust crate rmp-serde 1.3.1 ([nobilis `a3beada`](https://github.com/Moho-Chat/nobilis/commit/a3beada))
- Updated npm package @signalapp/ringrtc from 2.75.0 to 2.79.0 ([moho `572bb411`](https://github.com/Moho-Chat/moho/commit/572bb411))
- Updated npm package electron from 44.4.4 to 44.13.3 ([moho `572bb411`](https://github.com/Moho-Chat/moho/commit/572bb411))
- Updated npm package electron-builder from 26.15.3 to 27.0.0-alpha.18 ([moho `572bb41`](https://github.com/Moho-Chat/moho/commit/572bb41), [moho `93cc73e`](https://github.com/Moho-Chat/moho/commit/93cc73e))
- Updated npm package @vitejs/plugin-react from 4.7.0 to 6.4.0 ([moho `93cc73ee`](https://github.com/Moho-Chat/moho/commit/93cc73ee))
- Updated npm package electron-vite from 2.3.0 to 6.0.0 ([moho `93cc73ee`](https://github.com/Moho-Chat/moho/commit/93cc73ee))
- Added npm package esbuild 0.28.2 ([moho `93cc73ee`](https://github.com/Moho-Chat/moho/commit/93cc73ee))
- Updated npm package happy-dom from 15.11.7 to 21.0.4 ([moho `93cc73ee`](https://github.com/Moho-Chat/moho/commit/93cc73ee))
- Updated npm package vite from 5.4.21 to 8.4.6 ([moho `93cc73ee`](https://github.com/Moho-Chat/moho/commit/93cc73ee))
- Updated npm package vitest from 2.1.9 to 5.1.2 ([moho `93cc73ee`](https://github.com/Moho-Chat/moho/commit/93cc73ee))

## [1.6.5]

### Fixes, patches and changes

- Sneedchat: the username and password form is back on the add-account page. nobilis now answers the forum's gate and its login form's captcha without a browser, on the open internet and over Tor alike, so Connect works with a username and password alone (a TOTP secret is optional, for accounts with 2FA on); "Sign in with a browser" stays under the form as the fallback. The sign-in runs once per account at a time and Connect stays off until it answers (#340) ([moho `aa3ba84`](https://github.com/Moho-Chat/moho/commit/aa3ba84), [moho `326c04a`](https://github.com/Moho-Chat/moho/commit/326c04a), [nobilis `745fe2a`](https://github.com/Moho-Chat/nobilis/commit/745fe2a), [nobilis `52073fb`](https://github.com/Moho-Chat/nobilis/commit/52073fb))

## [1.6.4]

1.6.3 was tagged but never published: the release gate (`cargo audit`) found 31 advisories that had appeared in the RustSec database since 1.6.2. Everything 1.6.3 was to hold is here, with the fixes for those.

### Major features

- **Message filters**: each account keeps its own list of regular-expression rules, matched against a message's text and/or its sender; a rule hides the message, folds it to one line naming the filter (open and close with a click), or is switched off. Patterns are checked before use (syntax errors are explained, patterns that match nothing or can backtrack without end are refused), your own messages are never filtered, and nothing in the daemon's history, unread counts or mentions changes (issue #359).

### Fixes, patches and changes

- Security: credentials are sealed at rest - accounts, Telegram sessions and secret chats, and OMEMO keys are stored encrypted rather than in the clear, under a key of their own for each data folder (wrapped by DPAPI on Windows) (#357) ([moho `d3fc59c`](https://github.com/Moho-Chat/moho/commit/d3fc59c), [nobilis `5de5803`](https://github.com/Moho-Chat/nobilis/commit/5de5803))
- Security, Discord: voice's DAVE encryption no longer builds on libcrux releases with known defects (RUSTSEC-2026-0207, -0208, -0212) (#250) ([moho `995fab0`](https://github.com/Moho-Chat/moho/commit/995fab0), [nobilis `57ef416`](https://github.com/Moho-Chat/nobilis/commit/57ef416))
- Security: RSA for Discord QR sign-in, Rocket.Chat end-to-end encryption and Steam sign-in moves to aws-lc-rs, off the `rsa` crate, which is open to the Marvin timing attack (RUSTSEC-2023-0071) (#252) ([moho `18d79b9`](https://github.com/Moho-Chat/moho/commit/18d79b9), [nobilis `0dfd098`](https://github.com/Moho-Chat/nobilis/commit/0dfd098))
- Security: Tor's C directory decompressors are dropped and the default rustls provider disabled (#254) ([moho `d3fc59c`](https://github.com/Moho-Chat/moho/commit/d3fc59c), [nobilis `9c9603f`](https://github.com/Moho-Chat/nobilis/commit/9c9603f))
- Security: a browser sign-in for an account set to connect through Tor now goes through that route, WebRTC held to proxied UDP, and does not open at all without one; Kiwi Farms' sign-in starts on its onion address (#360) ([moho `4615307`](https://github.com/Moho-Chat/moho/commit/4615307))
- Security: the advisories nobilis cannot yet fix because their crates are upstream's are written down in `.cargo/audit.toml`, and a release is gated on `cargo audit` (#253) ([moho `439dfb1`](https://github.com/Moho-Chat/moho/commit/439dfb1), [nobilis `69357e7`](https://github.com/Moho-Chat/nobilis/commit/69357e7))
- Discord voice: lost-packet concealment and error recovery are handed a single 20 ms frame at a time (#251) ([moho `18d79b9`](https://github.com/Moho-Chat/moho/commit/18d79b9), [nobilis `78c7f8f`](https://github.com/Moho-Chat/nobilis/commit/78c7f8f))
- Windows: a native MSVC build script, `npm run build:windows` (#355) ([moho `ae1b447`](https://github.com/Moho-Chat/moho/commit/ae1b447))
- Windows: the daemon's tests build and pass; clearing history shrinks the database at once instead of leaving its log larger; unsafe code is denied in the daemon (#256, #347, #349, #350, #351) ([moho `995fab0`](https://github.com/Moho-Chat/moho/commit/995fab0), [nobilis `83ed753`](https://github.com/Moho-Chat/nobilis/commit/83ed753))
- Windows: media-scheme tests survive no symlinks, and `moho.log` goes to the local application data folder (#348, #352, #354) ([moho `cc6770a`](https://github.com/Moho-Chat/moho/commit/cc6770a))
- Sneedchat: a lone reactor is named instead of counted, and who reacted is read again once the chat's session has run out (#363) ([moho `5100e10`](https://github.com/Moho-Chat/moho/commit/5100e10), [nobilis `d83d0b6`](https://github.com/Moho-Chat/nobilis/commit/d83d0b6))
- Sneedchat: emoticon and reaction pictures that stopped drawing come back (#364) ([moho `5fd12cb`](https://github.com/Moho-Chat/moho/commit/5fd12cb), [nobilis `d24bcda`](https://github.com/Moho-Chat/nobilis/commit/d24bcda))
- Renderer: one channel index and one set of date formatters, so nothing redraws every message when an unread count moves; a short date wider than its column falls back to the numeric form (#353, #361, #362) ([moho `c78ad9d`](https://github.com/Moho-Chat/moho/commit/c78ad9d))
- Diagnostics: the startup log names moho's and nobilis's version, commit and build, and `--moho-dev` / `MOHO_DEV=1` switches on development behaviour (#356, #358) ([moho `543a52b`](https://github.com/Moho-Chat/moho/commit/543a52b), [nobilis `87b93a0`](https://github.com/Moho-Chat/nobilis/commit/87b93a0))
- Security: dependencies updated for the 31 advisories the release gate found - rustls, rustls-webpki, quinn-proto, quinn-udp, serde_json, url, snow, vodozemac, webpki-roots and others - and the four with no fix available yet are written down in `.cargo/audit.toml` with the reason each cannot be reached (#253) ([nobilis `c5af26a`](https://github.com/Moho-Chat/nobilis/commit/c5af26a))
- Security, Matrix: a content link whose server name is 250 bytes or longer, or a key ID with its colon past byte 255, no longer panics; a homeserver chooses both (RUSTSEC-2026-0588, -0589) ([nobilis `c5af26a`](https://github.com/Moho-Chat/nobilis/commit/c5af26a))
- Added Rust crate aws-lc-rs 1.18.0 ([nobilis `0dfd098`](https://github.com/Moho-Chat/nobilis/commit/0dfd098))
- Added Rust crate windows-sys 0.61.2 ([nobilis `5de5803`](https://github.com/Moho-Chat/nobilis/commit/5de5803))
- Added Rust crate zeroize 1.9.0 ([nobilis `5de5803`](https://github.com/Moho-Chat/nobilis/commit/5de5803))
- Updated Rust crate curve25519-dalek from 5.0.0 to 5.1.0 ([nobilis `c5af26a`](https://github.com/Moho-Chat/nobilis/commit/c5af26a))
- Updated Rust crate rqrr from 0.10.1 to 0.11.0 ([nobilis `c5af26a`](https://github.com/Moho-Chat/nobilis/commit/c5af26a))
- Updated Rust crate rustls from 0.23.45 to 0.23.49 ([nobilis `c5af26a`](https://github.com/Moho-Chat/nobilis/commit/c5af26a))
- Updated Rust crate serde from 1.0.229 to 1.0.230 ([nobilis `c5af26a`](https://github.com/Moho-Chat/nobilis/commit/c5af26a))
- Updated Rust crate serde_json from 1.0.151 to 1.0.157 ([nobilis `c5af26a`](https://github.com/Moho-Chat/nobilis/commit/c5af26a))
- Updated Rust crate url from 2.5.8 to 2.5.9 ([nobilis `c5af26a`](https://github.com/Moho-Chat/nobilis/commit/c5af26a))
- Updated Rust crate webpki-roots from 1.0.9 to 1.0.12 ([nobilis `c5af26a`](https://github.com/Moho-Chat/nobilis/commit/c5af26a))
- Updated Rust crate davey from 0.1.4 to 0.1.5 ([nobilis `57ef416`](https://github.com/Moho-Chat/nobilis/commit/57ef416))
- Removed Rust crate rsa 0.9.10 ([nobilis `0dfd098`](https://github.com/Moho-Chat/nobilis/commit/0dfd098))

## [1.6.2]

### Major features

- **Slack** (Alpha): sign in on Slack's own page (email code, password, Google, single sign-on; every workspace signed in to becomes an account) or with a user token; the workspace on the rail with channels under your own sidebar sections, direct and group messages, unread state shared with Slack's other apps, mrkdwn both ways, threads (also sent to the channel) and a list of those you follow, unsent words kept on the account, messages sent on, files, reactions and the workspace's emoji, Block Kit and app cards, presence, typing, do not disturb, custom status and profile, mutes kept on the account, pins, Later, search, bookmarks, scheduled messages, reminders, slash commands, canvases read only, channel administration (who may post, public or private, managers, how long messages are kept, huddles on or off; what the workspace's plan lacks is not shown) and user groups; huddles joined in moho, with camera, screen sharing, reactions and captions; video messages recorded in the box; channels shared with another organisation (issue #24).
- **Google Chat** (Beta): consumer `@gmail.com` and Google Workspace accounts over Google Chat's Dynamite protobuf API and BrowserChannel realtime stream; default-browser sign-in (Firefox and Chromium families on Linux and Windows, supporting 2SV, passkeys, and Workspace SSO) with cookie rotation persistence; 1:1/group DMs and Spaces, history with boundary-safe pagination and thread replies, Markdown and `@mention` formatting both ways, quote-replies, edits, deletes, reactions, typing indicators, read receipts and read-state sync, account-synced mutes, authenticated media downloads and resumable file/voice uploads, Drive/Meet/App Card embeds, active Huddle banners with participant tracking and internal Moho Meet call windows, server-side search with filters, Browse Spaces, pinning and custom sidebar sections, member lists with roles (including Space Manager promote/demote) and presence, profiles, custom status and DND, blocking, Space management with a settings dialog (emoji, name, description, guidelines, history), history-off conversations whose 24-hour messages leave moho's scrollback when Google deletes them, and pending Space invitations (issue #30).

### Fixes, patches and changes

- Security, Windows: links to network paths are never opened or read, so a crafted message can no longer leak the Windows sign-in hash (#345) ([moho `1fc2fa3`](https://github.com/Moho-Chat/moho/commit/1fc2fa3))
- Security: the window can no longer make the daemon run a program or reach files it was not given (#346) ([moho `04c6ab4`](https://github.com/Moho-Chat/moho/commit/04c6ab4), [nobilis `c0babf1`](https://github.com/Moho-Chat/nobilis/commit/c0babf1))
- Connections survive the window that started the daemon going away ([nobilis `c38873f`](https://github.com/Moho-Chat/nobilis/commit/c38873f))
- Server rail: any number of folders open at once ([moho `903115e`](https://github.com/Moho-Chat/moho/commit/903115e))
- Google Chat: Huddles, Meet cards and Space links open inside moho ([moho `249817b`](https://github.com/Moho-Chat/moho/commit/249817b), [nobilis `d3cac48`](https://github.com/Moho-Chat/nobilis/commit/d3cac48))
- Fluxer: people in a voice channel are named ([nobilis `d453228`](https://github.com/Moho-Chat/nobilis/commit/d453228))
- Reactions with a server's own emoji are drawn, for Mattermost too ([moho `c517c43`](https://github.com/Moho-Chat/moho/commit/c517c43))
- Added npm package amazon-chime-sdk-js 3.33.0 ([moho `a14bb55`](https://github.com/Moho-Chat/moho/commit/a14bb55))

## [1.6.0]

### Major features

- **Mattermost** (Beta): any server, signed in by password (with a second factor), a personal access token or the server's own sign-in page for single sign-on; teams and their channels under the person's own categories, direct and group messages, threads, GitHub Markdown with tables, files, reactions and custom emoji, search, pins, saved posts, drafts on the account, slash commands, presence and custom statuses, mutes kept on the account, channel and team administration, and calls through the Calls plugin (issue #25)
- **Rocket.Chat**: full protocol support for self-hosted and cloud Rocket.Chat workspaces — REST API v1 + persistent Meteor DDP WebSocket; sign-in by username/email + password with TOTP/email 2FA, Personal Access Token (`X-Auth-Token` + `X-User-Id`), or isolated SSO browser login (`Meteor.loginToken`); 1:1 & multi-user DMs, Public Channels, Private Groups, Teams, Discussions, and optional Omnichannel/Livechat; threads (`tmid`/`tshow`), quoted permalinks, edits, deletes, reactions, custom server emoji, multipart file & voice-note uploads, pins, stars, read receipts, and server-side search; presence & custom status, typing indicators, profiles, favorites, notification preferences, and user ignores; pure-Rust Rocket.Chat E2EE (2048-bit RSA-OAEP, PBKDF2-SHA256 v1/v2 private key backup/unlock, AES-CBC `rc.v1.aes-sha2` & AES-GCM `rc.v2.aes-sha2` messages, `A256CTR` E2EE file encryption, key distribution & reset); video-conference capabilities & native WebRTC signaling; room settings, roles, invite links, message reporting & moderation queue; slash commands, Matrix Federation badges, OTR notices, Rocket.Chat Settings page, and SOCKS5/Tor routing (issue #31).

### Fixes, patches and changes

- Server rail: each protocol's servers sit in a folder badged with its mark, Discord's included, and folders can hold folders (#344) ([moho `db9752b`](https://github.com/Moho-Chat/moho/commit/db9752b), [moho `7b277b8`](https://github.com/Moho-Chat/moho/commit/7b277b8), [moho `1a6040a`](https://github.com/Moho-Chat/moho/commit/1a6040a))
- Server rail: dropping a server lands where the blue insertion line shows ([moho `6014e56`](https://github.com/Moho-Chat/moho/commit/6014e56))
- Disconnected accounts are hidden from the rails and stay disconnected across restarts ([moho `db1dce0`](https://github.com/Moho-Chat/moho/commit/db1dce0), [nobilis `28cfcd8`](https://github.com/Moho-Chat/nobilis/commit/28cfcd8))
- Add account page: a one-line description of each service ([moho `b652a80`](https://github.com/Moho-Chat/moho/commit/b652a80))
- Protocol marks: official Signal logo; updated Stoat, XMPP and Rocket.Chat marks; Kick and Sneedchat in monochrome ([moho `6383c91`](https://github.com/Moho-Chat/moho/commit/6383c91), [moho `1e8e508`](https://github.com/Moho-Chat/moho/commit/1e8e508))
- Log export scrubs Mattermost account ids and session cookies ([moho `5fac820`](https://github.com/Moho-Chat/moho/commit/5fac820))
- Added Rust crate pulldown-cmark 0.13.6 ([nobilis `bddb894`](https://github.com/Moho-Chat/nobilis/commit/bddb894))

## [1.5.10]

### Fixes, patches and changes

- Settings → Debug: export anonymized moho and nobilis logs to Downloads or upload them to paste.gg (anonymous, unlisted, 7-day expiry) with a "Privacy concerns?" preview popover, live Active/Expired status check, Copy, Delete now, and Forget ([moho `a3f532f`](https://github.com/Moho-Chat/moho/commit/a3f532f), [moho `62ee897`](https://github.com/Moho-Chat/moho/commit/62ee897), [moho `693bba7`](https://github.com/Moho-Chat/moho/commit/693bba7), [moho `9ce64db`](https://github.com/Moho-Chat/moho/commit/9ce64db))
- XMPP: go without stream management on a server that falls behind and offers no resumption ([nobilis `543575d`](https://github.com/Moho-Chat/nobilis/commit/543575d), [moho `4d21bc9`](https://github.com/Moho-Chat/moho/commit/4d21bc9))

## [1.5.9]

### Fixes, patches and changes

- Sneedchat: signing in no longer loops on the gate page until it gives up; the site's new clearance replaces the lapsed saved one instead of sitting beside it ([moho `0f3c06d`](https://github.com/Moho-Chat/moho/commit/0f3c06d))
- Sneedchat: if the background browser helper stops, the next sign-in starts a new one instead of waiting forever at "signing in..." ([nobilis `d26bbe0`](https://github.com/Moho-Chat/nobilis/commit/d26bbe0))
- Sneedchat over Tor: avatars on the upload host are fetched from the onion, and a picture that failed is not asked for again for ten minutes ([moho `cee9db7`](https://github.com/Moho-Chat/moho/commit/cee9db7), [nobilis `69d0c01`](https://github.com/Moho-Chat/nobilis/commit/69d0c01))

## [1.5.8]

### Major features

- **Fluxer**: full protocol support on fluxer.com or any self-hosted instance — sign-in by password (with ALTCHA, TOTP/backup codes, and email IP authorization) or session token; servers with synced guild folders and ordering, text/announcement/voice/link/forum/thread channels, direct messages, groups and personal notes; replies, single-line reply previews, edits, deletes, reactions, custom emoji, stickers, GIFs, presigned and multipart attachments, slowmode countdown queueing, silent messages (`SUPPRESS_NOTIFICATIONS`), live-updating invite cards, and system message cards; LiveKit voice, camera, screen sharing, and encrypted call media (`VOICE_E2EE`); presence and custom status sync, per-guild nicknames, private user notes, moderation (kick/ban confirmations, timeout, role and emoji management, audit log); Tor and SOCKS5 routing (with UDP call refusal); and Windows support.

### Fixes, patches and changes

- Fluxer: communities, groups and invite links made and removed from the window, invite links among the invitations, bans and invites lists, hoisted roles in the member list ([moho `ec98548`](https://github.com/Moho-Chat/moho/commit/ec98548), [nobilis `1829eaf`](https://github.com/Moho-Chat/nobilis/commit/1829eaf))
- Fluxer: friend and block buttons on the profile card, and the card says what the person is to the account even when Fluxer withholds the full profile ([moho `9f7c812`](https://github.com/Moho-Chat/moho/commit/9f7c812), [nobilis `b7d4321`](https://github.com/Moho-Chat/nobilis/commit/b7d4321))
- Fluxer: per-community nicknames, notes on people, a community's emoji, stickers and GIFs, and starting a thread from a message ([moho `77b58d4`](https://github.com/Moho-Chat/moho/commit/77b58d4), [nobilis `9b7fbdf`](https://github.com/Moho-Chat/nobilis/commit/9b7fbdf))
- Fluxer: invite cards stay live, kicks and bans ask first, and a call says why the microphone or camera failed ([moho `e6e9cb7`](https://github.com/Moho-Chat/moho/commit/e6e9cb7), [nobilis `792eec4`](https://github.com/Moho-Chat/nobilis/commit/792eec4))
- Fluxer: single-line reply previews; slow mode shows its countdown and a message sent during it waits, with a cancel ([moho `ff86415`](https://github.com/Moho-Chat/moho/commit/ff86415), [nobilis `8ffec94`](https://github.com/Moho-Chat/nobilis/commit/8ffec94))
- Fluxer: server folders and order as the account keeps them, and silent messages ([moho `89992ba`](https://github.com/Moho-Chat/moho/commit/89992ba), [nobilis `72c3c45`](https://github.com/Moho-Chat/nobilis/commit/72c3c45))
- Fluxer: a call's ended card is no longer wiped when the message is updated ([moho `48affae`](https://github.com/Moho-Chat/moho/commit/48affae), [nobilis `d1444c5`](https://github.com/Moho-Chat/nobilis/commit/d1444c5))
- Fluxer: encrypted call media is offered, and a call that requires it says so ([moho `126f95d`](https://github.com/Moho-Chat/moho/commit/126f95d), [nobilis `19d1eb8`](https://github.com/Moho-Chat/nobilis/commit/19d1eb8))
- Fluxer: sign-in by code removed; password and session token remain ([moho `a92dd88`](https://github.com/Moho-Chat/moho/commit/a92dd88), [nobilis `308919e`](https://github.com/Moho-Chat/nobilis/commit/308919e))
- Fluxer: over Tor or a proxy the route is up before connecting or signing in, and calls (UDP) are refused in words ([moho `20145f9`](https://github.com/Moho-Chat/moho/commit/20145f9), [nobilis `795d582`](https://github.com/Moho-Chat/nobilis/commit/795d582))
- Fluxer: link channels open in the browser; age-restricted conversations are marked 18+ ([moho `7d4b459`](https://github.com/Moho-Chat/moho/commit/7d4b459), [nobilis `e5c07da`](https://github.com/Moho-Chat/nobilis/commit/e5c07da))
- Stoat and Fluxer calls: the footer's mute and deafen are obeyed, and Fluxer screen shares are previewed ([moho `e8065c9`](https://github.com/Moho-Chat/moho/commit/e8065c9), [nobilis `2d2befc`](https://github.com/Moho-Chat/nobilis/commit/2d2befc))
- LiveKit calls: out-of-order H.264 is decoded on the GPU instead of showing a black tile ([moho `d1b0602`](https://github.com/Moho-Chat/moho/commit/d1b0602))
- Discord: voice and stage channels update live, several streams can be watched at once, Go Live in more codecs, and smoother call audio ([moho `466f1be`](https://github.com/Moho-Chat/moho/commit/466f1be), [nobilis `854250d`](https://github.com/Moho-Chat/nobilis/commit/854250d))
- Voice rail: stream preview cards on hover and participant menus with voice moderation, for Discord, Stoat, Fluxer and Steam ([moho `4491548`](https://github.com/Moho-Chat/moho/commit/4491548), [nobilis `69f7750`](https://github.com/Moho-Chat/nobilis/commit/69f7750))
- Discord: channel lists are polled and hidden channels pruned across restarts; permission changes resync ([moho `3014762`](https://github.com/Moho-Chat/moho/commit/3014762), [nobilis `f8ccc06`](https://github.com/Moho-Chat/nobilis/commit/f8ccc06))
- Discord: reading guilds no longer stalls the gateway into reconnect loops ([moho `d00bbc1`](https://github.com/Moho-Chat/moho/commit/d00bbc1), [nobilis `ea597fa`](https://github.com/Moho-Chat/nobilis/commit/ea597fa))
- Discord: a rate-limited route holds only itself, so sends are not stalled by other routes ([moho `7b0b920`](https://github.com/Moho-Chat/moho/commit/7b0b920), [nobilis `158c156`](https://github.com/Moho-Chat/nobilis/commit/158c156))
- Discord: fresh sign-ins limited to 10 s apart and 500 a day ([moho `52a1474`](https://github.com/Moho-Chat/moho/commit/52a1474), [nobilis `42f0d7c`](https://github.com/Moho-Chat/nobilis/commit/42f0d7c))
- Discord: End poll ends the poll; the poll stack no longer blocks the pinned banner's close button ([moho `62cc85f`](https://github.com/Moho-Chat/moho/commit/62cc85f), [nobilis `32b55e7`](https://github.com/Moho-Chat/nobilis/commit/32b55e7))
- Sneedchat: a room's featured stream plays over the log, Watching on the member list, read positions, group renames and removals, profile changes ([moho `75e18be`](https://github.com/Moho-Chat/moho/commit/75e18be), [nobilis `9602c35`](https://github.com/Moho-Chat/nobilis/commit/9602c35))
- Sneedchat: mentions, the moderator menu and side rooms follow the chat's latest changes; a message refused for its mentions is sent again with plain names ([moho `c8fdef7`](https://github.com/Moho-Chat/moho/commit/c8fdef7), [nobilis `bc06978`](https://github.com/Moho-Chat/nobilis/commit/bc06978), [nobilis `5856fc1`](https://github.com/Moho-Chat/nobilis/commit/5856fc1))
- Right-clicking any picture offers Copy image; in the lightbox also Save image and Open outside moho ([moho `9e2265e`](https://github.com/Moho-Chat/moho/commit/9e2265e), [moho `241f267`](https://github.com/Moho-Chat/moho/commit/241f267))

## [1.5.7]

### Fixes, patches and changes

- IRC and XMPP: a picture or video hosted by the Kiwi Farms chat, linked in a message, is shown as the media it is, fetched through a signed-in Sneedchat account (the chat's gate turns away anything else); with no Sneedchat account connected it stays a link ([nobilis `7a8a957`](https://github.com/Moho-Chat/nobilis/commit/7a8a957))

## [1.5.6]

### Fixes, patches and changes

- Sneedchat: a video uploaded to the chat no longer plays for a few seconds and then falls back to a plain link; the window now answers a player's range requests ([moho `ffcc00d`](https://github.com/Moho-Chat/moho/commit/ffcc00d))
- Sneedchat: an upload is tried even when the chat's uploads bit says away, and a failed send is logged with its reason ([nobilis `f5930cc`](https://github.com/Moho-Chat/nobilis/commit/f5930cc), [nobilis `55ebc64`](https://github.com/Moho-Chat/nobilis/commit/55ebc64))
- Add Account: Sneedchat is marked Beta, in green ([moho `6a454e5`](https://github.com/Moho-Chat/moho/commit/6a454e5))
- Sneedchat: the moderator entries in a right-click menu are shown only to somebody who can moderate; the site added permission positions that every member has, and they were read as moderation ([nobilis `34b99bb`](https://github.com/Moho-Chat/nobilis/commit/34b99bb))

## [1.5.5]

### Fixes, patches and changes

- Sneedchat: attachments go to the chat's own file hosting by default, and the pictures, video and audio it hosts are fetched and shown in the room ([nobilis `7ac3591`](https://github.com/Moho-Chat/nobilis/commit/7ac3591), [moho `6a28a40`](https://github.com/Moho-Chat/moho/commit/6a28a40))
- Sneedchat: a file the chat is still converting holds its place in a box of its final size, marked as processing, and is attached when it is ready ([nobilis `c1e142a`](https://github.com/Moho-Chat/nobilis/commit/c1e142a), [nobilis `03da0d7`](https://github.com/Moho-Chat/nobilis/commit/03da0d7))
- Sneedchat: in a whisper or group chat, where the site refuses uploads, an attachment goes to a shared host instead of failing ([nobilis `8f7884c`](https://github.com/Moho-Chat/nobilis/commit/8f7884c), [moho `e27b635`](https://github.com/Moho-Chat/moho/commit/e27b635))
- Uploads to the chat show a percentage and a speed, and a large file is no longer cut off after a minute ([nobilis `03da0d7`](https://github.com/Moho-Chat/nobilis/commit/03da0d7), [moho `ff858d9`](https://github.com/Moho-Chat/moho/commit/ff858d9))

## [1.5.4]

### Fixes, patches and changes

- Windows: Sneedchat connects. The web helper that carries it quit half a second after starting, so sign-in failed with "the web helper stopped before answering" or sat at "Connecting..." ([moho `32985f6`](https://github.com/Moho-Chat/moho/commit/32985f6))
- Windows: Kiwi Farms reactions, and Stoat and Fluxer custom emoji, are drawn as their pictures rather than shown as raw markers ([moho `3ed12d1`](https://github.com/Moho-Chat/moho/commit/3ed12d1))
- Sneedchat: no false "the chat is down" while moho is still starting ([nobilis `a28c6d2`](https://github.com/Moho-Chat/nobilis/commit/a28c6d2))
- Sneedchat: avatars and attachments the site's gate answered with a page instead of a picture are fetched again rather than kept broken ([nobilis `82fdcf1`](https://github.com/Moho-Chat/nobilis/commit/82fdcf1))
- The web helper clears the temporary folders earlier helpers could not remove on Windows ([moho `42e2e36`](https://github.com/Moho-Chat/moho/commit/42e2e36))

## [1.5.3]

### Fixes, patches and changes

- Windows: the daemon starts again. 1.5.2's needed libstdc++-6.dll, which Windows does not have, so moho stayed "disconnected" and could not list sound devices ([moho `44c2bb0`](https://github.com/Moho-Chat/moho/commit/44c2bb0))
- Sneedchat: an account is added by signing in with a browser alone; the username, password and TOTP fields could no longer get past the forum's CAPTCHA ([moho `77475ae`](https://github.com/Moho-Chat/moho/commit/77475ae), [nobilis `c041cd7`](https://github.com/Moho-Chat/nobilis/commit/c041cd7))
- Removed Rust crate base32 0.5.1 ([nobilis `c041cd7`](https://github.com/Moho-Chat/nobilis/commit/c041cd7))

## [1.5.2]

### Major features

- Telegram: secret chats (end to end, with timers and a key to compare), voice chats in groups, the account's own profile and sessions, making groups and channels and changing their settings, reporting, and forwarding.
- Sneedchat on Kiwi Farms' new Ephyra Chat (alpha): one connection for every room, replies, edits and deletes that say whether the chat took them, reactions from the site's own set with who reacted, side rooms (private and group conversations) with invites, the site's emoticons, scrolling back through a room's history, room subtitles and a moderator's mutes and bans. The site's gate admits only a browser, so the daemon carries the connection on moho's own browser engine, run headless in the background.
- Signal (alpha, marked dangerous: Signal does not make third-party apps welcome and may unlink one): moho linked as a device of the phone's account - conversations, groups, stories, stickers, polls, disappearing messages, message requests, and calls one-to-one, in groups and by link.
- Fluxer (beta): servers, channels, direct messages, reactions, threads and forums, voice, moderation and server settings, on fluxer.com or any instance.

### Fixes, patches and changes

- Where an account is added, Signal is marked alpha and dangerous, Sneedchat alpha and Fluxer beta ([moho `b2954b6`](https://github.com/Moho-Chat/moho/commit/b2954b6))
- Sneedchat: the react button and the site's own one-click reactions on the hover bar, also right after moho starts ([moho `695d849`](https://github.com/Moho-Chat/moho/commit/695d849), [moho `bb1ad3c`](https://github.com/Moho-Chat/moho/commit/bb1ad3c), [moho `cb39c9b`](https://github.com/Moho-Chat/moho/commit/cb39c9b))
- Sneedchat: rooms list Staff first, as the site does ([moho `4a435a8`](https://github.com/Moho-Chat/moho/commit/4a435a8))
- Sneedchat: a side room with several people is a group chat with its member list, and closing one leaves it ([moho `ce509d1`](https://github.com/Moho-Chat/moho/commit/ce509d1), [moho `79f2d11`](https://github.com/Moho-Chat/moho/commit/79f2d11))
- Sneedchat: "Invite to side room" on names, and "Invite someone" with a people search in side rooms, in place of whispers ([moho `7a817c3`](https://github.com/Moho-Chat/moho/commit/7a817c3), [moho `1559b84`](https://github.com/Moho-Chat/moho/commit/1559b84))

## [1.5.1]

### Fixes, patches and changes

- XMPP: a room's member list is grouped by standing - owners, admins, moderators, participants, muted - and the menu offers a role change only where the room would allow it ([moho `6aa3978`](https://github.com/Moho-Chat/moho/commit/6aa3978), [nobilis `91164e3`](https://github.com/Moho-Chat/nobilis/commit/91164e3))

## [1.5.0]

### Major features

- **XMPP** is a protocol: an account on any server, found by DNS (SRV, direct TLS first) or named, over TLS only, trusted by the system, a certificate authority you add, or one certificate you were shown and pinned - and refused, in words, when that certificate changes; through Tor or a SOCKS5 proxy if you like, or over a WebSocket. Signing in is as strong as the server allows: SASL2 with Bind2 and FAST tokens (a reconnection needs no password), SCRAM-SHA-512/256/1 bound to the TLS channel, the server's list of methods checked against tampering, never PLAIN once the account has done better; a client certificate (EXTERNAL) or no account at all (ANONYMOUS) where the server takes them. Staying connected: a dropped connection is resumed with nothing lost, a half-open one noticed in under a minute, a sleep and a wake checked at once. Contacts and presence with what they publish (nickname, mood, what they are doing or listening to, where), one-to-one chat with carbons, the archive, receipts and read markers synced across your devices, typing, corrections, retractions, reactions, replies, mentions, spoilers, /me and the senders' own link cards; group chats with bookmarks, their notification level kept where your other clients read it, room pictures, the room's archive, moderation and settings, invitations both ways; files over HTTP Upload, or straight to a contact's device; voice messages; avatars and your own profile; OMEMO encryption in chats, rooms and files, in OMEMO 2 to the devices that speak it and the older namespace to the rest, one fingerprint per device either way, verified by QR code or link and passed on by Automatic Trust Management, broken sessions replaced by hand; voice and video calls, to clients with or without call messages, and group calls (Multiparty Jingle, rung with call invites, as Dino holds them), none of them on an account routed through Tor (a call's media would go around Tor and show your address, so calls there are refused and declined, saying why); making an account in-band or with an invitation, making invitations, and the account's own data on its server (what it publishes, privacy lists, archive preferences, blocking with spam reports, ad-hoc commands). It meets every client level of the XMPP Compliance Suites 2023, and is written for any server, not one

### Fixes, patches and changes

- A conversation's right-click menu sets how much it may interrupt - default, all messages, mentions only, mute - on every service, kept on the account where the service has a setting for it ([moho `4686cea`](https://github.com/Moho-Chat/moho/commit/4686cea), [nobilis `431b97f`](https://github.com/Moho-Chat/nobilis/commit/431b97f))
- Matrix verification: an accepted request no longer stays on the Invitations tile with its emoji hidden ([moho `a94ead6`](https://github.com/Moho-Chat/moho/commit/a94ead6))
- Stoat: accepting a friend request opens the conversation with them, and the account's page lists friends, requests waiting and blocked people ([moho `73d14be`](https://github.com/Moho-Chat/moho/commit/73d14be), [nobilis `0551519`](https://github.com/Moho-Chat/nobilis/commit/0551519))

## [1.4.1]

### Fixes, patches and changes

- A closed output pipe no longer ends moho with a "JavaScript error occurred in the main process" dialog: started from a launcher such as rofi, whose reader goes away, the next line of the log raised EPIPE after the write had returned, and the log now lets go of the console and keeps writing to its file ([moho `842200a`](https://github.com/Moho-Chat/moho/commit/842200a))
- A Discord message that arrived while the daemon was down and was found again on reconnecting is shown in a window that was already open, and counts as unread; it was kept in the scrollback and never told to the window ([nobilis `90dd0f0`](https://github.com/Moho-Chat/nobilis/commit/90dd0f0))

## [1.4.0]

### Major features

- **Stoat** (formerly Revolt) is a protocol: sign in to the official instance or one you or a friend host, with email and password (and its second factor) or a pasted session token. Servers with their categories and channels, direct messages and groups, history and live messages, edits, deletions, replies, reactions and custom emoji (including from servers you are not in), files both ways with spoilers, embeds and the link cards Stoat draws, members with roles and presence, profile cards, friends and blocks, invites (a link to a server is drawn as a card to join it), moderation (kick, ban, timeout, roles), search and pins, mutes kept in the account's own settings, your own profile and the statuses Online, Idle, Focus, Do not disturb and Invisible with a line beside them, voice and video calls and screen sharing on Stoat's media servers (a call begun in a direct message rings the other), and, for those who look after a server, its settings: channels and headings, roles and permissions, webhooks and the audit log. It keeps to the limits an instance states and is written for any instance, not only the official one

### Fixes, patches and changes

- A picture or a video can be hidden behind a spoiler after it was sent, on every service: a button on its corner while it is pointed at, and Spoiler Media (Local) on right click, kept per picture on this computer ([moho `ce8897c`](https://github.com/Moho-Chat/moho/commit/ce8897c))
- A file marked as a spoiler in the message box is sent as one on Telegram as well, and several files go as one message on Stoat ([moho `56a0e63`](https://github.com/Moho-Chat/moho/commit/56a0e63))
- The pill beside a bot's name says BOT, not APP, and the verified one says ✓ BOT ([moho `d53474c`](https://github.com/Moho-Chat/moho/commit/d53474c), [nobilis `eee5cbf`](https://github.com/Moho-Chat/nobilis/commit/eee5cbf))
- A conversation read here is told to the service when the few seconds' wait since the last such notice is up, instead of the notice being dropped and the last message left unread on the phone ([moho `ccf86fe`](https://github.com/Moho-Chat/moho/commit/ccf86fe))
- The pins of a conversation are read again only when they changed, instead of the daemon's telling and the window's asking again for ever ([moho `ccf86fe`](https://github.com/Moho-Chat/moho/commit/ccf86fe))

## [1.3.3]

### Fixes, patches and changes

- Telegram sign-in by QR code: scan it with Telegram on a phone that is already signed in (Settings, Devices, Link Desktop Device), with no phone number or code; the code is renewed as Telegram says, an account kept in another datacenter is followed there, and a cloud password is asked for after the scan ([moho `b481fb8`](https://github.com/Moho-Chat/moho/commit/b481fb8), [nobilis `430e89f`](https://github.com/Moho-Chat/nobilis/commit/430e89f))
- Telegram chat folders are the categories of the account's page, kept in step both ways: a folder made, renamed, deleted or put in another order on Telegram turns up as the category, and the same done to a category here is done on Telegram, including filing a conversation by dragging it (a category becomes a folder when its first conversation is filed in, since Telegram keeps no empty folder) ([moho `b481fb8`](https://github.com/Moho-Chat/moho/commit/b481fb8), [nobilis `430e89f`](https://github.com/Moho-Chat/nobilis/commit/430e89f), [nobilis `c9c98de`](https://github.com/Moho-Chat/nobilis/commit/c9c98de))
- Telegram stickers can be sent, from the Stickers tab (recent, favourites and the installed packs); a group's bots offer their commands in the slash menu, written as `/command@bot` where two bots share a name; and a topic's own unread and mention counts start its badge ([moho `b481fb8`](https://github.com/Moho-Chat/moho/commit/b481fb8), [nobilis `430e89f`](https://github.com/Moho-Chat/nobilis/commit/430e89f))
- Telegram links open in moho: moho takes over `tg://` links, which is what the "View in Telegram" button on a post's web page opens, and a t.me link in a message goes to the chat and the post, joining the channel if the account is not in it ([moho `b6b308d`](https://github.com/Moho-Chat/moho/commit/b6b308d), [nobilis `64a13fa`](https://github.com/Moho-Chat/nobilis/commit/64a13fa))
- Discord is held back further from what gets an account flagged: no request after a 401 or three refusals on a route, a captcha closes its place instead of being answered, the server's own rules (verification level, onboarding, timeout, slowmode) are checked before a send, a direct message needs five of the account's own messages from Discord's own apps first and an empty channel is not written into first, history is asked once, uploads go in two steps as the official client does, one message at a time is sent to a channel, and the login is the official shape with the gateway stream compressed ([moho `5776ca8`](https://github.com/Moho-Chat/moho/commit/5776ca8), [nobilis `3557335`](https://github.com/Moho-Chat/nobilis/commit/3557335), [nobilis `2638938`](https://github.com/Moho-Chat/nobilis/commit/2638938))
- The message box of a Discord server is closed while the green new-member badge shows by your name there (taken to be the first week after joining), since what is sent from another client in that time is treated as spam; it opens again by itself ([moho `5f10ae6`](https://github.com/Moho-Chat/moho/commit/5f10ae6), [nobilis `b1862bb`](https://github.com/Moho-Chat/nobilis/commit/b1862bb))

## [1.3.2]

### Fixes, patches and changes

- Discord is asked for less and more politely, after what Dissent does to avoid being flagged as a third-party client: reads wait out a rate limit and let an empty bucket refill instead of treating a refusal as an answer; no history is fetched at login (a conversation is read the first time it is opened, 30 messages); a member list is subscribed to once a connection and no longer again at every join and leave; our own membership of each server comes from login and is not asked for; a read mark is sent only while the window is in front, never for a conversation whose last word is yours, and not again after another device sent it; text Discord would refuse (over 2,000 characters, 4,000 with Nitro, or empty) is refused before it is sent; the login declares the capabilities of a user client; the first reconnect wait is four seconds ([moho `74f2c47`](https://github.com/Moho-Chat/moho/commit/74f2c47), [nobilis `7943767`](https://github.com/Moho-Chat/nobilis/commit/7943767))
- The typing notice to Discord is off unless you turn it on in Settings > Discord, and adding a Discord account says plainly that third-party clients are against Discord's terms and what moho does about that ([moho `74f2c47`](https://github.com/Moho-Chat/moho/commit/74f2c47))
- A reply's quote, in the line over a reply and in the bar over the box, draws what it quotes - emotes, emoji and stickers as pictures instead of their codes - on every service ([moho `df818a1`](https://github.com/Moho-Chat/moho/commit/df818a1))

## [1.3.1]

### Fixes, patches and changes

- Discord is not spoken to first from here: a server where your account has not said anything since it joined, and a conversation with nothing in it, are locked with a note to send the first message from Discord's own app or website, after Discord flagged accounts for exactly that. Whether you have spoken is looked for in what moho keeps and then in Discord's search (one request a server, remembered), the lock lifts by itself once there is a message of yours there, and a message sent from moho does not count ([moho `b04189a`](https://github.com/Moho-Chat/moho/commit/b04189a), [nobilis `b9a79e4`](https://github.com/Moho-Chat/nobilis/commit/b9a79e4))
- Discord messages carry a nonce and an explicit list of who may be mentioned, as Discord's own clients send them; a file is checked against what the account may upload before any of it is sent, and waits a few seconds after a message instead of following straight on ([moho `b04189a`](https://github.com/Moho-Chat/moho/commit/b04189a), [nobilis `b9a79e4`](https://github.com/Moho-Chat/nobilis/commit/b9a79e4))
- Taking bold, italic, underline or strikethrough off all of the message box (select all, then the same button or key) works, and undo and redo step over formatting and leave the selection where it was ([moho `5b438be`](https://github.com/Moho-Chat/moho/commit/5b438be))

## [1.3.0]

### Major features

- **Telegram, ported:** your chats, groups, channels and bots in the same window as everything else. Sign in with your phone number, the code Telegram sends and your two-step password if you have one, using your own API id and hash from my.telegram.org (one is enough for every client you use); the session is kept, so a restart does not sign in again.
- **Telegram conversations:** private chats and bots as direct messages, groups and supergroups on the server rail like Discord's servers, channels with their posts, and a group's forum topics as conversations of their own. A horn marks a broadcast channel and a robot a bot. History loads as you scroll, new messages, edits and deletions arrive live, and messages you send, edit and delete go out the same way.
- **Telegram messages:** formatting, replies (with the quote shown above and a click to the original, even in another channel), forwards with a link back to where they came from, pictures, videos, files and voice messages drawn as they arrive and fetched when played, link cards, and Instant View articles opened in a window of their own.
- **Telegram on top of the chat:** reactions, pinned messages, polls (voting and making them), search, comments and thread counts on channel posts, a member list with moderation where you have the rights, muting, joining by link, and the GIF picker with your saved GIFs and Telegram's own search.
- **Telegram bots:** a bot's inline buttons are drawn under its message and pressed from the window, and the Menu button opens the bot's own command list.
- **Discord stays signed in:** a restart within a couple of minutes resumes the session Discord is already holding instead of logging in again, only the conversations that have something new are asked about, and a limit on fresh logins (3 an hour, 8 a day) holds the connection and says why, with a Connect anyway button when you mean it.
- **One video player on every service:** play, seek, a volume slider that opens on hover, elapsed or remaining time, speed, full screen, save, and edit on your own messages.

### Fixes, patches and changes

- Select text in a message or in the message box, right-click it and search the web for it, in your default browser, with the engine chosen in Settings > General: DuckDuckGo, Google, Bing, Brave Search, Startpage, Ecosia, Qwant, Yandex, Kagi, or an address of your own ([moho `4233439`](https://github.com/Moho-Chat/moho/commit/4233439))
- Formatting in the message box can be taken off again with the same button or key, over a whole run, part of one or a mixed selection, and undo and redo step over each change and leave the selection where it was ([moho `496d18f`](https://github.com/Moho-Chat/moho/commit/496d18f))
- Discord sends this install's id, language and timezone with its requests, as its own clients do; it still says it is moho ([moho `3a6c8da`](https://github.com/Moho-Chat/moho/commit/3a6c8da), [nobilis `3bf68e7`](https://github.com/Moho-Chat/nobilis/commit/3bf68e7))
- Discord resumes its session after a restart, asks only about conversations that moved on, posts typing at most every eight seconds and does not repeat a read mark ([moho `ab8f40f`](https://github.com/Moho-Chat/moho/commit/ab8f40f), [nobilis `e8b25d9`](https://github.com/Moho-Chat/nobilis/commit/e8b25d9))
- Discord limits fresh logins per account, holds the connection when it is over, and lets you through with Connect anyway ([moho `59f978d`](https://github.com/Moho-Chat/moho/commit/59f978d), [nobilis `8a7d733`](https://github.com/Moho-Chat/nobilis/commit/8a7d733), [moho `8f62f44`](https://github.com/Moho-Chat/moho/commit/8f62f44), [nobilis `58bf5ac`](https://github.com/Moho-Chat/nobilis/commit/58bf5ac))
- Discord's membership-screening dialog is drawn as Discord draws it, with the rules, the questions and the answers sent ([moho `23afcb6`](https://github.com/Moho-Chat/moho/commit/23afcb6), [nobilis `63093e1`](https://github.com/Moho-Chat/nobilis/commit/63093e1))
- Discord messages made of layout components (containers, sections, text, pictures) are drawn as cards with their buttons ([moho `c64812c`](https://github.com/Moho-Chat/moho/commit/c64812c), [nobilis `41c2780`](https://github.com/Moho-Chat/nobilis/commit/41c2780))
- Discord's APP mark on bots and applications, a check on verified ones, and OFFICIAL on the platform's own account and its messages; badges sit between the name and the time ([moho `2f4c204`](https://github.com/Moho-Chat/moho/commit/2f4c204), [nobilis `dba7731`](https://github.com/Moho-Chat/nobilis/commit/dba7731), [moho `510627f`](https://github.com/Moho-Chat/moho/commit/510627f), [nobilis `5501675`](https://github.com/Moho-Chat/nobilis/commit/5501675), [moho `5d2d0fe`](https://github.com/Moho-Chat/moho/commit/5d2d0fe))
- Discord: an emoji picked from another server's section goes in as its token and not the number that names it, and the hover toolbar and recent list no longer show bare numbers ([moho `9a86141`](https://github.com/Moho-Chat/moho/commit/9a86141), [moho `f1bf63a`](https://github.com/Moho-Chat/moho/commit/f1bf63a))
- Discord reads a backslash before punctuation as an escape in messages, link previews and embed field values ([moho `eb549f7`](https://github.com/Moho-Chat/moho/commit/eb549f7), [moho `a2a8949`](https://github.com/Moho-Chat/moho/commit/a2a8949))
- Videos go full screen by themselves on every service, filling the screen, with no second expand button and no viewer ([moho `bf5c33d`](https://github.com/Moho-Chat/moho/commit/bf5c33d), [moho `1387907`](https://github.com/Moho-Chat/moho/commit/1387907), [moho `aab10c7`](https://github.com/Moho-Chat/moho/commit/aab10c7), [moho `72d5b83`](https://github.com/Moho-Chat/moho/commit/72d5b83))
- A left click on the tray icon puts the window away when it is showing and brings it back when it is not ([moho `4ebabb2`](https://github.com/Moho-Chat/moho/commit/4ebabb2))
- The GIF picker is offered only where a GIF link shows as a picture: not on Steam, Twitch, Sneedchat or IRC ([moho `40505af`](https://github.com/Moho-Chat/moho/commit/40505af), [moho `7a2fda0`](https://github.com/Moho-Chat/moho/commit/7a2fda0))

## [1.2.1]

### Fixes, patches and changes

- Steam signs in as a desktop client of its own, with a machine id and a logon id that belong to the install, instead of as the Steam mobile app (a "phone" reporting a Linux desktop, with no machine id, which Steam raised an account alert about), and waits longer before reconnecting after Steam closes a connection. Sign in to Steam again from Accounts to take on the new identity; the old one stays in Steam's list of devices until you remove it there ([moho `fceec5d`](https://github.com/Moho-Chat/moho/commit/fceec5d), [nobilis `f3de870`](https://github.com/Moho-Chat/nobilis/commit/f3de870))

## [1.2.0]

### Major features

- **Twitch, fully ported:** a streamer's chat beside the stream, in the same window as everything else. Read with no account at all, or sign in once and have chat, video, channel points, moderation and whispers from that single sign-in.
- **Twitch chat:** messages with name colours, badges, cheers with their pictures, replies and threads, Twitch's own emotes (animated ones move), first-time and returning chatters, and subscriptions, gifts, raids and announcements drawn as cards. The channels you follow are opened the first time you sign in, and the member list counts who is talking.
- **Twitch video:** the stream plays in the window the way Kick's does, in the conversation, in the corner or in a window of its own, with a resolution menu, captions where the streamer sends them, and Twitch's ad breaks said instead of left to look like a fault. A subscriber's or Turbo account plays without them.
- **Twitch emotes:** the picker shows the selected channel's whole set with the ones you cannot use greyed out and the usable ones first, then Twitch's own, then a section for each other channel that gives you emotes, each with the channel's picture. What you send leaves as its word and shows as its picture in your own line; an emote that lapses leaves the picker, and an emote that cannot be sent in a conversation is not offered as a recent one on any service.
- **Twitch channel points:** the balance on a plaque, one panel over the chat that lists a channel's rewards cheapest first and redeems them (Highlight My Message, Choose an Emote to Unlock, Unlock a Random Sub Emote, Modify a Single Emote, and the streamer's own, with the text a reward asks for), and watching a stream in moho now earns points because the player reports that it is being watched, once a minute and only while the picture is playing, with a switch in Settings.
- **Twitch polls, predictions and raids** as they happen, as cards: vote in a poll and bet on a prediction from the card, and go along with a raid.
- **Twitch moderation and whispers** from one sign-in: removing messages, timeouts, bans, the room's modes, announcements, shoutouts, blocking, and whispers as conversations of their own, from menus and from slash commands, for the channels where the account has the rights.
- **Twitch's own sections in the list:** Channels and Direct Messages are fixed headings, and a whisper is a conversation named for the person, with a badge to tell it from a channel.
- **Kick and Twitch share one rewards panel** for channel points, opened from the plaque over the chat like the quick switcher.

### Fixes, patches and changes

- Every notification a service sends is drawn as a card in the same style, and that is the rule for protocols to come ([moho `9ef8a67`](https://github.com/Moho-Chat/moho/commit/9ef8a67))
- IRC explains a channel's modes in words when you join and when one changes, so `+Cnrt` is not left for a new user to decode ([moho `34fcddf`](https://github.com/Moho-Chat/moho/commit/34fcddf), [nobilis `28481f3`](https://github.com/Moho-Chat/nobilis/commit/28481f3))
- Sneedchat greentext is drawn in 4chan's green, and a sent greentext line is matched with the site's coloured echo ([moho `bb2edf5`](https://github.com/Moho-Chat/moho/commit/bb2edf5))
- Recent emoji are offered only where they can be sent, in every conversation of every service ([moho `aacbde7`](https://github.com/Moho-Chat/moho/commit/aacbde7))
- The channel list, the member list, the stream above the conversation and the corner panel can be resized by dragging their edges ([moho `d1e39f1`](https://github.com/Moho-Chat/moho/commit/d1e39f1))
- Kick video plays about 3.5 seconds behind instead of 20, without rebuilding the picture on every new address, and has a resolution menu and live captions ([moho `3aff255`](https://github.com/Moho-Chat/moho/commit/3aff255), [nobilis `9f0ca86`](https://github.com/Moho-Chat/nobilis/commit/9f0ca86))
- Kick video no longer guesses prefetched segments for streams whose segments differ in length ([moho `a7ef798`](https://github.com/Moho-Chat/moho/commit/a7ef798))
- Kick shows threads from replies and removed messages, struck through, left out or replaced as chosen ([moho `8e3d110`](https://github.com/Moho-Chat/moho/commit/8e3d110), [nobilis `bb318cf`](https://github.com/Moho-Chat/nobilis/commit/bb318cf))
- Kick's recently-talking count keeps rising past the length of what is listed ([moho `987644e`](https://github.com/Moho-Chat/moho/commit/987644e), [nobilis `41e93b8`](https://github.com/Moho-Chat/nobilis/commit/41e93b8))
- Kick's points plaque follows its push, and badge pictures are drawn beside names ([moho `dd44e76`](https://github.com/Moho-Chat/moho/commit/dd44e76), [nobilis `4c17be0`](https://github.com/Moho-Chat/nobilis/commit/4c17be0))

## [1.1.0]

### Major features

- **Steam, fully ported:** friends and direct messages, group chats with their rooms, members, roles and permissions, voice rooms and one-to-one voice calls, all in the same window as everything else.
- **Steam friends:** the friends list with presence and what each person is playing, friend requests and invitations, blocking and unblocking, nicknames, and profile cards; Steam's own friend folders are the headings on the Steam account's own page, made, renamed, deleted and filled on Steam, and what people were last called is kept between runs so a start shows names and not numbers.
- **Steam messages:** emoticons, stickers and reactions in both directions, pictures and files (spoilers too) into friends and group rooms, mentions with `@name`, `@all` and `@online`, link cards, message history that stops asking once it reaches the start, and Steam's own wording for every refusal.
- **Steam group chats:** joining by link, a friend's invitation answered from the Invitations tile, leaving, bans, kicks, role giving, notification levels, a group's picture, and the group's voice rooms with who is in them.
- **Steam voice:** group voice rooms and one-to-one calls over the same relay the Steam client uses, with the speaking indicator, and a call that retries the way the client does when Steam fails it in passing.
- **Sign in to Steam two ways:** a password with Steam Guard, or a QR code scanned by the Steam phone app; the token Steam hands back is kept, not the password.
- **One Invitations tile** for everything that waits on a yes or a no, from every service: Matrix rooms, Steam friend requests and group invitations, Discord requests, and verification.
- **Direct messages sorted under a heading per account** ("Steam - Goons", "Discord - name"), made once and yours to rename, move and delete after that.

### Fixes, patches and changes

- Kick chat moved from Pusher to Kick's realtime service ([moho `042f7b6`](https://github.com/Moho-Chat/moho/commit/042f7b6), [nobilis `c26f968`](https://github.com/Moho-Chat/nobilis/commit/c26f968))
- Fixed a link at the end of a clause taking the clause's punctuation with it ([moho `0770478`](https://github.com/Moho-Chat/moho/commit/0770478))
- Fixed Sneedchat members having no pictures ([nobilis `d1d0770`](https://github.com/Moho-Chat/nobilis/commit/d1d0770))
- The profile card has a Status section ([moho `68684a4`](https://github.com/Moho-Chat/moho/commit/68684a4))
- Comfy message lists follow Discord's layout on every service, and Classic stays names ([moho `82665ee`](https://github.com/Moho-Chat/moho/commit/82665ee))
- Dropping a conversation on a category lights the whole category, not a line above it ([moho `0633a2c`](https://github.com/Moho-Chat/moho/commit/0633a2c))
- Fixed Steam invite links not copying: the page's own clipboard is refused, so they go through the main process like every other copy

## [1.0.0]

### Major features

- **Five protocols in one window:** IRC, Discord, Matrix with end-to-end encryption, Sneedchat, and Kick.
- **Discord voice and video:** calls, cameras, screen sharing and Go Live, stage channels, the soundboard and per-person volume, all with Discord's DAVE end-to-end encryption.
- **Matrix:** encrypted rooms with device verification and key backup, Element Call, sliding sync, spaces, and signing in by QR code from a phone.
- **Per-account Tor and SOCKS5 routing:** Clearnet, Service tunnel or Strict - Strict sends every picture, link check and embed through the account's route too. Or send everything through Tor at once.
- **One mentions inbox across every service,** link previews, YouTube cards that play in place, voice messages, polls, and exporting a conversation to disk.
- **A background daemon** (nobilis) that keeps every connection alive with the window closed.
- **Discord forums:** forum and media channels appear in the channel list and open as a pane of posts - title, tags, the first message's words, replies, age, picture and top reaction - with search, sorting, older posts, and a New Post form
- **A redesigned interface:** Discord-shaped messages with date separators and an unread bar, red mention badges, a Ctrl+K quick switcher, keyboard navigation, a rail with mention counts and folders, a member list with faces, and motion throughout
- **Settings rebuilt:** one click from the gear, a grouped rail with a search over every setting, and new Appearance (layout, spacing, zoom, clock, reduce motion), Notifications and Keybinds pages with a hotkey recorder
- **A one-box message composer:** a + menu, Send only when there is something to send, Shift+Enter for a new line on every service, an attachment tray with spoilers, and dropped files going into the tray
- **Discord notices and permissions:** Discord's own safety notices drawn as the cards they are, and a banner in place of the message box wherever nothing can be written
- **A rebuilt tray:** an icon drawn for the system's colour scheme with the number of conversations waiting on it, a tooltip that says what is waiting, and a menu of what is new, Show/Hide, Status, Settings, Restart moho and Quit - Restart moho brings back both the window and the daemon
- **Status by service:** the plaque and the tray offer only the statuses each service has - Discord all four, IRC away and back, Matrix online and offline, Kick and Sneedchat none - and Do not disturb silences desktop notifications on every service, and is Discord's real mode there
- **GIFs on every service:** a linked GIF is drawn as the picture - silent, looping, without the player - whichever service it came from, and a GIF picker with trending, categories and search sends one from the composer. Klipy, Tenor and Giphy pages are never probed for what they are.
- **Idle detection:** moho notices when nothing has been used for a while, from the system where it can say and from its own windows where it cannot, and puts an account that has an idle on Idle and back. It has a setting for it and for how long, and the plaque says Idle (away) while keeping what you chose checked.
- **Link cards on every service:** a YouTube link gets a titled card with its channel on IRC, Matrix, Kick and Sneedchat as it does on Discord - including through Tor, which YouTube refuses the usual way - and one added in an edit, read back from history, or posted before cards existed gets its card too.
- **Kick events as cards:** KICKs sent to a streamer, gifted subscriptions with who received them, subscriptions, raids, redeemed rewards, bans and timeouts, and the stream going live or ending are each a card in moho's own theme, sitting where a person's message does in every layout.
- **Conversations open where you stopped reading,** as Discord's do: at the first unread when the run is short, otherwise at the end with a bar to go back by, and a return to a conversation no longer lands hundreds of messages up.

### Fixes, patches and changes

- Fixed Kick's KICKs never being heard - they arrive on a subscription that was never opened - and drew KICKs, gifted subscriptions with their recipients, raids and redeemed rewards as cards ([moho `7bae0ea`](https://github.com/Moho-Chat/moho/commit/7bae0ea), [nobilis `95ee3b1`](https://github.com/Moho-Chat/nobilis/commit/95ee3b1))
- Every other Kick event is a card too: subscriptions, bans, timeouts, unbans, a cleared chat, and the stream going live or ending ([moho `f118395`](https://github.com/Moho-Chat/moho/commit/f118395), [nobilis `23489f8`](https://github.com/Moho-Chat/nobilis/commit/23489f8))
- Kick cards start at the picture's edge with the name where a name is in the log, in comfy and bubbles, with the same air above as a message ([moho `64ade92`](https://github.com/Moho-Chat/moho/commit/64ade92))
- A conversation opens as Discord's does, and the line from a visit is dropped when the conversation is left ([moho `39dcba5`](https://github.com/Moho-Chat/moho/commit/39dcba5))
- Fixed an unpinned Kick message never leaving the screen ([nobilis `81a33a1`](https://github.com/Moho-Chat/nobilis/commit/81a33a1))
- Fixed cancelling an outgoing IRC file offer that nobody had accepted doing nothing for the three minutes the offer lasts ([nobilis `b3e92b5`](https://github.com/Moho-Chat/nobilis/commit/b3e92b5))
- Fixed the IRC capability list being cut short when a server sends it over several lines with the continuation mark in the other field ([nobilis `b3e92b5`](https://github.com/Moho-Chat/nobilis/commit/b3e92b5))
- Fixed a removed account leaving six lists behind in memory, among them its silenced channels and what its network said about MONITOR ([nobilis `b3e92b5`](https://github.com/Moho-Chat/nobilis/commit/b3e92b5))
- Fixed a raid of one viewer reading "1 viewers" ([nobilis `b3e92b5`](https://github.com/Moho-Chat/nobilis/commit/b3e92b5))
- Every test was read; those that could not fail now can, tests that checked a copy of the code now check the code, and the untested cases mutation testing found are covered ([moho `8a7e3e7`](https://github.com/Moho-Chat/moho/commit/8a7e3e7), [moho `b0e6775`](https://github.com/Moho-Chat/moho/commit/b0e6775), [moho `47653c5`](https://github.com/Moho-Chat/moho/commit/47653c5), [moho `09c060d`](https://github.com/Moho-Chat/moho/commit/09c060d), [nobilis `2477514`](https://github.com/Moho-Chat/nobilis/commit/2477514), [nobilis `b522fe6`](https://github.com/Moho-Chat/nobilis/commit/b522fe6), [nobilis `b3e92b5`](https://github.com/Moho-Chat/nobilis/commit/b3e92b5))
- Nothing in the code or documentation refers to the maintainer's own server any more ([moho `97611c8`](https://github.com/Moho-Chat/moho/commit/97611c8), [nobilis `1c70d32`](https://github.com/Moho-Chat/nobilis/commit/1c70d32))
- Documentation brought up to date with the settings pages, how a conversation opens, presence, link cards, Kick events and the daemon as it is ([moho `d99ad2b`](https://github.com/Moho-Chat/moho/commit/d99ad2b), [nobilis `6a1bb8e`](https://github.com/Moho-Chat/nobilis/commit/6a1bb8e))
- Added idle detection with a setting for it and for how long ([moho `23c87dd`](https://github.com/Moho-Chat/moho/commit/23c87dd), [nobilis `35ea0b7`](https://github.com/Moho-Chat/nobilis/commit/35ea0b7))
- Added GIFs drawn as pictures on every service, and a GIF picker ([moho `55248eb`](https://github.com/Moho-Chat/moho/commit/55248eb), [nobilis `046fbb4`](https://github.com/Moho-Chat/nobilis/commit/046fbb4))
- Fixed a Sneedchat picture from the forum's uploads host - an AVIF, or an MP4 - not drawing: its domain is taken off and it is fetched through the account's route, clearnet or Tor ([moho `07f4fc2`](https://github.com/Moho-Chat/moho/commit/07f4fc2), [nobilis `ca29a63`](https://github.com/Moho-Chat/nobilis/commit/ca29a63))
- Fixed the tray's number drifting from the client's: it is now counted by the window, by the rail's rule, and told to the tray whenever it changes ([moho `1e314f8`](https://github.com/Moho-Chat/moho/commit/1e314f8))
- Fixed YouTube cards never appearing for an account on Tor: YouTube answers every Tor exit with a 403 on its card lookup, so the video's own page is read when that happens ([moho `8064e79`](https://github.com/Moho-Chat/moho/commit/8064e79), [nobilis `340342b`](https://github.com/Moho-Chat/nobilis/commit/340342b))
- Fixed link cards being lost when a message was edited, and missing from Matrix history, Discord catch-up and older messages ([moho `638b02e`](https://github.com/Moho-Chat/moho/commit/638b02e), [nobilis `dab394f`](https://github.com/Moho-Chat/nobilis/commit/dab394f))
- Fixed scrolling through a long run of unread messages snapping back to where the "new messages" bar appeared ([moho `336335a`](https://github.com/Moho-Chat/moho/commit/336335a))
- The number beside a conversation is what is addressed to you - mentions in a channel, each unread message in a direct message - and the bold name is the sign of activity ([moho `987f31c`](https://github.com/Moho-Chat/moho/commit/987f31c))
- A muted channel keeps its mention count in the list, the rail, the switcher and the tray, and stops the popups; muting a Discord channel or direct message is now set on the account, so a phone is quiet too ([moho `7803cc3`](https://github.com/Moho-Chat/moho/commit/7803cc3), [nobilis `b0fa250`](https://github.com/Moho-Chat/nobilis/commit/b0fa250))
- Reworked the tray icon and menu, and dropped Restart daemon and Stop daemon from it ([moho `24106e5`](https://github.com/Moho-Chat/moho/commit/24106e5))
- Do not disturb now silences an account's desktop notifications and the taskbar flash; the tray no longer has a switch of its own for it ([moho `53fb0f3`](https://github.com/Moho-Chat/moho/commit/53fb0f3))
- Idle from the tray reaches Discord and IRC and leaves Matrix, Kick and Sneedchat as they were; a service is no longer asked for a status it does not have ([moho `c1bcb72`](https://github.com/Moho-Chat/moho/commit/c1bcb72), [nobilis `a8441ab`](https://github.com/Moho-Chat/nobilis/commit/a8441ab))
- Fixed Matrix's rate limit on changing status showing as M_LIMIT_EXCEEDED: a limited request now waits the time the server names, and a longer wait is applied when it is over ([moho `0dfff0d`](https://github.com/Moho-Chat/moho/commit/0dfff0d), [nobilis `43135c1`](https://github.com/Moho-Chat/nobilis/commit/43135c1))
- Fixed the window being pulled back to the open conversation's server whenever you chose another: the daemon link coming up is acted on once, a refresh no longer follows the open conversation, and the tray is told only what changed ([moho `745641a`](https://github.com/Moho-Chat/moho/commit/745641a))
- Matrix's invisible is called Offline in the plaque, its popout and the tray, which is what it sets ([moho `745641a`](https://github.com/Moho-Chat/moho/commit/745641a))
- A room muted on a Matrix account can now be unmuted from the menu, including a mute set from Element ([moho `745641a`](https://github.com/Moho-Chat/moho/commit/745641a), [nobilis `59db82c`](https://github.com/Moho-Chat/nobilis/commit/59db82c))
- Server rail tiles now count the mentions waiting in them rather than the messages, and a muted room counts for nothing, mentions included ([moho `0dc048c`](https://github.com/Moho-Chat/moho/commit/0dc048c))
- Fixed a room unmuted on a Matrix account still being drawn as muted; a mute or unmute the server did not take is now reported with its reason, and Matrix requests to a server that does not answer give up ([moho `95f1784`](https://github.com/Moho-Chat/moho/commit/95f1784), [nobilis `d1bbcaf`](https://github.com/Moho-Chat/nobilis/commit/d1bbcaf))
- Discord requests now give up on a connection that has gone quiet, a history catch-up always releases its place, and the gateway logs what it receives and why a message is dropped ([moho `b151ef8`](https://github.com/Moho-Chat/moho/commit/b151ef8), [nobilis `a34821e`](https://github.com/Moho-Chat/nobilis/commit/a34821e))
- Fixed Discord reconnecting every few seconds after being told it is rate limited: it now waits out the minute Discord asks for ([nobilis `59db82c`](https://github.com/Moho-Chat/nobilis/commit/59db82c))
- Fixed Sneedchat pictures posted back to back by a script merging into one unusable link ([moho `6edae7a`](https://github.com/Moho-Chat/moho/commit/6edae7a))
- Discord files staged together now go as one message, with an upload ring that fills as it uploads ([moho `9888c80`](https://github.com/Moho-Chat/moho/commit/9888c80), [nobilis `9690905`](https://github.com/Moho-Chat/nobilis/commit/9690905))
- Fixed the release mirror script printing a traceback while the release did not exist yet ([moho `a8d9f41`](https://github.com/Moho-Chat/moho/commit/a8d9f41))
- Defined the design tokens the stylesheet used but never had, and applied one set across it ([moho `9db25c8`](https://github.com/Moho-Chat/moho/commit/9db25c8), [moho `3cdfe37`](https://github.com/Moho-Chat/moho/commit/3cdfe37))
- Added a screenshot harness for before-and-after pictures of the interface ([moho `88375ba`](https://github.com/Moho-Chat/moho/commit/88375ba))
- Unread channels now read as unread, mentions are red, and every badge is one style ([moho `4ca37dd`](https://github.com/Moho-Chat/moho/commit/4ca37dd))
- Added date separators to the message list ([moho `b2464e4`](https://github.com/Moho-Chat/moho/commit/b2464e4))
- Added Mark as read on channels, categories and servers, and Escape to read what you are in ([moho `2745a2f`](https://github.com/Moho-Chat/moho/commit/2745a2f))
- Added a Ctrl+K quick switcher and keyboard navigation between channels ([moho `1eef37e`](https://github.com/Moho-Chat/moho/commit/1eef37e))
- Voice panel: a horizontal microphone bar, the connection's real latency, and a share button ([moho `ad0f0c0`](https://github.com/Moho-Chat/moho/commit/ad0f0c0), [nobilis `e0f6169`](https://github.com/Moho-Chat/nobilis/commit/e0f6169))
- Replies jump to the message they answer, and names and pictures open the profile ([moho `bf45147`](https://github.com/Moho-Chat/moho/commit/bf45147))
- Added Copy and Copy text on every message, and Copy message link on Discord ([moho `0033955`](https://github.com/Moho-Chat/moho/commit/0033955))
- The hover toolbar fades in, can be reached by keyboard, and offers Edit, Copy and your recent reactions ([moho `57e1856`](https://github.com/Moho-Chat/moho/commit/57e1856))
- Fixed six interface bugs: a nested voice button, folded categories hiding unread, muted channels hiding mentions, overlapping corners, the typing strip moving the log, and pinned rows missing their service mark ([moho `6598043`](https://github.com/Moho-Chat/moho/commit/6598043))
- Pending sends dim only their text, failed ones can be deleted, and Up in an empty box edits your last message in a multi-line editor ([moho `6a82c32`](https://github.com/Moho-Chat/moho/commit/6a82c32))
- Server rail: mention counts, folders that say what is waiting and stay open, an instant name flyout and a red close button ([moho `8072b24`](https://github.com/Moho-Chat/moho/commit/8072b24))
- Member list: faces, presence dots, and a click for the profile; Discord's member pictures now come with the list ([moho `c912ed3`](https://github.com/Moho-Chat/moho/commit/c912ed3), [nobilis `4099305`](https://github.com/Moho-Chat/nobilis/commit/4099305))
- Voice channel list: faces, muted and deafened marks, a speaking ring and a collapsible heading ([moho `843288d`](https://github.com/Moho-Chat/moho/commit/843288d))
- Comfy messages in Discord's shape, amber mention rows, one code and quote style, and marked system lines ([moho `3a7677e`](https://github.com/Moho-Chat/moho/commit/3a7677e))
- Buttons are primary, subtle or the one danger style, and the restarts ask first ([moho `2c8609c`](https://github.com/Moho-Chat/moho/commit/2c8609c))
- Escape closes only the top layer, and full-page panels close on Escape ([moho `c5e7619`](https://github.com/Moho-Chat/moho/commit/c5e7619))
- Thread panel reads the display settings, groups replies and follows the newest ([moho `33129f9`](https://github.com/Moho-Chat/moho/commit/33129f9))
- Toasts slide in and out, come in three kinds, pause on hover and fold repeats ([moho `2d1b8be`](https://github.com/Moho-Chat/moho/commit/2d1b8be))
- Context menu: keyboard navigation, checked items, shortcut hints, and placement that holds while it animates ([moho `4065963`](https://github.com/Moho-Chat/moho/commit/4065963), [moho `fcb7df5`](https://github.com/Moho-Chat/moho/commit/fcb7df5))
- A conversation opens at its first unread, with a bar saying how many are above ([moho `55fd192`](https://github.com/Moho-Chat/moho/commit/55fd192))
- Added hover fades, turning fold arrows, arriving messages, a reaction pop and growing overlays ([moho `6d8a050`](https://github.com/Moho-Chat/moho/commit/6d8a050))
- Every dialog is built from one shared frame with a close button, kept focus and a scrim below the title bar ([moho `5cb30ce`](https://github.com/Moho-Chat/moho/commit/5cb30ce), [moho `420a2f7`](https://github.com/Moho-Chat/moho/commit/420a2f7), [moho `6a329c6`](https://github.com/Moho-Chat/moho/commit/6a329c6))
- Shift+Enter makes a new line on every service and pasted line breaks stay; IRC sends them as a batch or separate lines, Sneedchat as [br], Kick as one line ([moho `9ba630c`](https://github.com/Moho-Chat/moho/commit/9ba630c), [nobilis `ccc8de6`](https://github.com/Moho-Chat/nobilis/commit/ccc8de6))
- Reply bar: its own surface, the author's face, Esc to cancel, and an @ switch to answer without pinging on Discord ([moho `f48185e`](https://github.com/Moho-Chat/moho/commit/f48185e), [nobilis `918fcfa`](https://github.com/Moho-Chat/nobilis/commit/918fcfa))
- One style for the name, command and emoji lists, with member pictures and :shortcode emoji completion ([moho `28d8b3c`](https://github.com/Moho-Chat/moho/commit/28d8b3c))
- Lightbox: step through a conversation's pictures, wheel and pinch zoom with panning, and Copy picture ([moho `817cb1e`](https://github.com/Moho-Chat/moho/commit/817cb1e))
- Emoji picker: walk it with the arrow keys, Enter picks the top result, and skin tones are remembered ([moho `99fd0d3`](https://github.com/Moho-Chat/moho/commit/99fd0d3))
- Attachment tray cards with name, size and a Discord spoiler toggle; dropped files go into the tray instead of being sent at once ([moho `15e7061`](https://github.com/Moho-Chat/moho/commit/15e7061), [nobilis `0f5669b`](https://github.com/Moho-Chat/nobilis/commit/0f5669b))
- Composer: one box with the + on the left and emoji, stickers, voice and Send on the right ([moho `a59c1ab`](https://github.com/Moho-Chat/moho/commit/a59c1ab))
- Several pictures in one message lay out as a grid, and SPOILER_ files are blurred until clicked ([moho `87ea3b8`](https://github.com/Moho-Chat/moho/commit/87ea3b8))
- Pinned messages show as a banner over the log for Discord and Matrix, with a count on the header ([moho `3a74cf0`](https://github.com/Moho-Chat/moho/commit/3a74cf0))
- Reactions say what they are and who gave them on hover ([moho `506140d`](https://github.com/Moho-Chat/moho/commit/506140d), [nobilis `1da3ad8`](https://github.com/Moho-Chat/nobilis/commit/1da3ad8))
- User footer: muted and deafened are red, voice buttons stay on every service, and the status is a popout with a custom status for Discord and Matrix and Apply to all accounts ([moho `c026609`](https://github.com/Moho-Chat/moho/commit/c026609), [nobilis `f280563`](https://github.com/Moho-Chat/nobilis/commit/f280563))
- The footer's join button is gone; the rail's + is the one way in, pinned under a rule above the settings cog while the server list scrolls ([moho `b4c1ced`](https://github.com/Moho-Chat/moho/commit/b4c1ced), [moho `dad5543`](https://github.com/Moho-Chat/moho/commit/dad5543))
- Header: one 48px row across every column, filled toggles, and the channel topic from IRC, Matrix and Discord ([moho `2ef9e35`](https://github.com/Moho-Chat/moho/commit/2ef9e35), [nobilis `44d1611`](https://github.com/Moho-Chat/nobilis/commit/44d1611))
- "(edited)" says when on hover, for edits seen live ([moho `7f4c356`](https://github.com/Moho-Chat/moho/commit/7f4c356), [nobilis `e51f139`](https://github.com/Moho-Chat/nobilis/commit/e51f139))
- Incoming Discord and Matrix calls share one card style and stack ([moho `59d4893`](https://github.com/Moho-Chat/moho/commit/59d4893))
- Settings: the gear opens it directly, with Accounts and Downloads as pages, a search, one switch for every boolean and a saved tick ([moho `66a0c0f`](https://github.com/Moho-Chat/moho/commit/66a0c0f), [moho `cc4c9f6`](https://github.com/Moho-Chat/moho/commit/cc4c9f6))
- Settings: added Appearance, Notifications and Keybinds pages, the last with a recorder for the global hotkey ([moho `fe6ad97`](https://github.com/Moho-Chat/moho/commit/fe6ad97), [moho `adca84d`](https://github.com/Moho-Chat/moho/commit/adca84d), [moho `82a0bdf`](https://github.com/Moho-Chat/moho/commit/82a0bdf))
- Accounts open by default with few accounts, Remove sits in a danger zone, and Join picks its account and says Join ([moho `f8dcccd`](https://github.com/Moho-Chat/moho/commit/f8dcccd))
- Mentions page: service and unread filters, day groups, two-line bodies and put-away ([moho `078fe41`](https://github.com/Moho-Chat/moho/commit/078fe41))
- Room settings is a tabbed dialog instead of a popover ([moho `f8936c6`](https://github.com/Moho-Chat/moho/commit/f8936c6))
- Quiet buttons such as Cancel have their own fill, so they no longer vanish into a dialog ([moho `50aaa97`](https://github.com/Moho-Chat/moho/commit/50aaa97))
- Fixed browsing an IRC network's channels freezing or blanking the window: the daemon holds the list and sends a page, it times out after a minute, and a refusal is reported ([moho `2b41c5e`](https://github.com/Moho-Chat/moho/commit/2b41c5e), [nobilis `152fdf1`](https://github.com/Moho-Chat/nobilis/commit/152fdf1))
- Channels in the list no longer jump to the top as messages arrive ([moho `9f03d6b`](https://github.com/Moho-Chat/moho/commit/9f03d6b))
- Fixed Discord's notices showing only a stand-in title: they are read as cards, and a banner replaces the message box in them and in channels this account cannot write in ([moho `ff7d313`](https://github.com/Moho-Chat/moho/commit/ff7d313), [moho `d7c4215`](https://github.com/Moho-Chat/moho/commit/d7c4215), [moho `2a4f797`](https://github.com/Moho-Chat/moho/commit/2a4f797), [nobilis `1b270be`](https://github.com/Moho-Chat/nobilis/commit/1b270be), [nobilis `97ac6bc`](https://github.com/Moho-Chat/nobilis/commit/97ac6bc), [nobilis `7561b88`](https://github.com/Moho-Chat/nobilis/commit/7561b88))
- A window whose page dies is reloaded and the reason logged, instead of being left empty ([moho `6899694`](https://github.com/Moho-Chat/moho/commit/6899694), [moho `06bb812`](https://github.com/Moho-Chat/moho/commit/06bb812))
- Discord forums, with live and archived posts read together ([moho `dd0c25e`](https://github.com/Moho-Chat/moho/commit/dd0c25e), [nobilis `d02bba0`](https://github.com/Moho-Chat/nobilis/commit/d02bba0), [nobilis `8363003`](https://github.com/Moho-Chat/nobilis/commit/8363003), [nobilis `3cf1a5b`](https://github.com/Moho-Chat/nobilis/commit/3cf1a5b), [nobilis `6abcb8e`](https://github.com/Moho-Chat/nobilis/commit/6abcb8e))
- Added Rust crate tokio-util 0.7.19 ([nobilis `9690905`](https://github.com/Moho-Chat/nobilis/commit/9690905))
- Channel rows in the sidebar now show a single `#` instead of two ([moho `ccdf090`](https://github.com/Moho-Chat/moho/commit/ccdf090))
- Typing anywhere in the window now goes into the message box, without clicking it first ([moho `b5f920f`](https://github.com/Moho-Chat/moho/commit/b5f920f))
- Added a formatting strip over selected text in the message box, offering the formats each service can carry ([moho `9ca477c`](https://github.com/Moho-Chat/moho/commit/9ca477c))
- Added a right-click menu to every text field, with spelling suggestions, Undo, Cut, Copy, Paste and Select all ([moho `b2a6210`](https://github.com/Moho-Chat/moho/commit/b2a6210))
- Fixed YouTube cards not appearing on Sneedchat when YouTube refused a Tor exit, so most links there had none ([moho `0368796`](https://github.com/Moho-Chat/moho/commit/0368796), [nobilis `71e6036`](https://github.com/Moho-Chat/nobilis/commit/71e6036))
- Fixed live and premiere YouTube videos vanishing because they have no thumbnail yet ([moho `916abd4`](https://github.com/Moho-Chat/moho/commit/916abd4))
- Fixed YouTube links with the video id after other parameters, `music.youtube.com` and `youtube-nocookie.com` links getting no card ([nobilis `f8409fc`](https://github.com/Moho-Chat/nobilis/commit/f8409fc))
- Patched a flaw that let a message's content make moho load a local file ([moho `7138201`](https://github.com/Moho-Chat/moho/commit/7138201), [nobilis `f972611`](https://github.com/Moho-Chat/nobilis/commit/f972611))
- Strict routing now sends a Tor or proxy account's pictures, links and embeds through its route instead of directly ([moho `cee8604`](https://github.com/Moho-Chat/moho/commit/cee8604), [nobilis `a3897ba`](https://github.com/Moho-Chat/nobilis/commit/a3897ba))
- Discord voice and soundboard audio is now checked before it reaches the C decoder ([nobilis `8eca16e`](https://github.com/Moho-Chat/nobilis/commit/8eca16e))
- Fixed Discord showing "connecting" after every successful resume ([nobilis `52b0001`](https://github.com/Moho-Chat/nobilis/commit/52b0001))
- Fixed reconnect waits growing to a minute and never resetting ([nobilis `52b0001`](https://github.com/Moho-Chat/nobilis/commit/52b0001))
- The interruption banner now counts down to the next reconnect attempt ([moho `89da9ba`](https://github.com/Moho-Chat/moho/commit/89da9ba))
- Fixed Kick over Tor failing every channel lookup until a reconnect ([nobilis `5755c4e`](https://github.com/Moho-Chat/nobilis/commit/5755c4e))
- Fixed failed Kick joins vanishing without a message ([nobilis `5755c4e`](https://github.com/Moho-Chat/nobilis/commit/5755c4e))
- IRC now shows the server's own reason when it refuses a connection ([nobilis `9eeab7e`](https://github.com/Moho-Chat/nobilis/commit/9eeab7e))
- Fixed Disconnect and Remove showing a "cancelled" error ([nobilis `8bcba8b`](https://github.com/Moho-Chat/nobilis/commit/8bcba8b))
- Fixed new accounts not appearing on the server rail until a restart ([moho `e207224`](https://github.com/Moho-Chat/moho/commit/e207224))
- Joining a channel now opens it ([moho `e207224`](https://github.com/Moho-Chat/moho/commit/e207224))
- Removing an account now asks first ([moho `16fa8a2`](https://github.com/Moho-Chat/moho/commit/16fa8a2))
- Fixed the Matrix form saying matrix.org takes no new accounts ([moho `16fa8a2`](https://github.com/Moho-Chat/moho/commit/16fa8a2))
- Fixed Kick's mark drawing as a blank square in the accounts pane ([moho `0ea63f5`](https://github.com/Moho-Chat/moho/commit/0ea63f5))
- Fixed a cleared service interruption staying on screen ([moho `fd09b6b`](https://github.com/Moho-Chat/moho/commit/fd09b6b))
- Conversations now show at start, before their account has connected ([nobilis `7976452`](https://github.com/Moho-Chat/nobilis/commit/7976452))
- Fixed Kick follows being saved before Kick confirmed the channel exists ([nobilis `c2e40dd`](https://github.com/Moho-Chat/nobilis/commit/c2e40dd), [nobilis `4d8f17b`](https://github.com/Moho-Chat/nobilis/commit/4d8f17b))
- Kick requests are now spaced out, and a rate limit pauses every Kick request instead of retrying at once ([nobilis `f592a22`](https://github.com/Moho-Chat/nobilis/commit/f592a22), [nobilis `c99d52b`](https://github.com/Moho-Chat/nobilis/commit/c99d52b), [nobilis `2732d08`](https://github.com/Moho-Chat/nobilis/commit/2732d08))
- Fixed a changed Sneedchat avatar never being fetched again ([nobilis `04cb759`](https://github.com/Moho-Chat/nobilis/commit/04cb759))
- Every media cache now expires old files, with a way to fetch removed pictures again ([nobilis `25a0912`](https://github.com/Moho-Chat/nobilis/commit/25a0912), [moho `9e67ca6`](https://github.com/Moho-Chat/moho/commit/9e67ca6))
- Fixed Kick emotes removed by the cache sweep not drawing again ([moho `70cd8d7`](https://github.com/Moho-Chat/moho/commit/70cd8d7))
- Fixed Matrix reactions being counted more than once ([nobilis `8ea9a70`](https://github.com/Moho-Chat/nobilis/commit/8ea9a70))
- Fixed the scrollback being written to disk once per message ([nobilis `bd33f88`](https://github.com/Moho-Chat/nobilis/commit/bd33f88))
- Fixed the migration deleting the client's own config directory ([nobilis `9e885a4`](https://github.com/Moho-Chat/nobilis/commit/9e885a4), [nobilis `207de58`](https://github.com/Moho-Chat/nobilis/commit/207de58))
- Fixed a removed account leaving its data behind ([nobilis `2dd755e`](https://github.com/Moho-Chat/nobilis/commit/2dd755e))
- Fixed new members of an encrypted Matrix room not receiving its keys ([nobilis `b894dea`](https://github.com/Moho-Chat/nobilis/commit/b894dea))
- Fixed two ways a Matrix sign-in could leave an account permanently unusable ([nobilis `ded9cc5`](https://github.com/Moho-Chat/nobilis/commit/ded9cc5))
- Fixed sliding sync failing against Synapse ([nobilis `e2bb988`](https://github.com/Moho-Chat/nobilis/commit/e2bb988))
- Fixed Discord media links expiring on screen; they now refresh themselves ([moho `dc15c4b`](https://github.com/Moho-Chat/moho/commit/dc15c4b), [nobilis `f5a455b`](https://github.com/Moho-Chat/nobilis/commit/f5a455b))
- Repaired Discord messages stored with attachments in their text ([nobilis `15007d6`](https://github.com/Moho-Chat/nobilis/commit/15007d6))
- Fixed Discord streams opening a second connection ([nobilis `7b64414`](https://github.com/Moho-Chat/nobilis/commit/7b64414))
- Fixed lost video packets, phone streams and stream sound in Discord calls ([nobilis `92dffca`](https://github.com/Moho-Chat/nobilis/commit/92dffca))
- Fixed the Discord stream heartbeat using the wrong protocol version ([nobilis `64dfa08`](https://github.com/Moho-Chat/nobilis/commit/64dfa08))
- Fixed a running upload being reported as failed ([moho `ee60271`](https://github.com/Moho-Chat/moho/commit/ee60271))
- Fixed thumbnails opening as the thumbnail instead of the picture ([moho `6af6ac3`](https://github.com/Moho-Chat/moho/commit/6af6ac3))
- Fixed avif links not drawing as pictures ([moho `1511c4b`](https://github.com/Moho-Chat/moho/commit/1511c4b), [nobilis `4e3c65d`](https://github.com/Moho-Chat/nobilis/commit/4e3c65d))
- Fixed links in brackets not being recognised ([nobilis `dd450eb`](https://github.com/Moho-Chat/nobilis/commit/dd450eb))
- Fixed a full-size photo being downloaded to draw a thumbnail ([nobilis `873a908`](https://github.com/Moho-Chat/nobilis/commit/873a908))
- Fixed a crash in the room preview panel ([moho `04a6b7d`](https://github.com/Moho-Chat/moho/commit/04a6b7d))
- Fixed call renegotiation not waiting for its answer ([moho `db0f651`](https://github.com/Moho-Chat/moho/commit/db0f651))
- Fixed a screen share on Wayland asking twice ([moho `2c146d9`](https://github.com/Moho-Chat/moho/commit/2c146d9))
- Discord no longer attempts what it puts behind a captcha ([nobilis `8da2e7a`](https://github.com/Moho-Chat/nobilis/commit/8da2e7a))
- The renderer now runs sandboxed ([moho `e791fcf`](https://github.com/Moho-Chat/moho/commit/e791fcf))
- The installer warns when Windows Smart App Control will block moho ([moho `5a8d7f7`](https://github.com/Moho-Chat/moho/commit/5a8d7f7))
- The uninstaller now offers to remove saved sign-ins and history, and stops the daemon first ([moho `76eabac`](https://github.com/Moho-Chat/moho/commit/76eabac))
- Linux builds now run on Ubuntu 22.04 and later ([moho `4c6e24b`](https://github.com/Moho-Chat/moho/commit/4c6e24b))
- Updated Rust crate h2 from 0.4.15 to 0.4.19 ([nobilis `2f5918e`](https://github.com/Moho-Chat/nobilis/commit/2f5918e))
- Added Rust crate opus2 0.4.0 ([nobilis `f9b5be5`](https://github.com/Moho-Chat/nobilis/commit/f9b5be5))
- Added Rust crate aes-gcm 0.10.3 ([nobilis `9d50723`](https://github.com/Moho-Chat/nobilis/commit/9d50723))
- Added Rust crate chacha20poly1305 0.10.1 ([nobilis `9d50723`](https://github.com/Moho-Chat/nobilis/commit/9d50723))
- Added Rust crate davey 0.1.4 ([nobilis `8ae2148`](https://github.com/Moho-Chat/nobilis/commit/8ae2148))
- Removed Rust crate async-trait 0.1.92 ([nobilis `cbb044d`](https://github.com/Moho-Chat/nobilis/commit/cbb044d))
- Removed Rust crate songbird 0.6.0 ([nobilis `cbb044d`](https://github.com/Moho-Chat/nobilis/commit/cbb044d))
- Added Rust crate socket2 0.6.5 ([nobilis `92dffca`](https://github.com/Moho-Chat/nobilis/commit/92dffca))
- Added Rust crate sonora 0.2.0 ([nobilis `72ef1b5`](https://github.com/Moho-Chat/nobilis/commit/72ef1b5))
- Updated Rust crate arti-client from 0.44.0 to 0.47.0 ([nobilis `c34b751`](https://github.com/Moho-Chat/nobilis/commit/c34b751))
- Updated Rust crate matrix-sdk-common from 0.18.0 to 0.19.1 ([nobilis `c34b751`](https://github.com/Moho-Chat/nobilis/commit/c34b751))
- Updated Rust crate matrix-sdk-crypto from 0.18.0 to 0.19.1 ([nobilis `c34b751`](https://github.com/Moho-Chat/nobilis/commit/c34b751))
- Updated Rust crate matrix-sdk-sqlite from 0.18.0 to 0.19.1 ([nobilis `c34b751`](https://github.com/Moho-Chat/nobilis/commit/c34b751))
- Updated Rust crate ruma-client-api from 0.24.0 to 0.25.0 ([nobilis `c34b751`](https://github.com/Moho-Chat/nobilis/commit/c34b751))
- Updated Rust crate ruma-common from 0.19.0 to 0.20.0 ([nobilis `c34b751`](https://github.com/Moho-Chat/nobilis/commit/c34b751))
- Updated Rust crate ruma-events from 0.34.0 to 0.35.0 ([nobilis `c34b751`](https://github.com/Moho-Chat/nobilis/commit/c34b751))
- Updated Rust crate rusqlite from 0.37.0 to 0.40.2 ([nobilis `c34b751`](https://github.com/Moho-Chat/nobilis/commit/c34b751))
- Updated Rust crate tor-rtcompat from 0.44.0 to 0.47.0 ([nobilis `c34b751`](https://github.com/Moho-Chat/nobilis/commit/c34b751))
- Updated Rust crate rustls from 0.23.43 to 0.23.45 ([nobilis `2f5918e`](https://github.com/Moho-Chat/nobilis/commit/2f5918e))
- Updated npm package electron-builder from 25.1.8 to 26.15.3 ([moho `e791fcf`](https://github.com/Moho-Chat/moho/commit/e791fcf))
- Updated npm package electron from 33.4.11 to 44.4.4 ([moho `932a07a`](https://github.com/Moho-Chat/moho/commit/932a07a))
- Added npm package lottie-web 5.13.0 ([moho `f67c753`](https://github.com/Moho-Chat/moho/commit/f67c753))
- Added npm package happy-dom 15.11.7 ([moho `53a6f92`](https://github.com/Moho-Chat/moho/commit/53a6f92))
- Added npm package vitest 2.1.9 ([moho `53a6f92`](https://github.com/Moho-Chat/moho/commit/53a6f92))

## [1.0.0-rc.5]

### Major features

- **GIFs on every service:** a linked GIF is drawn as the picture - silent, looping, without the player - whichever service it came from, and a GIF picker with trending, categories and search sends one from the composer. Klipy, Tenor and Giphy pages are never probed for what they are.
- **Idle detection:** moho notices when nothing has been used for a while, from the system where it can say and from its own windows where it cannot, and puts an account that has an idle on Idle and back. It has a setting for it and for how long, and the plaque says Idle (away) while keeping what you chose checked.
- **Link cards on every service:** a YouTube link gets a titled card with its channel on IRC, Matrix, Kick and Sneedchat as it does on Discord - including through Tor, which YouTube refuses the usual way - and one added in an edit, read back from history, or posted before cards existed gets its card too.

### Fixes, patches and changes

- Added idle detection with a setting for it and for how long ([moho `23c87dd`](https://github.com/Moho-Chat/moho/commit/23c87dd), [nobilis `35ea0b7`](https://github.com/Moho-Chat/nobilis/commit/35ea0b7))
- Added GIFs drawn as pictures on every service, and a GIF picker ([moho `55248eb`](https://github.com/Moho-Chat/moho/commit/55248eb), [nobilis `046fbb4`](https://github.com/Moho-Chat/nobilis/commit/046fbb4))
- Fixed a Sneedchat picture from the forum's uploads host - an AVIF, or an MP4 - not drawing: its domain is taken off and it is fetched through the account's route, clearnet or Tor ([moho `07f4fc2`](https://github.com/Moho-Chat/moho/commit/07f4fc2), [nobilis `ca29a63`](https://github.com/Moho-Chat/nobilis/commit/ca29a63))
- Fixed the tray's number drifting from the client's: it is now counted by the window, by the rail's rule, and told to the tray whenever it changes ([moho `1e314f8`](https://github.com/Moho-Chat/moho/commit/1e314f8))
- Fixed YouTube cards never appearing for an account on Tor: YouTube answers every Tor exit with a 403 on its card lookup, so the video's own page is read when that happens ([moho `8064e79`](https://github.com/Moho-Chat/moho/commit/8064e79), [nobilis `340342b`](https://github.com/Moho-Chat/nobilis/commit/340342b))
- Fixed link cards being lost when a message was edited, and missing from Matrix history, Discord catch-up and older messages ([moho `638b02e`](https://github.com/Moho-Chat/moho/commit/638b02e), [nobilis `dab394f`](https://github.com/Moho-Chat/nobilis/commit/dab394f))
- Fixed scrolling through a long run of unread messages snapping back to where the "new messages" bar appeared ([moho `336335a`](https://github.com/Moho-Chat/moho/commit/336335a))
- The number beside a conversation is what is addressed to you - mentions in a channel, each unread message in a direct message - and the bold name is the sign of activity ([moho `987f31c`](https://github.com/Moho-Chat/moho/commit/987f31c))
- A muted channel keeps its mention count in the list, the rail, the switcher and the tray, and stops the popups; muting a Discord channel or direct message is now set on the account, so a phone is quiet too ([moho `7803cc3`](https://github.com/Moho-Chat/moho/commit/7803cc3), [nobilis `b0fa250`](https://github.com/Moho-Chat/nobilis/commit/b0fa250))

## [1.0.0-rc.4]

### Major features

- **A rebuilt tray:** an icon drawn for the system's colour scheme with the number of conversations waiting on it, a tooltip that says what is waiting, and a menu of what is new, Show/Hide, Status, Settings, Restart moho and Quit - Restart moho brings back both the window and the daemon
- **Status by service:** the plaque and the tray offer only the statuses each service has - Discord all four, IRC away and back, Matrix online and offline, Kick and Sneedchat none - and Do not disturb silences desktop notifications on every service, and is Discord's real mode there

### Fixes, patches and changes

- Reworked the tray icon and menu, and dropped Restart daemon and Stop daemon from it ([moho `24106e5`](https://github.com/Moho-Chat/moho/commit/24106e5))
- Do not disturb now silences an account's desktop notifications and the taskbar flash; the tray no longer has a switch of its own for it ([moho `53fb0f3`](https://github.com/Moho-Chat/moho/commit/53fb0f3))
- Idle from the tray reaches Discord and IRC and leaves Matrix, Kick and Sneedchat as they were; a service is no longer asked for a status it does not have ([moho `c1bcb72`](https://github.com/Moho-Chat/moho/commit/c1bcb72), [nobilis `a8441ab`](https://github.com/Moho-Chat/nobilis/commit/a8441ab))
- Fixed Matrix's rate limit on changing status showing as M_LIMIT_EXCEEDED: a limited request now waits the time the server names, and a longer wait is applied when it is over ([moho `0dfff0d`](https://github.com/Moho-Chat/moho/commit/0dfff0d), [nobilis `43135c1`](https://github.com/Moho-Chat/nobilis/commit/43135c1))
- Fixed the window being pulled back to the open conversation's server whenever you chose another: the daemon link coming up is acted on once, a refresh no longer follows the open conversation, and the tray is told only what changed ([moho `745641a`](https://github.com/Moho-Chat/moho/commit/745641a))
- Matrix's invisible is called Offline in the plaque, its popout and the tray, which is what it sets ([moho `745641a`](https://github.com/Moho-Chat/moho/commit/745641a))
- A room muted on a Matrix account can now be unmuted from the menu, including a mute set from Element ([moho `745641a`](https://github.com/Moho-Chat/moho/commit/745641a), [nobilis `59db82c`](https://github.com/Moho-Chat/nobilis/commit/59db82c))
- Server rail tiles now count the mentions waiting in them rather than the messages, and a muted room counts for nothing, mentions included ([moho `0dc048c`](https://github.com/Moho-Chat/moho/commit/0dc048c))
- Fixed a room unmuted on a Matrix account still being drawn as muted; a mute or unmute the server did not take is now reported with its reason, and Matrix requests to a server that does not answer give up ([moho `95f1784`](https://github.com/Moho-Chat/moho/commit/95f1784), [nobilis `d1bbcaf`](https://github.com/Moho-Chat/nobilis/commit/d1bbcaf))
- Discord requests now give up on a connection that has gone quiet, a history catch-up always releases its place, and the gateway logs what it receives and why a message is dropped ([moho `b151ef8`](https://github.com/Moho-Chat/moho/commit/b151ef8), [nobilis `a34821e`](https://github.com/Moho-Chat/nobilis/commit/a34821e))
- Fixed Discord reconnecting every few seconds after being told it is rate limited: it now waits out the minute Discord asks for ([nobilis `59db82c`](https://github.com/Moho-Chat/nobilis/commit/59db82c))

## [1.0.0-rc.3]

### Major features

- **Discord forums:** forum and media channels appear in the channel list and open as a pane of posts - title, tags, the first message's words, replies, age, picture and top reaction - with search, sorting, older posts, and a New Post form
- **A redesigned interface:** Discord-shaped messages with date separators and an unread bar, red mention badges, a Ctrl+K quick switcher, keyboard navigation, a rail with mention counts and folders, a member list with faces, and motion throughout
- **Settings rebuilt:** one click from the gear, a grouped rail with a search over every setting, and new Appearance (layout, spacing, zoom, clock, reduce motion), Notifications and Keybinds pages with a hotkey recorder
- **A one-box message composer:** a + menu, Send only when there is something to send, Shift+Enter for a new line on every service, an attachment tray with spoilers, and dropped files going into the tray
- **Discord notices and permissions:** Discord's own safety notices drawn as the cards they are, and a banner in place of the message box wherever nothing can be written

### Fixes, patches and changes

- Fixed Sneedchat pictures posted back to back by a script merging into one unusable link ([moho `6edae7a`](https://github.com/Moho-Chat/moho/commit/6edae7a))
- Discord files staged together now go as one message, with an upload ring that fills as it uploads ([moho `9888c80`](https://github.com/Moho-Chat/moho/commit/9888c80), [nobilis `9690905`](https://github.com/Moho-Chat/nobilis/commit/9690905))
- Fixed the release mirror script printing a traceback while the release did not exist yet ([moho `a8d9f41`](https://github.com/Moho-Chat/moho/commit/a8d9f41))
- Defined the design tokens the stylesheet used but never had, and applied one set across it ([moho `9db25c8`](https://github.com/Moho-Chat/moho/commit/9db25c8), [moho `3cdfe37`](https://github.com/Moho-Chat/moho/commit/3cdfe37))
- Added a screenshot harness for before-and-after pictures of the interface ([moho `88375ba`](https://github.com/Moho-Chat/moho/commit/88375ba))
- Unread channels now read as unread, mentions are red, and every badge is one style ([moho `4ca37dd`](https://github.com/Moho-Chat/moho/commit/4ca37dd))
- Added date separators to the message list ([moho `b2464e4`](https://github.com/Moho-Chat/moho/commit/b2464e4))
- Added Mark as read on channels, categories and servers, and Escape to read what you are in ([moho `2745a2f`](https://github.com/Moho-Chat/moho/commit/2745a2f))
- Added a Ctrl+K quick switcher and keyboard navigation between channels ([moho `1eef37e`](https://github.com/Moho-Chat/moho/commit/1eef37e))
- Voice panel: a horizontal microphone bar, the connection's real latency, and a share button ([moho `ad0f0c0`](https://github.com/Moho-Chat/moho/commit/ad0f0c0), [nobilis `e0f6169`](https://github.com/Moho-Chat/nobilis/commit/e0f6169))
- Replies jump to the message they answer, and names and pictures open the profile ([moho `bf45147`](https://github.com/Moho-Chat/moho/commit/bf45147))
- Added Copy and Copy text on every message, and Copy message link on Discord ([moho `0033955`](https://github.com/Moho-Chat/moho/commit/0033955))
- The hover toolbar fades in, can be reached by keyboard, and offers Edit, Copy and your recent reactions ([moho `57e1856`](https://github.com/Moho-Chat/moho/commit/57e1856))
- Fixed six interface bugs: a nested voice button, folded categories hiding unread, muted channels hiding mentions, overlapping corners, the typing strip moving the log, and pinned rows missing their service mark ([moho `6598043`](https://github.com/Moho-Chat/moho/commit/6598043))
- Pending sends dim only their text, failed ones can be deleted, and Up in an empty box edits your last message in a multi-line editor ([moho `6a82c32`](https://github.com/Moho-Chat/moho/commit/6a82c32))
- Server rail: mention counts, folders that say what is waiting and stay open, an instant name flyout and a red close button ([moho `8072b24`](https://github.com/Moho-Chat/moho/commit/8072b24))
- Member list: faces, presence dots, and a click for the profile; Discord's member pictures now come with the list ([moho `c912ed3`](https://github.com/Moho-Chat/moho/commit/c912ed3), [nobilis `4099305`](https://github.com/Moho-Chat/nobilis/commit/4099305))
- Voice channel list: faces, muted and deafened marks, a speaking ring and a collapsible heading ([moho `843288d`](https://github.com/Moho-Chat/moho/commit/843288d))
- Comfy messages in Discord's shape, amber mention rows, one code and quote style, and marked system lines ([moho `3a7677e`](https://github.com/Moho-Chat/moho/commit/3a7677e))
- Buttons are primary, subtle or the one danger style, and the restarts ask first ([moho `2c8609c`](https://github.com/Moho-Chat/moho/commit/2c8609c))
- Escape closes only the top layer, and full-page panels close on Escape ([moho `c5e7619`](https://github.com/Moho-Chat/moho/commit/c5e7619))
- Thread panel reads the display settings, groups replies and follows the newest ([moho `33129f9`](https://github.com/Moho-Chat/moho/commit/33129f9))
- Toasts slide in and out, come in three kinds, pause on hover and fold repeats ([moho `2d1b8be`](https://github.com/Moho-Chat/moho/commit/2d1b8be))
- Context menu: keyboard navigation, checked items, shortcut hints, and placement that holds while it animates ([moho `4065963`](https://github.com/Moho-Chat/moho/commit/4065963), [moho `fcb7df5`](https://github.com/Moho-Chat/moho/commit/fcb7df5))
- A conversation opens at its first unread, with a bar saying how many are above ([moho `55fd192`](https://github.com/Moho-Chat/moho/commit/55fd192))
- Added hover fades, turning fold arrows, arriving messages, a reaction pop and growing overlays ([moho `6d8a050`](https://github.com/Moho-Chat/moho/commit/6d8a050))
- Every dialog is built from one shared frame with a close button, kept focus and a scrim below the title bar ([moho `5cb30ce`](https://github.com/Moho-Chat/moho/commit/5cb30ce), [moho `420a2f7`](https://github.com/Moho-Chat/moho/commit/420a2f7), [moho `6a329c6`](https://github.com/Moho-Chat/moho/commit/6a329c6))
- Shift+Enter makes a new line on every service and pasted line breaks stay; IRC sends them as a batch or separate lines, Sneedchat as [br], Kick as one line ([moho `9ba630c`](https://github.com/Moho-Chat/moho/commit/9ba630c), [nobilis `ccc8de6`](https://github.com/Moho-Chat/nobilis/commit/ccc8de6))
- Reply bar: its own surface, the author's face, Esc to cancel, and an @ switch to answer without pinging on Discord ([moho `f48185e`](https://github.com/Moho-Chat/moho/commit/f48185e), [nobilis `918fcfa`](https://github.com/Moho-Chat/nobilis/commit/918fcfa))
- One style for the name, command and emoji lists, with member pictures and :shortcode emoji completion ([moho `28d8b3c`](https://github.com/Moho-Chat/moho/commit/28d8b3c))
- Lightbox: step through a conversation's pictures, wheel and pinch zoom with panning, and Copy picture ([moho `817cb1e`](https://github.com/Moho-Chat/moho/commit/817cb1e))
- Emoji picker: walk it with the arrow keys, Enter picks the top result, and skin tones are remembered ([moho `99fd0d3`](https://github.com/Moho-Chat/moho/commit/99fd0d3))
- Attachment tray cards with name, size and a Discord spoiler toggle; dropped files go into the tray instead of being sent at once ([moho `15e7061`](https://github.com/Moho-Chat/moho/commit/15e7061), [nobilis `0f5669b`](https://github.com/Moho-Chat/nobilis/commit/0f5669b))
- Composer: one box with the + on the left and emoji, stickers, voice and Send on the right ([moho `a59c1ab`](https://github.com/Moho-Chat/moho/commit/a59c1ab))
- Several pictures in one message lay out as a grid, and SPOILER_ files are blurred until clicked ([moho `87ea3b8`](https://github.com/Moho-Chat/moho/commit/87ea3b8))
- Pinned messages show as a banner over the log for Discord and Matrix, with a count on the header ([moho `3a74cf0`](https://github.com/Moho-Chat/moho/commit/3a74cf0))
- Reactions say what they are and who gave them on hover ([moho `506140d`](https://github.com/Moho-Chat/moho/commit/506140d), [nobilis `1da3ad8`](https://github.com/Moho-Chat/nobilis/commit/1da3ad8))
- User footer: muted and deafened are red, voice buttons stay on every service, and the status is a popout with a custom status for Discord and Matrix and Apply to all accounts ([moho `c026609`](https://github.com/Moho-Chat/moho/commit/c026609), [nobilis `f280563`](https://github.com/Moho-Chat/nobilis/commit/f280563))
- The footer's join button is gone; the rail's + is the one way in, pinned under a rule above the settings cog while the server list scrolls ([moho `b4c1ced`](https://github.com/Moho-Chat/moho/commit/b4c1ced), [moho `dad5543`](https://github.com/Moho-Chat/moho/commit/dad5543))
- Header: one 48px row across every column, filled toggles, and the channel topic from IRC, Matrix and Discord ([moho `2ef9e35`](https://github.com/Moho-Chat/moho/commit/2ef9e35), [nobilis `44d1611`](https://github.com/Moho-Chat/nobilis/commit/44d1611))
- "(edited)" says when on hover, for edits seen live ([moho `7f4c356`](https://github.com/Moho-Chat/moho/commit/7f4c356), [nobilis `e51f139`](https://github.com/Moho-Chat/nobilis/commit/e51f139))
- Incoming Discord and Matrix calls share one card style and stack ([moho `59d4893`](https://github.com/Moho-Chat/moho/commit/59d4893))
- Settings: the gear opens it directly, with Accounts and Downloads as pages, a search, one switch for every boolean and a saved tick ([moho `66a0c0f`](https://github.com/Moho-Chat/moho/commit/66a0c0f), [moho `cc4c9f6`](https://github.com/Moho-Chat/moho/commit/cc4c9f6))
- Settings: added Appearance, Notifications and Keybinds pages, the last with a recorder for the global hotkey ([moho `fe6ad97`](https://github.com/Moho-Chat/moho/commit/fe6ad97), [moho `adca84d`](https://github.com/Moho-Chat/moho/commit/adca84d), [moho `82a0bdf`](https://github.com/Moho-Chat/moho/commit/82a0bdf))
- Accounts open by default with few accounts, Remove sits in a danger zone, and Join picks its account and says Join ([moho `f8dcccd`](https://github.com/Moho-Chat/moho/commit/f8dcccd))
- Mentions page: service and unread filters, day groups, two-line bodies and put-away ([moho `078fe41`](https://github.com/Moho-Chat/moho/commit/078fe41))
- Room settings is a tabbed dialog instead of a popover ([moho `f8936c6`](https://github.com/Moho-Chat/moho/commit/f8936c6))
- Quiet buttons such as Cancel have their own fill, so they no longer vanish into a dialog ([moho `50aaa97`](https://github.com/Moho-Chat/moho/commit/50aaa97))
- Fixed browsing an IRC network's channels freezing or blanking the window: the daemon holds the list and sends a page, it times out after a minute, and a refusal is reported ([moho `2b41c5e`](https://github.com/Moho-Chat/moho/commit/2b41c5e), [nobilis `152fdf1`](https://github.com/Moho-Chat/nobilis/commit/152fdf1))
- Channels in the list no longer jump to the top as messages arrive ([moho `9f03d6b`](https://github.com/Moho-Chat/moho/commit/9f03d6b))
- Fixed Discord's notices showing only a stand-in title: they are read as cards, and a banner replaces the message box in them and in channels this account cannot write in ([moho `ff7d313`](https://github.com/Moho-Chat/moho/commit/ff7d313), [moho `d7c4215`](https://github.com/Moho-Chat/moho/commit/d7c4215), [moho `2a4f797`](https://github.com/Moho-Chat/moho/commit/2a4f797), [nobilis `1b270be`](https://github.com/Moho-Chat/nobilis/commit/1b270be), [nobilis `97ac6bc`](https://github.com/Moho-Chat/nobilis/commit/97ac6bc), [nobilis `7561b88`](https://github.com/Moho-Chat/nobilis/commit/7561b88))
- A window whose page dies is reloaded and the reason logged, instead of being left empty ([moho `6899694`](https://github.com/Moho-Chat/moho/commit/6899694), [moho `06bb812`](https://github.com/Moho-Chat/moho/commit/06bb812))
- Discord forums, with live and archived posts read together ([moho `dd0c25e`](https://github.com/Moho-Chat/moho/commit/dd0c25e), [nobilis `d02bba0`](https://github.com/Moho-Chat/nobilis/commit/d02bba0), [nobilis `8363003`](https://github.com/Moho-Chat/nobilis/commit/8363003), [nobilis `3cf1a5b`](https://github.com/Moho-Chat/nobilis/commit/3cf1a5b), [nobilis `6abcb8e`](https://github.com/Moho-Chat/nobilis/commit/6abcb8e))
- Added Rust crate tokio-util 0.7.19 ([nobilis `9690905`](https://github.com/Moho-Chat/nobilis/commit/9690905))
