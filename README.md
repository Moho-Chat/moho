# moho

**Every conversation you're in, in one window.**
<img width="1545" height="912" alt="showcase-screenshot" src="https://github.com/user-attachments/assets/b9dabddb-bb3c-4a71-b872-9ad167ecd400" />

moho is a desktop chat client that speaks IRC, Discord, Matrix, Kick, Twitch, Sneedchat, Steam, Telegram and many more protocols at the
same time. Whether the room is a twenty-year-old IRC channel, a Discord server, an encrypted Matrix room, or a
stream's chat going past at forty lines a minute you're able to be part of the conversation.

## What it does

- **Many networks, one place.** IRC, Discord, Matrix, Kick, Twitch, Sneedchat, Steam, Telegram and many more protocols soon, side by side, with
  the same reply, edit, react, search and tag-someone gestures on each — as far as each
  service actually supports them.
- **Calls.** Voice, camera and screen sharing on Discord and on Matrix, voice rooms and calls on Steam, including the group
  calls Element holds on a media server. On Discord, Go Live, streams both ways with sound,
  echo cancellation, volume per person, the soundboard and stage channels. A call can sit in
  the corner or pop out into a window of its own.
- **Matrix, properly encrypted.** End-to-end encryption with device verification by emoji or
  QR, cross-signing, key backup, and encrypted attachments.
- **Kick and Twitch streams in the window.** Watch the stream beside its chat, in the corner or in a
  window of its own, polls, predictions and other interactive methods are functional and at your fingertips. 
- **Yours.** GPL-3.0, no telemetry, no account with us — your history is a SQLite file on
  your own disk.

## Supported protocols

| Protocol | Chat | Direct messages | Pictures and files | Reactions | Voice calls | Video and screen sharing | End-to-end encryption | Tor or SOCKS5 |
| --- | :---: | :---: | :---: | :---: | :---: | :---: | :---: | :---: |
| **IRC** | ✅ | ✅ | ✅ | ✅* | - | - | - | ✅ |
| **Matrix** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| **Discord** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | -* | ✅ |
| **Kick** | ✅ | - | - | - | - | - | - | ✅ |
| **Twitch** | ✅ | ✅ | - | - | - | - | - | ✅ |
| **Sneedchat** | ✅ | ✅* | ✅ | ✅* | - | - | - | ✅ |
| **Steam** | ✅ | ✅ | ✅ | ✅ | ✅ | - | - | ✅ |
| **Telegram** | ✅ | ✅ | ✅ | ✅ | ✅* | ✅* | ✅* | ✅ |
| **Signal** | ✅ | ✅ | ✅ | ✅ | ✅* | ✅* | ✅ | ✅ |
| **Fluxer** | ✅ | ✅ | ✅ | ✅ | ✅* | ✅* | - | ✅ |
| **Stoat** | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | - | ✅ |
| **Mattermost** | ✅ | ✅ | ✅ | ✅ | ✅* | ✅* | - | ✅ |
| **XMPP** | ✅ | ✅ | ✅ | ✅ | ✅* | ✅* | ✅ | ✅ |
| **Rocket.Chat** | ✅ | ✅ | ✅ | ✅ | ✅* | ✅* | ✅ | ✅ |
| **Google Chat** | ✅ | ✅ | ✅ | ✅ | ✅* | ✅* | - | ✅ |
| **Slack** | ✅ | ✅ | ✅ | ✅ | ✅* | ✅* | - | ✅* |

✅ supported in moho  ·  ❌ the service has it and moho does not yet  ·  `-` the service has nothing of the kind

\* Caveats:

- **IRC reactions** are the IRCv3 `+draft/react` tag, offered only on networks that relay it, so they are not uniform across the ecosystem.
- **Discord** chat is not end-to-end encrypted; its calls are.
- **Sneedchat** direct messages are the site's side rooms, and reactions are the site's own set.
- **Telegram** encryption is its secret chats and its one-to-one calls. Calls and voice chats are refused on an account routed through Tor, since their media would go around it.
- **Signal** calls are Signal's own engine, RingRTC: one-to-one, in groups and by call link, with screen sharing. They are refused on an account routed through Tor, since their media would go around it.
- **Fluxer** voice and video work in a community's voice channels and in direct messages; peer-to-peer calls are refused.
- **XMPP** calls are refused on an account routed through Tor, since their media would go around it.
- **Mattermost** calls are the Calls plugin's, where the server runs it: voice and screen sharing, no camera. An unlicensed server holds them in direct messages only.
- **Slack** huddles are joined in moho, with camera and screen sharing; everybody's voice comes as one sound, so one person's volume cannot be set, and a huddle is refused on an account routed through Tor, since its media would go around it. Calls made with another app open in it. Slack's abuse checks may challenge a session used over Tor.
- **Google Chat** calls and huddles are Google Meet's, held in moho with camera and screen sharing; the voices come mixed, so one person's volume cannot be set, and a call is refused on an account routed through Tor or a proxy. They lean on Meet's own web page and stop working, saying so, when Google changes it.
- **Rocket.Chat** supports pure-Rust RSA-OAEP + AES-CBC/AES-GCM E2EE (with local scrollback search fallback for encrypted rooms) and conference calls through the server's provider (Jitsi/BigBlueButton/Meet/Pexip): placed, rung, answered and joined from moho, held on the provider's page in your browser.

