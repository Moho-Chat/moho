/**
 * Preload for the hidden Google Meet engine window (main/google-meet.ts).
 *
 * Runs with contextIsolation enabled and injects a main-world hook before Meet's own scripts load. The hook:
 * - Intercepts `navigator.mediaDevices.getUserMedia` so Meet uses Moho's local mic/camera/screen tracks
 *   bridged over a local loopback `RTCPeerConnection` (never fighting Moho for physical devices).
 * - Wraps `RTCPeerConnection` so every remote audio/video track from Google Meet's SFU is forwarded over
 *   the loopback `RTCPeerConnection` to Moho's renderer `CallStage` + `CallAudio`.
 * - Auto-joins the Meet room, reports call state & participant names, and applies mute/camera/leave commands
 *   from Moho's `CallStage`.
 *
 * Communication between the main world and this isolated preload uses CustomEvents keyed by a per-window
 * random nonce so page scripts cannot reach `ipcRenderer`.
 */
import { ipcRenderer, webFrame } from 'electron'

const NONCE = `moho_mb_${Math.random().toString(36).slice(2)}_${Date.now().toString(36)}`
const EV_TO_PRELOAD = `${NONCE}:out`
const EV_TO_PAGE = `${NONCE}:in`

interface BridgeWindow {
  addEventListener: (type: string, listener: (ev: { detail?: unknown }) => void) => void
  dispatchEvent: (ev: unknown) => boolean
  CustomEvent: new (type: string, init?: { detail?: unknown }) => unknown
}

const win = globalThis as unknown as BridgeWindow

win.addEventListener(EV_TO_PRELOAD, (ev) => {
  const detail = ev.detail
  if (detail && typeof detail === 'object') {
    ipcRenderer.send('moho:meetBridge:out', detail)
  }
})

ipcRenderer.on('moho:meetBridge:in', (_ev, msg: unknown) => {
  win.dispatchEvent(new win.CustomEvent(EV_TO_PAGE, { detail: msg }))
})

