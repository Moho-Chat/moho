# moho architecture

How the two halves fit together, what the daemon speaks, and where it puts things. The
[README](README.md) is the short version; this is everything else.

## Why two parts

- **`nobilis`** (`nobilis/`, Rust) speaks each protocol directly and translates it into a small
  unified JSON model (accounts, buffers, messages) over a Unix socket. What every service has in
  common - sending, editing, reacting, backlog, search - is one set of calls and events. What
  only one service has - a Matrix room's power levels, a Discord poll, a Kick prediction - is a
  call of its own, so a client never has to pretend the services are the same where they are not.
- **The Electron client** (`src/`) spawns and supervises `nobilis` and renders whatever it reports.

Keeping the protocol work in a separate long-lived daemon means connections, Tor circuits, and
Matrix sync survive the UI being closed, restarted, or reloaded during development.

```
nobilis/src/backend/    one module per protocol (irc, discord, sneedchat, matrix, kick, steam, twitch, telegram, stoat, fluxer, signal, xmpp, rocketchat, slack)
nobilis/src/rpc/        the Unix-socket JSON-RPC server
nobilis/src/store.rs    SQLite-backed scrollback persistence
nobilis/src/runtime.rs  protocol-agnostic connection/buffer/message state
src/main/               Electron main: daemon supervision, RPC socket, tray, notifications
src/preload/            the contextBridge surface exposed to the renderer
src/renderer/           React UI: buffer list, message log, member list, accounts, settings
resources/icons/        bundled artwork (service marks, IRC network logos, tray icons)
```

### One daemon, many clients

Every packaged form bundles `nobilis`, the Sneedchat smilies and the icons under `resources/`,
and the app resolves them from there rather than from the source tree - so the app and the
daemon in one download always match.

nobilis holds an `flock`-based singleton lock on its data directory, so launching a second client
does not start a second daemon — it attaches to the running one. Quitting the app sends the
daemon a clean shutdown (real QUITs to IRC, rather than dropping the connections), so your nick
isn't left ghosted.

## The client

Three panes: an account-grouped buffer sidebar, the message log, and a member list, with the
sidebar and member list independently foldable. Closing the window hides it to the tray; nobilis
keeps running, so connections and unread tracking survive.

