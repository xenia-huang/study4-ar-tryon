import { loadIceServers } from './iceServers';
import type { GestureName } from '../types';
import type { EffectName } from '../types';
import { formatAudioStats, readAudioStats, type AudioStatFields } from './mediaStats';
import {
  clockSample,
  hostPeerId,
  isLiveWire,
  type LiveWire,
  type PartnerLook,
  type SharedEffectPsc,
} from './protocol';

export type LiveStatus =
  | { state: 'waiting'; link: string }
  | { state: 'connecting' }
  | { state: 'connected'; role: 'host' | 'guest' }
  | { state: 'reconnecting' }
  | { state: 'full' }
  | { state: 'error'; message: string };

export interface LiveLinkOptions {
  room: string;
  signal: 'peerjs' | 'local';
  seat: 'host' | 'guest' | null;
  shareLink: string;
  /** This participant's id, told to the partner so each log names the other person. */
  pid: string;
  /** Apps Script receiver that hands out short-lived relay (TURN) credentials (`?action=turn`). */
  iceEndpoint?: string;
  onPartnerId: (pid: string) => void;
  onStatus: (status: LiveStatus) => void;
  onRemoteStream: (stream: MediaStream | null) => void;
  onLook: (look: PartnerLook) => void;
  onGesture: (gesture: GestureName, sent: number) => void;
  onEmoji: (code: string) => void;
  onMic?: (on: boolean) => void;
  onAttempt: (name: EffectName, sent: number) => void;
  onEffect: (name: EffectName, playAt: number, psc?: SharedEffectPsc) => void;
  onCancel?: (name: EffectName) => void;
  onFinished?: () => void;
  onResumed?: () => void;
  /** The partner was stopped at the camera check. */
  onBlocked?: (reason: 'camera' | 'no_face') => void;
  /** The partner entered (true) or left (false) the try-on store. */
  onStage?: (store: boolean) => void;
  /** Do not offer or answer until the microphone track is on the stream. */
  requireAudio?: boolean;
  onLog: (event: { type: string; actor?: 'system' | 'partner' } & Record<string, unknown>) => void;
}

interface Bus {
  send(body: LiveWire, to?: string | null): void;
  close(): void;
}

/**
 * Two-person room. PeerJS is the public signaling path. `local` uses a
 * same-browser BroadcastChannel so tests can pair two pages without the cloud.
 */
export class LiveLink {
  remoteStream: MediaStream | null = null;
  readonly diagnostics = { data: false, media: false, last: '', offset: 0, role: '', path: '', relay: false };
  private offset = 0;
  private gotPartnerId = false;
  private latencyMs = 0;
  private connected = false;
  private stopped = false;
  private role: 'host' | 'guest' | null = null;
  private peerId = '';
  private partnerId = '';
  private bus: Bus | null = null;
  private localStream: MediaStream | null = null;
  /** True once our own camera has been sent to the partner (as caller or in an answer). */
  private sentLocal = false;
  private pingTimer = 0;
  private pingId = 0;
  private lastLatencyLog = 0;
  private media: {
    setStream: (stream: MediaStream | null) => void;
    close: () => void;
  } | null = null;
  private peerRef: import('peerjs').Peer | null = null;
  private partnerConnection: import('peerjs').DataConnection | null = null;
  private rawChannel: RTCDataChannel | null = null;
  /** The one media call that carries both microphones. A second call drops the first direction. */
  private activeCall: import('peerjs').MediaConnection | null = null;
  /** Close events caused by our own replace or give-up must not start another call. */
  private ignoreClose: import('peerjs').MediaConnection | null = null;
  private callTimer = 0;
  /** Host called before this browser had a microphone. Answer only after the mic stream exists. */
  private pendingIncoming: import('peerjs').MediaConnection | null = null;
  private dataReady = false;
  private mediaReady = false;
  private sawPartner = false;
  private placing = false;
  private retryTimer = 0;
  private announced = false;

  constructor(private readonly opts: LiveLinkOptions) {}

  /** Host or guest as soon as it is known, even before the partner connects. */
  get currentRole(): 'host' | 'guest' | null {
    return this.role;
  }

  /**
   * True once the partner's media is up. Local test rooms have no media connection;
   * there, being connected is enough for the mic-check "Hear partner?" step.
   */
  get mediaUp(): boolean {
    if (!this.connected) return false;
    return this.opts.signal === 'local' || this.mediaReady;
  }

  get clockOffset(): number {
    return this.offset;
  }

  start(): void {
    if (this.stopped || this.bus) return;
    this.opts.onStatus({ state: 'connecting' });
    window.addEventListener('pagehide', this.onPageHide);
    window.addEventListener('pageshow', this.onPageShow);
    document.addEventListener('visibilitychange', this.onVisibility);
    if (this.opts.signal === 'local') this.startLocal();
    else void this.startPeer();
  }