const MAIN_WORLD_SCRIPT = `(() => {
  if (window.__mohoMeetBridgeInstalled) return;
  window.__mohoMeetBridgeInstalled = true;

  const EV_OUT = ${JSON.stringify(EV_TO_PRELOAD)};
  const EV_IN = ${JSON.stringify(EV_TO_PAGE)};
  const send = (msg) => window.dispatchEvent(new CustomEvent(EV_OUT, { detail: msg }));

  const OrigPC = window.RTCPeerConnection;
  const meetPcs = new Set();
  const forwardedTracks = new Map(); // track.id -> { sender, track, streamId }
  let loopPc = null;
  let loopMakingOffer = false;
  let loopPendingIce = [];
  let localAudioTrack = null;
  let localVideoTrack = null;
  let wantMuted = true;
  let wantCamera = false;
  let joined = false;
  let left = false;
  let lastState = '';
  let lastParticipantsJson = '';

  function createSilentAudioTrack() {
    try {
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      gain.gain.value = 0;
      const dst = ctx.createMediaStreamDestination();
      osc.connect(gain);
      gain.connect(dst);
      osc.start();
      const track = dst.stream.getAudioTracks()[0];
      track.enabled = false;
      return track;
    } catch {
      return null;
    }
  }

  function createBlankVideoTrack() {
    try {
      const canvas = document.createElement('canvas');
      canvas.width = 640;
      canvas.height = 360;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
      }
      const stream = canvas.captureStream(1);
      const track = stream.getVideoTracks()[0];
      track.enabled = false;
      return track;
    } catch {
      return null;
    }
  }

  let fallbackAudio = null;
  let fallbackVideo = null;
  const getAudio = () => localAudioTrack || (fallbackAudio || (fallbackAudio = createSilentAudioTrack()));
  const getVideo = () => localVideoTrack || (fallbackVideo || (fallbackVideo = createBlankVideoTrack()));

  function pushLocalTracksToMeet() {
    const audio = getAudio();
    const video = getVideo();
    for (const pc of meetPcs) {
      if (pc.connectionState === 'closed' || pc.signalingState === 'closed') continue;
      for (const sender of pc.getSenders()) {
        if (sender.track && sender.track.kind === 'audio' && audio && sender.track !== audio) {
          sender.replaceTrack(audio).catch(() => {});
        }
        if (sender.track && sender.track.kind === 'video' && video && sender.track !== video) {
          sender.replaceTrack(video).catch(() => {});
        }
      }
    }
  }

  function ensureLoopPc() {
    if (loopPc) return loopPc;
    loopPc = new OrigPC({ iceServers: [] });
    loopPc.onicecandidate = (ev) => {
      if (ev.candidate) {
        send({ type: 'signal', data: { type: 'candidate', candidate: ev.candidate.toJSON() } });
      }
    };
    loopPc.onnegotiationneeded = async () => {
      if (!loopPc || loopMakingOffer) return;
      try {
        loopMakingOffer = true;
        await loopPc.setLocalDescription();
        if (loopPc.localDescription) {
          send({ type: 'signal', data: { type: loopPc.localDescription.type, sdp: loopPc.localDescription.sdp } });
        }
      } catch {
        // Ignore transient negotiation races
      } finally {
        loopMakingOffer = false;
      }
    };
    loopPc.ontrack = (ev) => {
      const track = ev.track;
      if (track.kind === 'audio') {
        localAudioTrack = track;
        track.enabled = !wantMuted;
      } else if (track.kind === 'video') {
        localVideoTrack = track;
        track.enabled = wantCamera;
      }
      pushLocalTracksToMeet();
    };
    return loopPc;
  }

  function forwardRemoteTrack(track, stream) {
    if (forwardedTracks.has(track.id) || track.readyState === 'ended') return;
    const pc = ensureLoopPc();
    const outStream = stream || new MediaStream([track]);
    try {
      const sender = pc.addTrack(track, outStream);
      forwardedTracks.set(track.id, { sender, track, streamId: outStream.id });
      const cleanup = () => {
        const entry = forwardedTracks.get(track.id);
        if (!entry) return;
        forwardedTracks.delete(track.id);
        try { pc.removeTrack(entry.sender); } catch {}
      };
      track.addEventListener('ended', cleanup);
    } catch {
      // Ignore duplicate track additions
    }
  }

  function WrappedPC(...args) {
    const pc = new OrigPC(...args);
    meetPcs.add(pc);
    pc.addEventListener('track', (ev) => {
      forwardRemoteTrack(ev.track, ev.streams && ev.streams[0]);
    });
    pc.addEventListener('connectionstatechange', () => {
      if (pc.connectionState === 'connected') {
        emitState('connected');
        pushLocalTracksToMeet();
      } else if (pc.connectionState === 'closed') {
        meetPcs.delete(pc);
      }
    });
    return pc;
  }
  WrappedPC.prototype = OrigPC.prototype;
  Object.setPrototypeOf(WrappedPC, OrigPC);
  window.RTCPeerConnection = WrappedPC;
  if ('webkitRTCPeerConnection' in window) window.webkitRTCPeerConnection = WrappedPC;

  if (navigator.mediaDevices) {
    const origEnum = navigator.mediaDevices.enumerateDevices?.bind(navigator.mediaDevices);
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const wantA = Boolean(constraints && (constraints === true || constraints.audio));
      const wantV = Boolean(constraints && (constraints === true || constraints.video));
      const tracks = [];
      if (wantA) {
        const a = getAudio();
        if (a) tracks.push(a);
      }
      if (wantV) {
        const v = getVideo();
        if (v) tracks.push(v);
      }
      return new MediaStream(tracks);
    };
    navigator.mediaDevices.getDisplayMedia = async () => {
      const v = getVideo();
      return new MediaStream(v ? [v] : []);
    };
    if (origEnum) {
      navigator.mediaDevices.enumerateDevices = async () => {
        const real = await origEnum().catch(() => []);
        if (real && real.length > 0) return real;
        return [
          { deviceId: 'moho-mic', groupId: 'moho', kind: 'audioinput', label: 'Moho Microphone', toJSON() { return this; } },
          { deviceId: 'moho-cam', groupId: 'moho', kind: 'videoinput', label: 'Moho Camera', toJSON() { return this; } },
          { deviceId: 'moho-spk', groupId: 'moho', kind: 'audiooutput', label: 'Moho Output', toJSON() { return this; } }
        ];
      };
    }
  }

  function emitState(state, detail) {
    const key = state + ':' + (detail || '');
    if (key === lastState) return;
    lastState = key;
    send({ type: 'state', state, detail });
  }

  function isVisible(el) {
    if (!el) return false;
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }

  function findButtonByText(patterns) {
    const buttons = document.querySelectorAll('button, [role="button"]');
    for (const btn of buttons) {
      if (!isVisible(btn) || btn.disabled || btn.getAttribute('aria-disabled') === 'true') continue;
      const text = ((btn.innerText || '') + ' ' + (btn.getAttribute('aria-label') || '')).trim();
      for (const re of patterns) {
        if (re.test(text)) return btn;
      }
    }
    return null;
  }

  function syncMeetToggle(kind, wantOff) {
    const re = kind === 'audio'
      ? /\\b(microphone|mic)\\b/i
      : /\\b(camera|video)\\b/i;
    const buttons = document.querySelectorAll('button[aria-label], [role="button"][aria-label]');
    for (const btn of buttons) {
      if (!isVisible(btn)) continue;
      const label = btn.getAttribute('aria-label') || '';
      if (!re.test(label)) continue;
      const isOff = btn.getAttribute('data-is-muted') === 'true' || /^turn on\\b/i.test(label);
      if (isOff !== wantOff) {
        btn.click();
      }
      return;
    }
  }

  function scrapeParticipants() {
    const nodes = document.querySelectorAll('[data-participant-id]');
    const list = [];
    const seen = new Set();
    for (const node of nodes) {
      const id = node.getAttribute('data-participant-id') || '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const nameEl = node.querySelector('[data-self-name]') || node.querySelector('span[jsslot]') || node.querySelector('.zWGUib, .ZjFb7c');
      const name = (nameEl && nameEl.textContent ? nameEl.textContent : '').trim();
      if (!name || /^you$/i.test(name)) continue;
      list.push({ id, name });
    }
    const json = JSON.stringify(list);
    if (json !== lastParticipantsJson) {
      lastParticipantsJson = json;
      send({ type: 'participants', participants: list });
    }
  }

  function tick() {
    if (left) return;
    const href = location.href;
    if (href.startsWith('https://accounts.google.com')) {
      emitState('error', 'Google Meet requires signing in again. Re-authenticate this Google Chat account in Settings → Accounts.');
      return;
    }
    const bodyText = document.body ? document.body.innerText : '';
    if (/check your meeting code|couldn.t find the meeting|invalid video call name|you can.t join this video call/i.test(bodyText)) {
      emitState('error', 'Could not join this Google Meet call (invalid or restricted meeting link).');
      return;
    }
    if (/you left the meeting|you.ve been removed from the meeting|the meeting has ended/i.test(bodyText)) {
      emitState('ended', 'The call ended.');
      return;
    }
    const leaveBtn = findButtonByText([/leave call/i]);
    if (leaveBtn) {
      joined = true;
      emitState('connected');
      scrapeParticipants();
      return;
    }
    if (/asking to be let in|waiting for someone to let you in/i.test(bodyText)) {
      emitState('waiting', 'Waiting to be admitted to the call…');
      return;
    }
    if (!joined) {
      // Dismiss any "Got it" / "Continue without" / "Dismiss" prompt first if present.
      const dismissBtn = findButtonByText([/^got it$/i, /^dismiss$/i, /^continue without/i]);
      if (dismissBtn) dismissBtn.click();
      // Sync initial mic/cam preference on pre-join screen before clicking Join.
      syncMeetToggle('audio', wantMuted);
      syncMeetToggle('video', !wantCamera);
      const joinBtn = findButtonByText([/^join now$/i, /^ask to join$/i, /^switch here$/i, /^join anyway$/i]);
      if (joinBtn) {
        joinBtn.click();
        emitState('connecting');
      }
    }
  }

  setInterval(tick, 800);

  window.addEventListener(EV_IN, async (ev) => {
    const msg = ev.detail;
    if (!msg || typeof msg !== 'object') return;
    if (msg.type === 'init') {
      wantMuted = Boolean(msg.muted);
      wantCamera = Boolean(msg.video);
      ensureLoopPc();
      return;
    }
    if (msg.type === 'signal' && msg.data) {
      const pc = ensureLoopPc();
      const data = msg.data;
      try {
        if (data.type === 'candidate' && data.candidate) {
          if (pc.remoteDescription && pc.remoteDescription.type) {
            await pc.addIceCandidate(data.candidate).catch(() => {});
          } else {
            loopPendingIce.push(data.candidate);
          }
        } else if (data.type === 'offer' || data.type === 'answer') {
          await pc.setRemoteDescription(data);
          for (const c of loopPendingIce.splice(0)) {
            await pc.addIceCandidate(c).catch(() => {});
          }
          if (data.type === 'offer') {
            await pc.setLocalDescription();
            if (pc.localDescription) {
              send({ type: 'signal', data: { type: loopPc.localDescription.type, sdp: loopPc.localDescription.sdp } });
            }
          }
        }
      } catch {
        // Ignore stale signaling frames
      }
      return;
    }
    if (msg.type === 'control') {
      if (msg.control === 'mute') {
        wantMuted = Boolean(msg.value);
        if (localAudioTrack) localAudioTrack.enabled = !wantMuted;
        syncMeetToggle('audio', wantMuted);
      } else if (msg.control === 'camera') {
        wantCamera = Boolean(msg.value);
        if (localVideoTrack) localVideoTrack.enabled = wantCamera;
        syncMeetToggle('video', !wantCamera);
      } else if (msg.control === 'leave') {
        left = true;
        const leaveBtn = findButtonByText([/leave call/i]);
        if (leaveBtn) leaveBtn.click();
        try { loopPc && loopPc.close(); } catch {}
        loopPc = null;
        for (const pc of meetPcs) {
          try { pc.close(); } catch {}
        }
        meetPcs.clear();
      }
    }
  });

  send({ type: 'ready' });
})();`

void webFrame.executeJavaScript(MAIN_WORLD_SCRIPT)