- **Message rendering** - an IRC-style log by default ("Classic"), with nick colouring, BBCode and
  markdown, spoilers, code and quote blocks, inline image/video embeds, custom emoji, emotes and
  stickers (Discord's animated Lottie ones included), reactions, replies, inline edit, and
  Sneedchat's bundled smilies. "Comfy" groups consecutive messages under one avatar, and "Bubbles"
  draws them as chat bubbles. A link is described by the daemon for every service, not only the
  ones that do it themselves: a YouTube link becomes a titled card, a Tenor or Giphy link is drawn
  as the GIF, and a GIF picker sends one from the composer. What somebody did on a Kick stream -
  KICKs sent, subscriptions gifted and to whom, a raid, a redeemed reward - is drawn as a card.
- **Settings** - a searchable rail of categories: Accounts and Downloads; General, Appearance,
  Notifications and Keybinds; a page for each network (IRC, Sneedchat, Tor, Discord, Matrix, Kick);
  and About. Message-kind filters (joins, parts, mode changes) are applied client-side, so toggling
  one takes effect immediately without a reconnect.
- **Moving around** - Ctrl+K opens a quick switcher over every conversation on every account.
  A conversation opens at its first unread message when the unread run is short, and at its end,
  with a bar to go back by, when it is long - as Discord does it. Escape marks the conversation
  read and Shift+Escape the whole server; a muted conversation stays quiet but still counts the
  times your name was used in it.
- **Presence and the tray** - the status menu offers only the statuses each service has (Discord
  all four, IRC away and back, Matrix online and offline) and sends nothing to a service that
  has no such thing. Do not disturb silences desktop notifications everywhere and is Discord's
  real do-not-disturb on Discord. When nothing has been used for a while an account is put on
  Idle and back, from the system's idle time where it will say and moho's own windows where it
  will not. The tray draws a number counted by the window by the rule the server rail uses.
- **Per-protocol join pages** - each service's mechanism is genuinely different (IRC joins by
  channel name, Discord offers the friends list and sends joining, adding a friend and making
  a server to discord.com - see below - Matrix takes a room address
  or searches every homeserver's directory at once, Sneedchat lists the rooms the site itself
  publishes, Kick takes a streamer's handle), so each gets its own page.
- **Matrix security** - device verification by emoji or QR, cross-signing, server-side key
  backup, key export and import, and signing other sessions out, all under the account's own
  row in the Accounts pane. A session verified here is verified in Element too.
- **Service interruptions** - a conversation that is not receiving is drawn in italics, with a
  spinner while something is trying, and says why in a banner when opened: its account is
  reconnecting, an IRC channel refused the join, a Kick channel is still being looked up. A
  Sneedchat room that cannot connect is diagnosed - Tor, the forum, or only the chat - by
  checking the route, then the forum's front page, then concluding it is the chat.
- **Calls and streams** - a call stage like Discord's, which can sit in the corner or pop out
  into a window of its own, with tiles per person, volume per person and for the whole call on
  their right-click menu, and the camera and screen buttons in one row. A Kick stream is drawn
  in the same surface, resizable in the corner or popped out.
- **Tagging** - typing "@" lists the people here, the roles the service lets anybody ping, and
  its whole-room words, matched fuzzily. What is sent is what the service understands: an id on
  Discord, `m.mentions` on Matrix, "nick: " on IRC.
- **Profiles** - right-click somebody in the member list or on a message. Each service answers
  what it keeps: an idle time and shared channels on IRC, an account age and a join date on
  Discord, a power level and a last-seen on Matrix.

### Security notes

Message bodies are fully attacker-controlled. The renderer runs with `contextIsolation` and no
Node integration, and its preload surface is a fixed list of calls - there is no `ipcRenderer`
passthrough and no filesystem access. Formatted message HTML is never injected directly: it is
parsed into an inert document and rebuilt through a tag and attribute whitelist, so unknown tags
degrade to text and `javascript:`/`data:` URLs, inline event handlers and `<script>` cannot
survive. Local media nobilis has fetched is served through a dedicated scheme that resolves only
inside the known cache directories, rather than by disabling `webSecurity`.

#### No plugins, and no scripting

moho does not have a plugin API or a scripting language, and will not grow one. This is a
decision rather than a gap, and it is the same decision as everything above: the client does not
execute code.

It is the one place moho deliberately falls short of the clients it is otherwise measured
against — HexChat has Perl and Python, WeeChat has Lua, Python, Perl and Ruby, mIRC has its own
language — so a comparison that counts scripting will always find moho missing it, and that is
the intended answer rather than a backlog item.

The reasoning is that a scripting host is an execution surface pointed at exactly the data that
is fully attacker-controlled. Every mitigation above — the fixed preload surface, the tag and
attribute whitelist, the media scheme — exists to keep message content from ever becoming
something that runs. A plugin API hands that back in one step, and does it with more privilege
than the renderer has: scripts want the filesystem, the network and the message stream, which is
the whole of what an attacker would ask for. The daemon/client split makes this cheaper to hold
to than it would otherwise be, since anything that genuinely needs to automate moho can speak the
wire protocol in `Wire protocol` below as a separate process, with its own permissions and its
own blast radius.

### Global hotkey on Wayland

The show/hide hotkey (`Control+Shift+M` by default, configurable) uses Electron's
`globalShortcut`, which only works under X11 — Wayland compositors do not let an ordinary client
grab keys globally. Under Wayland the registration is refused, logged, and otherwise ignored;
bind the compositor to focus the window instead.

## Wire protocol

Newline-delimited JSON over a Unix socket at `$XDG_RUNTIME_DIR/nobilis/nobilis.sock`. On Windows it is a named pipe with
another name at every start, which the daemon writes into `ipc.json` in its data folder together with a key; a frontend
has it prove itself with that key (`proveOwner`) before it says or believes anything else. The whole rule is at the top of
`nobilis/src/ipc.rs`, and the frontend's half is `src/main/endpoint.ts`.

```
request:  {"id": 1, "method": "sendMessage", "params": {...}}
response: {"id": 1, "result": {...}}  or  {"id": 1, "error": "..."}
push:     {"event": "message", "data": {...}}
```

Core methods: `listAccounts`, `listBuffers`, `listProtocols`, `addAccount`, `removeAccount`,
`setAccountConnected`, `joinBuffer`, `partBuffer`, `sendMessage`, `editMessage`, `deleteMessage`,
`subscribe`/`unsubscribe`, `getBacklog` (SQLite-backed, persists across `nobilis` restarts),
`searchMessages`, `requestProfile`, `markBufferRead`. Each protocol also has its own
account-creation method (`addAccount` for IRC, `addDiscordAccount`, `addSneedChatAccount`,
`addMatrixAccount`, `addKickAccount`) and its own verbs beyond the shared ones - the full list is
the match in `nobilis/src/rpc/methods.rs`, which is the only place it cannot go stale.

Requests are answered concurrently, so a slow one - a room-directory search across several
homeservers, a Tor round trip - does not hold up anything else on the same connection. Responses
carry the id of the request they answer and may arrive in any order.

Push events: `message`, `messageUpdated`, `messageDeleted`, `reactionsChanged`, `presenceChange`,
`bufferListChange`, `connectionState`, `notification`, `profile`, `readReceipts`, plus
per-protocol login-flow events
(`discordLoginQr`/`discordLoginScanned`/`discordLoginResult`, `sneedChatLoginStatus`/
`sneedChatLoginResult`, `matrixLoginStatus`/`matrixLoginResult`). `message`, `presenceChange`,
`messageUpdated`, `messageDeleted` and `reactionsChanged` are only delivered to clients that
called `subscribe` for that buffer.

## Protocol backends

- **IRC** - TLS with SASL (PLAIN, EXTERNAL, SCRAM-SHA-256), STS, NickServ auto-identify and
  GHOST reclaim, autojoin, optional SOCKS5 or Tor, DCC send and receive with resume, and the
  network's own colour codes. Twenty-seven IRCv3 capabilities are negotiated, six of them drafts,
  alongside SASL and WHOX - which a network advertises in ISUPPORT rather than as a capability. Among them:
  `echo-message` and `labeled-response`, so a sent line is the one the server actually delivered
  rather than this client's guess at it; `chathistory` in both spellings for server-side
  backfill; `draft/multiline`, so a long message is continued rather than cut at 512 bytes;
  `draft/message-redaction`, so a deleted message leaves the screen; `userhost-in-names` and
  `account-tag`, so a join says who somebody is rather than only what they are called. Typing
  over `+typing`, a notify list over MONITOR with `extended-monitor`, avatars over METADATA,
  WHOIS, away, and channel modes passed through raw. Images are uploaded to catbox, postimg,
  ibb.co or imgur and sent as a link, since IRC itself carries only text.

  The list negotiated is `WANTED_CAPS` in `nobilis/src/backend/irc/connect.rs`, filtered against
  what the server offered in CAP LS - one REQ line with only the advertised ones, because
  twenty-odd REQ lines trip flood protection on a real network.
- **Discord** - official cross-device QR login (the same one discord.com/app offers), Discord's
  own sign-in page in a window moho opens, or a token; a real-time gateway client over the user
  gateway. Messages with edit/delete/reactions/replies/forwarding, threads and forum posts, slash
  commands with buttons, menus and modal forms, polls that can be voted in, stickers sent and
  drawn, pinned messages, Discord's own search, invites, scheduled events, AutoMod's verdicts,
  and server and channel mutes - read from the account itself, and set on it when a channel is muted
  here, so a phone is quiet too.

  Voice and video are moho's own connections rather than a library's: voice, the camera and Go
  Live streams - hosted and watched, with sound - over Discord's RTP with DAVE end-to-end
  encryption, VP8 encoded and decoded in the window. Echo cancellation and noise suppression
  (WebRTC's audio processing, in Rust), per-person and call volume, the soundboard both ways,
  and stage channels.

  Joining a server, adding a friend and making a server are deliberately not done here. Discord
  puts each behind an hCaptcha when it comes from anything but its own client, and a third-party
  client answering one is what gets an account flagged for spam - so moho opens discord.com for
  them, and says why beside the button. A captcha that turns up anywhere else is refused the same
  way rather than answered.
- **Sneedchat (SneedChat)** - the chat built into Kiwi Farms. On the open internet by default,
  or per account over an embedded Tor client (or an external SOCKS5 proxy) at the onion address.
  Solves the site's own proof-of-work anti-bot gate *and* the Tartarus captcha on its login form,
  with two-factor, and connects to every configured room simultaneously (one persistent
  websocket per room, sharing a single login). Message edit/delete, whispers, attachments
  (uploaded to postimg, since the chat itself is text-only), and avatars fetched through the
  same route and cached locally.
- **Matrix** - Client-Server API with full end-to-end encryption (vodozemac-backed Olm/Megolm via
  `matrix-sdk-crypto`), SAS device verification, cross-signing, server-side key backup and key
  import/export, encrypted attachments. Threads, read receipts, spaces (created and filled),
  polls, stickers, forwarding (the original content sent again, as Element does), knocking,
  reporting, room moderation, widgets, ignore lists, sliding sync, and a room directory search
  that asks every homeserver this account knows at once. Calls both ways: one-to-one
  signalling, and the group calls Element holds on a LiveKit media server, with the media keys
  the room passes round. Camera and screen share in all three shapes of call - a single
  connection, a mesh, or a media server - and either can be turned on part-way through, which
  is a renegotiation rather than a new call.
- **Kick** - the streaming site's chat, over its Pusher socket. Joins by streamer handle, imports
  the account's follows, and carries the three emote tiers with subscriber gating (and 7TV and
  BTTV beside them), KICKs sent to a streamer, redemptions, subscriptions, gifted subs with who
  received them, raids, moderation, chat modes, and polls and predictions that can be answered
  rather than only watched. The stream itself
  plays in the window over HLS, with its VODs and clips.

- **Twitch** - a streamer's chat over Twitch's IRC service (read with no account, sent through the
  official API), with emotes (Twitch's own, animated ones, and the channel's whole set in the picker with the ones the
  account cannot use greyed out; BetterTTV, FrankerFaceZ and 7TV are browser extensions Twitch does not carry, so
  they are not drawn), badges as pictures, cheers, replies and threads, subscriptions, gifts and
  raids, raids out, polls and predictions as they happen, moderation, whispers, shoutouts and blocking.
  One sign-in on twitch.tv gives the account its API token and the website session its player takes, so
  the stream plays in the window as the person (their Turbo or subscriptions count) with Twitch's ad
  breaks said and never skipped.

- **Telegram** - MTProto through grammers (a pure-Rust client, pinned), with each account carrying its own
  `api_id` and `api_hash` from my.telegram.org (moho embeds none, so no install shares a key) and one saved
  session per account in a private sealed file that is never re-created on a hiccup. Sign-in by phone, code and
  cloud password, or by QR code. Chats are read from the dialog list and become buffers under Direct Messages, Bots
  and Channels, with groups on the server rail (a channel the account cannot write in shows the lock message instead
  of the message box); history, live messages, edits and deletions, formatting both ways, replies (also to another
  chat) and forwards, service messages as cards, media fetched on demand into a cache, link cards and Instant View
  articles, reactions, pins, polls, search in a chat or everywhere, members and profiles, threads and a channel's
  comments, join by @name or link (`t.me` and `tg://`), administrator actions, blocking and reporting, and a mute
  that follows the account. Also stickers and GIFs, bots' menus, inline buttons and group commands, forum topics as
  conversations of their own, folders kept in step with moho's categories both ways, the account's own profile and
  sessions, making groups and channels and changing their settings, secret chats, and calls. Left out by decision:
  drafts, scheduled messages, reply keyboards, Mini Apps, bots' inline mode, stories, payments and Premium features.
  The code is `nobilis/src/backend/telegram/`.

  *Secret chats* are the daemon's alone: a window sees an ordinary conversation. `secret.rs` has the cryptography,
  the numbering and what is kept (keys and all, sealed in `telegram/<user_id>.secret`), `secret_tl.rs` the types of
  the end-to-end schema that the api's own schema does not have, and `secret_flow.rs` everything that happens. One
  account's secret chats are behind one lock, held from a message's being numbered to its being sent, because the
  other side ends a chat whose numbers do not add up.

  *One-to-one calls* are split at the key. The daemon places, answers and ends them (`calls_flow.rs`, whose head
  documents the `telegramCall` request and event a frontend uses), agrees the key and derives the four emoji from it,
  and seals and opens the signaling messages (`calls.rs`); the key never leaves it. The window that took the call has
  the WebRTC connection (`lib/telegramcall.ts`) and hands the daemon plain messages: descriptions, candidates, who is
  muted or showing what. `lib/telegramsdp.ts` turns those into the SDP a browser wants, after Telegram Web A.
  *Voice chats* (`voicechat.rs`, `lib/telegramvoice.ts`) carry voices, cameras and shared screens through Telegram's
  own media server. A shared screen is a second connection. Both kinds draw on the stage every other call uses. An
  account that goes through Tor or a proxy is refused calls and voice chats, since their media would go around it. A
  call in the history is a message with an embed of kind `call`.

  `scripts/check-telegram-call.mjs` runs two ends of a call against each other in one hidden page, with made-up
  devices and the daemon's own sealing between them (`--web-a <telegram-tt checkout>` makes one end Telegram's own web
  client); `scripts/shot-telegram-calls.mjs` photographs it all with invented people.