  private tornDown = false;

  private onPageHide = (event: PageTransitionEvent): void => {
    // A page kept in the back-forward cache is only frozen. Tearing the call down would drop the partner.
    if (event.persisted) return;
    this.tornDown = true;
    try { this.bus?.send({ type: 'bye' }, this.partnerId || null); } catch { /* Already closed. */ }
    try { this.peerRef?.destroy(); } catch { /* Already destroyed. */ }
  };

  private onPageShow = (event: PageTransitionEvent): void => {
    if (event.persisted || this.tornDown) this.recoverPeer();
  };

  private onVisibility = (): void => {
    if (document.visibilityState !== 'visible' || !this.signalingReady || this.stopped) return;
    const peer = this.peerRef as { destroyed?: boolean } | null;
    // `disconnected` is a temporary signaling drop PeerJS reconnects by itself. Only rebuild a destroyed peer.
    if (this.tornDown || (peer && peer.destroyed)) this.recoverPeer();
  };

  /** True after the first signaling start finishes, so a load-time pageshow does not open a second peer. */
  private signalingReady = false;

  /** Rebuild signaling after the page was discarded or the peer object was destroyed. */
  private recoverPeer(): void {
    if (this.stopped || !this.signalingReady) return;
    const peer = this.peerRef as { destroyed?: boolean } | null;
    const alive = !!peer && !peer.destroyed && !this.tornDown;
    if (alive) return;
    this.tornDown = false;
    window.clearInterval(this.pingTimer);
    window.clearTimeout(this.retryTimer);
    window.clearTimeout(this.callTimer);
    try { this.peerRef?.destroy(); } catch { /* Already destroyed. */ }
    this.peerRef = null;
    this.bus = null;
    this.partnerConnection = null;
    this.activeCall = null;
    this.pendingIncoming = null;
    this.sentLocal = false;
    this.placing = false;
    this.dataReady = false;
    this.mediaReady = false;
    this.connected = false;
    this.role = null;
    this.opts.onStatus({ state: 'reconnecting' });
    if (this.opts.signal === 'local') this.startLocal();
    else void this.startPeer();
  }

  stop(): void {
    this.stopped = true;
    window.removeEventListener('pagehide', this.onPageHide);
    window.removeEventListener('pageshow', this.onPageShow);
    document.removeEventListener('visibilitychange', this.onVisibility);
    window.clearInterval(this.pingTimer);
    window.clearTimeout(this.retryTimer);
    window.clearTimeout(this.callTimer);
    if (this.probe) window.clearTimeout(this.probe.timer);
    try {
      this.bus?.send({ type: 'bye' }, this.partnerId || null);
    } catch {
      /* The channel may already be gone. */
    }
    this.media?.close();
    this.bus?.close();
    this.bus = null;
    this.connected = false;
    this.remoteStream = null;
  }

  setStream(stream: MediaStream | null): void {
    this.localStream = stream;
    this.media?.setStream(stream);
  }

  sendLook(look: PartnerLook): void {
    this.send({ type: 'look', ...look });
  }

  sendGesture(gesture: GestureName): void {
    this.send({ type: 'gesture', gesture, sent: Date.now() });
  }

  sendEmoji(code: string): void {
    this.send({ type: 'emoji', code, sent: Date.now() });
  }

  sendMic(on: boolean): void {
    this.send({ type: 'mic', on });
  }

  sendAttempt(name: EffectName): void {
    this.send({ type: 'attempt', name, sent: Date.now() });
  }

  sendCancel(name: EffectName): void {
    this.send({ type: 'cancel', name });
  }

  /** `playAt` is a Date.now() value on this machine's clock. */
  sendEffect(name: EffectName, playAt: number, psc?: SharedEffectPsc): void {
    // inMs: how long from now. The receiver uses it instead of playAt, so the two computers' clocks never matter
    // (one test pair's clocks were almost five minutes apart).
    const inMs = Math.max(0, playAt - Date.now());
    this.send(psc ? { type: 'effect', name, playAt, inMs, psc } : { type: 'effect', name, playAt, inMs });
  }

  /** Tell the partner this person pressed End, while the data channel is still open. */
  sendFinished(): void {
    this.send({ type: 'finished' });
  }

  /** Tell the partner this person was stopped at the camera check and cannot go on. */
  sendBlocked(reason: 'camera' | 'no_face'): void {
    this.send({ type: 'blocked', reason });
  }

  /** Tell the partner this person came back to the store from the cart. */
  sendResumed(): void {
    this.send({ type: 'resumed' });
  }

  /** Tell the partner whether this person is in the try-on store now. */
  sendStage(store: boolean): void {
    this.send({ type: 'stage', store });
  }

