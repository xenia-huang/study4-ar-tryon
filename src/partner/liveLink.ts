import type { GestureName } from '../types';
import type { EffectName } from '../types';
import {
  clockSample,
  hostPeerId,
  isLiveWire,
  type LiveWire,
  type PartnerLook,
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
  onStatus: (status: LiveStatus) => void;
  onRemoteStream: (stream: MediaStream | null) => void;
  onLook: (look: PartnerLook) => void;
  onGesture: (gesture: GestureName, sent: number) => void;
  onEmoji: (code: string) => void;
  onEffect: (name: EffectName, playAt: number) => void;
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
  private offset = 0;
  private latencyMs = 0;
  private connected = false;
  private stopped = false;
  private role: 'host' | 'guest' | null = null;
  private peerId = '';
  private partnerId = '';
  private bus: Bus | null = null;
  private localStream: MediaStream | null = null;
  private pingTimer = 0;
  private pingId = 0;
  private lastLatencyLog = 0;
  private media: {
    setStream: (stream: MediaStream | null) => void;
    close: () => void;
  } | null = null;

  constructor(private readonly opts: LiveLinkOptions) {}

  get clockOffset(): number {
    return this.offset;
  }

  start(): void {
    if (this.stopped || this.bus) return;
    this.opts.onStatus({ state: 'connecting' });
    if (this.opts.signal === 'local') this.startLocal();
    else void this.startPeer();
  }

  stop(): void {
    this.stopped = true;
    window.clearInterval(this.pingTimer);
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

  /** `playAt` is a Date.now() value on this machine's clock. */
  sendEffect(name: EffectName, playAt: number): void {
    this.send({ type: 'effect', name, playAt });
  }

  private send(body: LiveWire): void {
    if (!this.connected || !this.bus) return;
    this.bus.send(body, this.partnerId || null);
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
    bus.send({ type: 'hello', seat }, null);
  }

  private async startPeer(): Promise<void> {
    const { Peer } = await import('peerjs');
    const hostId = hostPeerId(this.opts.room);
    const options = {
      host: '0.peerjs.com',
      port: 443,
      path: '/',
      secure: true,
      debug: 0,
      config: { iceServers: [{ urls: 'stun:stun.l.google.com:19302' }] },
    };
    let peer = new Peer(hostId, options);
    const failed = await peerError(peer);
    if (this.stopped) {
      peer.destroy();
      return;
    }
    if (failed?.type === 'unavailable-id') {
      peer.destroy();
      peer = new Peer(options);
      const guestError = await peerError(peer);
      if (guestError) {
        this.fail(guestError.message || 'The signaling service rejected the connection.');
        peer.destroy();
        return;
      }
      this.role = 'guest';
      this.peerId = peer.id;
      this.partnerId = hostId;
      this.attachPeer(peer, hostId);
      const conn = peer.connect(hostId, { reliable: true });
      this.bindConnection(conn);
      return;
    }
    if (failed) {
      this.fail(failed.message || 'Could not reach the signaling service.');
      peer.destroy();
      return;
    }
    this.role = 'host';
    this.peerId = peer.id;
    this.opts.onStatus({ state: 'waiting', link: this.opts.shareLink });
    this.attachPeer(peer, null);
  }

  private attachPeer(peer: import('peerjs').Peer, callTarget: string | null): void {
    this.bus = {
      send: (body) => {
        const conn = this.partnerConnection;
        if (conn?.open) conn.send(body);
      },
      close: () => peer.destroy(),
    };
    peer.on('connection', (conn) => {
      if (this.partnerId && conn.peer !== this.partnerId) {
        conn.on('open', () => {
          conn.send({ type: 'full' } satisfies LiveWire);
          conn.close();
        });
        this.opts.onLog({ type: 'peer_full', actor: 'system', partner_mode: 'live', room: this.opts.room });
        return;
      }
      this.partnerId = conn.peer;
      this.bindConnection(conn);
    });
    peer.on('call', (call) => {
      if (this.partnerId && call.peer !== this.partnerId) {
        call.close();
        return;
      }
      this.answerCall(call);
    });
    peer.on('disconnected', () => {
      if (!this.stopped) this.opts.onStatus({ state: 'reconnecting' });
    });
    if (callTarget) this.attachMedia(peer, callTarget);
    else this.media = {
      setStream: (stream) => {
        this.localStream = stream;
        if (stream && this.partnerId) this.attachMedia(peer, this.partnerId);
      },
      close: () => undefined,
    };
  }

  private partnerConnection: import('peerjs').DataConnection | null = null;

  private bindConnection(conn: import('peerjs').DataConnection): void {
    this.partnerConnection = conn;
    const open = () => {
      this.partnerId = conn.peer;
      this.markConnected();
      if (this.role === 'host') conn.send({ type: 'welcome' } satisfies LiveWire);
    };
    if (conn.open) open();
    else conn.on('open', open);
    conn.on('data', (data) => {
      if (isLiveWire(data)) this.onWire(data, conn.peer);
    });
    conn.on('close', () => this.onDrop());
    conn.on('error', () => this.onDrop());
  }

  private attachMedia(peer: import('peerjs').Peer, target: string): void {
    let call: import('peerjs').MediaConnection | null = null;
    const place = (stream: MediaStream | null) => {
      this.localStream = stream;
      if (!stream || call) return;
      call = peer.call(target, stream);
      call.on('stream', (remote) => this.setRemote(remote));
      call.on('close', () => {
        call = null;
      });
    };
    this.media = {
      setStream: place,
      close: () => call?.close(),
    };
    if (this.localStream) place(this.localStream);
  }

  private answerCall(call: import('peerjs').MediaConnection): void {
    call.answer(this.localStream ?? undefined);
    call.on('stream', (remote) => this.setRemote(remote));
  }

  private setRemote(stream: MediaStream): void {
    this.remoteStream = stream;
    this.opts.onRemoteStream(stream);
  }

  private onWire(body: LiveWire, from: string): void {
    if (body.type === 'hello') {
      if (this.role !== 'host') return;
      if (this.connected && this.partnerId && this.partnerId !== from) {
        this.bus?.send({ type: 'full' }, from);
        this.opts.onLog({ type: 'peer_full', actor: 'system', partner_mode: 'live', room: this.opts.room });
        return;
      }
      this.partnerId = from;
      this.bus?.send({ type: 'welcome' }, from);
      this.markConnected();
      return;
    }
    if (body.type === 'welcome') {
      this.partnerId = from;
      this.markConnected();
      return;
    }
    if (body.type === 'full') {
      this.connected = false;
      this.opts.onStatus({ state: 'full' });
      this.opts.onLog({ type: 'peer_full', actor: 'system', partner_mode: 'live', room: this.opts.room });
      return;
    }
    if (body.type === 'bye') {
      this.onDrop();
      return;
    }
    if (body.type === 'ping') {
      this.bus?.send({ type: 'pong', id: body.id, t0: body.t0, t1: Date.now(), t2: Date.now() }, from);
      return;
    }
    if (body.type === 'pong') {
      const sample = clockSample(body.t0, body.t1, body.t2, Date.now());
      this.offset = sample.offset;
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
    if (!this.connected) return;
    if (body.type === 'look') {
      this.opts.onLook({ sunglasses: body.sunglasses, hats: body.hats, colors: body.colors ?? {} });
      return;
    }
    if (body.type === 'gesture') {
      this.opts.onGesture(body.gesture, body.sent);
      return;
    }
    if (body.type === 'emoji') {
      this.opts.onEmoji(body.code);
      return;
    }
    if (body.type === 'effect') this.opts.onEffect(body.name, body.playAt);
  }

  private markConnected(): void {
    if (this.connected || !this.role) return;
    this.connected = true;
    this.opts.onStatus({ state: 'connected', role: this.role });
    this.opts.onLog({
      type: 'peer_connect',
      actor: 'system',
      partner_mode: 'live',
      room: this.opts.room,
      role: this.role,
      latencyMs: this.latencyMs,
    });
    this.pingTimer = window.setInterval(() => this.send({ type: 'ping', id: ++this.pingId, t0: Date.now() }), 2000);
    this.send({ type: 'ping', id: ++this.pingId, t0: Date.now() });
    if (this.localStream) this.media?.setStream(this.localStream);
  }

  private onDrop(): void {
    if (this.stopped) return;
    const was = this.connected;
    this.connected = false;
    this.partnerId = '';
    window.clearInterval(this.pingTimer);
    this.remoteStream = null;
    this.opts.onRemoteStream(null);
    if (was) {
      this.opts.onLog({ type: 'peer_disconnect', actor: 'system', partner_mode: 'live', room: this.opts.room });
    }
    this.opts.onStatus({ state: 'reconnecting' });
    if (this.role === 'host' && this.opts.signal === 'local') {
      this.opts.onStatus({ state: 'waiting', link: this.opts.shareLink });
    }
  }

  private fail(message: string): void {
    this.opts.onStatus({ state: 'error', message });
    this.opts.onLog({ type: 'peer_error', actor: 'system', partner_mode: 'live', room: this.opts.room, message });
  }
}

function peerError(peer: import('peerjs').Peer): Promise<{ type?: string; message?: string } | null> {
  return new Promise((resolve) => {
    const ok = () => {
      cleanup();
      resolve(null);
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