- **Stoat** (formerly Revolt; on the `protocol/stoat` branch, not yet released) - the REST api plus the events
  websocket, for the official instance or a self-hosted one the account names. Sign-in by email and password
  (with its MFA code) or a pasted token; a captcha or email check is said in words and left to Stoat's own app.
  Servers, categories, channels, groups and DMs; the account's permissions worked out per channel (so a channel it
  may not write in shows why); history and live messages, edits, deletions, replies, embeds, masquerade names,
  system messages as cards, files both ways through Autumn, reactions, custom emoji, members with roles and
  presence, profile cards, friends, blocks, invites, moderation (kick, ban, timeout, roles), searching and pins,
  mutes kept in the account's own settings, the account's own profile and presence, and voice calls on LiveKit
  through the same client Matrix uses (a call begun in a direct message rings the other, and one begun there rings
  here). A server's owner or moderators get its settings: channels and their headings, roles and permissions by
  name, who may do what in one channel, webhooks and the audit log. Limits and slowmode are kept to before a
  request is made. The code is `nobilis/src/backend/stoat/`; the verification scripts run it against a
  self-hosted instance in docker (`scripts/probe-stoat-local.mjs`, `probe-stoat-voice.mjs`,
  `probe-stoat-manage.mjs`).

- **Fluxer** (on the `protocol/fluxer` branch, not yet released) - an open-source service shaped like Discord, over its
  REST api and gateway (Discord's opcodes, its own `v=1`), for the official instance or a self-hosted one; every address
  is read from the instance's `/.well-known/fluxer`. Sign-in by a code approved in another Fluxer app, by password (with
  the ALTCHA proof of work Fluxer asks every client to do, and a second factor), or by a pasted token. Requests are paced
  well under Fluxer's global limit, since a global refusal revokes a user's session. Guilds, categories, text, voice,
  announcement and forum channels, threads, DMs, groups and personal notes; permissions worked out per channel; history
  and live messages, edits, deletions, replies, embeds and attachments (read by Discord's own readers, which Fluxer's
  JSON fits), files both ways, reactions, custom emoji, stickers, typing, read marks, pins and search, invite links as
  cards; members from Fluxer's lazy member list, presence, profile cards, friends, blocks and the account's own profile;
  mutes kept in the account's guild settings; moderation and a community's settings (through the same window and calls
  as Stoat's); and calls on LiveKit through the same client (rings both ways; peer-to-peer calls are left to Fluxer's
  app). The code is `nobilis/src/backend/fluxer/`; the verification scripts run it against a self-hosted instance in
  docker (`scripts/probe-fluxer-local.mjs`, `probe-fluxer-voice.mjs`).