  /** Sends on whichever path is open; the BroadcastChannel bus (tests) needs the address. */
  private sendAny(body: LiveWire, to: string | null): void {
    if (this.opts.signal === 'local') {
      this.bus?.send(body, to);
      return;
    }
    this.send(body);
  }

  private sendSeq = 0;
  private readonly seen = new Set<string>();
  private readonly seenOrder: string[] = [];
  readonly counts = { sent: 0, received: 0, lastReceived: '' };

  /**
   * Sends on EVERY open path (our own data channel and the PeerJS connection). On some networks one path looks open
   * on one side but never delivers, so a single path silently lost emoji and effect messages. The receiver drops
   * duplicates by message id.
   */
  private send(body: LiveWire): void {
    this.diagnostics.last = body.type;
    const tagged = { ...body, mid: `${this.opts.pid}:${++this.sendSeq}` } as unknown as LiveWire;
    let sent = false;
    // PeerJS reads every data channel with its own decoder. A JSON string on that channel throws
    // "TextDecoder: parameter 1 is not of type ArrayBuffer" and the emoji or effect never arrives.
    // partnerConnection.send uses PeerJS's format, which both sides already accept.
    // Our own "study4" channel carries plain JSON (never PeerJS's dc_ channels, which use PeerJS's format).
    if (this.rawChannel?.readyState === 'open' && this.rawChannel.label === 'study4') {
      try {
        this.rawChannel.send(JSON.stringify(tagged));
        this.diagnostics.path = 'datachannel';
        sent = true;
      } catch {
        /* Try PeerJS as well. */
      }
    }
    // Also through PeerJS: whichever path delivers first wins and the receiver drops the duplicate.
    if (this.partnerConnection?.open) {
      try {
        this.partnerConnection.send(tagged);
        this.diagnostics.path = sent ? 'datachannel+peerjs' : 'peerjs';
        sent = true;
      } catch {
        /* Fall through to the local test bus. */
      }
    }
    if (!sent && this.connected && this.bus) {
      this.bus.send(tagged, this.partnerId || null);
      sent = true;
    }
    if (sent) this.counts.sent += 1;
  }

  /** True the first time a message id is seen. Messages without an id (older builds, tests) always pass. */
  private firstSighting(body: LiveWire): boolean {
    const mid = (body as { mid?: unknown }).mid;
    if (typeof mid !== 'string') return true;
    if (this.seen.has(mid)) return false;
    this.seen.add(mid);
    this.seenOrder.push(mid);
    if (this.seenOrder.length > 400) this.seen.delete(this.seenOrder.shift() as string);
    return true;
  }

  private startLocal(): void {
    const seat = this.opts.seat ?? 'host';
    this.role = seat;
    this.peerId = `${seat}-${Math.random().toString(36).slice(2, 8)}`;
    const channel = new BroadcastChannel(`study4-live-${this.opts.room}`);
    const bus: Bus = {
      send: (body, to = null) => channel.postMessage({ room: this.opts.room, from: this.peerId, to, body }),
      close: () => channel.close(),
    };
    this.bus = bus;
    channel.onmessage = (event) => {
      const data = event.data as { room?: string; from?: string; to?: string | null; body?: unknown } | null;
      if (!data || data.room !== this.opts.room || data.from === this.peerId) return;
      if (data.to && data.to !== this.peerId) return;
      if (!isLiveWire(data.body) || !data.from) return;
      this.onWire(data.body, data.from);
    };
    if (seat === 'host') this.opts.onStatus({ state: 'waiting', link: this.opts.shareLink });
    this.signalingReady = true;
    bus.send({ type: 'hello', seat }, null);
  }

  private async startPeer(): Promise<void> {
    const [{ Peer }, ice] = await Promise.all([import('peerjs'), loadIceServers(this.opts.iceEndpoint)]);
    if (this.stopped) return;
    // Cloudflare's relay (TURN): on school or office networks, or when the two people are on different networks,
    // the two computers often cannot reach each other directly; without a relay neither video, voice nor effects get through.
    this.diagnostics.relay = ice.relay;
    this.opts.onLog({ type: 'relay_config', actor: 'system', relay: ice.relay, ...(ice.error ? { error: ice.error.slice(0, 120) } : {}) });
    const hostId = hostPeerId(this.opts.room);
    const options = {
      host: '0.peerjs.com',
      port: 443,
      path: '/',
      secure: true,
      debug: 0,
      config: {
        iceServers: ice.servers,
        sdpSemantics: 'unified-plan',
      },
    };
    // The room id is the host's peer id. A guest gets a random id from PeerJS.
    // The participant code (pid) is never a peer id: two laptops often share one pid.
    let peer = new Peer(hostId, options);
    const first = await peerResult(peer);
    if (this.stopped) {
      peer.destroy();
      return;
    }
    if (first !== 'open') {
      peer.destroy();
      if (first?.type !== 'unavailable-id') {
        this.fail(first?.message || 'Could not reach the signaling service.');
        return;
      }
      peer = new Peer(options);
      const guest = await peerResult(peer);
      if (guest !== 'open') {
        this.fail(guest?.message || 'The signaling service rejected the connection.');
        peer.destroy();
        return;
      }
      this.role = 'guest';
      this.partnerId = hostId;
    } else {
      this.role = 'host';
      this.opts.onStatus({ state: 'waiting', link: this.opts.shareLink });
    }
    this.peerRef = peer;
    this.peerId = peer.id;
    this.diagnostics.role = this.role ?? '';
    this.signalingReady = true;
    this.attachPeer(peer);
    if (this.role === 'guest') {
      this.ensureData();
    }
  }