Every protocol gets the same window, mentions inbox, search and per-account Tor or SOCKS5 routing.
How much of each service's own feature set a protocol has is as far as its service lets a
third-party client go; more protocols are planned.

## Get it

Prebuilt Linux and Windows downloads are on the
[latest release](https://github.com/Moho-Chat/moho/releases/latest); what each version
changed is in [CHANGELOG.md](CHANGELOG.md). moho tells you in its mentions inbox when a newer
version is out.

The AppImage needs `libfuse2` on recent distributions; if it refuses to start, either install
that or run it with `APPIMAGE_EXTRACT_AND_RUN=1`.

The Windows installer is not code-signed, and won't be. Two things in Windows react to that:

- **SmartScreen** warns when you run the downloaded installer. Choose *More info*, then
  *Run anyway* - or beforehand, right-click the file, open *Properties* and tick *Unblock*.
- **Smart App Control**, on some fresh Windows 11 installs, silently refuses to start any
  unsigned program: moho installs, then never opens. Turn it off in *Windows Security > App
  & browser control > Smart App Control settings*. Windows does not let it be switched back
  on without resetting the PC. The installer checks for this and says so before installing.

## Build it

You'll need Rust, Node, git, and — for the daemon — `cmake`, `pkg-config` and the ALSA
headers (`alsa-lib` on Arch, `libasound2-dev` on Debian).

```bash
git clone --recurse-submodules https://github.com/Moho-Chat/moho.git
cd moho
npm install
npm run daemon    # cargo build --release in nobilis/ — this is the long one
```

If npm says install scripts were blocked, approve the two that fetch platform binaries;
without them there is no Electron to run:

```bash
npm install-scripts approve electron esbuild
```

### Build it on Windows

`npm run pack:win` is a Linux cross-build (and POSIX shell syntax, so it does not run from
`cmd.exe` or PowerShell). To build the installer natively on Windows with MSVC, install
[Rust](https://rustup.rs) (the MSVC toolchain), Node 22.12 or newer, git, Visual Studio or its Build Tools with
the *Desktop development with C++* workload, and then:

```powershell
winget install Kitware.CMake NASM.NASM Google.Protobuf LLVM.LLVM
git submodule update --init --recursive
npm run build:windows        # release daemon + installer in dist\
npm run build:windows:dev    # debug daemon: much faster to build, slower to run
```

[`scripts/build-windows.ps1`](scripts/build-windows.ps1) (Windows PowerShell 5.1 or 7+) finds each tool, tells
you which one is missing, and sets up `PATH`, `LIBCLANG_PATH`, `CMAKE`, `NASM` and `protoc` itself; run
from a plain PowerShell window, it loads the Visual Studio environment too. It installs `node_modules`
with `--ignore-scripts`, fetches only RingRTC (checked against its pinned SHA-256) and Electron, builds
`nobilis`, then the window, then the NSIS installer. For quicker rounds pass `-SkipDaemon` or
`-SkipInstaller` after `--`, e.g. `npm run build:windows -- -SkipInstaller`. The installer is not signed.

## Test it

```bash
npm test            # the window's unit tests (Vitest)
npm run test:ui     # layout checks against the real app - popups must stay inside the window
npm run test:tray   # the tray: its icon, tooltip, menu, statuses and restart
npm run test:gif    # GIFs drawn as pictures, and the GIF picker
npm run test:scroll # scrolling and where a conversation opens
npm run test:kick   # where Kick event cards sit in each layout
cd nobilis && cargo test --release
```

The `test:` scripts other than `test` build the window, run it against a scratch home and a
fake IRC server, and need the daemon built first. On a machine with no display, run them under
`xvfb-run`. `npm run shots` photographs the interface scene by scene, for looking at changes.

## Run it

```bash
npm run dev       # hot-reloading renderer, Electron, and the daemon
```

To install it like a real application — builds everything, packages an AppImage, drops it in
`~/.local/bin` and writes a launcher entry, after which moho is in your application menu:

```bash
npm run deploy
```

Other ways out of the box: `npm run pack:dir` for a self-contained `dist/linux-unpacked/`
directory to run in place, `npm run pack:deb` for a Debian package, `npm run pack:win` for the
Windows installer (cross-built with mingw-w64; packaging it also needs wine with 32-bit
support), and `makepkg -si` against the bundled `PKGBUILD` to install it as an Arch package
under `/opt/moho`.

Packaging leaves a lot behind - an AppImage per build, and Rust build output that Cargo never
cleans up. `npm run deploy` first runs `npm run tidy`, which keeps the newest two AppImages and
empties `nobilis/target/` once it passes 8 GB.

---

Architecture, the daemon's wire protocol, what each backend actually implements, and where
state lives on disk: [ARCHITECTURE.md](ARCHITECTURE.md).