- **Mattermost** (on the `protocol/mattermost` branch, not yet released) - REST v4 and the websocket of a server the
  account names (`mattermost:<host>:<user id>`), self-hosted or not. Sign-in by username or email and password with a TOTP
  second factor, a personal access token, or the server's own sign-in page in a window for single sign-on (the
  `MMAUTHTOKEN` session taken from it); a session moho made is ended when the account is removed, a token is left alone.
  The websocket is resumed with its connection id and the next sequence number (a resumed connection is sent no `hello`,
  only what it missed, and is resumed only when its session is in the upgrade's header); a revoked session stops the
  account. Teams are groups on the rail with their channels under the person's own sidebar categories, named
  `Team/Channel`; direct and group messages under their own headings. Posts with GitHub's Markdown (what the window does
  not draw - tables, task lists, headings, lists - drawn as HTML by the daemon), emoji names both ways, integrations'
  cards, link previews, permalinks quoted from the server, files fetched with the account's session; threads collapsed
  or not as the server and person choose, read in the thread panel; reactions, edits, deletions, read marks, typing,
  presence and custom statuses (the server tells only the person of their own status: others are read when a list of
  people is opened), mutes in `notify_props`, permissions from the account's roles (a channel without `create_post` is
  read-only), search, pins, saved posts, followed threads, drafts kept on the account, slash commands, channel and team
  administration, and calls through the Calls plugin - this window's own WebRTC connection to its media server, the
  daemon carrying the signalling on a websocket of the call's own (`calls`). Licensed features (priority and
  acknowledgements, scheduled posts, bookmarks, channel moderation, group calls) are offered where the server's licence
  has them. The code is `nobilis/src/backend/mattermost/`; the plan and what has been run is issue #25, against a local
  `mattermost-preview` server (`scripts/check-mattermost-ui.mjs`, `scripts/probe-mattermost-call.mjs`).