  private attachPeer(peer: import('peerjs').Peer): void {
    this.bus = {
      send: (body) => {
        if (this.partnerConnection?.open) this.partnerConnection.send(body);
      },
      close: () => peer.destroy(),
    };
    this.media = {
      setStream: (stream) => {
        this.localStream = stream;
        if (this.pendingIncoming) {
          this.answerIncoming(this.pendingIncoming);
          return;
        }
        // The call may already be up with a canvas picture and no microphone. Swap the mic in
        // rather than opening a second call, which drops the direction that was already working.
        if (this.activeCall && stream) this.replaceOutgoingAudio(stream);
        if (stream && this.partnerId && !this.activeCall) this.placeCall(peer, this.partnerId);
      },
      close: () => undefined,
    };
    peer.on('connection', (conn) => this.takeConnection(conn));
    peer.on('call', (call) => {
      this.notePartner(call.peer);
      // A new call from the person we are already talking to replaces the stale one.
      // Closing the new call here used to leave one side with no voice until ICE timed out.
      if (this.activeCall && this.activeCall !== call) {
        const fromPartner = !this.partnerId || call.peer === this.partnerId;
        if (fromPartner || this.callIsDead(this.activeCall)) {
          const stale = this.activeCall;
          this.ignoreClose = stale;
          this.activeCall = null;
          this.sentLocal = false;
          this.placing = false;
          try { stale.close(); } catch { /* Already closed. */ }
        } else {
          try { call.close(); } catch { /* A stranger's call is refused. */ }
          return;
        }
      }
      this.activeCall = call;
      // PeerJS creates the connection inside answer(), so the channels are hooked only after answering.
      // The host calls as soon as the joiner's browser appears, which is before Allow. Answering that
      // call with no stream finishes it without the host's microphone ever reaching a playable element.
      this.pendingIncoming = call;
      this.answerIncoming(call);
      if (!this.dataReady) this.ensureData();
    });
    peer.on('disconnected', () => {
      if (this.stopped) return;
      // Losing the signaling server does not drop an open call; only say "reconnecting" if we are not connected.
      if (!this.connected) this.opts.onStatus({ state: 'reconnecting' });
      peer.reconnect();
    });
    peer.on('error', (error) => {
      if (error.type === 'peer-unavailable' || error.type === 'network' || error.type === 'server-error') {
        this.scheduleRetry();
      }
    });
  }

  /** When we last heard anything from the partner (Date.now()). Pings arrive every 2 s once connected. */
  private lastHeard = 0;
  /** A second peer is waiting while we check that the current one is still there (they may have reloaded). */
  private probe: { id: number; timer: number; reject: () => void } | null = null;

  /** The current partner has gone quiet (closed the tab, reloaded): a newcomer may take the seat. */
  private partnerQuiet(): boolean {
    return Date.now() - this.lastHeard > 4500;
  }

  private partnerSeemsHere(): boolean {
    const conn = this.partnerConnection;
    if (this.opts.signal !== 'local' && conn && !conn.open) return false;
    const ice = this.activeCall?.peerConnection?.iceConnectionState;
    if (ice === 'disconnected' || ice === 'failed' || ice === 'closed') return false;
    if (this.partnerQuiet()) return false;
    return this.connected || this.dataReady;
  }

  /** The person we were talking to left. Free the seat and be ready for them to rejoin the same room. */
  private partnerLeft(): void {
    if (this.stopped) return;
    const was = this.connected || this.sawPartner;
    this.notifyMediaReset();
    const call = this.activeCall;
    this.activeCall = null;
    this.pendingIncoming = null;
    try { call?.close(); } catch { /* Already closed. */ }
    this.sentLocal = false;
    this.placing = false;
    this.mediaReady = false;
    this.dataReady = false;
    this.connected = false;
    this.diagnostics.data = false;
    this.diagnostics.media = false;
    this.gotPartnerId = false;
    const previous = this.partnerConnection;
    this.partnerConnection = null;
    this.rawChannel = null;
    try { previous?.close(); } catch { /* Already closed. */ }
    this.remoteStream = null;
    this.opts.onRemoteStream(null);
    this.lastHeard = 0;
    if (was) this.opts.onLog({ type: 'peer_disconnect', actor: 'system', partner_mode: 'live', room: this.opts.room });
    if (this.role === 'guest') {
      this.partnerId = hostPeerId(this.opts.room);
      this.opts.onStatus({ state: 'reconnecting' });
      this.scheduleRetry();
    } else {
      this.partnerId = '';
      this.sawPartner = false;
      this.opts.onStatus(this.opts.signal === 'local'
        ? { state: 'waiting', link: this.opts.shareLink }
        : { state: 'reconnecting' });
    }
  }

  /**
   * A different peer wants in. Ping the current one. If they do not answer, they reloaded,
   * so take the new connection and call again. If they answer, the room is still full.
   */
  private challengePartner(accept: () => void, reject: () => void): void {
    if (this.probe) {
      reject();
      return;
    }
    const id = ++this.pingId;
    const heard = this.lastHeard;
    this.send({ type: 'ping', id, t0: Date.now() });
    this.probe = {
      id,
      reject,
      timer: window.setTimeout(() => {
        this.probe = null;
        if (this.lastHeard !== heard) {
          reject();
          return;
        }
        this.partnerLeft();
        accept();
      }, 1500),
    };
  }

  private notePong(id: number): void {
    if (!this.probe || this.probe.id !== id) return;
    window.clearTimeout(this.probe.timer);
    const reject = this.probe.reject;
    this.probe = null;
    reject();
  }

  private callIsDead(call: import('peerjs').MediaConnection): boolean {
    const ice = call.peerConnection?.iceConnectionState;
    return !call.peerConnection || ice === 'closed' || ice === 'failed' || ice === 'disconnected';
  }

  private takeConnection(conn: import('peerjs').DataConnection): void {
    if (this.partnerConnection && this.dataReady && conn.peer !== this.partnerId && this.partnerSeemsHere()) {
      this.challengePartner(
        () => this.acceptConnection(conn),
        () => {
          const refuse = () => {
            try {
              conn.send({ type: 'full' } satisfies LiveWire);
              conn.close();
            } catch { /* Already gone. */ }
          };
          if (conn.open) refuse();
          else conn.on('open', refuse);
          this.opts.onLog({ type: 'peer_full', actor: 'system', partner_mode: 'live', room: this.opts.room });
        },
      );
      return;
    }
    if (this.partnerConnection && conn.peer !== this.partnerId) this.partnerLeft();
    this.acceptConnection(conn);
  }

  private acceptConnection(conn: import('peerjs').DataConnection): void {
    this.notePartner(conn.peer);
    this.partnerConnection = conn;
    const open = () => {
      if (this.partnerConnection !== conn) return;
      this.dataReady = true;
      this.diagnostics.data = true;
      this.diagnostics.path = this.diagnostics.path || 'peerjs';
      // PeerJS's own channel is read by PeerJS (conn.on('data')); taking over its onmessage broke delivery.
      this.refresh();
      if (this.localStream) this.placeCall(this.peerRef!, conn.peer);
    };
    if (conn.open) open();
    else conn.on('open', open);
    conn.on('data', (data) => {
      if (isLiveWire(data)) this.onWire(data, conn.peer);
    });
    conn.on('close', () => {
      if (this.partnerConnection !== conn) return;
      this.partnerLeft();
    });
  }

  private ensureData(): void {
    if (this.stopped || this.dataReady || !this.peerRef || !this.partnerId) return;
    const conn = this.peerRef.connect(this.partnerId, { reliable: true, serialization: 'json' });
    this.takeConnection(conn);
  }

  private scheduleRetry(): void {
    window.clearTimeout(this.retryTimer);
    if (this.stopped) return;
    this.retryTimer = window.setTimeout(() => this.ensureData(), 1200);
  }

  private answerIncoming(call: import('peerjs').MediaConnection): void {
    const stream = this.localStream;
    if (!this.streamReady(stream)) return;
    const firstAnswer = !this.sentLocal || this.pendingIncoming === call;
    try {
      call.answer(stream);
    } catch {
      /* Already answered. The tracks were included the first time. */
    }
    this.sentLocal = true;
    this.pendingIncoming = null;
    this.activeCall = call;
    // Hook after answer so the peer connection exists and the partner's channel is listened to.
    if (firstAnswer) this.hookMedia(call, false);
  }

  private liveAudioTracks(stream: MediaStream | null): MediaStreamTrack[] {
    return stream?.getAudioTracks().filter((track) => track.readyState === 'live') ?? [];
  }