- **Slack** (on the `protocol/slack` branch, not yet released) - the Web API and the real-time websocket Slack's own web
  app uses, with the session its sign-in page gives a browser: the window opens `app.slack.com/signin` in a memory-only
  window, and once signed in (any way Slack offers: email code, password, Google, the workspace's single sign-on) takes
  each workspace's `xoxc-` token from the web app's local storage and the HttpOnly `d` cookie from the window's own jar,
  straight to the daemon - or a pasted user token (`xoxp-`). An account is a person in one workspace
  (`slack:<team id>:<user id>`). Every method is a form POST with the token in the body (never an address) and the cookie
  as a header; `Retry-After` is kept to; the refusals that end a session halt the client so a dead one is never asked
  again, and the connection (`rtm.connect`) stops rather than retrying. The workspace is a group on the rail with its
  channels under the person's own sidebar sections (`users.channelSections.list`); what is unread is what Slack's other
  apps say (`client.counts`), and reading here marks it there. mrkdwn both ways (people, channels, user groups and dates
  as names), Block Kit and old attachments as cards whose buttons are named and never pressed, threads (replies kept in
  their thread unless also sent to the channel), files up (`getUploadURLExternal`/`completeUploadExternal`) and down
  with the session, reactions and the workspace's emoji, presence, typing, do not disturb, custom status, profiles,
  conversation levels in `all_notifications_prefs`, pins, Later, search, bookmarks, scheduled messages and reminders
  (as Slack's apps keep them now: scheduled drafts and Later's reminder items), slash commands run by Slack, canvases
  read only, channel administration and user groups, unsent words (`drafts.*`), threads followed
  (`subscriptions.thread.getView`) and messages sent on (`chat.shareMessage`). Huddles are Amazon Chime
  meetings: `rooms.join` gives the meeting and the window joins it (`lib/slackhuddle.ts`, `amazon-chime-sdk-js`, loaded
  only then; its telemetry off). The code is
  `nobilis/src/backend/slack/`; the plan and what has been checked is issue #24, against a real workspace with two
  accounts (`scripts/check-slack-ui.mjs`, `scripts/probe-slack-huddle.mjs`,
  `scripts/probe-slack-paid.mjs`, `scripts/probe-slack-plan.mjs`, `scripts/probe-slack-rest.mjs`). What a workspace's plan
  does not have is not offered: Slack says so feature by feature (`features.rs`).

- **XMPP** (on the `protocol/xmpp` branch, not yet released) - an account is an address on a server of its own choosing, over the
  xmpp-rs stack (`tokio-xmpp`, `xmpp-parsers`; MPL-2.0), which carries the stanza stream and stream management. What it does not do is
  ours: reaching the server (TCP through the account's route - Tor, SOCKS5 - or a WebSocket; STARTTLS or direct TLS; the server trusted
  by the system's roots, a certificate authority the account lists, or one certificate pinned after being shown) and **signing in**,
  which runs on the raw stream before the library is handed it (`login` over `wire`): SASL2 with Bind2 and FAST tokens where the
  server has them, else RFC 6120 SASL; the strongest SCRAM (SHA-512/256/1) bound to the TLS channel (`-PLUS`, tls-exporter or
  tls-server-end-point), the server's signed list of mechanisms checked (XEP-0474), PLAIN only for a server that never offered better.
  `wire` then plays the library a stream restart and answers its resource binding, so stream management and resumption stay the
  library's. A refused password, certificate or setup stops the account rather than looping; a stream error is said in words
  (`see-other-host` followed once, a `conflict` answered with a resource of its own); a wake from sleep is noticed by the clocks and
  the connection checked at once. One-to-one chat with the roster, presence, carbons, the archive (MAM) for catch-up and
  scrollback, receipts, markers and displayed sync, typing, corrections, retractions, reactions, replies, mentions, spoilers and
  blocking; client state indication; group chats with bookmarks, occupant ids, hats, the room's archive, moderation (including
  moderated retraction), room settings as data forms, and invitations; files over HTTP Upload and shared files in all three forms;
  avatars from PEP and vCards; making an account in-band (a captcha refused in words), password and account removal, ad-hoc
  commands, `xmpp:` links; OMEMO in conversations, rooms and files, in both namespaces under one identity - OMEMO 2 to the devices
  that publish it, the older namespace every client speaks to the rest - whose session code (X3DH and the Double Ratchet, each
  namespace's wire form, Stanza Content Encryption for OMEMO 2) is written in `omemo/` and tested against python-omemo, with
  verification links and Automatic Trust Management (`omemo/atm.rs`); and calls (Jingle Message Initiation and Jingle RTP, and
  group calls - Multiparty Jingle with Call Invites, `calls/muji.rs`), which the daemon translates to and from the window's
  existing call vocabulary in `calls/`, a group call riding the window's Matrix mesh. Not supported: BOSH.
  The code is `nobilis/src/backend/xmpp/` (`transport`, `login`, `wire` and `connect` reach and keep the server; `dispatch` routes
  each stanza; `messages`, `incoming`, `roster`, `muc`, `mam`, `send`, `upload`, `avatars`, `calls/` and `omemo/` do the work;
  `dataform` and `adhoc` are the generic parts). The verification scripts run it against a local ejabberd 26.09 and Prosody 13 with
  other implementations as the other side (`scripts/probe-xmpp-*.mjs`, `scripts/check-xmpp-*.mjs`); the plan and what has and has
  not been run is Gitea issue #23.

- **Signal** (Alpha) - moho links to an existing Signal account as a secondary device, the way Signal Desktop does, by a
  QR code scanned with Signal on the phone; it never registers a number or answers a captcha. The protocol is Signal's
  own `libsignal` reached through Whisperfish's `libsignal-service-rs` and `presage` (AGPL-3.0, see the nobilis README),
  both **vendored with patches** (`nobilis/vendor/*/PATCHED.md`): among them a per-thread network setting so an
  account's connections go through its Tor or proxy route under moho's name, the group server's and the storage
  service's writes, and an envelope acknowledged only once it has been decrypted, kept and handled. The library's stores
  are not `Send`, so each account's `Manager` lives on a thread of its own with a single-threaded runtime, and the rest
  of the daemon talks to it by sending `Command`s; what is said in one conversation goes out one at a time, in order.
  The account's keys, sessions, contacts, groups and messages are one private SQLite file per account (presage's store
  re-written over rusqlite, because its own needs a SQLCipher that cannot share a binary with this one). What is drawn is
  in the shared scrollback as well, so a message that goes (deleted, or its time is up) is taken from both, with its
  edits and cached files (`expiry::erase`); a disappearing message goes on time whether or not the account is connected.
  A message has no id on Signal: it is the author and the time they stamped it, which is also how a reply, reaction, edit
  or delete names it. What the phone keeps for every device - names, who is accepted or blocked, mutes, pins, the privacy
  settings, story lists, call links - is read from and written to the storage service (`storage`, `storage_write`); a
  stranger's messages, and an invitation to a group, wait on the Invitations tile until answered (`requests`). A group
  message that missed somebody says who and why, and can be sent again to them alone (`missed`). Calls are RingRTC's,
  Signal's own engine, which runs in moho's main process (`src/main/signal-calls.ts`); the daemon carries their messages
  (`calls`, `call_links`). Not possible for a linked device: removing another device, which only the phone may do. The
  code is `nobilis/src/backend/signal/`; what has and has not been run against a real account is Gitea issue #35.

- **Google Chat** (Beta) - Google's private web-client protocol ("Dynamite") for
  both consumer `@gmail.com` and Google Workspace accounts (`googlechat:<gaia id>`). Google offers third-party clients
  no OAuth for Chat, so sign-in opens Google's own Chat sign-in page in the person's default browser (Firefox family or
  Chromium family, Linux and Windows) with a throwaway profile — handling 2-Step Verification, passkeys, and Workspace
  SSO natively — captures the session cookies and browser user agent, deletes the profile immediately, and saves cookie
  rotations in `0600` storage. RPCs are binary protobuf (`prost`) POSTed to `/u/0/api/*` with an XSRF token refreshed
  from `/u/0/mole/world`; live events arrive over Google's BrowserChannel long poll (`/u/0/webchannel/events`, UTF-16
  chunk framing + pblite JSON arrays decoded via the committed `googlechat.proto` descriptor). Supports 1:1/group DMs
  and Spaces, history & thread replies (`list_topics` + `list_messages`), inbound/outbound Markdown & `@mention`
  UTF-16 annotations, quote-replies (`SendReplyTarget`), edits, deletes, emoji reactions, typing indicators, read
  receipts & read-state sync, per-conversation mutes (`update_group_notification_settings`), authenticated attachment
  downloads (`get_attachment_url` with manual per-hop cookie gating into `googlechat-media`), resumable `/uploads`
  file/voice uploads, Google Drive / Meet / App Card read-only embeds, member lists with Space Manager roles and
  `get_user_presence` status, profile cards, own DND/custom status/presence sharing, blocking, hiding DMs, creating
  DMs/Spaces, Space renaming/descriptions, member invite/kick, and pending Space invitations. History off (24-hour
  messages): each message's `retention_settings.expiry_timestamp` is noted in the store's `message_expiry` table and a
  sweep removes it from scrollback when Google deletes it (`retention.rs`). Space settings (emoji, name, description,
  guidelines, history) are one dialog (`space_settings.rs`), which also shows a Workspace space's permissions; saving
  those, and the access level, are not built, since no published schema says how. A session Google refuses (401, or 403
  on a request about the account itself) stops reconnecting and prompts to sign in again.

  Calls and huddles are Google Meet meetings. `calls.rs` reads which is going on in a conversation (a message's Meet
  link, a huddle's own message, or the conversation's `SpaceIntegrationPayload`), rings a one-to-one conversation for 45
  seconds (`incomingCall`, as Slack's huddles do), and starts one with `create_video_call`. Google lets no third-party
  client into Meet's media, so main opens Meet's own page hidden (`src/main/google-meet.ts`: a session in memory, that
  account's cookies, no permission granted, nothing but Google reachable) and injects `src/shared/meetpage.js` into it.
  That script stands in for the page's camera, microphone and screen, reads who is there from the page's own
  connections, and hands sound and pictures to and from the window over a loopback `RTCPeerConnection`
  (`src/renderer/src/lib/googlemeetcall.ts`); what it and its host say to each other is written at its top, and nothing
  in it is Electron's. Main asks the daemon (`callsAllowed`) before any page opens, so a routed account is refused. The
  check is `scripts/check-googlemeet.mjs`, against a page of our own that behaves as Meet's does; it never goes to
  Google. The code is `nobilis/src/backend/googlechat/`; plan and checklist are in Gitea issue #30.

### Notifications are cards

Anything a service *says* rather than somebody *saying* - a join or part, a topic or mode change, a kick,
a ban, a timeout, a room's slow mode, a removed message, a raid, a gift, a pinned message, a warning, a
notice from the server itself - is drawn in the window as a **card**: the same plate Kick's and Twitch's
events use (`KickEventCard.tsx`), with a mark for what it was, its subject in bold, and what happened.
This holds for every protocol, and **for every protocol added later**; it is a rule of the design and not
a styling choice of any one backend.

How a backend takes part, which is the whole of its job:

- It sends the line with a kind that is not speech (`system`, `join`, `part`, `topic`, `mode`, `kick`,
  `moderation`, and so on - `isChatKind` in `lib/util.ts` is the test). The window then draws a
  `NotificationCard` for it on its own: a mark chosen by kind (`SYSTEM_MARKS` in `MessageRow.tsx`), the
  line's own words, a warning in red. Nothing else is needed, which is why a new protocol's notifications
  are cards from its first connection.
- It may say more by attaching an embed to the line (`kind: "moderation"`, `"raid"`, `"subscribe"`,
  `"gift-sub"`, `"stream"`, ...) with the subject in `author`, what happened in `title`, who did it in
  `description` where that is known, and a Material Symbols glyph in `icon`. A penalty (`gavel`,
  `timer_off`, `delete`, `block`) draws in the danger colour, anything else in the window's accent.
- It says each thing **once**. What the service already tells the whole room (a timeout, a mode change) is
  not also written by the client that caused it; only what happens to this account alone is written
  locally, as a card.
- A line that is not speech is **never** left as bare grey text, and a card is never used for a person
  speaking: the divide is whether somebody said it.

A new protocol is not finished until its joins, parts, topic changes, moderation, mode changes and
service notices come out of it as cards. `scripts/shot-notification-cards.mjs` draws every kind of line
beside ordinary chat and a moderation card, to check that they are the same sort of thing.

## On-disk state

| Path | Contents |
|---|---|
| `~/.config/nobilis/accounts.toml` | account config and credentials |
| `~/.config/nobilis/scrollback.db` | SQLite scrollback |
| `~/.config/nobilis/vault.key` | what everything called sealed here is opened with (on Windows itself protected by the user's sign-in) |
| `~/.config/nobilis/matrix-crypto/` | Matrix E2EE device keys and Olm sessions: a sealed store for each device signed in since 1.7.1, `<account>+<device>/`; the unsealed `<account>/` of one signed in before that until it is signed in again (`backend/matrix/cryptostore.rs`) |
| `~/.config/nobilis/signal/` | Signal accounts' stores: `<aci>.s<n>.db`, the highest number in use, with every value sealed; `<aci>.db`, unsealed, of an account linked before that until it is linked again (`backend/signal/store/files.rs`) |
| `~/.local/share/nobilis-state/` | which files have been sealed, as hashes, so that an unsealed one in the place of a sealed one is refused (`atrest.rs`). Outside the data folder on purpose |
| `~/.config/nobilis/voice.toml` | microphone, speakers, volumes and voice processing |
| `~/.config/nobilis/highlights.toml`, `ignores.toml` | the words that count as a mention, and who is ignored |
| `~/.config/nobilis/dcc.toml`, `irc-sts.toml` | DCC settings, and the IRC networks that have pinned TLS (STS) |
| `~/.config/nobilis/tor-state/`, `tor-cache/` | the embedded Tor client's state |
| `~/.cache/nobilis/` | re-derivable media caches (Matrix media, Discord thumbnails, stickers and sounds, Kick emotes, Sneedchat avatars and attachments), each held to a size and to thirty days, and fetched again when a missing file is looked at - see `nobilis/src/media_cache.rs` |
| `~/.cache/moho/moho.log` | the app's log, the daemon's included |
| `$XDG_RUNTIME_DIR/nobilis/nobilis.sock` | the daemon's control socket |