  /** The offer and the answer both wait until the microphone is actually in the stream. */
  private streamReady(stream: MediaStream | null): stream is MediaStream {
    if (!stream || stream.getTracks().length === 0) return false;
    if (this.opts.requireAudio && this.liveAudioTracks(stream).length === 0) return false;
    return true;
  }

  /**
   * Swap the microphone on an open sender. Adding a track after the offer does not renegotiate,
   * so a missing audio sender is left alone and reported in the stats instead.
   */
  private replaceOutgoingAudio(stream: MediaStream): void {
    const audio = this.liveAudioTracks(stream)[0] ?? null;
    const pc = this.activeCall?.peerConnection;
    if (!pc || pc.connectionState === 'closed' || !audio) return;
    const sender = pc.getSenders().find((item) => item.track?.kind === 'audio');
    if (sender && sender.track !== audio) void sender.replaceTrack(audio).catch(() => undefined);
  }

  private placeCall(peer: import('peerjs').Peer, target: string): void {
    // Only the host offers, after accepting the guest's data connection.
    // Simultaneous offers would leave both browsers rejecting each other's call.
    if (this.stopped || this.role !== 'host' || !this.dataReady || target !== this.partnerId) return;
    if (!this.streamReady(this.localStream) || this.sentLocal || this.placing) return;
    if (this.activeCall) return;
    this.placing = true;
    this.sentLocal = true;
    const call = peer.call(target, this.localStream!);
    this.activeCall = call;
    this.hookMedia(call, true);
    window.clearTimeout(this.callTimer);
    this.callTimer = window.setTimeout(() => this.giveUpCall(call), 15000);
  }

  /** An offer that never gets remote media must not sit forever and block the next call. */
  private giveUpCall(call: import('peerjs').MediaConnection): void {
    if (this.stopped || this.mediaReady || this.activeCall !== call) return;
    this.ignoreClose = call;
    this.activeCall = null;
    this.sentLocal = false;
    this.placing = false;
    this.mediaReady = false;
    this.diagnostics.media = false;
    try { call.close(); } catch { /* Already closed. */ }
    this.notifyMediaReset();
    if (this.partnerId && this.peerRef && this.localStream) this.placeCall(this.peerRef, this.partnerId);
  }

  private notifyMediaReset(): void {
    try { this.send({ type: 'media_reset' }); } catch { /* The data channel may already be closed. */ }
  }

  /**
   * Put a newly chosen microphone on the open call.
   * replaceTrack keeps the existing audio section; the old track is stopped by the caller after this resolves.
   */
  async replaceMic(track: MediaStreamTrack): Promise<void> {
    const video = this.localStream?.getVideoTracks() ?? [];
    this.localStream = new MediaStream([...video, track]);
    const sender = this.activeCall?.peerConnection?.getSenders().find((item) => item.track?.kind === 'audio');
    if (this.pendingIncoming) this.answerIncoming(this.pendingIncoming);
    else if (sender) await sender.replaceTrack(track);
    else if (this.partnerId && this.peerRef && !this.activeCall) this.placeCall(this.peerRef, this.partnerId);
  }

  /** Latest audio stats for the debug panel. Null until the media connection exists. */
  async mediaReport(): Promise<{ fields: AudioStatFields; line: string } | null> {
    const pc = this.activeCall?.peerConnection;
    if (!pc) return null;
    const fields = await readAudioStats(pc, this.liveAudioTracks(this.localStream).length);
    return { fields, line: formatAudioStats(fields) };
  }

  private hookMedia(call: import('peerjs').MediaConnection, initiator: boolean): void {
    const pc = call.peerConnection;
    if (pc) {
      pc.addEventListener('datachannel', (event) => {
        if (event.channel.label === 'study4') this.watchRaw(event.channel, false);
      });
      if (initiator && pc.connectionState !== 'closed') {
        try {
          this.watchRaw(pc.createDataChannel('study4', { ordered: true }), true);
        } catch {
          /* The offer may already be sealed. PeerJS data remains the fallback. */
        }
      }
    }
    call.on('stream', (remote) => {
      if (this.stopped || this.activeCall !== call) return;
      window.clearTimeout(this.callTimer);
      this.placing = false;
      this.mediaReady = true;
      this.diagnostics.media = true;
      this.remoteStream = remote;
      this.opts.onRemoteStream(remote);
      this.refresh();
    });
    call.on('close', () => {
      window.clearTimeout(this.callTimer);
      if (this.ignoreClose === call) {
        this.ignoreClose = null;
        return;
      }
      if (this.activeCall !== call) return;
      this.placing = false;
      this.sentLocal = false;
      this.mediaReady = false;
      this.diagnostics.media = false;
      this.activeCall = null;
      if (this.pendingIncoming === call) this.pendingIncoming = null;
      this.remoteStream = null;
      this.opts.onRemoteStream(null);
      this.notifyMediaReset();
      this.refresh();
      if (!this.stopped && this.role === 'host' && this.partnerId && this.peerRef && this.localStream) this.placeCall(this.peerRef, this.partnerId);
    });
  }

  private watchRaw(channel: RTCDataChannel, primary: boolean): void {
    // Listen on every channel. Send raw JSON only on our own "study4" channel.
    // PeerJS's channel (labels like "dc_") must stay in PeerJS's binary format; writing a JSON
    // string there throws in TextDecoder and the emoji or effect message is dropped.
    const ours = channel.label === 'study4';
    const useForSending = ours && !(this.rawChannel && this.rawChannel.readyState === 'open' && !primary);
    if (useForSending) this.rawChannel = channel;
    const opened = () => {
      if (!this.rawChannel || this.rawChannel.readyState !== 'open') this.rawChannel = channel;
      this.dataReady = true;
      this.diagnostics.data = true;
      this.diagnostics.path = 'datachannel';
      this.refresh();
    };
    channel.addEventListener('open', opened);
    if (channel.readyState === 'open') opened();
    channel.onmessage = (event) => {
      try {
        const data = JSON.parse(String(event.data)) as unknown;
        if (isLiveWire(data)) this.onWire(data, this.partnerId);
      } catch {
        /* Ignore a frame that is not one of our sync messages. */
      }
    };
    channel.onclose = () => {
      if (this.rawChannel !== channel) return;
      this.rawChannel = null;
      if (!this.partnerConnection?.open) {
        this.dataReady = false;
        this.diagnostics.data = false;
        this.diagnostics.path = '';
        this.refresh();
        this.scheduleRetry();
      } else {
        this.diagnostics.path = 'peerjs';
      }
    };
  }

  private notePartner(id: string): void {
    if (!id) return;
    if (this.sawPartner && this.partnerId && this.partnerId !== id && this.dataReady && !this.partnerQuiet()) return;
    this.partnerId = id;
    this.sawPartner = true;
  }

  private refresh(): void {
    if (this.stopped || !this.role) return;
    this.diagnostics.data = this.dataReady;
    this.diagnostics.media = this.mediaReady;
    this.diagnostics.offset = this.offset;
    this.diagnostics.role = this.role;
    if (this.dataReady && this.mediaReady) {
      this.markConnected();
      return;
    }
    if (this.sawPartner) this.opts.onStatus({ state: this.announced ? 'reconnecting' : 'connecting' });
    else if (this.role === 'host') this.opts.onStatus({ state: 'waiting', link: this.opts.shareLink });
    else this.opts.onStatus({ state: 'connecting' });
  }

  private onWire(body: LiveWire, from: string): void {
    this.lastHeard = Date.now();
    if (!this.firstSighting(body)) return;
    this.counts.received += 1;
    this.counts.lastReceived = body.type;
    if (body.type === 'hello') {
      if (this.role !== 'host') return;
      if (this.connected && this.partnerId && this.partnerId !== from && this.partnerSeemsHere()) {
        this.challengePartner(
          () => this.welcomePeer(from),
          () => {
            this.bus?.send({ type: 'full' }, from);
            this.opts.onLog({ type: 'peer_full', actor: 'system', partner_mode: 'live', room: this.opts.room });
          },
        );
        return;
      }
      if (this.partnerId && this.partnerId !== from) this.partnerLeft();
      this.welcomePeer(from);
      return;
    }
    if (body.type === 'id') {
      if (typeof body.pid === 'string') {
        this.gotPartnerId = true;
        this.opts.onPartnerId(body.pid.slice(0, 64));
      }
      if (!body.reply) this.sendAny({ type: 'id', pid: this.opts.pid, reply: true }, from);
      return;
    }
    if (body.type === 'welcome') {
      // Whoever is welcomed joined a room someone else opened.
      this.role = 'guest';
      this.partnerId = from;
      this.dataReady = true;
      this.markConnected();
      return;
    }
    if (body.type === 'full') {
      this.connected = false;
      this.opts.onStatus({ state: 'full' });
      // The host may still be holding a partner who just reloaded; ask again shortly.
      window.setTimeout(() => {
        if (this.stopped || this.connected) return;
        this.dataReady = false;
        this.sentLocal = false;
        this.partnerConnection = null;
        this.ensureData();
      }, 1200);
      this.opts.onLog({ type: 'peer_full', actor: 'system', partner_mode: 'live', room: this.opts.room });
      return;
    }
    if (body.type === 'bye') {
      this.partnerLeft();
      return;
    }
    if (body.type === 'media_reset') {
      const call = this.activeCall;
      this.activeCall = null;
      this.sentLocal = false;
      this.placing = false;
      this.mediaReady = false;
      this.diagnostics.media = false;
      if (call) this.ignoreClose = call;
      try { call?.close(); } catch { /* Already closed. */ }
      this.remoteStream = null;
      this.opts.onRemoteStream(null);
      this.refresh();
      if (!this.stopped && this.role === 'host' && this.partnerId && this.peerRef && this.localStream) this.placeCall(this.peerRef, this.partnerId);
      return;
    }
    if (body.type === 'ping') {
      this.send({ type: 'pong', id: body.id, t0: body.t0, t1: Date.now(), t2: Date.now() });
      return;
    }
    if (body.type === 'pong') {
      this.notePong(body.id);
      const sample = clockSample(body.t0, body.t1, body.t2, Date.now());
      this.offset = sample.offset;
      this.diagnostics.offset = this.offset;
      this.latencyMs = Math.round(sample.rtt);
      const now = Date.now();
      if (now - this.lastLatencyLog < 5000) return;
      this.lastLatencyLog = now;
      this.opts.onLog({
        type: 'peer_latency',
        actor: 'system',
        partner_mode: 'live',
        room: this.opts.room,
        latencyMs: this.latencyMs,
      });
      return;
    }
    if (body.type === 'look') {
      this.opts.onLook({ sunglasses: body.sunglasses, hats: body.hats, colors: body.colors ?? {} });
      return;
    }
    if (body.type === 'gesture') {
      this.opts.onGesture(body.gesture, body.sent);
      return;
    }
    if (body.type === 'attempt') {
      this.opts.onAttempt(body.name, body.sent);
      return;
    }
    if (body.type === 'mic') {
      this.opts.onMic?.(!!body.on);
      return;
    }
    if (body.type === 'emoji') {
      this.opts.onEmoji(body.code);
      return;
    }
    if (body.type === 'effect') {
      // Re-express "inMs from when it was sent" on the sender's clock, which is what onEffect expects.
      const playAt = typeof body.inMs === 'number'
        ? Date.now() + this.offset + Math.max(0, body.inMs - this.latencyMs / 2)
        : body.playAt;
      this.opts.onEffect(body.name, playAt, body.psc);
    }
    if (body.type === 'cancel') this.opts.onCancel?.(body.name);
    if (body.type === 'finished') this.opts.onFinished?.();
    if (body.type === 'resumed') this.opts.onResumed?.();
    if (body.type === 'stage') this.opts.onStage?.(!!body.store);
    if (body.type === 'blocked') this.opts.onBlocked?.(body.reason === 'no_face' ? 'no_face' : 'camera');
  }

  private welcomePeer(from: string): void {
    this.partnerId = from;
    this.sawPartner = true;
    this.bus?.send({ type: 'welcome' }, from);
    this.dataReady = true;
    this.markConnected();
  }

  private markConnected(): void {
    if (!this.role) return;
    const both = this.opts.signal === 'local' || (this.dataReady && this.mediaReady);
    if (!both) return;
    if (this.connected) return;
    this.connected = true;
    this.announced = true;
    this.diagnostics.data = true;
    this.diagnostics.role = this.role;
    this.opts.onStatus({ state: 'connected', role: this.role });
    this.sendAny({ type: 'id', pid: this.opts.pid, reply: false }, this.partnerId);
    this.opts.onLog({
      type: 'peer_connect',
      actor: 'system',
      partner_mode: 'live',
      room: this.opts.room,
      role: this.role,
      latencyMs: this.latencyMs,
      path: this.diagnostics.path || (this.opts.signal === 'local' ? 'local' : 'peerjs'),
    });
    window.clearInterval(this.pingTimer);
    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'ping', id: ++this.pingId, t0: Date.now() });
      // Keep offering our participant code until the partner's arrives, in case the first message was lost.
      if (this.connected && !this.gotPartnerId) this.sendAny({ type: 'id', pid: this.opts.pid, reply: false }, this.partnerId);
    }, 2000);
    this.send({ type: 'ping', id: ++this.pingId, t0: Date.now() });
  }

  private fail(message: string): void {
    this.opts.onStatus({ state: 'error', message });
    this.opts.onLog({ type: 'peer_error', actor: 'system', partner_mode: 'live', room: this.opts.room, message });
  }
}

function peerResult(peer: import('peerjs').Peer): Promise<'open' | { type?: string; message?: string }> {
  return new Promise((resolve) => {
    const ok = () => {
      cleanup();
      resolve('open');
    };
    const bad = (error: { type?: string; message?: string }) => {
      cleanup();
      resolve(error);
    };
    const cleanup = () => {
      peer.off('open', ok);
      peer.off('error', bad);
    };
    peer.on('open', ok);
    peer.on('error', bad);
  });
}
