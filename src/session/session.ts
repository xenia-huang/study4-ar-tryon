import { partnerVoiceOpen } from './voiceGate';
import { ZH, bi, biJoin, biName, hasChinese, isEnglishOnly } from '../i18n';
import { pickHighlights, type Highlight, type Moment } from '../clips/highlights';
import { addOne, cartRecord, formatPrice, freshCart, priceOf, shownPrice, shownTotal, stepQty, totals, type CartTotals, type Currency } from '../cart/cart';
import { ClipBook } from '../clips/book';
import { ClipRecorder } from '../clips/recorder';
import { blobToBase64, clipEmailOn, clipsPageMs, isEmail, sendClipMail } from '../clips/mail';
import { canReturnToStore, cueActive, pauseStore, resumeStore, type StorePause } from './storePause';
import { isLowCond, planCondition } from '../conditions';
import { handNotMouseOn, stepsWithHandNotMouse, wantsMouseHint } from '../handNotMouse';
import { evaluateGate, readEnv, type GateResult } from '../gate';
import { GestureRecognizer, type RecognizedGesture } from '../gestures/recognizer';
import { buildSummary, Logger, type SummaryNumbers } from '../log/logger';
import { createPartner, LivePartner, partnerActionTouchesStore, type PartnerAdapter } from '../partner/adapters';
import { LevelMeter } from '../partner/levelMeter';
import { LiveLink, type LiveStatus } from '../partner/liveLink';
import { askRoomGroup, DUO_GROUPS } from '../entry/soloEntry';
import { sanitizeRoom, type PartnerLook, type SharedEffectPsc } from '../partner/protocol';
import { drawPartnerFeed } from '../partner/view';
import { applyPsc, resolveSessionPsc, runAfterPscDelay, type ResolvedPsc } from '../psc/pipeline';
import { confirmLabel, effectTitle, freshEffectClock, stepEffect, type EffectInput, type EffectClock } from '../effects/activate';
import { reactiveDelayMs, type PendingEffect } from '../effects/match';
import { simLandmarks } from '../sim/face';
import { paintCatalogIcon, paintCatalogItem } from '../store/drawItems';
import { faceReleaseZone, hitShelf, mirroredPinch, overFace, stepCarry, type ShelfRect } from '../store/grab';
import { MirrorView } from '../store/mirror';
import {
  applyIntent,
  browseIntent,
  colorIntent,
  colorIntentForRail,
  setColorIntent,
  createStoreState,
  effectIntent,
  itemById,
  lightingIntent,
  lookText,
  pinchIntent,
  selectedId,
  wearSlot,
  type StoreState,
} from '../store/state';
import { buildHandoffUrl, isValidPid, partnerShareLink, postMessageTarget, type SummaryParams } from '../survey/url';
import { advanceWebcamGate, freshWebcamGate, type WebcamGate } from './webcamGate';
import { LossClock } from '../tracking/loss';
import { Tracker, type TrackFrame } from '../tracking/tracker';
import type {
  ActionIntent,
  ActionSource,
  Actor,
  AppConfig,
  BlockReason,
  GestureEvent,
  EffectName,
  GestureName,
  Inbound,
  Phase,
  PoseName,
  Rail,
  ScriptAction,
  SessionStatus,
} from '../types';
import { sendRow } from './sheetsSend';
import { assetUrl, browserName, formatRemaining, hashSeed, isoWithOffset, mulberry32 } from '../util';

interface CommitMeta {
  actor: Actor;
  source: ActionSource;
  x: number;
  y: number;
  label?: string;
}

export class Session {
  private readonly plan;
  private readonly resolved: ResolvedPsc;
  private readonly log: Logger;
  private readonly recognizer = new GestureRecognizer();
  private readonly mirror = new MirrorView();
  private readonly tracker = new Tracker();
  private readonly recorder = new ClipRecorder();
  private readonly book: ClipBook;
  private readonly faceClock: LossClock;
  private readonly handClock: LossClock;
  private readonly rand: () => number;
  private partner: PartnerAdapter;
  private link: LiveLink | null = null;
  /** When each shared effect was last scheduled (Date.now()), so the copy from the partner is not played twice. */
  private sharedEffectAt = new Map<string, number>();
  /** Guest in a variant room: when the host's decision for a shared effect last arrived. */
  private hostEffectSeen = 0;
  private micOn = true;
  /** Playback has been started from a click (Enter the store, or Back to the store). */
  private voiceJoined = false;
  /** Last stage the partner reported: true while they are in the try-on store. */
  private partnerInStore = false;
  /** Last store state sent to the partner, so a phase change sends it once. */
  private sentInStore: boolean | null = null;
  /** Whether the partner's voice is audible now (logged when it changes). */
  private voiceOpenNow: boolean | null = null;
  /** What the participant did in the store (counted when the store shows the result). */
  private counts = { glassTry: 0, hatTry: 0, glassColor: 0, hatColor: 0, light: 0 };
  /** Try-ons the participant started by hand in the store, counted before any PSC delay or change. */
  private tryOnAttempts = 0;
  private lastSamplePerf = -Infinity;
  private partnerPid: string | null = null;
  private liveRole: 'host' | 'guest' | null = null;
  private cart = freshCart();
  private cartCarry: { itemId: string; colorIndex: number } | null = null;
  private cartPinch = false;
  private cartPoint: { x: number; y: number; closed: boolean } | null = null;
  private cartStartedPerf = 0;
  private cartResult: { decision: 'buy' | 'skip'; totals: CartTotals; ms: number } | null = null;
  /** The chip pinch has opened, so the next close anywhere can confirm Window display. */
  private sawArmed = false;
  private missedUntil = 0;
  private lastTriggered: { name: EffectName; source: 'joint' | 'solo' } | null = null;
  private localMeter = new LevelMeter();
  private remoteMeter = new LevelMeter();
  /** Created inside the Allow click and reused. A context opened after await starts suspended. */
  private meterCtx: AudioContext | null = null;
  private mics: MediaDeviceInfo[] = [];
  private voiceTimer = 0;
  private rtcTimer = 0;
  private rtcLine = '';
  private rtcBytesReceived = 0;
  private rtcBytesSent = 0;
  private rtcAudioLevel = 0;
  private inputLabel = 'none';
  private requestedAudio: { echoCancellation: boolean; noiseSuppression: boolean; autoGainControl: boolean } | null = null;
  private appliedAudio: { echoCancellation?: boolean; noiseSuppression?: boolean; autoGainControl?: boolean } = {};
  private onVoiceGesture = (): void => {
    this.localMeter.resume();
    this.remoteMeter.resume();
  };
  private partnerLook: PartnerLook = { sunglasses: null, hats: null, colors: {} };
  private liveStatus: LiveStatus = { state: 'connecting' };
  private shell!: { viewport: HTMLElement; slot: HTMLElement; stage: HTMLElement };
  private phase: Phase = 'boot';
  private storeState: StoreState = createStoreState();
  private practiceState: StoreState = createStoreState();
  private stream: MediaStream | null = null;
  private video: HTMLVideoElement | null = null;
  private latest: TrackFrame | null = null;
  private looping = false;
  private loopRaf = 0;
  private storeStartedPerf = 0;
  private storeEndAt = 0;
  /** Set while the cart is open after an early finish: the cart's Back button returns to the store for the time left. */
  private storePause: StorePause | null = null;
  /** The cart keeps its contents when the participant comes back to it from the store. */
  private keepCart = false;
  /** Cart time from earlier visits (before Back to the store), so the cart's ms covers every visit. */
  private cartMsBefore = 0;
  /** When the End experience confirmation opened (a pinch that opened it must not also confirm it). */
  private finishAskedAt = 0;
  private storeTimer = 0;
  private tutorialStarted = 0;
  private tutorialIndex = 0;
  private tutorialOk = [false, false, false, false];
  private tutok = false;
  private tutorialMs = 0;
  private helpTimer = 0;
  private skipTimer = 0;
  private helpVisible = false;
  private skipVisible = false;
  private webcamGate: WebcamGate = freshWebcamGate();
  private webcamStarted = 0;
  private webcamTimer = 0;
  private webcamPassed = false;
  private carrying: string | null = null;
  private carryFromWorn = false;
  private handPoint: { x: number; y: number; closed: boolean } | null = null;
  private suppressPinchFallback = false;
  private pinchHeld = false;
  private swallowPinch = false;
  private effectClock: EffectClock = freshEffectClock();
  private swatchSig = '';
  private shareLink = '';
  /** Fixed canvas that copies the try-on mirror each frame; its video track is what the live partner receives. */
  private shareCanvas: HTMLCanvasElement | null = null;
  private shareTrack: MediaStreamTrack | null = null;
  private pending: PendingEffect[] = [];
  private lastBasic = new Map<string, number>();
  private reactiveTimers = new Map<string, number>();
  private actionCount = 0;
  private viewportBlocked = false;
  private mouseHintTimer = 0;
  private pose: PoseName = 'idle';
  private poseUntil = 0;
  private selfEmoji: { code: string; until: number } | null = null;
  private partnerEmoji: { code: string; until: number } | null = null;
  private toast: { text: string; until: number } | null = null;
  private jointPrompt: { text: string; until: number } | null = null;
  private prompt = { id: '', text: '' };
  private promptCursor = 0;
  private clipMessage = '';
  private showLandmarks = false;
  private firstTryOnPerf: number | null = null;
  private firstEffectPerf: number | null = null;
  private firstStagePerf: number | null = null;
  private markPerf: number[] = [];
  private moments: Moment[] = [];
  private highlights: (Highlight & { saved: boolean; picked?: boolean })[] = [];
  /** Clips by email (session.clipEmail sites): idle, sending, or sent once. */
  private mailState: 'idle' | 'sending' | 'sent' = 'idle';
  private mailNote = '';
  private mailPending: Promise<void> | null = null;
  private finishingClips = false;
  private capturedToken = 0;
  private endingStore = false;
  /** End experience goes to the survey even though the status is complete. */
  /** The stream actually handed to the peer call: canvas video plus the microphone. */
  private outgoing: MediaStream | null = null;
  private handedOff = false;
  private blockReason: BlockReason | null = null;
  /** Set once the study stopped at the camera check (this person's camera, no face, or the partner's). */
  private cameraStop: 'camera' | 'no_face' | 'partner_blocked' | null = null;
  private frozenStoreMs = 0;
  private frozenLostMs = 0;
  private frozenHandMs = 0;
  private stageUrl = '';
  private iconSig = '';
  private completed = false;
  private handoffUrl = '';
  private summary!: SummaryNumbers;
  private rootLog: Record<string, unknown> = {};
  private storeStartedAt: string | null = null;
  private storeEndedAt: string | null = null;
  private gate: GateResult;
  private destroyed = false;

  constructor(
    private readonly config: AppConfig,
    private readonly inbound: Inbound,
    private readonly pid: string,
  ) {
    this.plan = planCondition(inbound.condRaw, config.psc.lowProfile, config.psc.lowProfileJoint);
    this.resolved = resolveSessionPsc(this.plan, config.psc);
    this.log = new Logger(performance.now());
    this.book = new ClipBook(config.session.maxClips, config.session.clipDurationMs);
    this.faceClock = new LossClock(config.psc.trackingLostGraceMs);
    this.handClock = new LossClock(0);
    this.rand = mulberry32(hashSeed(pid));
    const liveRoom = this.plan.participation === 'joint' && inbound.partnerMode === 'live';
    this.shareLink = liveRoom && inbound.room && typeof location !== 'undefined' ? partnerShareLink(location.href, inbound.room) : '';
    this.partner = liveRoom
      ? new LivePartner()
      : createPartner(this.plan.participation, config.script.actions, (action) => this.onScript(action));
    if (liveRoom && inbound.room) {
      this.link = new LiveLink({
        room: inbound.room,
        signal: inbound.signal,
        seat: inbound.seat,
        shareLink: this.shareLink,
        pid: this.pid,
        iceEndpoint: this.config.session.sheetsEndpoint?.trim() || undefined,
        requireAudio: this.liveAudio,
        onPartnerId: (partnerPid) => {
          if (this.partnerPid === partnerPid) return;
          this.partnerPid = partnerPid;
          this.log.push(performance.now(), { type: 'partner_id', actor: 'system', partnerPid, room: this.inbound.room });
        },
        onStatus: (status) => {
          this.liveStatus = status;
          if (status.state === 'connected') this.everConnected = true;
          if (status.state === 'connected' && 'role' in status && status.role) this.liveRole = status.role;
          if (status.state === 'connected') {
            this.publishLook();
            this.link?.sendMic(this.micOn);
            this.sentInStore = this.phase === 'store';
            this.link?.sendStage(this.sentInStore);
            this.startRtcWatch();
            if (this.phase === 'store' || this.phase === 'cart') this.joinVoice();
            // Stopped at the camera check: say so again, in case the partner was not connected the first time.
            if (this.cameraStop && this.cameraStop !== 'partner_blocked') this.link?.sendBlocked(this.cameraStop);
          }
          this.updatePartnerWait();
          this.paintLiveStatus();
          this.paintPartnerFeed();
          this.paintMicState();
        },
        onRemoteStream: (stream) => {
          // A second call can bring a stream without sound; never let it replace the one carrying the partner's voice.
          if (stream && stream.getAudioTracks().length === 0 && this.partnerAudio?.srcObject) {
            const current = this.partnerAudio.srcObject as MediaStream;
            if (current.getAudioTracks().some((track) => track.readyState === 'live')) {
              if (this.partner instanceof LivePartner) this.partner.attachStream(stream);
              this.paintPartnerFeed();
              return;
            }
          }
          if (this.partner instanceof LivePartner) this.partner.attachStream(stream);
          this.watchPartnerAudio(stream);
          if (stream) {
            this.ensurePartnerAudio(stream);
            if (this.phase === 'store' || this.phase === 'cart') this.joinVoice();
          } else if (this.partnerAudio) {
            this.partnerAudio.srcObject = null;
            this.audioState.playing = false;
            this.audioState.blocked = false;
          }
          this.paintPartnerFeed();
        },
        onLook: (look) => {
          this.partnerLook = look;
          const stage = this.q('[data-partner-stage]');
          if (stage) stage.dataset.worn = `${look.hats ?? ''}|${look.sunglasses ?? ''}`;
          this.paintPartnerFeed();
        },
        onGesture: (gesture, sent) => this.onRemoteGesture(gesture, sent),
        onMic: (on) => {
          this.partnerMicOn = on;
          this.paintMicState();
        },
        onEmoji: (code) => {
          if (this.phase === 'store' || this.phase === 'tutorial') this.launchEmoji(code, 'partner');
        },
        onAttempt: (name, sent) => this.onRemoteAttempt(name, sent),
        onEffect: (name, playAt, psc) => {
          const localWall = playAt - (this.link?.clockOffset ?? 0);
          if (psc) this.hostEffectSeen = performance.now();
          this.beginSharedEffect(name, localWall, 'joint', psc);
        },
        onCancel: (name) => this.cancelEffect(name, 'partner'),
        onFinished: () => this.onPartnerFinished(),
        onResumed: () => this.onPartnerResumed(),
        onBlocked: (reason) => this.onPartnerBlocked(reason),
        onStage: (store) => {
          this.partnerInStore = store;
          this.log.push(performance.now(), { type: 'partner_stage', actor: 'partner', store });
          this.applyVoiceGate();
        },
        onLog: (event) => this.log.push(performance.now(), event),
      });
    }
    this.gate = inbound.sim ? { ok: true } : evaluateGate(readEnv());
  }

  mount(root: HTMLElement): void {
    root.innerHTML = '';
    const viewport = document.createElement('div');
    viewport.className = 'viewport';
    const slot = document.createElement('div');
    slot.className = 'slot';
    const stage = document.createElement('div');
    stage.className = 'stage';
    for (const [key, value] of Object.entries(this.config.brand.colors)) stage.style.setProperty(`--${key}`, value);
    slot.append(stage);
    viewport.append(slot);
    root.append(viewport);
    this.shell = { viewport, slot, stage };
    if (this.inbound.debug) {
      const panel = document.createElement('aside');
      panel.className = 'debug-live';
      panel.dataset.debugLive = '1';
      panel.innerHTML = `<p data-debug-status></p><p data-debug-offset></p><p data-debug-last></p><p data-debug-audio></p><p data-debug-levels></p><p data-debug-rtc></p><p data-debug-aec></p><p data-debug-attempt></p>${this.debugVoiceHtml()}`;
      document.body.classList.add('debug-audio');
      viewport.appendChild(panel);
    }
    if (this.inbound.researcher) {
      // Researcher-only test hook for live rooms (the camera cannot be scripted).
      (window as unknown as { __live?: unknown }).__live = {
        emoji: (code: string) => this.sendEmoji(code),
        effect: (name: EffectName) => this.selectEffect(name),
        diag: () => ({ ...(this.link?.diagnostics ?? {}), status: this.liveStatus.state, partnerPid: this.partnerPid }),
        events: () => this.log.events,
      };
    }
    if (this.inbound.sim) {
      (window as unknown as { __study4?: { setHand: (hand: { rawX: number; rawY: number; pinch: number } | null) => void; partnerGesture: (gesture: GestureName) => void; partnerSelect: (name: EffectName) => void; events: () => { type: string; name?: string; source?: string }[]; shareFrame: () => string } }).__study4 = {
        setHand: (hand) => this.setSimHand(hand),
        partnerGesture: (gesture) => this.handleGesture({ gesture, actor: 'partner', hand: 'both', x: 0.7, y: 0.3 }),
        partnerSelect: (name: EffectName) => this.applyEffectInput({ type: 'select', name, actor: 'partner' }),
        events: () => this.log.events,
        shareFrame: () => this.shareCanvas?.toDataURL('image/png') ?? '',
      };
    }
    this.fit();
    window.addEventListener('resize', this.onResize);
    window.addEventListener('keydown', this.onKey);
    viewport.addEventListener('click', this.onClick);
    viewport.addEventListener('change', this.onChange);
    window.addEventListener('popstate', this.onPop);
    window.addEventListener('pagehide', this.onLeavePage);
    history.pushState({ study4: 1 }, '');
    document.title = this.config.brand.name;
    this.log.push(performance.now(), { type: 'session_start', actor: 'system', cond: this.plan.code, pid: this.pid });
  }

  start(): void {
    if (!isValidPid(this.pid)) {
      const message = this.inbound.pid ? this.config.copy.invalidPid : this.config.copy.missingPid;
      this.renderBlocked('other', message);
      return;
    }
    const saved = readDone(this.pid, this.plan.code);
    if (saved?.reason === 'no_tryon') {
      this.renderBlocked('no_tryon', this.noTryOnMessage());
      return;
    }
    if (saved?.status === 'complete') {
      this.renderResume(saved);
      return;
    }
    if (!this.gate.ok) {
      this.log.push(performance.now(), { type: 'gate_fail', actor: 'system', reason: this.gate.reason });
      this.renderBlocked(this.gate.reason, this.gateMessage(this.gate.reason));
      return;
    }
    if (!this.plan.runnable) {
      const reason: BlockReason = this.plan.block === 'bad_cond' ? 'bad_cond' : 'other';
      this.log.push(performance.now(), { type: 'gate_fail', actor: 'system', reason, detail: this.plan.block });
      const message = this.plan.block === 'psc_disabled' ? this.config.copy.pscDisabled : this.config.copy.badCond;
      this.renderBlocked(reason, message);
      return;
    }
    const partnerMode = this.link || (this.plan.participation === 'joint' && this.inbound.partnerMode === 'live') ? 'live' : this.partner.kind === 'scripted' ? 'scripted' : 'none';
    this.log.push(performance.now(), {
      type: 'partner_mode',
      actor: 'system',
      partner_mode: partnerMode,
      room: this.inbound.room,
    });
    if (this.plan.participation === 'joint' && this.inbound.partnerMode === 'live' && !this.inbound.room) {
      this.liveStatus = { state: 'error', message: 'This live link needs a room code of 4 to 12 letters or numbers.' };
    }
    this.link?.start();
    if (this.liveAudio) window.addEventListener('pointerdown', this.onVoiceGesture, true);
    if (this.inbound.goCamera) {
      // The start page took the Prolific ID and asked for the camera already: go straight to the camera check.
      // go=camera leaves the address so a reload or a copied link does not skip the start page.
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('go');
        window.history.replaceState(null, '', url.toString());
      } catch { /* address stays */ }
      void this.allowCamera();
      return;
    }
    this.renderConsent();
  }

  destroy(): void {
    this.destroyed = true;
    this.looping = false;
    cancelAnimationFrame(this.loopRaf);
    window.clearTimeout(this.storeTimer);
    window.clearTimeout(this.helpTimer);
    window.clearTimeout(this.skipTimer);
    window.clearTimeout(this.webcamTimer);
    for (const timer of this.reactiveTimers.values()) window.clearTimeout(timer);
    this.tracker.close();
    this.stopCamera();
    window.clearInterval(this.voiceTimer);
    window.clearInterval(this.rtcTimer);
    this.localMeter.close();
    this.remoteMeter.close();
    if (this.meterCtx && this.meterCtx.state !== 'closed') void this.meterCtx.close().catch(() => undefined);
    window.clearInterval(this.audioWatch);
    window.removeEventListener('pointerdown', this.onVoiceGesture, true);
    this.partnerAudio?.remove();
    this.link?.stop();
    window.removeEventListener('resize', this.onResize);
    window.removeEventListener('keydown', this.onKey);
    window.removeEventListener('popstate', this.onPop);
  }

  private fit = (): void => {
    const scale = Math.min(window.innerWidth / 1280, window.innerHeight / 720);
    this.shell.slot.style.width = `${1280 * scale}px`;
    this.shell.slot.style.height = `${720 * scale}px`;
    this.shell.stage.style.transform = `scale(${scale})`;
  };

  private onResize = (): void => {
    this.fit();
    if (this.phase !== 'store') return;
    const blocked = window.innerWidth < this.config.session.viewportMinWidth || window.innerHeight < this.config.session.viewportMinHeight;
    if (blocked !== this.viewportBlocked) {
      this.viewportBlocked = blocked;
      this.log.push(performance.now(), {
        type: blocked ? 'viewport_blocked' : 'viewport_ok',
        actor: 'system',
        size: [window.innerWidth, window.innerHeight],
      });
      this.syncStore();
    }
  };

  private onPop = (): void => {
    history.pushState({ study4: 1 }, '');
    if (this.completed) this.renderResume(readDone(this.pid, this.plan.code));
  };

  private onKey = (event: KeyboardEvent): void => {
    if (event.key === 'Enter' && (event.target as HTMLElement | null)?.id === 'room-input') {
      event.preventDefault();
      this.joinRoomFromInput();
      return;
    }
    if (event.key === 'Enter' && (event.target as HTMLElement | null)?.id === 'clip-email') {
      event.preventDefault();
      void this.sendClips();
      return;
    }
    // Ctrl+S (Cmd+S on a Mac) skips the tutorial video, for testing. Logged, and tutok stays 0.
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 's' && this.phase === 'tutorial_video') {
      event.preventDefault();
      this.q<HTMLVideoElement>('[data-tutorial-video]')?.pause();
      this.log.push(performance.now(), { type: 'tutorial_video_skipped', actor: 'participant' });
      this.finishVideoTutorial();
      return;
    }
    if (!this.inbound.sim) return;
    if (this.phase !== 'tutorial' && this.phase !== 'store') return;
    if (this.phase === 'store' && this.viewportBlocked) return;
    const map: Record<string, () => void> = {
      ArrowLeft: () => this.inject({ gesture: 'swipe', direction: 'prev' }),
      ArrowRight: () => this.inject({ gesture: 'swipe', direction: 'next' }),
      KeyP: () => this.inject({ gesture: 'pinch' }),
      KeyU: () => this.inject({ gesture: 'one_hand', hand: 'left' }),
      KeyI: () => this.inject({ gesture: 'one_hand', hand: 'right' }),
      KeyB: () => this.inject({ gesture: 'two_hands' }),
      KeyS: () => this.inject({ gesture: 'pinch', target: { kind: 'stage' } }),
      KeyM: () => this.markClip(),
      KeyE: () => { if (this.inbound.researcher) this.endStore('researcher'); },
      Digit1: () => this.sendEmoji(this.config.session.emoji[0]),
      Digit2: () => this.sendEmoji(this.config.session.emoji[1]),
      Digit3: () => this.sendEmoji(this.config.session.emoji[2]),
      Digit4: () => this.sendEmoji(this.config.session.emoji[3]),
    };
    const run = map[event.code];
    if (!run) return;
    event.preventDefault();
    run();
  };

  private onChange = (event: Event): void => {
    const select = event.target instanceof HTMLSelectElement ? event.target : null;
    if (select?.dataset.micDevice != null) void this.switchMic(select.value);
  };

  private onClick = (event: MouseEvent): void => {
    // Resume in this click. A context created after await getUserMedia stays suspended and the bar reads zero.
    if (this.liveAudio) this.primeMeter();
    const target = event.target as HTMLElement | null;
    if (!target) return;
    this.maybeMouseHint(event, target);
    const button = target.closest('button');
    const id = button?.id;
    if (id === 'join-room') { this.joinRoomFromInput(); return; }
    if (id === 'allow') void this.allowCamera();
    else if (id === 'leave') void this.handoff('incomplete', 'abandoned');
    else if (id === 'return-blocked') void this.handoff('blocked', this.blockReason ?? 'other');
    else if (id === 'webcam-next' && (this.webcamPassed || (button != null && !button.disabled))) {
      this.leaveWebcam();
    } else if (id === 'tutorial-video-replay') this.replayTutorialVideo();
    else if (id === 'tutorial-video-next' && button != null && !button.disabled) this.finishVideoTutorial();
    else if (id === 'tutorial-next') this.finishTutorial();
    else if (id === 'tutorial-skip') this.finishTutorial();
    else if (id === 'enter-store' && !this.storeDoorLocked()) {
      // Enter is the gesture that starts partner audio. There is no separate voice check.
      this.joinVoice();
      this.playPartnerVoice();
      this.startStore();
    }
    else if (button?.dataset.hearPartner === 'yes' || button?.dataset.hearPartner === 'no') this.playPartnerVoice();
    else if (button?.dataset.partnerVoice != null) this.playPartnerVoice();
    else if (id === 'clip-btn') this.markClip();
    else if (id === 'confirm-clips') void this.finishClips();
    else if (id === 'download-log') this.downloadLog(false);
    else if (id === 'continue-survey' && this.handoffUrl) location.replace(this.handoffUrl);
    else if (id === 'end-store') this.endStore('researcher');
    else if (button?.dataset.copyLink) void this.copyShareLink(button);
    // Emoji and effects work by hand pinch only, like the sunglasses and hats (applyHands calls sendEmoji and
    // selectEffect directly). A mouse click or keyboard press on them does nothing, except in simulation mode,
    // where the camera is off and the sim branch below handles them.
    else if (button?.dataset.emoji) { if (this.inbound.sim) this.sendEmoji(button.dataset.emoji); }
    else if (button?.dataset.remove === 'sunglasses' || button?.dataset.remove === 'hats') this.removeWorn(button.dataset.remove, 'chip');
    else if (button?.dataset.mic != null) this.toggleMic();
    else if (id === 'finish-store') this.askFinishStore();
    else if (id === 'finish-confirm') this.confirmFinishStore(event.isTrusted);
    else if (id === 'finish-cancel') this.cancelFinishStore();
    else if (id === 'cart-back') {
      this.joinVoice();
      this.playPartnerVoice();
      this.backToStore();
    }
    else if (id === 'cart-buy') this.finishCart('buy');
    else if (id === 'cart-skip') this.finishCart('skip');
    else if (button?.dataset.cartSwatch) this.pickCartColor(button.dataset.cartSwatch);
    else if (button?.dataset.cartStep) this.stepCartLine(button.dataset.cartStep, 'click');
    else if (!button && this.phase === 'cart' && target.closest<HTMLElement>('[data-cart-product]')) {
      const card = target.closest<HTMLElement>('[data-cart-product]');
      if (card?.dataset.cartProduct) this.addToCart(card.dataset.cartProduct, 'click');
    }
    else if (button?.dataset.discard != null) this.discardClip(Number(button.dataset.discard));
    else if (button?.dataset.save != null) this.saveClip(Number(button.dataset.save));
    else if (button?.dataset.pick != null) this.togglePick(Number(button.dataset.pick));
    else if (id === 'send-clips') void this.sendClips();
    else if (button?.dataset.suggestion) this.saveSuggestion(button.dataset.suggestion);
    else if (button?.dataset.restart === '1') this.restart();
    else if (this.inbound.sim && (this.phase === 'store' || this.phase === 'tutorial') && !(this.phase === 'store' && this.viewportBlocked)) {
      const effect = target.closest<HTMLElement>('[data-effect]');
      if (effect?.dataset.effect) {
        this.selectEffect(effect.dataset.effect as EffectName);
        return;
      }
      const item = target.closest<HTMLElement>('[data-item-id]');
      if (item?.dataset.itemId) {
        this.inject({ gesture: 'pinch', itemId: item.dataset.itemId });
        return;
      }
      if (target.closest('[data-target="stage"]')) this.inject({ gesture: 'pinch', target: { kind: 'stage' } });
    }
    if ((target as HTMLInputElement).dataset?.landmarks != null || target.closest('[data-landmarks-toggle]')) {
      const input = this.q<HTMLInputElement>('[data-landmarks-toggle]');
      this.showLandmarks = !!input?.checked;
    }
  };

  private inject(partial: Partial<GestureEvent> & { gesture: GestureName }): void {
    const gesture: GestureEvent = {
      gesture: partial.gesture,
      actor: 'participant',
      hand: partial.hand ?? (partial.gesture === 'two_hands' ? 'both' : 'right'),
      x: partial.x ?? 0.55,
      y: partial.y ?? 0.42,
      direction: partial.direction,
      target: partial.target,
      itemId: partial.itemId,
    };
    if (this.phase === 'tutorial') {
      if (this.config.copy.tutorialSteps[this.tutorialIndex]?.gesture === 'effect') {
        this.applyEffectInput({ type: 'gesture', gesture: gesture.gesture, actor: 'participant' });
      }
      this.noteTutorial(gesture.gesture, gesture.hand);
    } else this.handleGesture(gesture);
  }

  private renderConsent(): void {
    this.setPhase('consent');
    const leave = this.inbound.returnUrl ? `<button type="button" class="ghost" id="leave">${esc(this.config.copy.leave)}</button>` : '';
    const sim = this.inbound.sim ? `<p class="note">${esc(bi('Simulation mode: the camera stays off.'))}</p>` : '';
    const wide = this.plan.participation === 'joint' && this.liveCopy ? ' wide' : '';
    this.shell.stage.innerHTML = this.frame(`
      <section class="card consent${wide}">
        <div class="consent-main">
          ${this.brandLockup()}
          <h1>${esc(this.inbound.entry ? `Welcome to ${this.config.brand.name}` : this.config.copy.consentHeading)}</h1>
          <p>${esc(this.consentText())}</p>
          <p class="consent-next">${esc(this.config.copy.consentNext)}</p>
          <ol class="consent-steps">${stepsWithHandNotMouse(this.config.copy.consentSteps, this.config.copy.handNotMouse, [this.plan.code]).map((step) => `<li>${esc(step)}</li>`).join('')}</ol>
        </div>
        <div class="consent-side">
          ${this.connectIdBox()}
          ${this.invitedFriend() ? this.friendNote() : ''}
          ${this.inbound.entry ? '' : this.liveBanner()}
          ${this.inbound.entry ? '' : this.joinRoomBox()}
          ${sim}
          <p data-mic-permission role="alert" hidden></p>
          <div class="row">${leave}<button type="button" class="primary" id="allow">${esc(this.config.copy.allowCamera)}</button></div>
        </div>
      </section>`);
    this.paintLiveStatus();
  }

  private connectIdBox(): string {
    const label = this.invitedFriend() ? "Your friend's Prolific ID" : 'Your Prolific ID';
    return `<div class="connect-id">
      <label for="connect-id">${esc(bi(label))}</label>
      <input id="connect-id" type="text" autocomplete="off" spellcheck="false" maxlength="64" value="${esc(this.connectId || this.invitedHostId())}" placeholder="Prolific ID">
      <p class="join-hint" data-connect-hint hidden></p>
    </div>`;
  }

  /** Reads and keeps the Prolific ID; false (with a message) when it is empty. */
  private takeConnectId(): boolean {
    const input = this.q<HTMLInputElement>('#connect-id');
    if (!input) return true;
    if (this.inbound.sim && !input.value.trim()) return true;
    const value = input.value.trim();
    if (!value) {
      const hint = this.q('[data-connect-hint]');
      if (hint) { hint.hidden = false; setText(hint, bi(this.invitedFriend() ? "Please enter your friend's Prolific ID first." : 'Please enter your Prolific ID first.')); }
      input.focus();
      return false;
    }
    if (value !== this.connectId) this.log.push(performance.now(), { type: 'connect_id', actor: 'participant', connectId: value });
    this.connectId = value;
    saveConnectId(value);
    return true;
  }

  /** Closing or leaving the page before the survey: one row in the Sheet saying where it stopped. */
  private onLeavePage = (): void => {
    if (this.handedOff || this.dropoutSent || this.inbound.sim) return;
    if (this.lastStep === 'boot' || this.lastStep === 'gate' || this.lastStep === 'resume') return;
    this.dropoutSent = true;
    const lostPartner = this.plan.participation === 'joint' && this.everConnected && this.liveStatus?.state !== 'connected';
    const reason: BlockReason = lostPartner ? 'partner_disconnected' : 'left_page';
    this.log.push(performance.now(), { type: 'page_left', actor: 'participant', step: this.lastStep, reason });
    if (this.lastStep === 'store') {
      const now = performance.now();
      this.frozenStoreMs = Math.round(now - this.storeStartedPerf);
      this.frozenLostMs = Math.round(this.faceClock.total(now));
      this.frozenHandMs = Math.round(this.handClock.total(now));
    }
    this.summary = buildSummary(this.log.events, {
      tutok: this.tutok,
      tutorialMs: this.tutorialMs,
      storeMs: this.frozenStoreMs,
      storeStartedAt: this.storeStartedAt,
      storeEndedAt: this.storeEndedAt,
      trackingLostMs: this.frozenLostMs,
      handLostMs: this.frozenHandMs,
      clipsSaved: this.highlightsSaved(),
    });
    this.sendToSheets(this.summaryParams('incomplete', reason), true);
  };

  private async allowCamera(): Promise<void> {
    if (!this.takeConnectId()) return;
    this.log.push(performance.now(), { type: 'consent_accept', actor: 'participant' });
    this.primeMeter();
    this.onVoiceGesture();
    this.paintLiveStatus();
    if (this.inbound.sim) {
      // Sim: no camera, but the partner still receives the simulated try-on view.
      if (this.link) this.link.setStream(this.noteOutgoing(this.outgoingStream(new MediaStream())));
      this.renderWebcam();
      return;
    }
    const allow = this.q<HTMLButtonElement>('#allow');
    if (allow?.disabled) return;
    if (allow) allow.disabled = true;
    try {
      const video = { facingMode: 'user', width: { ideal: 1280 }, height: { ideal: 720 } };
      // Echo cancellation stays on. Two phones in one room can make it erase the other person's voice.
      const audio = this.liveAudio
        ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true }
        : false;
      this.requestedAudio = audio === false ? null : audio;
      try {
        this.stream = await navigator.mediaDevices.getUserMedia({ audio, video });
      } catch (error) {
        if (!audio) throw error;
        // A camera-only stream cannot start a voice call. Check the camera to
        // distinguish a microphone problem and leave the permission button available.
        const camera = await navigator.mediaDevices.getUserMedia({ audio: false, video });
        camera.getTracks().forEach((track) => track.stop());
        this.log.push(performance.now(), { type: 'mic_off', actor: 'participant', reason: 'denied' });
        const message = this.q('[data-mic-permission]');
        if (message) {
          setText(message, bi('Microphone unavailable. Connect a microphone or allow microphone access in your browser, then try again.'));
          message.hidden = false;
        }
        return;
      }
      this.log.push(performance.now(), { type: 'camera_granted', actor: 'system' });
      if (this.liveAudio && this.stream.getAudioTracks().length > 0) {
        this.micOn = true;
        this.stream.getAudioTracks().forEach((track) => { track.enabled = true; });
        this.log.push(performance.now(), { type: 'mic_on', actor: 'participant' });
      }
      if (this.link) this.link.setStream(this.noteOutgoing(this.outgoingStream(this.stream)));
      this.bindLocalMeter();
      void this.noteInputDevice('grant');
      void this.refreshMicList();
      this.startVoiceWatch();
      this.renderWebcam();
    } catch (error) {
      this.log.push(performance.now(), { type: 'camera_denied', actor: 'system' });
      const missing = error instanceof DOMException && (error.name === 'NotFoundError' || error.name === 'NotReadableError');
      this.stopAtCamera('camera', missing ? this.config.copy.cameraMissing : this.config.copy.cameraDenied);
    } finally {
      if (allow) allow.disabled = false;
    }
  }

  private renderWebcam(): void {
    this.setPhase('webcam');
    this.webcamGate = freshWebcamGate();
    this.webcamPassed = false;
    this.webcamStarted = performance.now();
    this.shell.stage.innerHTML = this.frame(`
      <section class="split">
        <div class="card">
          ${this.brandLockup()}
          <h1>${esc(this.config.copy.webcamHeading)}</h1>
          <p data-face-state>${esc(this.config.copy.lookingForFace)}</p>
          <p class="note">${esc(this.config.copy.lightingHint)}</p>
          ${this.liveBanner()}
          ${this.inbound.entry
            ? `<p class="loading-line" data-webcam-wait>${esc(this.webcamWaitText())}</p>`
            : `<button type="button" class="primary" id="webcam-next" disabled>${esc(this.config.copy.continue)}</button>`}
        </div>
        <div class="mirror preview">${this.mirrorHtml()}</div>
      </section>`);
    this.paintLiveStatus();
    this.attachPreview();
    if (!this.inbound.sim && this.video && this.stream) {
      this.attachCameraPreview();
      void this.video.play();
      void this.ensureTracker()
        .then(() => {
          if (this.video && this.phase === 'webcam') this.tracker.start(this.video, (frame) => this.onTrack(frame));
        })
        .catch(() => {
          this.log.push(performance.now(), { type: 'error', actor: 'system', message: 'model_load_failed' });
          this.renderBlocked('other', this.config.copy.modelsFailed);
        });
    }
    window.clearTimeout(this.webcamTimer);
    if (this.inbound.faceFallback) {
      // Researcher test runs with a fake camera (no face): Continue opens after webcamFallbackMs.
      this.webcamTimer = window.setTimeout(() => {
        if (this.phase === 'webcam') this.noteFace(false, performance.now());
      }, this.config.session.webcamFallbackMs);
    } else {
      // No steady face within the time limit: the study stops here.
      this.webcamTimer = window.setTimeout(() => {
        if (this.phase === 'webcam' && !this.webcamPassed) this.stopNoFace();
      }, this.config.session.webcamTimeoutMs ?? 60000);
    }
    this.startLoop();
  }

  private noteFace(ok: boolean, now: number): void {
    const before = this.webcamGate.passed;
    const wasFallback = this.webcamGate.fallback;
    const advanced = advanceWebcamGate(
      this.webcamGate,
      ok,
      now,
      this.webcamStarted,
      this.inbound.stableMs ?? this.config.session.webcamStableMs,
      this.inbound.faceFallback ? this.config.session.webcamFallbackMs : null,
      this.config.session.webcamGapMs,
    );
    this.webcamGate = advanced.gate;
    this.webcamPassed = advanced.gate.passed;
    if (advanced.gate.passed && !before) {
      const ms = Math.round(now - this.webcamStarted);
      if (advanced.gate.fallback) {
        this.log.push(now, { type: 'webcam_check_fallback', actor: 'system', ms });
      } else {
        this.log.push(now, { type: 'webcam_check_pass', actor: 'system', ms });
      }
    } else if (advanced.gate.passed && wasFallback && !advanced.gate.fallback) {
      this.log.push(now, { type: 'webcam_check_pass', actor: 'system', ms: Math.round(now - this.webcamStarted) });
    }
    const state = this.q('[data-face-state]');
    const button = this.q<HTMLButtonElement>('#webcam-next');
    if (state) {
      const copy = this.config.copy;
      setText(state, advanced.status === 'detected'
        ? copy.faceDetected
        : advanced.status === 'fallback'
          ? copy.webcamFallback
          : advanced.status === 'holding'
            ? copy.webcamHolding
            : copy.lookingForFace);
    }
    if (button) button.disabled = !advanced.gate.passed;
    this.autoLeaveWebcam();
  }

  /**
   * From the shared start page there is no Continue button: the page moves on by itself once a face is found
   * (and, in a two-person room, once the friend has joined, so the room link stays on screen until then).
   */
  private autoLeaveWebcam(): void {
    if (!this.inbound.entry || this.phase !== 'webcam') return;
    const wait = this.q('[data-webcam-wait]');
    if (wait) setText(wait, this.webcamWaitText());
    if (!this.webcamPassed || this.waitingForFriend()) return;
    this.leaveWebcam();
  }

  private waitingForFriend(): boolean {
    return this.plan.participation === 'joint' && !!this.liveCopy && this.liveStatus.state !== 'connected';
  }

  private webcamWaitText(): string {
    if (!this.webcamPassed) return bi('Checking your camera. This page moves on by itself once your face is found.');
    if (this.waitingForFriend()) return bi('Your camera is ready. Waiting for your friend to join with the room link…');
    return bi('Your camera is ready. Starting…');
  }

  private leaveWebcam(): void {
    if (this.config.session.tutorialMode === 'video') this.renderVideoTutorial();
    else this.renderTutorial();
  }

  /**
   * The friend who opened a room link from the shared duo link (duo.html). The friend has no Prolific ID of
   * their own and types the host's. The host's own page carries the Prolific ID in the link; the friend's does not.
   */
  private invitedFriend(): boolean {
    if (!this.inbound.entry || this.plan.participation !== 'joint' || !this.liveCopy) return false;
    try {
      const q = new URLSearchParams(location.search);
      return !(q.get('participantId') || q.get('connectid') || q.get('workerId'));
    } catch {
      return true;
    }
  }

  /** The host's Prolific ID that came with the friend's room link (hostid), for the friend's box. */
  private invitedHostId(): string {
    if (!this.invitedFriend()) return '';
    try {
      const id = (new URLSearchParams(location.search).get('hostid') ?? '').trim();
      return id && !/^\{.*\}$|%|\s/.test(id) ? id.slice(0, 64) : '';
    } catch {
      return '';
    }
  }

  /** H for the host, G for the invited friend (two-person rooms); nothing for one person. */
  private pairRole(): 'H' | 'G' | undefined {
    if (this.plan.participation !== 'joint') return undefined;
    if (this.invitedFriend()) return 'G';
    if (this.inbound.entry) return 'H';
    const seat = this.liveRole ?? this.link?.currentRole ?? null;
    return seat === 'guest' ? 'G' : seat === 'host' ? 'H' : undefined;
  }

  /** Start page only: who the friend is and how they join. */
  private friendNote(): string {
    if (this.plan.participation !== 'joint' || !this.liveCopy) return '';
    const text = this.invitedHostId()
      ? "Your friend invited you to this room. You do not need a Prolific account. Your friend's Prolific ID is already filled in below, so just allow the camera."
      : 'Your friend invited you to this room. You do not need a Prolific account. Enter the Prolific ID of the friend who invited you (ask them for it), then allow the camera.';
    return `<p class="note">${esc(bi(text))}</p>`;
  }

  /** The camera worked, but no steady face was seen in time. */
  private stopNoFace(): void {
    const ms = Math.round(performance.now() - this.webcamStarted);
    this.log.push(performance.now(), { type: 'webcam_check_timeout', actor: 'system', ms });
    this.stopAtCamera('no_face', this.config.copy.noFace);
  }

  /** The partner was stopped at the camera check, so this person cannot do the joint study either. */
  private onPartnerBlocked(reason: 'camera' | 'no_face'): void {
    this.log.push(performance.now(), { type: 'partner_blocked', actor: 'partner', reason });
    if (this.cameraStop || this.handedOff) return;
    // Both have to pass the camera check before the store opens, so this cannot come later; ignore it there anyway.
    if (this.phase === 'store' || this.phase === 'cart' || this.phase === 'clips' || this.phase === 'handoff') return;
    this.stopAtCamera('partner_blocked', this.config.copy.partnerBlocked);
  }

  /**
   * Stops the study at the camera check: camera off, the "Cannot continue" page, and in a joint room the partner
   * is told so they are not left waiting. No face and a stopped partner also write their row to the Sheet now.
   */
  private stopAtCamera(reason: 'camera' | 'no_face' | 'partner_blocked', message: string): void {
    if (this.cameraStop || this.handedOff) return;
    this.cameraStop = reason;
    window.clearTimeout(this.webcamTimer);
    this.looping = false;
    this.tracker.stop();
    this.stopCamera();
    if (reason !== 'camera') {
      this.setPhase('handoff');
      this.summary = buildSummary(this.log.events, {
        tutok: this.tutok,
        tutorialMs: this.tutorialMs,
        storeMs: this.frozenStoreMs,
        storeStartedAt: this.storeStartedAt,
        storeEndedAt: this.storeEndedAt,
        trackingLostMs: this.frozenLostMs,
        handLostMs: this.frozenHandMs,
        clipsSaved: this.highlightsSaved(),
      });
      if (!this.inbound.sim && !this.dropoutSent) {
        this.dropoutSent = true;
        this.sendToSheets(this.summaryParams('blocked', reason));
      }
    }
    if (reason === 'partner_blocked') this.link?.stop();
    else if (this.link) {
      try { this.link.sendBlocked(reason); } catch { /* Sent again when the partner connects. */ }
    }
    this.renderBlocked(reason, message);
  }

  private renderTutorial(): void {
    this.setPhase('tutorial');
    this.tutorialStarted = performance.now();
    this.tutorialIndex = 0;
    this.tutorialOk = [false, false, false, false];
    this.helpVisible = false;
    this.skipVisible = false;
    this.practiceState = createStoreState();
    this.practiceState.focus = 'sunglasses';
    this.log.push(this.tutorialStarted, { type: 'tutorial_start', actor: 'system' });
    this.mountChrome('practice');
    this.renderTutorialStep(false);
    this.log.push(performance.now(), {
      type: 'tutorial_step',
      actor: 'system',
      gesture: this.config.copy.tutorialSteps[0]?.gesture,
    });
    window.clearTimeout(this.helpTimer);
    window.clearTimeout(this.skipTimer);
    this.helpTimer = window.setTimeout(() => {
      this.helpVisible = this.tutorialIndex < this.config.copy.tutorialSteps.length;
      this.renderTutorialStep(false);
    }, this.config.session.tutorialHelpMs);
    this.skipTimer = window.setTimeout(() => {
      this.skipVisible = this.tutorialIndex < this.config.copy.tutorialSteps.length;
      this.renderTutorialStep(false);
    }, this.config.session.tutorialSkipMs);
    if (!this.inbound.sim && this.video) this.tracker.start(this.video, (frame) => this.onTrack(frame));
    this.startLoop();
  }

  /** Video tutorial: one watch-through of the gesture video, then Continue. No seeking, replay allowed. */
  private renderVideoTutorial(): void {
    this.setPhase('tutorial_video');
    this.tutorialStarted = performance.now();
    this.tutok = false;
    this.log.push(this.tutorialStarted, { type: 'tutorial_start', actor: 'system', mode: 'video' });
    const copy = this.config.copy;
    const joint = this.plan.participation === 'joint';
    // English-only joint sites (JH-EN, JL) get the English joint video, which has the hold cue built in.
    const jointEn = joint && isEnglishOnly();
    const jointFile = jointEn ? this.config.session.tutorialVideoJointEn : this.config.session.tutorialVideoJoint;
    const file = (joint ? jointFile : undefined) ?? this.config.session.tutorialVideo ?? 'assets/tutorial/gesture_tutorial_individual.mp4';
    const src = assetUrl(file);
    this.shell.stage.innerHTML = this.frame(`
      <section class="card wide tutorial-video">
        ${this.brandLockup()}
        <div class="tutorial-side">
          <h1>${esc(copy.tutorialVideoTitle)}</h1>
          <p>${esc(copy.tutorialVideoBody)}</p>
          <p class="note" data-tutorial-video-note>${esc(copy.tutorialVideoWait)}</p>
          <div class="tutorial-actions">
            <button type="button" class="primary" id="tutorial-video-next" disabled>${esc(copy.continue)}</button>
            <button type="button" class="ghost" id="tutorial-video-replay" hidden>${esc(copy.tutorialVideoReplay)}</button>
          </div>
        </div>
        <div class="tutorial-media">
          <video data-tutorial-video src="${esc(src)}" playsinline muted autoplay disablepictureinpicture></video>
          <p class="hold-cue" data-hold-cue hidden>${esc(bi('Hold your hand up for 1 second'))}</p>
        </div>
      </section>`);
    const video = this.q<HTMLVideoElement>('[data-tutorial-video]');
    if (!video) return;
    const cues = this.config.session.tutorialHoldCue?.[jointEn ? 'jointEn' : joint ? 'joint' : 'individual'];
    const cue = this.q<HTMLElement>('[data-hold-cue]');
    const paintCue = () => {
      if (!cue) return;
      const on = cueActive(cues, video.currentTime);
      cue.hidden = !on;
      if (!on || !video.videoWidth || !video.videoHeight) return;
      // Sit just above the video's own caption band (the bottom 18% of the picture), wherever object-fit puts the picture.
      const w = video.offsetWidth;
      const h = video.offsetHeight;
      const fit = Math.min(w / video.videoWidth, h / video.videoHeight);
      const pictureH = video.videoHeight * fit;
      cue.style.bottom = `${Math.round((h - pictureH) / 2 + pictureH * 0.21)}px`;
    };
    video.addEventListener('timeupdate', paintCue);
    video.addEventListener('seeked', paintCue);
    video.addEventListener('ended', () => { if (cue) cue.hidden = true; });
    let furthest = 0;
    video.addEventListener('timeupdate', () => {
      // No skipping ahead: jumping past the furthest point watched snaps back.
      if (video.currentTime > furthest + 1.5) video.currentTime = furthest;
      else furthest = Math.max(furthest, video.currentTime);
    });
    video.addEventListener('ended', () => {
      this.tutok = true;
      this.log.push(performance.now(), { type: 'tutorial_video_ended', actor: 'participant' });
      const next = this.q<HTMLButtonElement>('#tutorial-video-next');
      const replay = this.q<HTMLButtonElement>('#tutorial-video-replay');
      const note = this.q<HTMLElement>('[data-tutorial-video-note]');
      if (next) next.disabled = false;
      if (replay) replay.hidden = false;
      if (note) note.hidden = true;
    });
    void video.play().catch(() => {
      video.controls = true;
    });
  }

  private replayTutorialVideo(): void {
    const video = this.q<HTMLVideoElement>('[data-tutorial-video]');
    if (!video) return;
    this.log.push(performance.now(), { type: 'tutorial_video_replay', actor: 'participant' });
    video.currentTime = 0;
    void video.play();
  }

  private finishVideoTutorial(): void {
    this.tutorialMs = Math.round(performance.now() - this.tutorialStarted);
    this.log.push(performance.now(), { type: 'tutorial_complete', actor: 'system', tutok: this.tutok, mode: 'video' });
    this.renderInterstitial();
  }

  private renderTutorialStep(justSucceeded: boolean): void {
    const steps = this.config.copy.tutorialSteps;
    const done = this.tutorialIndex >= steps.length;
    const step = steps[Math.min(this.tutorialIndex, steps.length - 1)];
    const title = this.q('[data-step-title]');
    const body = this.q('[data-step-body]');
    const dots = this.q('[data-dots]');
    const check = this.q('[data-check]');
    const help = this.q('[data-help]');
    const next = this.q<HTMLButtonElement>('#tutorial-next');
    const skip = this.q<HTMLButtonElement>('#tutorial-skip');
    if (title && step) setText(title, done ? this.config.copy.enterStore : step.title);
    if (body && step) {
      let text = done ? this.config.copy.interstitial : step.body;
      if (!done && step.gesture === 'effect') {
        text = this.plan.participation === 'individual'
          ? bi('Pinch Spotlight to start it.')
          : bi('Pinch Spotlight. Your partner pinches it too, within four seconds.');
      }
      setText(body, text);
    }
    if (dots) {
      dots.innerHTML = steps
        .map((_, index) => `<i class="${index < this.tutorialIndex ? 'on' : ''}"></i>`)
        .join('');
    }
    if (check) check.hidden = !justSucceeded;
    if (help) help.hidden = !(this.helpVisible && !done);
    if (next) next.disabled = !done;
    if (skip) skip.hidden = !(this.skipVisible && !done);
  }

  private noteTutorial(gesture: GestureName | 'effect', hand?: GestureEvent['hand']): void {
    const step = this.config.copy.tutorialSteps[this.tutorialIndex];
    const catalog = this.config.catalog;
    // Color and lighting respond on every raise at any tutorial step; only the matching step counts as practiced.
    if (!step || step.gesture !== gesture) {
      // On the effect step a raise is the effect's confirm, not a color/light change.
      if (step?.gesture === 'effect') return;
      if (gesture === 'one_hand') this.practiceColor(hand);
      if (gesture === 'two_hands') applyIntent(this.practiceState, lightingIntent(this.practiceState, this.config.session), catalog);
      if (gesture === 'swipe') applyIntent(this.practiceState, browseIntent(this.practiceState, catalog, this.practiceState.focus, 'next'), catalog);
      return;
    }
    if (gesture === 'swipe') {
      applyIntent(this.practiceState, browseIntent(this.practiceState, catalog, this.practiceState.focus, 'next'), catalog);
    }
    if (gesture === 'pinch') {
      if (!this.suppressPinchFallback) {
        const id = selectedId(this.practiceState, catalog, this.practiceState.focus);
        applyIntent(this.practiceState, pinchIntent(this.practiceState, catalog, id), catalog);
      }
      this.suppressPinchFallback = false;
    }
    if (gesture === 'one_hand') this.practiceColor(hand);
    if (gesture === 'two_hands') applyIntent(this.practiceState, lightingIntent(this.practiceState, this.config.session), catalog);
    this.tutorialOk[this.tutorialIndex] = true;
    this.log.push(performance.now(), { type: 'tutorial_gesture_ok', actor: 'participant', gesture });
    this.tutorialIndex += 1;
    if (this.tutorialIndex < this.config.copy.tutorialSteps.length) {
      this.log.push(performance.now(), {
        type: 'tutorial_step',
        actor: 'system',
        gesture: this.config.copy.tutorialSteps[this.tutorialIndex].gesture,
      });
    }
    this.tutok = this.tutorialOk.every(Boolean);
    this.renderTutorialStep(true);
  }

  /** Left hand colors the sunglasses, right hand colors the hat. Practice puts one on if that rail is empty. */
  private practiceColor(hand?: GestureEvent['hand']): void {
    const catalog = this.config.catalog;
    const rail = railForHand(hand);
    if (!this.practiceState.worn[rail]) {
      const id = selectedId(this.practiceState, catalog, rail);
      applyIntent(this.practiceState, pinchIntent(this.practiceState, catalog, id), catalog);
    }
    const color = colorIntentForRail(this.practiceState, catalog, rail);
    if (!color.noop) {
      applyIntent(this.practiceState, color, catalog);
      this.logColor(color.itemId ?? '', color.from ?? '', color.to ?? '', 'raise_hand');
    }
  }

  private finishTutorial(): void {
    if (this.tutorialIndex < this.config.copy.tutorialSteps.length && !this.skipVisible) return;
    this.tutok = this.tutorialOk.every(Boolean);
    this.tutorialMs = Math.round(performance.now() - this.tutorialStarted);
    window.clearTimeout(this.helpTimer);
    window.clearTimeout(this.skipTimer);
    this.log.push(performance.now(), { type: 'tutorial_complete', actor: 'system', tutok: this.tutok });
    this.renderInterstitial();
  }

  private renderInterstitial(): void {
    this.setPhase('interstitial');
    const partner = this.plan.participation === 'individual' ? '' : `<p>${esc(this.config.copy.interstitialPartner)}</p>`;
    // A joint store opens only when the partner is connected, so both people shop at the same time.
    const waiting = this.mustWaitForPartner();
    const locked = this.storeDoorLocked();
    const room = this.inbound.room ? `<p class="room-code" data-room-code></p>` : '';
    this.shell.stage.innerHTML = this.frame(`
      <section class="card">
        ${this.brandLockup()}
        <h1>${esc(this.config.copy.interstitial)}</h1>
        ${partner}
        <p class="wait-partner" data-wait-partner ${waiting ? '' : 'hidden'}>${esc(bi('Waiting for your partner…'))}</p>
        ${room}
        ${this.liveBanner(false)}
        <button type="button" class="primary" id="enter-store" ${locked ? 'disabled' : ''}>${esc(this.config.copy.enterStore)}</button>
      </section>`);
    if (waiting) this.log.push(performance.now(), { type: 'wait_partner_start', actor: 'system' });
    else if (!locked) this.armInterstitialTimer();
    this.paintLiveStatus();
    this.paintMicPicker();
  }

  private interstitialTimerArmed = false;

  private armInterstitialTimer(): void {
    if (this.interstitialTimerArmed) return;
    this.interstitialTimerArmed = true;
    window.setTimeout(() => {
      if (this.phase === 'interstitial') this.startStore();
    }, this.config.session.interstitialMs);
  }

  private mustWaitForPartner(): boolean {
    return !!this.link && this.plan.participation === 'joint' && !this.partnerMediaUp();
  }

  /** Hear partner stays hidden until the call's media is up, not merely while signaling. */
  private partnerMediaUp(): boolean {
    return !!this.link && this.link.mediaUp;
  }

  /** The store opens once the partner's media is up. There is no separate voice questionnaire. */
  private storeDoorLocked(): boolean {
    return this.mustWaitForPartner();
  }

  /** Called on every live status change: opens the store door once the partner is connected. */
  private updatePartnerWait(): void {
    if (this.phase !== 'interstitial') return;
    const waiting = this.mustWaitForPartner();
    const note = this.q('[data-wait-partner]');
    const hear = this.shell.viewport.querySelector<HTMLElement>('[data-hear-block]');
    const remote = this.shell.viewport.querySelector<HTMLElement>('[data-remote-meter]');
    const button = this.q<HTMLButtonElement>('#enter-store');
    if (note) note.hidden = !waiting;
    if (hear) hear.hidden = waiting;
    if (remote) remote.hidden = waiting;
    if (button) button.disabled = this.storeDoorLocked();
    if (!this.storeDoorLocked()) {
      this.log.push(performance.now(), { type: 'wait_partner_end', actor: 'system' });
      this.armInterstitialTimer();
    }
  }

  private startStore(): void {
    if (this.phase === 'store') return;
    this.setPhase('store');
    this.storeState = createStoreState();
    this.promptCursor = 0;
    this.pending = [];
    this.swallowPinch = false;
    this.mountChrome('store');
    this.storeStartedPerf = performance.now();
    this.storeStartedAt = isoWithOffset();
    const duration = this.inbound.storeMs ?? this.config.session.storeDurationMs;
    this.storeEndAt = this.storeStartedPerf + duration;
    this.log.setPhase('store', this.storeStartedPerf);
    this.log.push(this.storeStartedPerf, { type: 'store_start', actor: 'system' });
    this.updatePrompts(0);
    this.partner.start(this.storeStartedPerf);
    this.startClipRecorder(false);
    if (!this.inbound.sim && this.video) this.tracker.start(this.video, (frame) => this.onTrack(frame));
    window.clearTimeout(this.storeTimer);
    this.storeTimer = window.setTimeout(() => this.endStore(), duration);
    // After the minimum time a Finish button lets the participant end the store early.
    this.armFinishButton(Math.min(duration, this.config.session.minStoreMs ?? 0), true);
    this.syncStore();
    this.startLoop();
  }

  /** Keep only video segments that hold a highlight moment (something worn, or an effect). */
  private startClipRecorder(continueSpan: boolean): void {
    // Clips are recorded from a 960-px-wide copy: encoding the full-size picture twice made slower computers lag.
    const canvas = this.canvas() ? this.recordSource() : null;
    if (canvas) this.recorder.start(canvas, this.config.session.clipDurationMs, (start, end) =>
      this.moments.some((moment) => (moment.kind === 'effect' || moment.worn) && moment.perf >= start + 300 && moment.perf <= end - 1500), continueSpan);
  }

  private armFinishButton(delayMs: number, logOffer: boolean): void {
    window.clearTimeout(this.finishTimer);
    this.finishTimer = window.setTimeout(() => {
      const finish = this.q<HTMLButtonElement>('#finish-store');
      if (finish && this.phase === 'store') {
        finish.hidden = false;
        finish.style.zIndex = '40';
        finish.style.pointerEvents = 'auto';
        if (logOffer) this.log.push(performance.now(), { type: 'finish_offered', actor: 'system' });
      }
    }, Math.max(0, delayMs));
  }

  /**
   * End experience in the store asks first (a stray pinch near the button used to end the store at once).
   * The dialog is added only while open, so its buttons are never hit while hidden.
   */
  private askFinishStore(): void {
    if (this.phase !== 'store') {
      this.finishStoreEarly();
      return;
    }
    if (this.handedOff || this.endingStore || this.q('[data-confirm-end]')) return;
    const store = this.q('.store');
    if (!store) {
      this.finishStoreEarly();
      return;
    }
    const dialog = document.createElement('div');
    dialog.className = 'confirm-end';
    dialog.dataset.confirmEnd = '';
    dialog.setAttribute('role', 'dialog');
    dialog.setAttribute('aria-modal', 'true');
    dialog.innerHTML = `
      <div class="confirm-card">
        <h2>${esc(bi('End the experience?'))}</h2>
        <p>${esc(bi('You will go to the shopping cart.'))}</p>
        <div class="confirm-actions">
          <button type="button" id="finish-cancel" data-press="finish-cancel">${esc(bi('Cancel'))}</button>
          <button type="button" class="primary" id="finish-confirm" data-press="finish-confirm">${esc(bi('Yes, end'))}</button>
        </div>
      </div>`;
    store.appendChild(dialog);
    this.finishAskedAt = performance.now();
    this.log.push(this.finishAskedAt, { type: 'finish_confirm_open', actor: 'participant' });
  }

  private closeFinishDialog(): boolean {
    const dialog = this.q('[data-confirm-end]');
    if (!dialog) return false;
    dialog.remove();
    return true;
  }

  /** `byPointer`: a real mouse or touch press. Hand pinches press buttons through a synthetic click. */
  private confirmFinishStore(byPointer: boolean): void {
    if (!this.q('[data-confirm-end]')) return;
    // The pinch that opened the dialog can land on its button a moment later: ignore pinch presses in the first second.
    if (!byPointer && performance.now() - this.finishAskedAt < 1000) return;
    this.closeFinishDialog();
    this.log.push(performance.now(), { type: 'finish_confirm', actor: 'participant' });
    this.finishStoreEarly();
  }

  private cancelFinishStore(): void {
    if (!this.closeFinishDialog()) return;
    this.log.push(performance.now(), { type: 'finish_cancel', actor: 'participant' });
  }

  private finishTimer = 0;

  private finishStoreEarly(): void {
    if (this.handedOff || this.endingStore) return;
    if (this.phase !== 'store' && this.phase !== 'cart' && this.phase !== 'clips') return;
    this.log.push(performance.now(), { type: 'store_finish_early', actor: 'participant', msLeft: this.phase === 'store' ? Math.max(0, Math.round(this.storeEndAt - performance.now())) : 0 });
    if (this.phase === 'store') {
      // End experience goes to the cart and the highlight clips, as when time runs out (all four conditions).
      // The store is paused, not closed, so the cart's Back button can return to it. The partner is told now;
      // the room is closed once the cart is done (settlePausedStore).
      this.endStore('early');
      return;
    }
    this.leaveToSurvey();
  }

  /**
   * End experience: close the room and the camera, write the log, then go to the survey.
   * The partner is told first, so they see "Your partner has finished" and can end themselves.
   * The cart and clips are skipped; this button leaves the study.
   */
  private leaveToSurvey(): void {
    if (this.handedOff) return;
    this.endingStore = true;
    window.clearTimeout(this.storeTimer);
    window.clearTimeout(this.finishTimer);
    const now = performance.now();
    if (this.phase === 'store') {
      if (this.faceClock.update(true, now) === 'end') {
        this.log.push(now, { type: 'tracking_lost_end', actor: 'system', quality: 1 });
      }
      this.handClock.update(true, now);
      this.frozenStoreMs = Math.round(now - this.storeStartedPerf);
      this.frozenLostMs = Math.round(this.faceClock.total(now));
      this.frozenHandMs = Math.round(this.handClock.total(now));
      this.storeEndedAt = isoWithOffset();
      this.log.push(now, { type: 'store_end', actor: 'participant' });
    }
    try { this.link?.sendFinished(); } catch { /* The channel may already be closed. */ }
    this.link?.stop();
    this.partner.stop();
    this.stopCamera();
    void this.handoff('complete', null);
  }

  private partnerFinished = false;
  /** The participant's Prolific ID from the first page (kept across a reload in this tab). */
  private connectId = readConnectId();
  /** Last page reached before the survey, for the Sheet's laststep column. */
  private lastStep: Phase = 'boot';
  /** True once a live partner has been connected, so a later loss can be told apart from never connecting. */
  private everConnected = false;
  private dropoutSent = false;
  /** The session row on its way to the Sheet; the survey opens after it is written (or after a cap). */
  private sheetsSave: Promise<boolean> | null = null;

  private onPartnerFinished(): void {
    this.partnerFinished = true;
    this.log.push(performance.now(), { type: 'partner_finished', actor: 'partner' });
    this.paintPartnerFinished();
  }

  private onPartnerResumed(): void {
    if (!this.partnerFinished) return;
    this.partnerFinished = false;
    this.log.push(performance.now(), { type: 'partner_resumed', actor: 'partner' });
    this.paintPartnerFinished();
  }

  private paintPartnerFinished(): void {
    const note = this.q('[data-partner-finished]');
    if (note) {
      note.hidden = !this.partnerFinished;
      if (this.partnerFinished) setText(note, bi('Your partner has finished. You can end too.'));
    }
    if (this.partnerFinished) {
      const finish = this.q<HTMLButtonElement>('#finish-store');
      if (finish) finish.hidden = false;
    }
  }

  private mountChrome(mode: 'store' | 'practice'): void {
    this.swatchSig = '';
    const copy = this.config.copy;
    const session = this.config.session;
    const practice = mode === 'practice';
    const items = (rail: 'sunglasses' | 'hats') => this.config.catalog[rail].map((item) => `
      <button type="button" class="item" data-item-id="${esc(item.id)}" data-rail="${item.category}">
        <canvas data-icon="${esc(item.id)}" width="160" height="100"></canvas>
        <span>${esc(biName(item.name))}</span>
      </button>`).join('');
    const partner = this.plan.participation === 'individual' ? '' : `
      <aside class="partner pip">
        <div class="partner-top"><span>${esc(bi(session.partnerLabel))}</span><i class="dot"></i></div>
        <div class="partner-stage" data-partner-stage data-pose="idle">
          <video data-partner-video playsinline autoplay hidden></video>
          <canvas data-partner-canvas width="500" height="360"></canvas>
        </div>
        ${this.liveBanner()}
        ${this.micControl()}
        <p class="mic-toast" data-mic-toast hidden></p>
        <p class="toast" data-toast hidden></p>
        <p class="match" data-match hidden></p>
        <p class="float-emoji" data-partner-emoji hidden></p>
      </aside>`;
    const emoji = this.plan.participation === 'individual' ? '' : `
      <div class="emoji-bar float-emoji">
        ${session.emoji.map((code) => `<button type="button" class="emoji" data-emoji="${esc(code)}">${esc(code)}</button>`).join('')}
      </div>`;
    const effectChip = (name: string, label: string) => `
      <div class="effect-control" data-effect="${name}"><b>${esc(label)}</b><span data-effect-state></span><i class="step-ring" data-step-ring hidden></i></div>`;
    const debugHud = !practice && this.inbound.hud ? `
      <aside class="hud">
        <span>FPS <b data-fps>0</b></span>
        <span>Face <b data-hud-face>no</b></span>
        <span>Hands <b data-hud-hands>0</b></span>
        <span>Lost <b data-hud-lost>0</b>%</span>
        <label>Landmarks <input type="checkbox" data-landmarks-toggle /></label>
        <button type="button" id="end-store">End store now</button>
      </aside>` : '';
    const task = practice ? `
      <p class="prompt" data-step-title></p>
      <p class="step-body" data-step-body></p>
      <div class="dots" data-dots></div>
      <p class="check" data-check hidden>${esc(copy.tutorialDone)}</p>
      <div class="help" data-help hidden><p>${esc(copy.tutorialHelp)}</p></div>
      <div class="practice-actions">
        <button type="button" class="primary" id="tutorial-next" data-press="tutorial-next" disabled>${esc(copy.continue)}</button>
        <button type="button" class="ghost" id="tutorial-skip" data-press="tutorial-skip" hidden>${esc(copy.continueAnyway)}</button>
      </div>` : `
      <span class="timer" data-timer>5:00</span>
      <p class="prompt" data-prompt></p>
      <p class="joint" data-joint hidden></p>`;
    this.shell.stage.innerHTML = `
      <div class="store mirror-stage${practice ? ' is-practice' : ''} ${this.plan.participation === 'individual' ? 'is-individual' : 'is-together'}">
        <div class="mirror">${this.mirrorHtml()}${debugHud}</div>
        <div class="fx fx-spot"></div>
        <div class="fx fx-window"></div>
        <div class="fx fx-lights"></div>
        <section class="rail float-side left" data-rail="sunglasses"><div class="grid">${items('sunglasses')}</div><div class="rail-colors" data-rail-colors="sunglasses"></div></section>
        <section class="rail float-side right" data-rail="hats"><div class="grid">${items('hats')}</div><div class="rail-colors" data-rail-colors="hats"></div></section>
        <p class="arm-banner" data-arm hidden></p>
        ${practice ? '' : `<button type="button" class="primary finish-store" id="finish-store" data-press="finish-store" hidden>${esc(bi('Finish shopping'))}</button>`}
        <p class="partner-finished" data-partner-finished hidden></p>
        <div class="effect-controls float-effects" data-effect-cues>
          ${effectChip('spotlight', bi('Spotlight'))}
          ${effectChip('window_display', bi('Window display'))}
          ${effectChip('light_show', bi('Light show'))}
        </div>
        ${emoji}
        <div class="hud-bar">
          <p class="brand">${esc(this.config.brand.name)}</p>
          ${task}
          <p class="your-look" data-target="look"><span data-look></span></p>
          <p class="lighting" data-lighting></p>
          ${practice ? '' : `<button type="button" id="clip-btn">${esc(copy.clipButton)} · <span data-clip-left>${session.maxClips}</span></button>`}
          <p data-clip-msg></p>
          <div data-discards></div>
          <p class="self-emoji" data-self-emoji hidden></p>
        </div>
        ${partner}
        <div class="blocker" data-blocker hidden><p>${esc(copy.widen)}</p></div>
        <div class="emoji-stream" data-emoji-stream></div>
        ${!practice && this.config.copy.handNotMouse?.hint && handNotMouseOn(this.config.copy.handNotMouse, [this.plan.code]) ? '<p class="mouse-hint" data-mouse-hint role="status" aria-live="polite" hidden></p>' : ''}
        <div class="hand-cursor" data-hand hidden></div>
        <div class="grab-ghost" data-ghost hidden><canvas data-ghost-icon width="160" height="100"></canvas></div>
      </div>`;
    this.attachPreview();
    this.paintIcons();
    this.paintLiveStatus();
    this.paintMicPicker();
    window.addEventListener('study4-product-load', () => {
      if (this.phase === 'store' || this.phase === 'tutorial') this.paintIcons();
    });
  }

  private updatePrompts(tMs: number): void {
    const prompts = this.config.prompts.prompts;
    while (this.promptCursor < prompts.length && prompts[this.promptCursor].tMs <= tMs) {
      const item = prompts[this.promptCursor];
      const text = this.plan.participation === 'joint' && item.jointExtra ? `${item.text} ${item.jointExtra}` : item.text;
      this.prompt = { id: item.id, text: this.plan.participation === 'joint' && item.jointExtra ? biJoin([item.text, item.jointExtra]) : bi(item.text) };
      this.log.push(performance.now(), { type: 'prompt_shown', actor: 'system', id: item.id, text });
      this.promptCursor += 1;
    }
  }

  private onScript(action: ScriptAction): void {
    const now = performance.now();
    this.pose = action.pose ?? poseFor(action.action);
    this.poseUntil = now + 1600;
    const touches = partnerActionTouchesStore(action, this.partner.kind);
    this.log.push(now, {
      type: 'partner_action',
      actor: 'partner',
      scriptTMs: action.tMs,
      action: action.action,
      gesture: action.gesture,
      itemId: action.itemId,
      rail: action.rail,
      applied: touches || action.action === 'emoji' || action.action === 'present',
    });
    if (action.action === 'present') {
      this.toast = { text: this.config.copy.partnerJoined, until: now + 2000 };
      this.syncStore();
      return;
    }
    if (action.action === 'emoji' && action.code) {
      this.launchEmoji(action.code, 'partner');
      return;
    }
    if (action.action === 'idle') {
      this.syncStore();
      return;
    }
    if (!touches) {
      this.syncStore();
      return;
    }
    if (action.prompt && this.plan.participation === 'joint') {
      this.jointPrompt = { text: bi(action.prompt), until: now + 5000 };
      this.log.push(now, { type: 'prompt_shown', actor: 'partner', id: `joint-${action.gesture ?? action.action}`, text: action.prompt });
    }
    if (action.action === 'gesture' && action.gesture) {
      this.handleGesture({
        gesture: action.gesture,
        actor: 'partner',
        hand: action.gesture === 'two_hands' ? 'both' : 'right',
        x: 0.72,
        y: 0.34,
        itemId: action.itemId,
      });
      return;
    }
    if (action.action === 'browse' && action.rail) {
      this.commit(browseIntent(this.storeState, this.config.catalog, action.rail, action.direction ?? 'next'), {
        actor: 'partner',
        source: 'solo',
        x: 0.7,
        y: 0.4,
      });
    } else if (action.action === 'tryon' && action.itemId) {
      this.commit(pinchIntent(this.storeState, this.config.catalog, action.itemId), { actor: 'partner', source: 'solo', x: 0.62, y: 0.4, label: 'Try on' });
    } else if (action.action === 'remove' && action.itemId) {
      this.commit({ action: 'remove', itemId: action.itemId, from: action.itemId, to: '' }, { actor: 'partner', source: 'solo', x: 0.62, y: 0.4 });
    } else if (action.action === 'color') {
      const intent = colorIntent(this.storeState, this.config.catalog);
      if (!intent.noop) this.commit(intent, { actor: 'partner', source: 'solo', x: 0.68, y: 0.3, label: 'Color' });
    } else if (action.action === 'lighting') {
      const intent = lightingIntent(this.storeState, this.config.session);
      this.commit(intent, { actor: 'partner', source: 'solo', x: 0.5, y: 0.28, label: intent.to });
    }
  }

  private handleGesture(gesture: GestureEvent): void {
    if (this.phase !== 'store') return;
    if (gesture.actor === 'participant' && this.viewportBlocked) return;
    if (gesture.actor === 'partner') this.clearReactive(gesture.gesture);
    const tMs = this.storeNow();
    this.log.push(performance.now(), {
      type: 'gesture',
      actor: gesture.actor,
      gesture: gesture.gesture,
      hand: gesture.hand,
      x: Math.round(gesture.x * 1000) / 1000,
      y: Math.round(gesture.y * 1000) / 1000,
    });
    if (gesture.actor === 'participant' && this.link && gesture.gesture !== 'pinch') this.publishGesture(gesture.gesture);
    if (gesture.gesture === 'swipe') {
      if (!this.cooldownOk(gesture.actor, 'swipe', tMs)) return;
      const rail = gesture.rail ?? this.railForSwipe(gesture);
      this.commit(browseIntent(this.storeState, this.config.catalog, rail, gesture.direction ?? 'next'), {
        actor: gesture.actor,
        source: 'solo',
        x: gesture.x,
        y: gesture.y,
        label: gesture.direction === 'prev' ? 'Previous' : 'Next',
      });
      return;
    }
    if (gesture.gesture === 'pinch') {
      const fromSelection = gesture.actor === 'participant' && this.swallowPinch;
      if (gesture.actor === 'participant') this.swallowPinch = false;
      if (gesture.actor === 'participant' && this.link && !fromSelection) this.publishGesture('pinch');
      this.applyEffectInput({ type: 'gesture', gesture: 'pinch', actor: gesture.actor === 'partner' ? 'partner' : 'participant' });
      if (this.suppressPinchFallback || fromSelection) {
        this.suppressPinchFallback = false;
        return;
      }
      const target = this.resolveTarget(gesture);
      if (this.cooldownOk(gesture.actor, 'pinch', tMs) && target && 'itemId' in target) {
        this.commit(pinchIntent(this.storeState, this.config.catalog, target.itemId), {
          actor: gesture.actor,
          source: 'solo',
          x: gesture.x,
          y: gesture.y,
          label: 'Try on',
        });
      }
      this.remember(gesture, tMs);
      this.maybeReactive(gesture, false);
      return;
    }
    this.applyEffectInput({ type: 'gesture', gesture: gesture.gesture, actor: gesture.actor === 'partner' ? 'partner' : 'participant' });
    if (this.cooldownOk(gesture.actor, gesture.gesture, tMs)) {
      if (gesture.gesture === 'one_hand') {
        // Participant: left hand colors the sunglasses, right hand colors the hat. Scripted partner keeps the active item.
        const rail = railForHand(gesture.hand);
        const intent = gesture.actor === 'participant'
          ? colorIntentForRail(this.storeState, this.config.catalog, rail)
          : colorIntent(this.storeState, this.config.catalog);
        if (intent.noop) {
          if (gesture.actor === 'participant') this.hint(rail === 'sunglasses' ? this.config.copy.nothingToColorGlasses : this.config.copy.nothingToColorHat);
        } else {
          this.logColor(intent.itemId ?? '', intent.from ?? '', intent.to ?? '', 'raise_hand');
          this.commit(intent, { actor: gesture.actor, source: 'solo', x: gesture.x, y: gesture.y, label: 'Color' });
        }
      } else {
        const intent = lightingIntent(this.storeState, this.config.session);
        this.commit(intent, { actor: gesture.actor, source: 'solo', x: gesture.x, y: gesture.y, label: intent.to });
      }
    }
    this.remember(gesture, tMs);
    this.maybeReactive(gesture, false);
  }

  private remember(gesture: GestureEvent, tMs: number): void {
    this.pending.push({ gesture: gesture.gesture, actor: gesture.actor, tMs, x: gesture.x, y: gesture.y });
    this.pending = this.pending.filter((item) => tMs - item.tMs <= this.config.gestures.effectWindowMs + 50);
  }

  private maybeReactive(gesture: GestureEvent, matched: boolean): void {
    const delay = reactiveDelayMs({
      enabled: this.config.psc.reactiveJoin && this.plan.participation === 'joint',
      actor: gesture.actor,
      matched,
      gesture: gesture.gesture,
      rand: this.rand,
      minMs: this.config.psc.reactiveJoinMinMs,
      maxMs: this.config.psc.reactiveJoinMaxMs,
    });
    if (delay == null || this.reactiveTimers.has(gesture.gesture)) return;
    const timer = window.setTimeout(() => {
      this.reactiveTimers.delete(gesture.gesture);
      if (this.phase !== 'store') return;
      this.log.push(performance.now(), { type: 'partner_action', actor: 'partner', action: 'gesture', gesture: gesture.gesture, reactive: true });
      this.handleGesture({ gesture: gesture.gesture, actor: 'partner', hand: 'both', x: 0.72, y: 0.32 });
    }, delay);
    this.reactiveTimers.set(gesture.gesture, timer);
  }

  private clearReactive(gesture: string): void {
    const timer = this.reactiveTimers.get(gesture);
    if (timer) window.clearTimeout(timer);
    this.reactiveTimers.delete(gesture);
  }

  private cooldownOk(actor: string, gesture: string, tMs: number): boolean {
    const key = `${actor}:${gesture}`;
    const last = this.lastBasic.get(key);
    if (last != null && tMs - last < this.config.gestures.basicCooldownMs) return false;
    this.lastBasic.set(key, tMs);
    return true;
  }

  private commit(intent: ActionIntent, meta: CommitMeta, playVisual = true): void {
    if (intent.noop) return;
    if (meta.actor === 'participant' && intent.action === 'tryon' && this.phase === 'store') this.tryOnAttempts += 1;
    const outcome = applyPsc(intent, {
      params: this.resolved.params,
      rand: mulberry32(hashSeed(`${this.pid}:${this.actionCount}`)),
      actionIndex: this.actionCount,
      catalog: this.config.catalog,
      lightingLabels: this.config.session.lighting.map((light) => light.label),
    });
    this.actionCount += 1;
    runAfterPscDelay(outcome, () => {
      if (this.phase !== 'store' || this.destroyed) return;
      const actual = outcome.actual;
      const rect = this.canvas()?.getBoundingClientRect();
      const x = clamp01(meta.x + outcome.jitterX / Math.max(1, rect?.width ?? 640));
      const y = clamp01(meta.y + outcome.jitterY / Math.max(1, rect?.height ?? 360));
      if (playVisual && actual.action === 'effect' && actual.effect) {
        this.playEffect(actual.effect, x, y, meta.label);
      } else {
        applyIntent(this.storeState, actual, this.config.catalog);
        if (meta.actor === 'participant') {
          this.noteAction(actual);
          this.countAction(actual);
        }
        if (actual.action === 'tryon' && this.firstTryOnPerf == null) this.firstTryOnPerf = performance.now();
        if (meta.label) this.addLabel(meta.label, x, y);
        if (meta.actor === 'participant' && (actual.action === 'tryon' || actual.action === 'remove' || actual.action === 'color')) this.publishLook();
      }
      const loggedItem = actual.itemId ? itemById(this.config.catalog, actual.itemId) : undefined;
      const fields = {
        actor: meta.actor,
        intended: outcome.intended,
        actual,
        itemId: actual.itemId ?? null,
        itemName: loggedItem?.name ?? null,
        from: actual.from ?? null,
        to: actual.to ?? null,
        delayMs: outcome.delayMs,
        jitterX: outcome.jitterX,
        jitterY: outcome.jitterY,
        consistent: outcome.consistent,
        source: meta.source,
        configuredDelayMs: outcome.configured.responseDelayMs,
        configuredJitterPx: outcome.configured.locationJitterPx,
        configuredConsistency: outcome.configured.consistency,
      };
      const now = performance.now();
      this.log.push(now, { type: 'action', action: actual.action, ...fields });
      if (actual.action === 'effect' && actual.effect) {
        this.log.push(now, { type: 'effect', name: actual.effect, action: 'effect', ...fields });
      }
      this.syncStore();
    });
  }

  private playEffect(name: 'spotlight' | 'window_display' | 'light_show', x: number, y: number, label?: string): void {
    const now = performance.now();
    if (this.firstEffectPerf == null) this.firstEffectPerf = now;
    this.noteMoment('effect', effectTitle(name), ZH[effectTitle(name)] ?? '');
    const duration = this.config.session.effectDurationMs[name];
    // A new effect replaces the one that is playing.
    this.storeState.effects = [];
    this.storeState.effects.push({ name, x, y, startedAt: now, durationMs: duration });
    if (name === 'window_display') {
      this.storeState.stageToken += 1;
      if (this.firstStagePerf == null) this.firstStagePerf = now;
    }
    this.addLabel(label ?? name, x, y);
    this.syncStore();
    this.paintPartnerEffect();
  }

  private cancelEffect(name: EffectName, actor: 'participant' | 'partner'): void {
    if (this.phase !== 'store') return;
    const before = this.storeState.effects.length;
    this.storeState.effects = this.storeState.effects.filter((effect) => effect.name !== name);
    if (this.storeState.effects.length === before) return;
    this.log.push(performance.now(), { type: 'effect_cancel', actor, name });
    this.syncStore();
    this.paintPartnerEffect();
  }

  private addLabel(text: string, x: number, y: number): void {
    this.storeState.labels.push({ text: bi(text), x, y, until: performance.now() + 900 });
  }

  /** A mouse click on a product or the store: say briefly to use the hands. Display only; nothing is logged or sent. */
  private maybeMouseHint(event: MouseEvent, target: HTMLElement): void {
    if (this.phase !== 'store' || this.inbound.sim || this.viewportBlocked) return;
    const text = this.config.copy.handNotMouse?.hint;
    const el = this.q<HTMLElement>('[data-mouse-hint]');
    if (!text || !el || !wantsMouseHint(target, event.isTrusted)) return;
    setText(el, text);
    el.hidden = false;
    window.clearTimeout(this.mouseHintTimer);
    this.mouseHintTimer = window.setTimeout(() => { el.hidden = true; }, 2500);
  }

  private hint(text: string): void {
    this.storeState.hint = text;
    this.storeState.hintUntil = performance.now() + 1800;
    this.syncStore();
  }

  private endStore(kind?: 'researcher' | 'early'): void {
    if (this.phase !== 'store' || this.endingStore) return;
    const early = kind === 'early';
    window.clearTimeout(this.storeTimer);
    window.clearTimeout(this.finishTimer);
    this.closeFinishDialog();
    this.partner.tick(performance.now());
    if (early) {
      // Paused: the partner is told now, as before, but the room stays open while the participant is on the cart.
      try { this.link?.sendFinished(); } catch { /* The channel may already be closed. */ }
      this.storePause = pauseStore(performance.now(), this.storeEndAt);
    } else {
      this.endingStore = true;
      this.storePause = null;
      this.partner.stop();
      this.link?.stop();
    }
    const now = performance.now();
    if (this.faceClock.update(true, now) === 'end') {
      this.log.push(now, { type: 'tracking_lost_end', actor: 'system', quality: 1 });
    }
    this.handClock.update(true, now);
    this.frozenStoreMs = Math.round(now - this.storeStartedPerf);
    this.frozenLostMs = Math.round(this.faceClock.total(now));
    this.frozenHandMs = Math.round(this.handClock.total(now));
    this.storeEndedAt = isoWithOffset();
    this.log.push(now, { type: 'store_end', actor: 'system', note: kind === 'researcher' ? 'researcher_end' : undefined });
    // The cart comes next while the highlight clips finish in the background; the clips page follows the cart.
    // The camera keeps tracking on the cart page, so products can be pinched into the cart.
    this.recorderDone = this.recorder.stop().catch(() => undefined);
    this.renderCart();
  }

  /** Back on the cart: the store reopens with the time that was left and the same look; the cart keeps its contents. */
  private backToStore(): void {
    const pause = this.storePause;
    if (this.phase !== 'cart' || this.handedOff || !canReturnToStore(pause) || !pause) return;
    const now = performance.now();
    const resumed = resumeStore(pause, now, this.storeStartedPerf);
    this.cartMsBefore += Math.round(now - this.cartStartedPerf);
    this.log.push(now, { type: 'cart_back', actor: 'participant', msOnCart: Math.round(now - this.cartStartedPerf), msLeft: pause.remainingMs });
    this.storePause = null;
    this.keepCart = true;
    this.cartCarry = null;
    this.cartPinch = false;
    this.cartPoint = null;
    this.cartHover = [];
    this.cartHoverSince.clear();
    this.storeStartedPerf = resumed.storeStartedPerf;
    this.storeEndAt = resumed.storeEndAt;
    this.storeEndedAt = null;
    this.setPhase('store');
    // Store-relative event times (tMs) leave out the time on the cart, like the store clock.
    this.log.setPhase('store', this.storeStartedPerf);
    this.log.push(now, { type: 'store_resume', actor: 'system', pausedMs: Math.round(resumed.pausedMs), msLeft: pause.remainingMs });
    try { this.link?.sendResumed(); } catch { /* The channel may already be closed. */ }
    this.pinchHeld = false;
    this.carrying = null;
    this.mountChrome('store');
    this.tracker.handsOnly = false;
    if (!this.inbound.sim && this.video) this.tracker.start(this.video, (frame) => this.onTrack(frame));
    // The recorder is restarted once its last segment from before the cart is saved (restarting earlier would cut it off).
    void this.recorderDone.then(() => {
      if (this.phase === 'store' && !this.endingStore && !this.storePause && !this.recorder.isRunning) this.startClipRecorder(true);
    });
    window.clearTimeout(this.storeTimer);
    this.storeTimer = window.setTimeout(() => this.endStore(), pause.remainingMs);
    this.armFinishButton(Math.min(this.storeEndAt - now, (this.config.session.minStoreMs ?? 0) - this.storeNow()), false);
    this.paintPartnerFinished();
    this.updatePrompts(this.storeNow());
    this.syncStore();
    this.startLoop();
  }

  /** The cart is done after an early finish: close the room, as ending the store did before. The partner was told at End. */
  private settlePausedStore(): void {
    if (!this.storePause) return;
    this.storePause = null;
    this.endingStore = true;
    this.partner.stop();
    this.link?.stop();
  }

  private markClip(): void {
    if (this.phase !== 'store' || this.viewportBlocked) return;
    const tMs = this.storeNow();
    const result = this.book.mark(tMs);
    if (!result.ok) {
      this.clipMessage = this.config.copy.clipFull;
      this.syncStore();
      return;
    }
    this.markPerf.push(performance.now());
    this.noteMoment('marked', 'A moment you marked', '你標記的時刻');
    const mark = this.book.marks[result.index];
    this.log.push(performance.now(), {
      type: 'clip_mark',
      actor: 'participant',
      index: result.index,
      startTMs: mark.startTMs,
      durationMs: mark.durationMs,
    });
    this.clipMessage = '';
    this.syncStore();
  }

  private discardClip(index: number): void {
    if (!this.book.discard(index)) return;
    this.markPerf.splice(index, 1);
    this.log.push(performance.now(), { type: 'clip_delete', actor: 'participant', index });
    this.clipMessage = '';
    this.syncStore();
  }

  // ---------- Cart page (after the store, before the clips) ----------

  /** Resolves when the highlight recorder has finished its last segment. */
  private recorderDone: Promise<unknown> = Promise.resolve();

  private renderCart(): void {
    this.setPhase('cart');
    this.looping = false;
    // Coming back from the store keeps what was already in the cart.
    if (!this.keepCart) {
      this.cart = freshCart();
      this.cartMsBefore = 0;
    }
    this.keepCart = false;
    this.cartCarry = null;
    this.cartStartedPerf = performance.now();
    this.log.push(this.cartStartedPerf, { type: 'cart_open', actor: 'system' });
    const card = (itemId: string) => {
      const item = itemById(this.config.catalog, itemId);
      if (!item) return '';
      const swatches = item.colors.map((color, index) => {
        const background = color.lens ? `linear-gradient(135deg, ${color.hex} 50%, ${color.lens} 50%)` : color.hex;
        return `<button type="button" class="swatch${index === 0 ? ' is-on' : ''}" data-cart-swatch="${esc(item.id)}|${index}" style="background:${esc(background)}" aria-label="${esc(item.name)} ${esc(color.label)}"></button>`;
      }).join('');
      return `<div class="cart-card" data-cart-product="${esc(item.id)}">
        <canvas data-cart-icon="${esc(item.id)}" width="220" height="120"></canvas>
        <b>${esc(biName(item.name))}</b>
        <span class="cart-price">${formatPrice(shownPrice(item, cartCurrency()), cartCurrency())}</span>
        <div class="cart-swatches">${swatches}</div>
        <span class="cart-color" data-cart-color="${esc(item.id)}">${esc(biName(item.colors[0]?.label ?? ''))}</span>
      </div>`;
    };
    this.shell.stage.innerHTML = this.frame(`
      <section class="cart-page${canReturnToStore(this.storePause) ? ' has-back' : ''}">
        <header class="cart-head">
          <h1>${esc(bi('Shopping cart'))}</h1>
          <p>${esc(bi('Would you like to buy any of these? Pinch a color, then pinch a product and drop it in the cart. Add as many as you like.'))}</p>
        </header>
        <div class="cart-shelf">${this.config.catalog.sunglasses.map((item) => card(item.id)).join('')}</div>
        <aside class="cart-box" data-cart-drop="cart">
          <h2>${esc(bi('Your cart'))}</h2>
          <div class="cart-lines" data-cart-lines></div>
          <p class="cart-total" data-cart-total></p>
          <div class="cart-actions">
            <button type="button" class="primary" id="cart-buy" data-press="cart-buy" disabled>${esc(bi('Buy these'))}</button>
            <button type="button" id="cart-skip" data-press="cart-skip">${esc(bi('Buy nothing'))}</button>
          </div>
        </aside>
        <div class="cart-shelf">${this.config.catalog.hats.map((item) => card(item.id)).join('')}</div>
        <div class="cart-cam" data-cart-cam></div>
        ${canReturnToStore(this.storePause) ? `<button type="button" class="cart-back" id="cart-back" data-press="cart-back">${esc(bi('Back to the store'))}</button>` : ''}
        <div class="hand-cursor" data-cart-cursor hidden></div>
        <div class="grab-ghost" data-cart-ghost hidden><canvas width="160" height="100"></canvas></div>
      </section>`);
    this.paintCartIcons();
    this.paintCartLines();
    // The camera video was taken out of the page with the store; a video outside the page stops
    // playing, which froze hand tracking here. Put it back as a small mirrored preview.
    const camSlot = this.q('[data-cart-cam]');
    if (camSlot && this.video) {
      camSlot.appendChild(this.video);
      void this.video.play().catch(() => undefined);
    }
    this.tracker.handsOnly = true;
    this.cartRects = null;
  }

  /** Hit boxes on the cart page, measured once (and again after the cart list changes). */
  private cartRects: { node: HTMLElement; rect: DOMRect }[] | null = null;
  private cartHover: HTMLElement[] = [];
  private cartHoverSince = new Map<HTMLElement, number>();

  private measureCart(): { node: HTMLElement; rect: DOMRect }[] {
    if (!this.cartRects) {
      this.cartRects = [...this.shell.stage.querySelectorAll<HTMLElement>('[data-cart-product], [data-cart-swatch], [data-cart-step], [data-press], [data-cart-drop]')]
        .map((node) => ({ node, rect: node.getBoundingClientRect() }));
    }
    return this.cartRects;
  }

  private cartHit(point: { x: number; y: number }, selector: string): HTMLElement | null {
    const stage = this.shell.stage.getBoundingClientRect();
    const px = stage.left + point.x * stage.width;
    const py = stage.top + point.y * stage.height;
    let hit: HTMLElement | null = null;
    for (const { node, rect } of this.measureCart()) {
      if (!node.matches(selector) || node.hidden || (node as HTMLButtonElement).disabled) continue;
      if (px >= rect.left && px <= rect.right && py >= rect.top && py <= rect.bottom) hit = node;
    }
    return hit;
  }

  private paintCartIcons(only?: string, retry = !only): void {
    this.shell.stage.querySelectorAll<HTMLCanvasElement>('[data-cart-icon]').forEach((canvas) => {
      const itemId = canvas.dataset.cartIcon ?? '';
      if (only && only !== itemId) return;
      const item = itemById(this.config.catalog, itemId);
      const ctx = canvas.getContext('2d');
      if (!item || !ctx) return;
      const color = item.colors[this.cart.cardColor[itemId] ?? 0];
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      paintCatalogIcon(ctx, item, color?.hex ?? '#333', canvas.width * 0.92, canvas.height * 0.92);
      ctx.restore();
    });
    // Product images load asynchronously the first time; paint again once they are in.
    if (retry) for (const ms of [250, 900]) window.setTimeout(() => { if (this.phase === 'cart') this.paintCartIcons(undefined, false); }, ms);
  }

  private paintCartLines(): void {
    const box = this.q('[data-cart-lines]');
    if (!box) return;
    const rows = this.cart.lines.map((line, index) => {
      const item = itemById(this.config.catalog, line.itemId);
      const color = item?.colors[line.colorIndex];
      return `<div class="cart-line">
        <span class="cart-dot" style="background:${esc(color?.hex ?? '#999')}"></span>
        <span class="cart-line-name">${esc(biName(item?.name ?? line.itemId))}<small>${esc(biName(color?.label ?? ''))}</small></span>
        <button type="button" class="cart-step" data-cart-step="${index}|-1" aria-label="minus">−</button>
        <b class="cart-qty">${line.qty}</b>
        <button type="button" class="cart-step" data-cart-step="${index}|1" aria-label="plus">+</button>
        <span class="cart-line-price">${formatPrice(line.qty * shownPrice(item, cartCurrency()), cartCurrency())}</span>
      </div>`;
    }).join('');
    box.innerHTML = rows || `<p class="cart-empty">${esc(bi('Your cart is empty. Drop products here.'))}</p>`;
    this.cartRects = null;
    const sum = totals(this.cart, this.config.catalog);
    const total = this.q('[data-cart-total]');
    const shown = formatPrice(shownTotal(this.cart, this.config.catalog, cartCurrency()), cartCurrency());
    if (total) setText(total, `${sum.units} items · Total ${shown}\n共 ${sum.units} 件 · 總計 ${shown}`);
    const buy = this.q<HTMLButtonElement>('#cart-buy');
    if (buy) buy.disabled = sum.units === 0;
  }

  private pickCartColor(value: string): void {
    const [itemId, indexText] = value.split('|');
    const item = itemById(this.config.catalog, itemId);
    const index = Number(indexText);
    if (!item || !item.colors[index]) return;
    this.cart.cardColor[itemId] = index;
    this.shell.stage.querySelectorAll<HTMLElement>(`[data-cart-swatch^="${itemId}|"]`).forEach((node) => node.classList.toggle('is-on', node.dataset.cartSwatch === value));
    const label = this.q(`[data-cart-color="${itemId}"]`);
    if (label) setText(label, biName(item.colors[index].label));
    this.paintCartIcons(itemId);
    this.log.push(performance.now(), { type: 'cart_color', actor: 'participant', itemId, colorId: item.colors[index].id, color: item.colors[index].label });
  }

  private addToCart(itemId: string, method: 'drag' | 'click'): void {
    const item = itemById(this.config.catalog, itemId);
    if (!item) return;
    const line = addOne(this.cart, itemId);
    const color = item.colors[line.colorIndex];
    const sum = totals(this.cart, this.config.catalog);
    this.log.push(performance.now(), {
      type: 'cart_add', actor: 'participant', itemId, itemName: item.name, colorId: color?.id ?? '', color: color?.label ?? '',
      qty: line.qty, unitPrice: priceOf(item), cartUnits: sum.units, cartValue: sum.value, method,
    });
    this.paintCartLines();
    const box = this.q('[data-cart-drop]');
    box?.classList.remove('is-bump');
    void (box as HTMLElement | null)?.offsetWidth;
    box?.classList.add('is-bump');
  }

  private stepCartLine(value: string, method: 'pinch' | 'click'): void {
    const [indexText, deltaText] = value.split('|');
    const index = Number(indexText);
    const delta = Number(deltaText) === 1 ? 1 : -1;
    const line = this.cart.lines[index];
    if (!line) return;
    const item = itemById(this.config.catalog, line.itemId);
    const color = item?.colors[line.colorIndex];
    const qty = stepQty(this.cart, index, delta);
    const sum = totals(this.cart, this.config.catalog);
    this.log.push(performance.now(), {
      type: delta > 0 ? 'cart_increase' : qty === 0 ? 'cart_remove' : 'cart_decrease', actor: 'participant',
      itemId: line.itemId, colorId: color?.id ?? '', color: color?.label ?? '', qty, cartUnits: sum.units, cartValue: sum.value, method,
    });
    this.paintCartLines();
  }

  private applyCartHands(hands: TrackFrame['hands']): void {
    const hand = hands.slice().sort((a, b) => pinchSpan(a.landmarks) - pinchSpan(b.landmarks))[0];
    const point = hand ? mirroredPinch(hand.landmarks) : null;
    const closed = !!point && point.dist < this.config.gestures.pinchMaxWidthFrac;
    const open = !point || point.dist > this.config.gestures.pinchReleaseFrac;
    const justClosed = closed && !this.cartPinch;
    if (closed) this.cartPinch = true;
    else if (open) this.cartPinch = false;
    this.cartPoint = point ? { x: point.x, y: point.y, closed } : null;
    if (point) this.paintCartHover(point);
    if (point && justClosed && !this.cartCarry) {
      // Buy / Buy nothing only count when the pointer has rested on the button for a moment,
      // so a pinch that passes over them on the way to a product does not end the page.
      const pressNode = this.cartHit(point, '[data-press]');
      const press = pressNode && performance.now() - (this.cartHoverSince.get(pressNode) ?? Infinity) >= 400 ? pressNode.dataset.press ?? null : null;
      const swatch = pressNode ? null : this.cartHit(point, '[data-cart-swatch]')?.dataset.cartSwatch ?? null;
      const step = pressNode || swatch ? null : this.cartHit(point, '[data-cart-step]')?.dataset.cartStep ?? null;
      const product = pressNode || swatch || step ? null : this.cartHit(point, '[data-cart-product]')?.dataset.cartProduct ?? null;
      if (press) this.q<HTMLButtonElement>(`#${press}`)?.click();
      else if (swatch) this.pickCartColor(swatch);
      else if (step) this.stepCartLine(step, 'pinch');
      else if (product) {
        this.cartCarry = { itemId: product, colorIndex: this.cart.cardColor[product] ?? 0 };
        this.log.push(performance.now(), { type: 'cart_pickup', actor: 'participant', itemId: product });
      }
    } else if (this.cartCarry && point && this.cartHit(point, '[data-cart-drop]')) {
      // Dropped as soon as the product touches the cart: no need to open the hand.
      this.addToCart(this.cartCarry.itemId, 'drag');
      this.cartCarry = null;
    } else if (this.cartCarry && (open || !point)) {
      const dropped = point ? this.hitData(point, '[data-cart-drop]', 'cartDrop', 10) : null;
      if (dropped) this.addToCart(this.cartCarry.itemId, 'drag');
      else this.log.push(performance.now(), { type: 'cart_drop_miss', actor: 'participant', itemId: this.cartCarry.itemId });
      this.cartCarry = null;
    }
    this.paintCartGrab();
  }

  private paintCartHover(point: { x: number; y: number }): void {
    const stage = this.shell.stage.getBoundingClientRect();
    const px = stage.left + point.x * stage.width;
    const py = stage.top + point.y * stage.height;
    const now = this.measureCart().filter(({ rect }) => px >= rect.left && px <= rect.right && py >= rect.top && py <= rect.bottom).map(({ node }) => node);
    for (const node of this.cartHover) if (!now.includes(node)) { node.classList.remove('is-hover'); this.cartHoverSince.delete(node); }
    for (const node of now) if (!this.cartHover.includes(node)) { node.classList.add('is-hover'); this.cartHoverSince.set(node, performance.now()); }
    this.cartHover = now;
  }

  private paintCartGrab(): void {
    const cursor = this.q<HTMLElement>('[data-cart-cursor]');
    const ghost = this.q<HTMLElement>('[data-cart-ghost]');
    const point = this.cartPoint;
    if (cursor) {
      cursor.hidden = !point;
      if (point) {
        cursor.style.left = `${point.x * 100}%`;
        cursor.style.top = `${point.y * 100}%`;
        cursor.classList.toggle('is-pinching', point.closed);
      }
    }
    if (!ghost) return;
    const carry = this.cartCarry;
    ghost.hidden = !carry || !point;
    this.q('[data-cart-drop]')?.classList.toggle('is-target', !!carry);
    if (!carry || !point) {
      delete ghost.dataset.painted;
      return;
    }
    ghost.style.left = `${point.x * 100}%`;
    ghost.style.top = `${point.y * 100}%`;
    const key = `${carry.itemId}|${carry.colorIndex}`;
    if (ghost.dataset.painted === key) return;
    ghost.dataset.painted = key;
    const canvas = ghost.querySelector('canvas');
    const item = itemById(this.config.catalog, carry.itemId);
    const ctx = canvas?.getContext('2d');
    if (!canvas || !item || !ctx) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    paintCatalogIcon(ctx, item, item.colors[carry.colorIndex]?.hex ?? '#333', canvas.width * 0.9, canvas.height * 0.9);
    ctx.restore();
  }

  private finishCart(decision: 'buy' | 'skip'): void {
    if (this.phase !== 'cart') return;
    const now = performance.now();
    const sum = totals(this.cart, this.config.catalog);
    const ms = this.cartMsBefore + Math.round(now - this.cartStartedPerf);
    if (decision === 'buy' && sum.units === 0) return;
    this.settlePausedStore();
    this.cartResult = { decision, totals: sum, ms };
    this.log.push(now, {
      type: decision === 'buy' ? 'cart_checkout' : 'cart_skip', actor: 'participant',
      units: decision === 'buy' ? sum.units : 0, value: decision === 'buy' ? sum.value : 0,
      unitsInCartAtSkip: decision === 'skip' ? sum.units : undefined,
      lines: decision === 'buy' ? cartRecord(this.cart, this.config.catalog) : [], ms,
    });
    this.tracker.stop();
    this.setPhase('clips');
    void this.recorderDone.finally(() => {
      if (!this.destroyed && !this.handedOff) this.renderClips();
    });
  }

  private countAction(intent: ActionIntent): void {
    if (this.phase !== 'store') return;
    const item = intent.itemId ? itemById(this.config.catalog, intent.itemId) : undefined;
    const hat = item?.category === 'hats';
    if (intent.action === 'tryon' && item) hat ? this.counts.hatTry++ : this.counts.glassTry++;
    else if (intent.action === 'color' && item) hat ? this.counts.hatColor++ : this.counts.glassColor++;
    else if (intent.action === 'lighting') this.counts.light++;
  }

  private highlightsSaved(): number {
    return this.highlights.filter((clip) => clip.saved).length;
  }

  /** Remembers a store moment that could become a highlight clip. */
  private noteMoment(kind: Moment['kind'], label: string, zh: string, slot?: Moment['slot']): void {
    if (this.phase !== 'store') return;
    const worn = !!(this.storeState.worn.sunglasses || this.storeState.worn.hats);
    this.moments.push({ perf: performance.now(), kind, label, zh, worn, slot: slot ?? (kind === 'effect' ? 'effect' : undefined) });
  }

  private noteAction(intent: ActionIntent): void {
    const item = intent.itemId ? itemById(this.config.catalog, intent.itemId) : undefined;
    const zhItem = item ? ZH[item.name] ?? item.name : '';
    if (intent.action === 'tryon' && item) this.noteMoment('tryon', `Trying on ${item.name}`, `試戴${zhItem}`, item.category === 'hats' ? 'hat' : 'glasses');
    else if (intent.action === 'color' && item) this.noteMoment('color', `New color: ${item.name}`, `換顏色：${zhItem}`);
    else if (intent.action === 'lighting' && intent.to) this.noteMoment('lighting', `Light: ${intent.to}`, `燈光：${ZH[intent.to] ?? intent.to}`);
  }

  /** This site's survey needs a try-on, and the participant made none (started by hand, or landed). */
  private missedTryOn(): boolean {
    const needs = this.config.session.surveyNeedsTryOn ?? [];
    if (!needs.includes(this.plan.code)) return false;
    return this.tryOnAttempts === 0 && this.counts.glassTry + this.counts.hatTry === 0;
  }

  private renderClips(): void {
    if (this.missedTryOn()) {
      this.log.push(performance.now(), { type: 'no_tryon_block', actor: 'system', cond: this.plan.code });
      void this.handoff('incomplete', 'no_tryon');
      return;
    }
    this.setPhase('clips');
    this.looping = false;
    const span = this.recorder.span;
    const picks = this.recorder.available ? pickHighlights(this.moments, span.start, span.end, this.config.session.maxClips + 3, this.config.session.clipDurationMs) : [];
    // Each pick plays from the recorded segment that covers it; two picks in the same segment count once.
    const used = new Set<Blob>();
    this.highlights = [];
    for (const clip of picks) {
      const blob = this.recorder.build(clip.start, clip.end);
      if (!blob || used.has(blob) || this.highlights.length >= this.config.session.maxClips) continue;
      used.add(blob);
      this.highlights.push({ ...clip, saved: false });
    }
    // Always offer three clips: fill up with other recorded store moments.
    const missing = this.config.session.maxClips - this.highlights.length;
    if (missing > 0) {
      const shown = this.highlights.map((clip) => ({ start: clip.start, end: clip.end, blob: this.recorder.build(clip.start, clip.end) as Blob }));
      for (const segment of this.recorder.fillers(shown, missing)) {
        this.highlights.push({ start: segment.start, end: segment.end, kind: 'marked', label: 'Your store moment', zh: '你的商店片段', saved: false });
      }
      this.highlights.sort((a, b) => a.start - b.start);
    }
    this.log.push(performance.now(), {
      type: 'clips_offered', actor: 'system', n: this.highlights.length,
      clips: this.highlights.map((clip) => ({ kind: clip.kind, label: clip.label, startTMs: Math.round(clip.start - this.storeStartedPerf), durationMs: Math.round(clip.end - clip.start) })),
    });
    const byMail = this.clipsByEmail();
    const body = !this.highlights.length
      ? bi('You did not try anything on or start an effect, so there are no highlight clips.')
      : byMail
        ? bi('We picked your best moments from the store: 8-second clips with your try-ons and effects. Tick the ones you want, type your email, and we will send them to you. This is optional.')
        : bi('We picked your best moments from the store: 8-second clips with your try-ons and effects. Save the ones you want to keep. Saving is optional.');
    const confirm = `<button type="button" class="primary" id="confirm-clips">${esc(this.config.copy.confirmClips)}</button>
          <span data-clip-timeout></span>`;
    // Clips by email: the email box and Continue share one row, so the page fits without scrolling.
    const foot = byMail && this.highlights.length ? `
        <div class="clip-mail">
          <div class="clip-mail-row">
            <label for="clip-email">${esc(bi('Your email'))}</label>
            <input id="clip-email" type="email" inputmode="email" autocomplete="off" spellcheck="false" maxlength="254" placeholder="name@example.com">
            <button type="button" id="send-clips">${esc(bi('Send to my email'))}</button>
            <span class="clip-mail-gap"></span>
            ${confirm}
          </div>
          <p class="note clip-mail-msg" data-clip-mail-msg></p>
          <p class="note clip-mail-privacy">${esc(bi('The ticked clips are sent from the research team\'s email. Your email address is used only to send them and is not kept with the study data.'))}</p>
        </div>` : `
        <p class="note" data-clip-count></p>
        <div class="row">
          ${confirm}
        </div>`;
    this.shell.stage.innerHTML = this.frame(`
      <section class="card wide">
        <h1>${esc(byMail ? bi('Email your highlight clips') : this.config.copy.clipsHeading)}</h1>
        <p>${esc(body)}</p>
        <div class="clip-grid" data-clip-grid></div>${foot}
      </section>`);
    this.paintClipGrid();
    const limit = this.inbound.clipsMs ?? clipsPageMs(this.config.session.clipEmail, this.plan.code, this.config.session.clipsPhaseMs);
    const end = performance.now() + limit;
    const tick = () => {
      if (this.phase !== 'clips') return;
      const left = Math.max(0, end - performance.now());
      const node = this.q('[data-clip-timeout]');
      if (node) node.textContent = formatRemaining(left);
      if (left <= 0) void this.finishClips();
      else requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  private paintClipGrid(): void {
    const grid = this.q('[data-clip-grid]');
    if (!grid) return;
    grid.innerHTML = this.highlights.map((clip, index) => {
      const blob = this.recorder.build(clip.start, clip.end);
      const url = blob ? URL.createObjectURL(blob) : '';
      return `<article class="clip-card">
        <h3>${esc(`${clip.label}\n${clip.zh}`)}</h3>
        ${url ? `<video src="${url}" controls playsinline muted></video>` : `<p>${esc(bi('Clip preview is unavailable.'))}</p>`}
        <div data-clip-ctl="${index}">${this.clipButton(clip, index)}</div>
      </article>`;
    }).join('');
    // The clip files carry their duration, so the player can show a frame from inside the clip.
    grid.querySelectorAll<HTMLVideoElement>('video').forEach((video) => {
      video.preload = 'auto';
      video.addEventListener('loadedmetadata', () => {
        if (Number.isFinite(video.duration) && video.duration > 2) video.currentTime = Math.min(2, video.duration / 2);
      }, { once: true });
    });
    this.refreshClipControls();
  }

  /** Buttons, counts and the email box of the clips page, without reloading the videos. */
  private refreshClipControls(): void {
    this.highlights.forEach((clip, index) => {
      const ctl = this.q(`[data-clip-ctl="${index}"]`);
      if (ctl) ctl.innerHTML = this.clipButton(clip, index);
    });
    const count = this.q('[data-clip-count]');
    if (count) {
      const n = this.highlightsSaved();
      const total = this.highlights.length;
      const text = !total ? ''
        : this.clipsByEmail()
          ? (this.mailState === 'sent' ? `Sent ${n} of ${total}\n已寄出 ${n} / ${total}` : `Chosen ${this.highlights.filter((clip) => clip.picked).length} of ${total}\n已選 ${this.highlights.filter((clip) => clip.picked).length} / ${total}`)
          : `Saved ${n} of ${total}\n已儲存 ${n} / ${total}`;
      setText(count, text);
    }
    const msg = this.q('[data-clip-mail-msg]');
    if (msg) setText(msg, this.mailNote);
    const send = this.q<HTMLButtonElement>('#send-clips');
    if (send) send.disabled = this.mailState !== 'idle';
    const input = this.q<HTMLInputElement>('#clip-email');
    if (input) input.disabled = this.mailState !== 'idle';
  }

  /** Clips go by email on this site (session.clipEmail lists it and the mailer URL is set). */
  private clipsByEmail(): boolean {
    return clipEmailOn(this.config.session.clipEmail, this.plan.code);
  }

  private clipButton(clip: Highlight & { saved: boolean; picked?: boolean }, index: number): string {
    if (!this.clipsByEmail()) {
      return `<button type="button" data-save="${index}" ${clip.saved ? 'disabled' : ''}>${esc(clip.saved ? this.config.copy.savedClip : this.config.copy.saveClip)}</button>`;
    }
    const label = clip.saved ? bi('Sent') : clip.picked ? bi('Chosen ✓') : bi('Choose this clip');
    return `<button type="button" data-pick="${index}" aria-pressed="${clip.picked ? 'true' : 'false'}" class="${clip.picked ? 'picked' : ''}" ${this.mailState !== 'idle' ? 'disabled' : ''}>${esc(label)}</button>`;
  }

  private togglePick(index: number): void {
    const clip = this.highlights[index];
    if (!clip || this.mailState !== 'idle' || !this.clipsByEmail()) return;
    clip.picked = !clip.picked;
    this.log.push(performance.now(), { type: clip.picked ? 'clip_pick' : 'clip_unpick', actor: 'participant', index, kind: clip.kind, label: clip.label });
    this.mailNote = '';
    this.refreshClipControls();
  }

  /**
   * Sends the ticked clips to the typed address through the clip mailer. On success each sent clip counts
   * as saved (the clips field), as a download does on the other sites. The address is not logged.
   */
  private sendClips(): Promise<void> {
    if (this.phase !== 'clips' || !this.clipsByEmail() || this.mailState !== 'idle') return this.mailPending ?? Promise.resolve();
    const input = this.q<HTMLInputElement>('#clip-email');
    const email = (input?.value ?? '').trim();
    const picked = this.highlights.map((clip, index) => ({ clip, index })).filter((entry) => entry.clip.picked);
    if (!picked.length) { this.mailNote = bi('Choose at least one clip.'); this.refreshClipControls(); return Promise.resolve(); }
    if (!isEmail(email)) { this.mailNote = bi('Check the email address.'); this.refreshClipControls(); return Promise.resolve(); }
    const endpoint = this.config.session.clipEmail?.endpoint ?? '';
    this.mailState = 'sending';
    this.mailNote = bi('Sending…');
    this.refreshClipControls();
    this.log.push(performance.now(), { type: 'clip_email_send', actor: 'participant', indexes: picked.map((entry) => entry.index), n: picked.length });
    const run = async () => {
      const clips = [];
      for (const { clip, index } of picked) {
        const blob = this.recorder.build(clip.start, clip.end);
        if (!blob) continue;
        clips.push({ name: `AR-Store-clip-${index + 1}.webm`, mime: (blob.type || 'video/webm').split(';')[0], data: await blobToBase64(blob) });
      }
      const key = new URL(window.location.href).searchParams.get('k') ?? '';
      const answer = clips.length
        ? await sendClipMail(endpoint, { action: 'clipmail', key, cond: this.plan.code, pid: this.pid, email, clips }, (url, init) => fetch(url, init))
        : { ok: false as const, error: 'no clip' };
      if (this.destroyed) return;
      if (answer.ok) {
        this.mailState = 'sent';
        for (const { clip, index } of picked) {
          clip.saved = true;
          this.log.push(performance.now(), { type: 'clip_save', actor: 'participant', via: 'email', index, kind: clip.kind, label: clip.label, startTMs: Math.round(clip.start - this.storeStartedPerf), durationMs: Math.round(clip.end - clip.start) });
        }
        this.log.push(performance.now(), { type: 'clip_email_sent', actor: 'system', n: picked.length });
        this.mailNote = bi('Sent. Check your inbox (and the spam folder).');
      } else {
        this.mailState = 'idle';
        this.log.push(performance.now(), { type: 'clip_email_fail', actor: 'system', error: answer.error.slice(0, 40) });
        this.mailNote = bi('Could not send. Try again, or press Continue.');
      }
      if (this.phase === 'clips') this.refreshClipControls();
    };
    this.mailPending = run().finally(() => { this.mailPending = null; });
    return this.mailPending;
  }

  private saveClip(index: number): void {
    const clip = this.highlights[index];
    if (!clip || clip.saved) return;
    const blob = this.recorder.build(clip.start, clip.end);
    if (!blob) return;
    downloadBlob(blob, `study4-${this.pid}-clip-${index + 1}.webm`);
    clip.saved = true;
    this.log.push(performance.now(), { type: 'clip_save', actor: 'participant', index, kind: clip.kind, label: clip.label, startTMs: Math.round(clip.start - this.storeStartedPerf), durationMs: Math.round(clip.end - clip.start) });
    this.paintClipGrid();
  }

  private saveSuggestion(_id: string): void {
    /* Suggestions were replaced by automatic highlight clips. */
  }

  private async finishClips(): Promise<void> {
    if (this.phase !== 'clips' || this.finishingClips) return;
    // A clip email still on its way: wait for its answer (at most 60 s) so the clips count is right.
    if (this.mailPending) {
      this.finishingClips = true;
      await Promise.race([this.mailPending, new Promise((resolve) => setTimeout(resolve, 60000))]);
      this.finishingClips = false;
      if (this.phase !== 'clips') return;
    }
    this.log.push(performance.now(), { type: 'clips_done', actor: 'participant', offered: this.highlights.length, saved: this.highlightsSaved() });
    this.recorder.clear();
    void this.handoff('complete', null);
  }

  private async handoff(status: SessionStatus, reason: BlockReason | null): Promise<void> {
    if (this.handedOff) return;
    this.handedOff = true;
    this.completed = status === 'complete';
    this.setPhase('handoff');
    this.looping = false;
    this.partner.stop();
    this.link?.stop();
    this.tracker.stop();
    const now = performance.now();
    const summary = buildSummary(this.log.events, {
      tutok: this.tutok,
      tutorialMs: this.tutorialMs,
      storeMs: this.frozenStoreMs,
      storeStartedAt: this.storeStartedAt,
      storeEndedAt: this.storeEndedAt,
      trackingLostMs: this.frozenLostMs,
      handLostMs: this.frozenHandMs,
      clipsSaved: this.highlightsSaved(),
    });
    summary.trackingLostPct = summary.storeMs > 0 ? Math.round((1000 * summary.trackingLostMs) / summary.storeMs) / 10 : 0;
    this.summary = summary;
    this.log.push(now, { type: 'session_end', actor: 'system', cond: this.plan.code, pid: this.pid });
    const partnerType = this.link ? 'live' : this.plan.participation === 'joint' ? 'scripted' : this.plan.participation === 'watch' ? 'watch' : 'none';
    this.rootLog = {
      specVersion: 1,
      appVersion: __APP_VERSION__,
      exportedAt: isoWithOffset(),
      pid: this.pid,
      rid: this.inbound.rid,
      cond: this.plan.code,
      participation: this.plan.participation,
      pscProfile: this.resolved.appliedProfile,
      pscAssigned: this.resolved.assignedProfile,
      pscDeferred: this.resolved.deferred,
      pscImplementation: this.resolved.implementation,
      lowProfileConfigured: this.config.psc.lowProfile,
      partnerType,
      partnerMode: partnerType,
      room: this.inbound.room,
      seat: this.liveRole ?? this.link?.currentRole ?? null,
      partnerPid: this.partnerPid,
      partnerScriptId: this.link ? null : this.config.script.id,
      reactiveJoin: this.config.psc.reactiveJoin,
      brandId: this.config.brand.id,
      status,
      reason,
      simulation: this.inbound.sim,
      ua: { browser: browserName(navigator.userAgent), viewport: [window.innerWidth, window.innerHeight] },
      summary,
      cart: this.cartResult
        ? { decision: this.cartResult.decision, ms: this.cartResult.ms, ...this.cartResult.totals, items: this.cartResult.decision === 'buy' ? cartRecord(this.cart, this.config.catalog) : [] }
        : null,
      events: this.log.events,
    };
    const params = this.summaryParams(status, reason);
    const surveyTarget = this.surveyTarget();
    const built = surveyTarget ? buildHandoffUrl(surveyTarget, params) : null;
    // No try-on: no survey link at all, and a reload shows the same page instead of a new start.
    this.handoffUrl = reason === 'no_tryon' ? '' : built?.url ?? '';
    if (status === 'complete' || reason === 'no_tryon') writeDone(this.pid, this.plan.code, params);
    this.sendToSheets(params);
    try {
      sessionStorage.setItem('study4.lastLog', JSON.stringify(this.rootLog));
    } catch {
      /* The download button still has the in-memory log. */
    }
    if (window.parent !== window) {
      window.parent.postMessage(
        {
          type: 'study4-complete',
          version: 1,
          pid: this.pid,
          cond: this.plan.code,
          status,
          summary: publicSummary(summary, this.log.events.length),
          log: this.rootLog,
        },
        postMessageTarget(this.inbound.returnUrl),
      );
    }
    this.renderHandoff(status, reason);
    this.releaseMedia();
    // Every ending goes on to the survey by itself; Take survey stays on the page in case the browser blocks it.
    if (this.handoffUrl) {
      // A finished session stays long enough to read how to get paid (the participant code is pre-filled in the survey).
      const wait = this.inbound.handoffMs ?? (status === 'complete' ? Math.max(15000, this.config.session.handoffDelayMs) : this.config.session.handoffDelayMs);
      const due = performance.now() + wait;
      const tick = (): void => {
        const left = Math.ceil((due - performance.now()) / 1000);
        const line = this.q('[data-survey-countdown]');
        if (line) setText(line, `The survey opens in ${Math.max(0, left)} s.\n問卷將在 ${Math.max(0, left)} 秒後開啟。`);
        if (left > 0) window.setTimeout(tick, 250);
      };
      if (status === 'complete') tick();
      window.setTimeout(() => {
        const line = this.q('[data-survey-countdown]');
        if (line) setText(line, 'Saving your answers, one moment…\n正在儲存你的資料，請稍候…');
        this.afterSave(() => {
          if (this.handoffUrl) location.replace(this.handoffUrl);
        }, SAVE_WAIT_MAX_MS);
      }, wait);
    }
  }

  /** Sends the survey row (and cart lines) to the Google Sheet for this condition, if an endpoint is set. */
  private sendToSheets(params: SummaryParams, leaving = false): void {
    const endpoint = this.config.session.sheetsEndpoint?.trim();
    if (!endpoint || this.inbound.sim) return;
    const lines = this.cartResult?.decision === 'buy'
      ? cartRecord(this.cart, this.config.catalog).map((line) => ({
        itemId: line.itemId, color: line.colorId, qty: line.qty, unitPriceNTD: line.unitPrice,
        lineValueNTD: Number(line.qty) * Number(line.unitPrice),
      }))
      : [];
    // Completion time in Taiwan time, e.g. 2026-12-07 13:05:12, written to the sheet's first column.
    const time = new Intl.DateTimeFormat('sv-SE', {
      timeZone: 'Asia/Taipei', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
    }).format(new Date());
    const body = JSON.stringify({ cond: this.plan.code, row: { time, ...params }, lines });
    if (leaving) {
      // The page is closing: one send that outlives it, no answer to wait for.
      try {
        void fetch(endpoint, { method: 'POST', mode: 'no-cors', keepalive: true, headers: { 'Content-Type': 'text/plain' }, body }).catch(() => undefined);
      } catch {
        /* Nothing more to do while the page closes. */
      }
      return;
    }
    // The page stays open: send until the receiver says the row is written (it may be busy when many finish together).
    this.sheetsSave = sendRow(endpoint, body, {
      fetch: (url, init) => fetch(url, init),
      sleep: (ms) => new Promise((resolve) => window.setTimeout(resolve, ms)),
      random: Math.random,
    }).then((ok) => {
      this.log.push(performance.now(), { type: ok ? 'sheets_sent' : 'sheets_failed', actor: 'system' });
      return ok;
    });
  }

  /** Runs go once the row is saved, or after maxWaitMs at most, so the survey never waits forever. */
  private afterSave(go: () => void, maxWaitMs: number): void {
    const save = this.sheetsSave;
    if (!save) { go(); return; }
    let done = false;
    const finish = (): void => { if (!done) { done = true; go(); } };
    void save.then(finish, finish);
    window.setTimeout(finish, maxWaitMs);
  }

  private summaryParams(status: SessionStatus, reason: BlockReason | null): SummaryParams {
    const summary = this.summary;
    return {
      pid: this.pid,
      mode: this.plan.participation === 'joint' ? 2 : 1,
      psc: isLowCond(this.plan.code) ? 0 : 1,
      rid: this.inbound.rid ?? undefined,
      cond: this.plan.code || this.inbound.condRaw || 'NA',
      status,
      reason: reason ?? undefined,
      connectid: this.connectId || undefined,
      laststep: status === 'complete' ? undefined : stepLabel(this.lastStep),
      clips: summary?.clipsSaved ?? 0,
      tracklost: String(Math.round((summary?.trackingLostMs ?? 0) / 1000)),
      storesec: Math.round((summary?.storeMs ?? 0) / 1000),
      replays: this.log.events.filter((event) => event.type === 'tutorial_video_replay').length,
      tutok: summary?.tutok ? 1 : 0,
      gestures: summary?.gesturesN ?? 0,
      tried: summary?.itemsTriedN ?? 0,
      glasstry: this.counts.glassTry,
      glasscolor: this.counts.glassColor,
      hattry: this.counts.hatTry,
      hatcolor: this.counts.hatColor,
      light: this.counts.light,
      effects: summary?.effectsN ?? 0,
      jointfx: summary?.jointEffectsN ?? 0,
      emoji: summary?.emojiSent ?? 0,
      room: this.inbound.room ?? undefined,
      seat: this.liveRole ?? this.link?.currentRole ?? undefined,
      partnerpid: this.partnerPid ?? undefined,
      pair: this.pairRole(),
      buy: this.cartResult ? (this.cartResult.decision === 'buy' ? 1 : 0) : undefined,
      buyqty: this.cartResult?.decision === 'buy' ? this.cartResult.totals.units : 0,
      // Same currency as the cart page: US$ on the English-only sites (shown unit prices summed), NT$ on JH.
      buyval: this.cartResult?.decision === 'buy' ? shownTotal(this.cart, this.config.catalog, cartCurrency()) : 0,
      buyitems: this.cartResult?.decision === 'buy' ? cartRecord(this.cart, this.config.catalog).map((line) => `${line.itemId}:${line.colorId}:${line.qty}`).join(',') : '',
    };
  }

  /** How participants get paid: the completion code comes at the end of the survey. The participant code is not shown. */
  private payNotice(): string {
    // The bilingual sites (JH, JL-ZH) are not paid through Prolific: no payment box, only the survey button.
    if (!isEnglishOnly()) return '';
    // The invited friend is not paid through Prolific: they only need to finish the survey.
    if (this.pairRole() === 'G' && this.invitedFriend()) {
      return `<div class="pay-notice" data-pay-notice>
      <p class="pay-heading">${esc(bi('Please complete the survey below.'))}</p>
      <p>${esc(bi('Your friend can receive the bonus for your participation only after you submit it.'))}</p>
    </div>`;
    }
    return `<div class="pay-notice" data-pay-notice>
      <p class="pay-heading">${esc(bi('Important: How to get paid'))}</p>
      <p>${esc(bi('You must complete and submit the survey. After you submit it, you will see a link back to Prolific and a completion code. Click the link, or paste the code into Prolific, so we can approve your payment. If you skip this step, you will not be paid.'))}</p>
    </div>`;
  }

  private renderHandoff(status: SessionStatus, reason: BlockReason | null): void {
    if (reason === 'no_tryon') {
      this.renderBlocked('no_tryon', this.noTryOnMessage());
      return;
    }
    if (status === 'complete') {
      const button = this.handoffUrl
        ? `<a class="primary link take-survey" id="continue-survey" href="${esc(this.handoffUrl)}">${esc(bi('Take survey'))}</a>`
        : `<button type="button" class="primary take-survey" disabled>${esc(bi('Take survey'))}</button><p class="note">${esc(bi('The survey link has not been added yet.'))}</p>`;
      this.shell.stage.innerHTML = this.frame(`
        <section class="card">
          ${this.brandLockup()}
          <h1>${esc(bi('Thank you! Now please take the survey.'))}</h1>
          ${this.payNotice()}
          <p>${esc(bi(this.handoffUrl ? 'The store part is done. The questionnaire opens in a moment. If it does not, press the button.' : 'The store part is done. Press the button to answer a short questionnaire.'))}</p>
          ${button}
          ${this.handoffUrl ? `<p class="note" data-survey-countdown></p>` : ''}
          ${this.inbound.researcher ? `<button type="button" id="download-log">${esc(this.config.copy.downloadLog)}</button>` : ''}
        </section>`);
      return;
    }
    const params = this.summaryParams(status, reason);
    const rows = Object.entries(params)
      // The participant code and Prolific ID are not shown to participants; they still go to the Sheet and the survey.
      .filter((entry) => entry[1] != null && entry[0] !== 'rid' && entry[0] !== 'pid' && entry[0] !== 'connectid')
      .map(([key, value]) => `<div><span>${esc(key)}</span><b>${esc(String(value))}</b></div>`)
      .join('');
    const returning = this.handoffUrl ? `<p>${esc(this.config.copy.returning)}</p><p class="note">${esc(this.config.copy.redirectStuck)}</p>` : `<p>${esc(this.config.copy.returnFallback)}</p>`;
    const link = this.handoffUrl ? `<a class="primary link" id="continue-survey" href="${esc(this.handoffUrl)}">${esc(this.config.copy.continueSurvey)}</a>` : '';
    this.shell.stage.innerHTML = this.frame(`
      <section class="card wide">
        ${this.brandLockup()}
        <h1>${esc(bi('Session ended'))}</h1>
        ${returning}
        <div class="summary">${rows}</div>
        <div class="row">
          ${this.inbound.researcher ? `<button type="button" id="download-log">${esc(this.config.copy.downloadLog)}</button>` : ''}
          ${link}
        </div>
      </section>`);
  }

  private noTryOnMessage(): string {
    const friend = this.pairRole() === 'G' && this.invitedFriend();
    const fallback = 'You did not try on any item with your hands, so the survey is not available. Please return your submission on Prolific.';
    return (friend ? this.config.copy.noTryOnFriend : this.config.copy.noTryOn) ?? fallback;
  }

  /** Where Take survey goes: the link's return URL, else the configured survey. */
  private surveyTarget(): string | null {
    if (this.inbound.returnUrl) return this.inbound.returnUrl;
    const configured = this.config.session.surveyUrl;
    const href = (typeof configured === 'string' ? configured : configured?.[this.plan.code]) ?? '';
    return /^https:\/\//.test(href.trim()) ? href.trim() : null;
  }

  private renderBlocked(reason: BlockReason, message: string): void {
    this.blockReason = reason;
    // No try-on: no way on to the survey from this page.
    const back = this.inbound.returnUrl && reason !== 'no_tryon' ? `<button type="button" class="primary" id="return-blocked">${esc(this.config.copy.returnToSurvey)}</button>` : '';
    this.shell.stage.dataset.reason = reason;
    this.shell.stage.innerHTML = this.frame(`
      <section class="card">
        ${this.brandLockup()}
        <h1>${esc(bi('Cannot continue'))}</h1>
        <p>${esc(message)}</p>
        ${back}
      </section>`);
    this.shell.stage.dataset.blockReason = reason;
  }

  private renderResume(saved: SummaryParams | null): void {
    this.setPhase('resume');
    const restart = this.inbound.researcher ? `<button type="button" class="ghost" data-restart="1">Researcher: start over</button>` : '';
    this.shell.stage.innerHTML = this.frame(`
      <section class="card">
        ${this.brandLockup()}
        <h1>${esc(this.config.copy.resumeHeading)}</h1>
        <p>${esc(this.config.copy.resumeBody)}</p>
        ${saved && this.surveyTarget() ? this.payNotice() : ''}
        <div class="row">
          ${saved && this.surveyTarget() ? `<a class="primary link take-survey" href="${esc(buildHandoffUrl(this.surveyTarget() ?? '', saved).url)}">${esc(bi('Take survey'))}</a>` : ''}
          ${this.inbound.researcher ? `<button type="button" id="download-log">${esc(this.config.copy.downloadLog)}</button>` : ''}
          ${restart}
        </div>
      </section>`);
  }

  private restart(): void {
    clearDone(this.pid, this.plan.code);
    location.reload();
  }

  private downloadLog(auto: boolean): void {
    const payload = this.rootLog.events ? this.rootLog : readLastLog();
    if (!payload) return;
    const stamp = isoWithOffset().replace(/[:.]/g, '').slice(0, 15);
    downloadBlob(new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' }), `study4-${this.pid}-${this.plan.code || 'NA'}-${stamp}.json`);
    if (!auto) this.log.push(performance.now(), { type: 'log_download', actor: 'participant' });
  }

  private releaseMedia(): void {
    this.stopCamera();
    this.recorder.clear();
    this.stageUrl = '';
    const databases = indexedDB.databases?.bind(indexedDB);
    if (databases) {
      void databases().then((list) => {
        for (const db of list) {
          if (db.name?.startsWith('study4')) indexedDB.deleteDatabase(db.name);
        }
      });
    }
    indexedDB.deleteDatabase('study4-clips');
  }

  /**
   * The partner sees the same try-on view the participant sees (camera + worn products + effects),
   * un-mirrored like a normal video call, with the participant's own microphone.
   */
  private noteOutgoing(stream: MediaStream): MediaStream {
    this.outgoing = stream;
    return stream;
  }

  private outgoingStream(camera: MediaStream): MediaStream {
    const canvas = document.createElement('canvas');
    canvas.width = 640;
    canvas.height = 360;
    if (typeof canvas.captureStream !== 'function') return camera;
    const track = canvas.captureStream(15).getVideoTracks()[0];
    if (!track) return camera;
    this.shareCanvas = canvas;
    this.shareTrack = track;
    // The canvas picture has no microphone of its own. The mic track is added on this stream,
    // and replaceTrack updates the open call if the mic arrives later.
    const audio = camera.getAudioTracks().filter((item) => item.readyState === 'live');
    return new MediaStream([track, ...audio]);
  }

  private recordCanvas: HTMLCanvasElement | null = null;

  private recordSource(): HTMLCanvasElement {
    if (!this.recordCanvas) {
      this.recordCanvas = document.createElement('canvas');
      this.recordCanvas.width = 960;
      this.recordCanvas.height = 540;
    }
    this.copyToRecord();
    return this.recordCanvas;
  }

  private copyToRecord(): void {
    const target = this.recordCanvas;
    const source = this.canvas();
    if (!target || !source || source.width < 2 || source.height < 2 || !this.recorder.isRunning) return;
    const width = 960;
    const height = Math.max(2, Math.round((width * source.height) / source.width));
    if (target.width !== width || target.height !== height) {
      target.width = width;
      target.height = height;
    }
    target.getContext('2d')?.drawImage(source, 0, 0, width, height);
  }

  private copyToShare(): void {
    const target = this.shareCanvas;
    const source = this.canvas();
    if (!target || !source || source.width < 2 || source.height < 2) return;
    const width = 640;
    const height = Math.max(2, Math.round((width * source.height) / source.width));
    if (target.width !== width || target.height !== height) {
      target.width = width;
      target.height = height;
    }
    const ctx = target.getContext('2d');
    if (!ctx) return;
    ctx.save();
    ctx.translate(width, 0);
    ctx.scale(-1, 1);
    ctx.drawImage(source, 0, 0, width, height);
    ctx.restore();
  }

  private stopCamera(): void {
    this.stream?.getTracks().forEach((track) => track.stop());
    this.shareTrack?.stop();
    this.shareTrack = null;
    this.shareCanvas = null;
    this.stream = null;
    if (this.video) this.video.srcObject = null;
  }

  private sendEmoji(code: string | undefined): void {
    if (!code || (this.phase !== 'store' && this.phase !== 'tutorial') || this.plan.participation === 'individual') return;
    if (this.phase === 'store' && this.viewportBlocked) return;
    // Variant: the emoji shows (here and on the partner's screen) only after the same response delay as everything else.
    const delay = this.phase === 'store' && this.pscActive ? this.resolved.params.responseDelayMs || 0 : 0;
    if (delay > 0) this.log.push(performance.now(), { type: 'emoji_pressed', actor: 'participant', code, delayMs: delay });
    const send = () => {
      if (this.destroyed || (this.phase !== 'store' && this.phase !== 'tutorial')) return;
      this.launchEmoji(code, 'self');
      this.link?.sendEmoji(code);
    };
    if (delay > 0) window.setTimeout(send, delay);
    else send();
  }

  private launchEmoji(code: string, sender: 'self' | 'partner'): void {
    const now = performance.now();
    const until = now + 2000;
    if (sender === 'self') this.selfEmoji = { code, until };
    this.partnerEmoji = { code, until };
    this.log.push(now, { type: 'emoji', actor: sender === 'self' ? 'participant' : 'partner', code });
    this.log.push(now, { type: 'emoji_sent', actor: sender === 'self' ? 'participant' : 'partner', sender, code });
    const stream = this.q('[data-emoji-stream]');
    if (stream) {
      const node = document.createElement('span');
      node.className = `emoji-rise from-${sender}`;
      node.textContent = code;
      const drift = Math.round((Math.random() - 0.5) * 90);
      node.style.setProperty('--drift', `${drift}px`);
      if (sender === 'self') node.style.left = `${36 + Math.random() * 28}%`;
      stream.appendChild(node);
      window.setTimeout(() => node.remove(), 2700);
    }
    if (this.phase === 'store') this.syncStore();
    else this.syncPractice();
  }

  private syncStore(): void {
    if (this.phase !== 'store') return;
    const now = performance.now();
    this.storeState.effects = this.storeState.effects.filter((effect) => now - effect.startedAt < effect.durationMs);
    this.storeState.labels = this.storeState.labels.filter((label) => label.until > now);
    if (this.poseUntil < now) this.pose = 'idle';
    const light = this.config.session.lighting[this.storeState.lightingIndex % this.config.session.lighting.length];
    this.shell.stage.style.background = light.bg;
    const timer = this.q('[data-timer]');
    if (timer) timer.textContent = formatRemaining(this.storeEndAt - now);
    const prompt = this.q('[data-prompt]');
    if (prompt) setText(prompt, this.prompt.text);
    const joint = this.q('[data-joint]');
    if (joint) {
      const show = !!this.jointPrompt && this.jointPrompt.until > now;
      joint.hidden = !show;
      setText(joint, show ? this.jointPrompt?.text ?? '' : '');
    }
    const lighting = this.q('[data-lighting]');
    if (lighting) setText(lighting, `Room: ${light.label}\n房間燈光：${ZH[light.label] ?? light.label}`);
    const store = this.q('.store');
    if (store) store.dataset.light = light.id;
    this.markEffects(this.storeState.effects);
    this.refreshEffectArms(now);
    const look = this.q('[data-look]');
    const hint = this.storeState.hint && this.storeState.hintUntil > now ? this.storeState.hint : '';
    if (look) setText(look, hint || lookText(this.storeState, this.config.catalog, this.config.copy.yourLookEmpty));
    const stage = this.q<HTMLElement>('[data-partner-stage]');
    if (stage) stage.dataset.pose = this.pose;
    const toast = this.q('[data-toast]');
    if (toast) {
      const show = !!this.toast && this.toast.until > now;
      toast.hidden = !show;
      setText(toast, show ? this.toast?.text ?? '' : '');
    }
    this.showEmoji('[data-self-emoji]', this.selfEmoji, now);
    this.showEmoji('[data-partner-emoji]', this.partnerEmoji, now);
    const left = this.q('[data-clip-left]');
    if (left) left.textContent = String(Math.max(0, this.config.session.maxClips - this.book.marks.length));
    const msg = this.q('[data-clip-msg]');
    if (msg) setText(msg, this.clipMessage);
    const discards = this.q('[data-discards]');
    if (discards) {
      discards.innerHTML = this.clipMessage
        ? this.book.marks.map((_, index) => `<button type="button" data-discard="${index}">Discard clip ${index + 1}</button>`).join('')
        : '';
    }
    const blocker = this.q<HTMLElement>('[data-blocker]');
    if (blocker) blocker.hidden = !this.viewportBlocked;
    this.paintPartnerFinished();
    const labels = this.q('[data-labels]');
    if (labels) {
      labels.innerHTML = this.storeState.labels
        .map((label) => `<span class="float" style="left:${label.x * 100}%;top:${label.y * 100}%">${esc(label.text)}</span>`)
        .join('');
    }
    const lost = this.q('[data-lost]');
    const faceOk = this.inbound.sim ? true : !!this.latest?.faceLandmarks;
    if (lost) lost.hidden = faceOk;
    this.markShelf(this.storeState);
    this.paintSwatches(this.storeState);
    this.paintPartnerEffect();
    const oval = this.q<HTMLElement>('.stage-oval');
    if (oval) oval.style.background = light.stage;
    const sig = JSON.stringify(this.storeState.colorIndex);
    if (sig !== this.iconSig) {
      this.iconSig = sig;
      this.paintIcons();
    }
    if (this.inbound.researcher) {
      const fps = this.q('[data-fps]');
      const face = this.q('[data-hud-face]');
      const hands = this.q('[data-hud-hands]');
      const lostPct = this.q('[data-hud-lost]');
      if (fps) fps.textContent = String(this.latest?.fps ?? (this.inbound.sim ? 30 : 0));
      if (face) face.textContent = faceOk ? 'yes' : 'no';
      if (hands) hands.textContent = String(this.latest?.hands.length ?? 0);
      const total = this.storeStartedPerf ? this.faceClock.total(now) : 0;
      const denom = Math.max(1, now - this.storeStartedPerf);
      if (lostPct) lostPct.textContent = (Math.round((1000 * total) / denom) / 10).toFixed(1);
    }
  }

  private markShelf(state: StoreState): void {
    this.shell.stage.querySelectorAll<HTMLElement>('[data-item-id]').forEach((node) => {
      const id = node.dataset.itemId ?? '';
      const rail = node.dataset.rail as Rail;
      node.classList.toggle('is-selected', state.focus === rail && selectedId(state, this.config.catalog, rail) === id);
      node.classList.toggle('is-worn', state.worn[rail] === id);
    });
    // Products keep their catalog order; only the highlight moves.
  }

  private syncPractice(): void {
    const state = this.practiceState;
    const light = this.config.session.lighting[state.lightingIndex % this.config.session.lighting.length];
    this.shell.stage.style.background = light.bg;
    const lighting = this.q('[data-lighting]');
    if (lighting) setText(lighting, `Room: ${light.label}\n房間燈光：${ZH[light.label] ?? light.label}`);
    const store = this.q('.store');
    if (store) store.dataset.light = light.id;
    this.markEffects(state.effects);
    this.refreshEffectArms(performance.now());
    const look = this.q('[data-look]');
    if (look) setText(look, lookText(state, this.config.catalog, this.config.copy.yourLookEmpty));
    this.paintSwatches(state);
    const oval = this.q<HTMLElement>('.stage-oval');
    if (oval) oval.style.background = light.stage;
    this.markShelf(state);
    const lost = this.q('[data-lost]');
    const faceOk = this.inbound.sim ? true : !!this.latest?.faceLandmarks;
    if (lost) lost.hidden = faceOk;
  }

  private showEmoji(selector: string, emoji: { code: string; until: number } | null, now: number): void {
    const node = this.q(selector);
    if (!node) return;
    const show = !!emoji && emoji.until > now;
    node.hidden = !show;
    setText(node, show ? emoji?.code ?? '' : '');
  }

  private paintIcons(): void {
    this.shell.stage.querySelectorAll<HTMLCanvasElement>('[data-icon]').forEach((canvas) => {
      const item = itemById(this.config.catalog, canvas.dataset.icon);
      if (!item) return;
      const color = item.colors[(this.phase === 'store' ? this.storeState : this.practiceState).colorIndex[item.id] ?? 0];
      const ctx = canvas.getContext('2d');
      if (!ctx || !color) return;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.save();
      ctx.translate(canvas.width / 2, canvas.height / 2);
      paintCatalogIcon(ctx, item, color.hex, canvas.width * 0.9, canvas.height * 0.9);
      ctx.restore();
    });
  }

  private partnerAudio: HTMLAudioElement | null = null;
  private audioWatch = 0;
  readonly audioState = { playing: false, blocked: false, kicks: 0 };

  private ensurePartnerAudio(stream: MediaStream): void {
    if (!this.liveAudio) return;
    if (!this.partnerAudio) {
      const el = document.createElement('audio');
      el.autoplay = true;
      el.controls = true;
      el.setAttribute('playsinline', '');
      el.dataset.partnerAudio = '1';
      el.className = 'partner-audio';
      el.muted = !this.voiceOpen();
      el.volume = 1;
      // Chrome's built-in style is `audio:not([controls]) { display: none !important }`.
      // An element hidden that way can stay silent, so the controls stay on and the element stays in the page.
      document.body.appendChild(el);
      this.partnerAudio = el;
      const kick = () => this.kickPartnerAudio();
      window.addEventListener('pointerdown', kick, true);
      window.addEventListener('keydown', kick, true);
      // Some browsers pause remote audio after a tab switch or device change: check every 2 s.
      this.audioWatch = window.setInterval(kick, 2000);
    }
    const tracks = stream.getAudioTracks();
    if (tracks.length === 0) return;
    const current = this.partnerAudio.srcObject instanceof MediaStream ? this.partnerAudio.srcObject : null;
    const same = !!current && current.getAudioTracks().length === tracks.length && current.getAudioTracks().every((track, index) => track === tracks[index]);
    if (!same) this.partnerAudio.srcObject = new MediaStream(tracks);
    this.kickPartnerAudio();
  }

  private kickPartnerAudio(): void {
    this.onVoiceGesture();
    const el = this.partnerAudio;
    if (!el || !el.srcObject) return;
    // The element keeps playing muted outside the store, so the voice can open without a new start.
    el.muted = !this.voiceOpen();
    el.volume = 1;
    if (!el.paused) {
      this.audioState.playing = true;
      return;
    }
    this.audioState.kicks += 1;
    void el.play().then(() => {
      this.audioState.playing = true;
      this.audioState.blocked = false;
      this.log.push(performance.now(), { type: 'partner_audio', actor: 'system', playing: true });
      this.paintDebug();
    }).catch(() => {
      this.audioState.playing = false;
      if (!this.audioState.blocked) this.log.push(performance.now(), { type: 'partner_audio', actor: 'system', playing: false, blocked: true });
      this.audioState.blocked = true;
      this.paintDebug();
    });
  }

  private paintPartnerFeed(): void {
    this.paintMicState();
    const canvas = this.q<HTMLCanvasElement>('[data-partner-canvas]');
    const video = this.q<HTMLVideoElement>('[data-partner-video]');
    if (!canvas || !video) return;
    const live = this.partner instanceof LivePartner ? this.partner.stream : null;
    video.hidden = !live;
    canvas.hidden = false;
    // The picture stays muted. Voice uses a separate element and only the audio tracks, so muting the
    // video cannot silence the microphone (one MediaStream attached to a muted video drops the audio).
    video.muted = true;
    video.volume = 0;
    if (live) {
      const tracks = live.getVideoTracks();
      const current = video.srcObject instanceof MediaStream ? video.srcObject : null;
      const same = !!current && current.getVideoTracks().length === tracks.length && current.getVideoTracks().every((track, index) => track === tracks[index]) && current.getAudioTracks().length === 0;
      if (!same) {
        video.srcObject = new MediaStream(tracks);
        void video.play().catch(() => undefined);
      }
      this.ensurePartnerAudio(live);
    }
    if (!live) this.watchPartnerAudio(null);
    const local = this.phase === 'store' ? this.storeState : this.practiceState;
    const state = this.link
      ? { ...local, worn: { sunglasses: this.partnerLook.sunglasses, hats: this.partnerLook.hats }, colorIndex: { ...local.colorIndex, ...this.partnerLook.colors } }
      : local;
    const emoji = this.partnerEmoji && this.partnerEmoji.until > performance.now() ? this.partnerEmoji.code : '';
    canvas.classList.toggle('is-overlay', !!live);
    drawPartnerFeed(canvas, { now: performance.now(), pose: this.pose, state, catalog: this.config.catalog, emoji, overlay: !!live });
  }

  private drawMirror = (): void => {
    const state = this.phase === 'store' ? this.storeState : this.practiceState;
    const light = this.config.session.lighting[state.lightingIndex % this.config.session.lighting.length];
    const landmarks = this.inbound.sim ? simLandmarks() : (this.latest?.faceLandmarks ?? null);
    const drawn = this.mirror.draw({
      sim: this.inbound.sim,
      video: this.inbound.sim ? null : this.video,
      landmarks,
      matrix: this.latest?.matrix ?? null,
      hands: this.latest?.hands ?? [],
      showLandmarks: this.showLandmarks,
      state,
      catalog: this.config.catalog,
      grade: light.grade,
      now: performance.now(),
      smoothAlpha: this.config.session.smoothAlpha,
      hideAfterMs: this.config.session.overlayHideMs,
      lifting: this.carryFromWorn ? this.carrying : null,
    });
    this.copyToShare();
    this.copyToRecord();
    if (this.phase === 'webcam') this.noteFace(this.inbound.sim ? true : drawn.faceVisible, performance.now());
    if (this.phase === 'store' && state.stageToken !== this.capturedToken) {
      this.capturedToken = state.stageToken;
      const canvas = this.canvas();
      const img = this.q<HTMLImageElement>('[data-stage-img]');
      if (canvas && img) {
        this.stageUrl = canvas.toDataURL('image/jpeg', 0.72);
        img.src = this.stageUrl;
        img.hidden = false;
      }
    }
  };

  private loop = (): void => {
    if (!this.looping) return;
    const now = performance.now();
    if (this.phase === 'store') {
      this.partner.tick(now);
      this.updatePrompts(this.storeNow());
      this.syncStore();
      if (now >= this.storeEndAt) {
        this.endStore();
        return;
      }
    } else if (this.phase === 'tutorial') {
      this.syncPractice();
    }
    this.drawMirror();
    this.paintPartnerFeed();
    this.paintDebug();
    this.loopRaf = requestAnimationFrame(this.loop);
  };

  private startLoop(): void {
    if (this.looping) return;
    this.looping = true;
    this.loopRaf = requestAnimationFrame(this.loop);
  }

  private onTrack(frame: TrackFrame): void {
    this.latest = frame;
    const now = performance.now();
    if (this.phase === 'store') {
      const faceOk = !!frame.faceLandmarks;
      const faceEvent = this.faceClock.update(faceOk, now);
      if (faceEvent === 'start') this.log.push(now, { type: 'tracking_lost_start', actor: 'system', quality: 0 });
      if (faceEvent === 'end') this.log.push(now, { type: 'tracking_lost_end', actor: 'system', quality: 1 });
      this.handClock.update(frame.hands.length > 0, now);
      const sampleEvery = this.config.session.trackingSampleMs;
      if (now - this.lastSamplePerf >= sampleEvery) {
        this.lastSamplePerf = now;
        this.log.push(now, { type: 'tracking_sample', actor: 'system', face: faceOk, hands: frame.hands.length, fps: frame.fps });
      }
    }
    if (this.phase === 'cart' && !this.inbound.sim) this.applyCartHands(frame.hands);
    if (this.phase === 'tutorial' || this.phase === 'store') {
      if (!this.inbound.sim) this.applyHands(frame.hands, frame.faceLandmarks);
      const face = frame.faceLandmarks ? { nose: frame.faceLandmarks[1], chin: frame.faceLandmarks[152], top: frame.faceLandmarks[10] } : null;
      const gestures = this.recognizer.update({ now, hands: frame.hands, face, thresholds: this.config.gestures });
      for (const gesture of gestures) this.routeRecognized(gesture);
      this.suppressPinchFallback = false;
    }
  }

  private routeRecognized(gesture: RecognizedGesture): void {
    if (this.phase === 'tutorial') {
      this.log.push(performance.now(), {
        type: 'gesture',
        actor: 'participant',
        gesture: gesture.gesture,
        hand: gesture.hand,
        x: Math.round(gesture.x * 1000) / 1000,
        y: Math.round(gesture.y * 1000) / 1000,
      });
      if (this.config.copy.tutorialSteps[this.tutorialIndex]?.gesture === 'effect') {
        this.applyEffectInput({ type: 'gesture', gesture: gesture.gesture, actor: 'participant' });
      }
      this.noteTutorial(gesture.gesture, gesture.hand);
      return;
    }
    this.handleGesture({ ...gesture, actor: 'participant' });
  }

  private railForSwipe(gesture: GestureEvent): Rail {
    const canvas = this.canvas();
    if (!canvas) return this.storeState.focus;
    const rect = canvas.getBoundingClientRect();
    const clientX = rect.left + gesture.x * rect.width;
    const clientY = rect.top + gesture.y * rect.height;
    const rail = document.elementFromPoint(clientX, clientY)?.closest('[data-rail]')?.getAttribute('data-rail');
    if (rail === 'sunglasses' || rail === 'hats') return rail;
    const local = (clientX - rect.left) / Math.max(1, rect.width);
    if (local < 0.33) return 'sunglasses';
    if (local > 0.67) return 'hats';
    return this.storeState.focus;
  }

  private hitData(point: { x: number; y: number }, selector: string, attr: string, pad = 22): string | null {
    const stage = this.shell.stage.getBoundingClientRect();
    const px = stage.left + point.x * stage.width;
    const py = stage.top + point.y * stage.height;
    let bestId: string | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    this.shell.stage.querySelectorAll<HTMLElement>(selector).forEach((node) => {
      const rect = node.getBoundingClientRect();
      if (px < rect.left - pad || px > rect.right + pad || py < rect.top - pad || py > rect.bottom + pad) return;
      const id = node.dataset[attr] ?? '';
      if (!id) return;
      const d = Math.hypot(px - (rect.left + rect.width / 2), py - (rect.top + rect.height / 2));
      if (d < bestD) {
        bestD = d;
        bestId = id;
      }
    });
    return bestId;
  }

  private paintHover(point: { x: number; y: number }): void {
    const stage = this.shell.stage.getBoundingClientRect();
    const px = stage.left + point.x * stage.width;
    const py = stage.top + point.y * stage.height;
    const pad = 16;
    this.shell.stage.querySelectorAll<HTMLElement>('[data-item-id], [data-effect], [data-emoji], [data-press], [data-swatch]').forEach((node) => {
      const rect = node.getBoundingClientRect();
      const on = px >= rect.left - pad && px <= rect.right + pad && py >= rect.top - pad && py <= rect.bottom + pad;
      node.classList.toggle('is-hover', on);
    });
  }

  private lastEffectPick = -Infinity;

  private selectEffect(name: EffectName): void {
    const pickedAt = performance.now();
    if (pickedAt - this.lastEffectPick < 700) return;
    this.lastEffectPick = pickedAt;
    // Tutorial: effects only work on the effect step.
    if (this.phase === 'tutorial' && this.config.copy.tutorialSteps[this.tutorialIndex]?.gesture !== 'effect') return;
    this.swallowPinch = true;
    // Pinching the effect that is playing stops it (for both people in a joint store).
    if (this.phase === 'store' && this.storeState.effects.some((effect) => effect.name === name)) {
      this.cancelEffect(name, 'participant');
      if (this.link) this.link.sendCancel(name);
      return;
    }
    this.applyEffectInput({ type: 'select', name, actor: 'participant' });
    if (this.link && this.phase === 'store') this.link.sendAttempt(name);
    this.echoScriptedSelect(name);
  }

  /** Scripted partner (no live room): pinches the same effect shortly after the participant, inside the window. */
  private echoScriptedSelect(name: EffectName): void {
    if (this.link || this.plan.participation !== 'joint' || this.phase !== 'store') return;
    const key = `echo:${name}`;
    if (this.reactiveTimers.has(key)) return;
    const timer = window.setTimeout(() => {
      this.reactiveTimers.delete(key);
      if (this.phase !== 'store') return;
      this.log.push(performance.now(), { type: 'partner_action', actor: 'partner', action: 'select_effect', name, reactive: true });
      this.pose = 'pinch';
      this.poseUntil = performance.now() + 1600;
      this.applyEffectInput({ type: 'select', name, actor: 'partner' });
    }, 700);
    this.reactiveTimers.set(key, timer);
  }

  private applyEffectInput(input: EffectInput, now = performance.now()): void {
    const step = stepEffect(this.effectClock, {
      participation: this.plan.participation,
      now,
      windowMs: this.config.gestures.effectWindowMs,
      tutorial: this.phase === 'tutorial',
      input,
    });
    this.effectClock = step.clock;
    if (input.type === 'gesture' && input.actor === 'partner') {
      this.pose = input.gesture === 'one_hand' ? 'one_up' : input.gesture === 'two_hands' ? 'both_up' : input.gesture === 'pinch' ? 'pinch' : this.pose;
      this.poseUntil = now + 1600;
    }
    for (const entry of step.logs) {
      if (entry.type === 'effect_triggered' && step.source) this.lastTriggered = { name: entry.name, source: step.source };
      this.log.push(now, {
        type: entry.type,
        actor: input.actor ?? 'participant',
        name: entry.name,
        gesture: confirmLabel(this.plan.participation),
        ...(entry.type === 'effect_triggered' ? { source: step.source } : {}),
        ...(entry.type === 'effect_partner_match' && this.link ? { partner_mode: 'live' as const } : {}),
      });
    }
    if (step.trigger && step.source) this.fireSelected(step.trigger, step.source);
    if (this.phase === 'tutorial' && step.trigger) this.noteTutorial('effect');
    this.paintEffectArms();
  }

  private fireSelected(name: EffectName, source: 'joint' | 'solo'): void {
    const label = name === 'spotlight' ? 'Spotlight' : name === 'window_display' ? 'Window display' : 'Light show';
    if (this.phase === 'store') {
      if (this.link && source === 'joint') {
        // Variant in a live room: the host decides the outcome and sends it, so both screens match.
        if (this.pscActive && !this.decidesSharedEffects) {
          this.awaitHostEffect(name);
          return;
        }
        this.fireSharedEffect(name);
        return;
      }
      this.commit(effectIntent(name), { actor: 'participant', source, x: 0.5, y: 0.42, label });
      return;
    }
    const now = performance.now();
    const duration = this.config.session.effectDurationMs[name];
    this.practiceState.effects.push({ name, x: 0.5, y: 0.42, startedAt: now, durationMs: duration });
    this.syncPractice();
  }

  private refreshEffectArms(now: number): void {
    const step = stepEffect(this.effectClock, {
      participation: this.plan.participation,
      now,
      windowMs: this.config.gestures.effectWindowMs,
      input: { type: 'gesture', gesture: 'swipe', actor: 'participant' },
    });
    this.effectClock = step.clock;
    this.paintEffectArms();
  }

  private paintEffectArms(): void {
    const now = performance.now();
    const matched = this.effectClock.matchedUntil > now;
    const attempt = this.effectClock.attempt;
    const fresh = !!attempt && now - attempt.at <= this.config.gestures.effectWindowMs;
    const solo = this.plan.participation === 'individual' || this.phase === 'tutorial';
    const remain = attempt ? Math.max(0, 1 - (now - attempt.at) / this.config.gestures.effectWindowMs) : 0;
    this.shell.stage.querySelectorAll<HTMLElement>('[data-effect]').forEach((node) => {
      const pending = fresh && attempt?.name === node.dataset.effect;
      node.classList.toggle('is-armed', pending);
      node.classList.toggle('is-matched', matched && pending);
      node.style.setProperty('--remain', pending ? String(remain) : '0');
      const ring = node.querySelector<HTMLElement>('[data-step-ring]');
      if (ring) ring.hidden = !(pending && !solo);
      const state = node.querySelector('[data-effect-state]');
      if (!state || !node.dataset.effect) return;
      const name = node.dataset.effect as EffectName;
      const playing = this.phase === 'store' && this.storeState.effects.some((effect) => effect.name === name);
      node.classList.toggle('is-playing', playing);
      const text = playing ? ''
        : matched && attempt?.name === name ? 'Matched'
          : pending ? (attempt?.by === 'partner' ? 'Partner picked' : 'Waiting for partner')
            : '';
      if ((state as HTMLElement).dataset.text !== text) {
        (state as HTMLElement).dataset.text = text;
        setText(state, text ? bi(text) : '');
      }
    });
    if (matched) this.sawArmed = false;
    else if (fresh) this.sawArmed = true;
    else if (this.sawArmed) {
      this.sawArmed = false;
      this.missedUntil = now + 2200;
    }
    const banner = this.q('[data-arm]');
    if (banner) {
      const missed = !solo && !fresh && this.missedUntil > now;
      const show = (!solo && fresh && !!attempt) || missed;
      banner.hidden = !show;
      banner.classList.toggle('is-partner', !missed && !!attempt && attempt.by === 'partner');
      const seconds = Math.round(this.config.gestures.effectWindowMs / 1000);
      if (missed) setText(banner, bi('Missed — pinch it together again'));
      else if (show && attempt) {
        const zhName = ZH[effectTitle(attempt.name)] ?? effectTitle(attempt.name);
        setText(banner, attempt.by === 'partner'
          ? `Partner picked ${effectTitle(attempt.name)} — pinch it within ${seconds} s\n夥伴選了${zhName}，請在 ${seconds} 秒內捏它`
          : `${effectTitle(attempt.name)} — your partner must pinch it within ${seconds} s\n${zhName}：夥伴需在 ${seconds} 秒內也捏它`);
      }
    }
    const match = this.q('[data-match]');
    if (!match) return;
    if (this.plan.participation === 'individual') {
      match.hidden = true;
      return;
    }
    if (matched) {
      match.hidden = false;
      setText(match, bi('Matched'));
    } else if (fresh && attempt) {
      match.hidden = false;
      setText(match, attempt.by === 'partner' ? `Partner picked ${effectTitle(attempt.name)}\n夥伴選了${ZH[effectTitle(attempt.name)] ?? ''}` : bi('Waiting for partner'));
    } else {
      match.hidden = true;
      setText(match, '');
    }
  }

  private setSimHand(hand: { rawX: number; rawY: number; pinch: number } | null): void {
    if (!hand) {
      this.applyHands([], simLandmarks());
      return;
    }
    const landmarks = Array.from({ length: 21 }, () => ({ x: hand.rawX, y: hand.rawY }));
    landmarks[4] = { x: hand.rawX - hand.pinch / 2, y: hand.rawY };
    landmarks[8] = { x: hand.rawX + hand.pinch / 2, y: hand.rawY };
    this.applyHands([{ landmarks, handedness: 'Right' }], simLandmarks());
    this.suppressPinchFallback = false;
  }

  private applyHands(hands: TrackFrame['hands'], face: { x: number; y: number }[] | null): void {
    if (this.phase === 'cart') {
      this.applyCartHands(hands);
      return;
    }
    if (this.phase !== 'tutorial' && this.phase !== 'store') return;
    const hand = hands.slice().sort((a, b) => pinchSpan(a.landmarks) - pinchSpan(b.landmarks))[0];
    const point = hand ? mirroredPinch(hand.landmarks) : null;
    const closed = !!point && point.dist < this.config.gestures.pinchMaxWidthFrac;
    const justClosed = closed && !this.pinchHeld;
    // Hysteresis: the pinch counts as released only once the fingers open past the release width,
    // so a pinch that wobbles near the threshold does not fire twice.
    if (closed) this.pinchHeld = true;
    else if (!point || point.dist > this.config.gestures.pinchReleaseFrac) this.pinchHeld = false;
    const emojiHit = point ? this.hitData(point, '[data-emoji]', 'emoji') : null;
    const effectHit = point ? this.hitData(point, '[data-effect]', 'effect', 72) as EffectName | null : null;
    const swatchHit = point ? this.hitData(point, '[data-swatch]', 'swatch') : null;
    const removeHit = point ? this.hitData(point, '[data-remove]', 'remove') : null;
    // Pinch presses the tutorial's Continue / Continue anyway, so the whole flow works by hand.
    const pressHit = point ? this.hitData(point, '[data-press]:not([hidden]):not([disabled])', 'press') : null;
    let blocked = false;
    if (justClosed && !this.carrying) {
      if (pressHit) {
        this.q<HTMLButtonElement>(`#${pressHit}`)?.click();
        this.suppressPinchFallback = true;
        blocked = true;
      } else if (swatchHit) {
        const [itemId, indexText] = swatchHit.split('|');
        this.chooseColor(itemId, Number(indexText));
        this.suppressPinchFallback = true;
        blocked = true;
      } else if (removeHit === 'sunglasses' || removeHit === 'hats') {
        this.removeWorn(removeHit, 'chip');
        this.suppressPinchFallback = true;
        blocked = true;
      } else if (emojiHit) {
        this.sendEmoji(emojiHit);
        this.suppressPinchFallback = true;
        blocked = true;
      } else if (effectHit) {
        this.selectEffect(effectHit);
        this.suppressPinchFallback = true;
        blocked = true;
      }
    }
    const state = this.phase === 'store' ? this.storeState : this.practiceState;
    const wornRects: ShelfRect[] = (['sunglasses', 'hats'] as const).flatMap((slot) => {
      const box = this.mirror.hitRects[slot];
      const id = state.worn[slot];
      if (!box || !id) return [];
      return [{ id, x: box.x, y: box.y, w: box.w, h: box.h }];
    });
    const clear = !blocked && !emojiHit && !effectHit && !swatchHit && !removeHit;
    const hit = point && clear ? hitShelf(point.x, point.y, this.shelfRects(), 0.05) : null;
    const wornHit = point && clear ? hitShelf(point.x, point.y, wornRects, 0.03) : null;
    const onFace = point ? overFace(point.x, point.y, faceReleaseZone(face)) : false;
    if (point) this.paintHover(point);
    const next = stepCarry({
      carrying: this.carrying,
      fromWorn: this.carryFromWorn,
      point,
      hit,
      wornHit,
      onFace,
      closeDist: this.config.gestures.pinchMaxWidthFrac,
      openDist: this.config.gestures.pinchReleaseFrac,
    });
    if (next.event === 'remove' && next.itemId) {
      const worn = itemById(this.config.catalog, next.itemId);
      if (worn) this.removeWorn(worn.category, 'drag');
      this.suppressPinchFallback = true;
    } else if (next.event) {
      this.suppressPinchFallback = true;
      this.log.push(performance.now(), {
        type: next.event,
        actor: 'participant',
        itemId: next.itemId,
        x: point ? Math.round(point.x * 1000) / 1000 : null,
        y: point ? Math.round(point.y * 1000) / 1000 : null,
      });
      if (next.event === 'wear' && next.itemId) this.wearCarried(next.itemId);
    }
    this.carrying = next.carrying;
    this.carryFromWorn = next.fromWorn;
    this.handPoint = point ? { x: point.x, y: point.y, closed: point.dist < this.config.gestures.pinchReleaseFrac } : null;
    this.paintGrab();
  }

  private chooseColor(itemId: string, index: number): void {
    if (this.phase === 'store') {
      const intent = setColorIntent(this.storeState, this.config.catalog, itemId, index);
      if (intent.noop) return;
      this.logColor(itemId, intent.from ?? '', intent.to ?? '', 'pinch');
      this.commit(intent, { actor: 'participant', source: 'solo', x: 0.5, y: 0.85, label: 'Color' });
      return;
    }
    this.chooseColorNow(itemId, index);
  }

  private chooseColorNow(itemId: string, index: number): void {
    const state = this.phase === 'store' ? this.storeState : this.practiceState;
    const intent = setColorIntent(state, this.config.catalog, itemId, index);
    if (intent.noop) return;
    applyIntent(state, intent, this.config.catalog);
    this.logColor(itemId, intent.from ?? '', intent.to ?? '', 'pinch');
    this.noteAction(intent);
    this.publishLook();
    if (this.phase === 'store') this.syncStore();
    else this.syncPractice();
  }

  private logColor(itemId: string, from: string, to: string, method: 'pinch' | 'raise_hand'): void {
    const item = itemById(this.config.catalog, itemId);
    const color = item?.colors.find((entry) => entry.id === to);
    this.log.push(performance.now(), {
      type: 'color_change',
      actor: 'participant',
      itemId,
      from,
      to,
      method,
      color: color?.label ?? to,
    });
  }

  /** Color swatches sit at the bottom of each rail: sunglasses colors under the sunglasses, hat colors under the hats. */
  private paintSwatches(state: StoreState): void {
    const sig = `${state.worn.sunglasses ?? ''}|${state.worn.hats ?? ''}|${JSON.stringify(state.colorIndex)}`;
    if (sig === this.swatchSig) return;
    this.swatchSig = sig;
    for (const rail of ['sunglasses', 'hats'] as const) {
      const box = this.q<HTMLElement>(`[data-rail-colors="${rail}"]`);
      if (!box) continue;
      const item = itemById(this.config.catalog, state.worn[rail]);
      if (!item) {
        box.innerHTML = `<span class="rail-colors-empty">${esc(bi(rail === 'sunglasses' ? 'Left hand: color' : 'Right hand: color'))}</span>`;
        continue;
      }
      const index = state.colorIndex[item.id] ?? 0;
      const buttons = item.colors.map((color, colorIndex) => {
        const background = color.lens
          ? `linear-gradient(135deg, ${color.hex} 50%, ${color.lens} 50%)`
          : color.hex;
        return `<button type="button" class="swatch${colorIndex === index ? ' is-on' : ''}" data-swatch="${esc(item.id)}|${colorIndex}" style="background:${esc(background)}" aria-label="${esc(item.name)} ${esc(color.label)}"></button>`;
      }).join('');
      box.innerHTML = `<div class="swatch-row">${buttons}<span>${esc(bi(item.colors[index]?.label ?? ''))}</span></div>`;
    }
  }

  private removeWorn(slot: 'sunglasses' | 'hats', method: 'drag' | 'chip'): void {
    if (this.phase === 'store') {
      const itemId = this.storeState.worn[slot];
      if (!itemId) return;
      this.log.push(performance.now(), { type: 'remove', actor: 'participant', slot, item: itemId, method });
      this.commit({ action: 'remove', itemId, from: itemId, to: '' }, { actor: 'participant', source: 'solo', x: 0.5, y: 0.4 });
      return;
    }
    this.removeNow(slot, method);
  }

  private removeNow(slot: 'sunglasses' | 'hats', method: 'drag' | 'chip'): void {
    const state = this.phase === 'store' ? this.storeState : this.practiceState;
    const itemId = state.worn[slot];
    if (!itemId) return;
    applyIntent(state, { action: 'remove', itemId }, this.config.catalog);
    this.log.push(performance.now(), {
      type: 'remove',
      actor: 'participant',
      slot,
      item: itemId,
      method,
    });
    if (this.phase === 'store') this.syncStore();
    else this.syncPractice();
    this.publishLook();
  }

  /** Variant: in the store, every visible response waits the condition's delay. */
  private wearCarried(itemId: string): void {
    const point = this.handPoint ?? { x: 0.5, y: 0.45 };
    if (this.phase === 'store') {
      this.commit(pinchIntent(this.storeState, this.config.catalog, itemId), { actor: 'participant', source: 'solo', x: point.x, y: point.y, label: 'Try on' });
      return;
    }
    this.wearNow(itemId);
  }

  private wearNow(itemId: string): void {
    const state = this.phase === 'store' ? this.storeState : this.practiceState;
    if (!wearSlot(state, this.config.catalog, itemId)) return;
    this.noteAction({ action: 'tryon', itemId });
    if (this.phase === 'store') this.syncStore();
    else this.syncPractice();
    this.publishLook();
  }

  private publishLook(): void {
    if (!this.link) return;
    const state = this.phase === 'store' ? this.storeState : this.practiceState;
    this.link.sendLook({
      sunglasses: state.worn.sunglasses,
      hats: state.worn.hats,
      colors: { ...state.colorIndex },
    });
  }

  private publishGesture(gesture: GestureName): void {
    this.link?.sendGesture(gesture);
  }

  private onRemoteGesture(gesture: GestureName, _sent: number): void {
    if (!this.link || (this.phase !== 'store' && this.phase !== 'tutorial')) return;
    const now = performance.now(); // arrival time: never depend on the other computer's clock
    this.applyEffectInput({ type: 'gesture', gesture, actor: 'partner' }, now);
  }

  /** True when this session's PSC profile changes anything (variant). */
  private get pscActive(): boolean {
    const p = this.resolved.params;
    return (p.responseDelayMs || 0) > 0 || (p.locationJitterPx || 0) > 0 || p.consistency < 1;
  }

  /** Decide a shared effect (with the variant if assigned), tell the partner, and schedule it here. */
  private fireSharedEffect(name: EffectName): void {
    if (!this.link) return;
    // Start a moment from now on this computer's clock; the partner gets "in N ms", not a clock time.
    let playAt = Date.now() + 300;
    let actual = name;
    let psc: SharedEffectPsc | undefined;
    if (this.pscActive) {
      const outcome = applyPsc(effectIntent(name), {
        params: this.resolved.params,
        rand: mulberry32(hashSeed(`${this.pid}:${this.actionCount}`)),
        actionIndex: this.actionCount,
        catalog: this.config.catalog,
        lightingLabels: this.config.session.lighting.map((light) => light.label),
      });
      this.actionCount += 1;
      // Shared effects always play the one both people chose; variant keeps only the delay and the position offset here.
      actual = name;
      const rect = this.canvas()?.getBoundingClientRect();
      psc = {
        intended: name,
        delayMs: outcome.delayMs,
        x: clamp01(0.5 + outcome.jitterX / Math.max(1, rect?.width ?? 640)),
        y: clamp01(0.42 + outcome.jitterY / Math.max(1, rect?.height ?? 360)),
        jitterX: outcome.jitterX,
        jitterY: outcome.jitterY,
        consistent: true,
      };
      playAt += outcome.delayMs;
    }
    this.link.sendEffect(actual, playAt, psc);
    this.beginSharedEffect(actual, playAt, 'joint', psc);
  }

  /** One side decides shared variant effects: the smaller participant code, or the host if codes are not known yet. */
  private get decidesSharedEffects(): boolean {
    if (this.partnerPid && this.partnerPid !== this.pid) return this.pid < this.partnerPid;
    return this.liveRole !== 'guest';
  }

  /** Guest in a variant room waits for the host's decision; if none comes, it decides itself. */
  private awaitHostEffect(name: EffectName): void {
    // The decision can arrive just before or just after this side sees the match.
    const asked = performance.now();
    window.setTimeout(() => {
      if (this.destroyed || this.phase !== 'store' || this.hostEffectSeen >= asked - 3000) return;
      this.fireSharedEffect(name);
    }, 2000);
  }

  /** Start one shared effect at a local Date.now() instant so both browsers show it together. */
  private beginSharedEffect(name: EffectName, playAt: number, source: 'joint' | 'solo', psc?: SharedEffectPsc): void {
    if (this.phase !== 'store') return;
    const previous = this.sharedEffectAt.get(name);
    if (previous != null && Math.abs(previous - playAt) < 1500) return;
    this.sharedEffectAt.set(name, playAt);
    const label = name === 'spotlight' ? 'Spotlight' : name === 'window_display' ? 'Window display' : 'Light show';
    const x = psc?.x ?? 0.5;
    const y = psc?.y ?? 0.42;
    const delay = Math.max(0, playAt - Date.now());
    window.setTimeout(() => {
      if (this.destroyed || this.phase !== 'store') return;
      this.playEffect(name, x, y, label);
      const p = this.resolved.params;
      const fields = {
        actor: 'participant' as const,
        intended: effectIntent(psc?.intended ?? name),
        actual: effectIntent(name),
        itemId: null,
        itemName: null,
        from: name,
        to: name,
        delayMs: psc?.delayMs ?? 0,
        jitterX: psc?.jitterX ?? 0,
        jitterY: psc?.jitterY ?? 0,
        consistent: psc?.consistent ?? true,
        source,
        configuredDelayMs: p.responseDelayMs,
        configuredJitterPx: p.locationJitterPx,
        configuredConsistency: p.consistency,
      };
      const now = performance.now();
      this.log.push(now, { type: 'action', action: 'effect', ...fields });
      this.log.push(now, { type: 'effect', name, action: 'effect', ...fields });
      this.syncStore();
    }, delay);
  }

  private paintPartnerEffect(): void {
    const stage = this.q<HTMLElement>('[data-partner-stage]');
    if (!stage) return;
    const state = this.phase === 'store' ? this.storeState : this.practiceState;
    const active = state.effects.find((effect) => performance.now() - effect.startedAt < effect.durationMs);
    if (active) stage.dataset.show = active.name;
    else delete stage.dataset.show;
  }

  private get liveCopy(): boolean {
    return this.plan.participation === 'joint' && this.inbound.partnerMode === 'live';
  }

  /** Voice is on for a live room unless the URL says audio=off. Scripted mode never asks for it. */
  private get liveAudio(): boolean {
    return this.liveCopy && this.inbound.audio !== 'off';
  }

  private consentText(): string {
    if (!this.liveCopy) return this.config.copy.consentLead;
    return this.liveAudio ? this.config.copy.consentLive : this.config.copy.consentLiveQuiet;
  }

  private partnerMicOn = true;

  private paintMicState(): void {
    const button = this.q<HTMLElement>('[data-mic]');
    if (button) {
      setText(button, this.micLabel());
      button.classList.toggle('is-off', !this.micOn);
      button.classList.remove('is-join');
      button.hidden = false;
    }
    const partner = this.q('[data-partner-mic]');
    if (partner) {
      partner.hidden = this.partnerMicOn || !this.partnerMediaUp();
      setText(partner, bi("Partner's mic is off"));
    }
  }

  private micLabel(): string {
    return bi(this.micOn ? 'Mic on' : 'Mic off');
  }

  private micControl(): string {
    if (!this.liveAudio) return '';
    return `<button type="button" class="mic-toggle${this.micOn ? '' : ' is-off'}" data-mic="1">${esc(this.micLabel())}</button><p class="speaking" data-speaking hidden>${esc(bi('Speaking'))}</p><p class="partner-mic-off" data-partner-mic ${this.partnerMicOn || !this.partnerMediaUp() ? 'hidden' : ''}>${esc(bi("Partner's mic is off"))}</p>`;
  }

  /** Meters, the microphone menu, and Hear partner live in the debug panel only. */
  private debugVoiceHtml(): string {
    if (!this.liveAudio) return '';
    return `<div class="debug-voice" data-debug-voice>
      <p>${esc(bi('Say something — the bar should move'))}</p>
      <div class="level-row">
        <div class="level-col"><span>${esc(bi('You'))}</span><div class="level-track" data-local-meter><i data-local-meter-fill></i></div></div>
        <div class="level-col" data-remote-meter hidden><span>${esc(bi('Partner'))}</span><div class="level-track"><i data-remote-meter-fill></i></div></div>
      </div>
      <p data-meter-state></p>
      ${this.micPickerHtml()}
      <p data-mic-hint hidden></p>
      <p>${esc(bi('If you are in the same room, echo cancellation can quiet the voice. It stays on. Speak close to your own phone.'))}</p>
      <div data-hear-block hidden>
        <p>${esc(bi('Hear partner?'))}</p>
        <button type="button" data-hear-partner="yes">${esc(bi('Yes, I hear them'))}</button>
        <button type="button" data-hear-partner="no">${esc(bi('No, I hear nothing'))}</button>
        <button type="button" data-partner-voice="1">${esc(bi('Partner voice 🔊'))}</button>
      </div>
    </div>`;
  }

  /** Start sending the microphone and keep partner audio unmuted. A later call does nothing. */
  private joinVoice(): void {
    if (!this.liveAudio || this.voiceJoined) return;
    this.voiceJoined = true;
    this.micOn = true;
    this.applyMicEnabled();
    this.link?.sendMic(true);
    this.bindLocalMeter();
    this.kickPartnerAudio();
    this.log.push(performance.now(), { type: 'voice_join', actor: 'participant' });
    this.paintMicState();
    if (this.phase === 'store') this.syncStore();
  }

  private applyMicEnabled(): void {
    const tracks = [...(this.stream?.getAudioTracks() ?? []), ...(this.outgoing?.getAudioTracks() ?? [])];
    tracks.forEach((track) => { track.enabled = this.micOn; });
  }

  private toggleMic(): void {
    if (!this.liveAudio) return;
    this.micOn = !this.micOn;
    // Keep the same track on the call. enabled=false mutes it; removing it would drop m=audio.
    this.applyMicEnabled();
    this.bindLocalMeter();
    this.link?.sendMic(this.micOn);
    this.paintMicState();
    this.log.push(performance.now(), { type: this.micOn ? 'mic_on' : 'mic_off', actor: 'participant' });
    if (this.phase === 'store') this.syncStore();
  }

  /**
   * Meter a clone of the remote track. The original stays on the <audio> element.
   * Measuring the same track from Web Audio silences that element in Chrome, while it still says "playing".
   */
  private watchPartnerAudio(stream: MediaStream | null): void {
    const badge = this.q('[data-speaking]');
    if (!stream || !this.liveAudio || stream.getAudioTracks().length === 0) {
      this.remoteMeter.attach(null);
      if (badge) badge.hidden = true;
      return;
    }
    const onlyAudio = new MediaStream(stream.getAudioTracks());
    this.remoteMeter.attach(onlyAudio, this.primeMeter(), true);
    this.remoteMeter.resume();
    this.startVoiceWatch();
  }

  private startVoiceWatch(): void {
    if (this.voiceTimer || !this.liveAudio) return;
    this.voiceTimer = window.setInterval(() => this.sampleVoice(), 100);
  }

  private startRtcWatch(): void {
    if (this.rtcTimer || !this.link) return;
    void this.logMediaStats();
    this.rtcTimer = window.setInterval(() => void this.logMediaStats(), 2000);
  }

  private async logMediaStats(): Promise<void> {
    const report = await this.link?.mediaReport();
    if (!report || this.destroyed) return;
    const fields = report.fields;
    this.rtcLine = report.line;
    this.rtcBytesReceived = fields.bytesReceived;
    this.rtcBytesSent = fields.bytesSent;
    this.rtcAudioLevel = fields.audioLevel;
    this.log.push(performance.now(), { type: 'audio_stats', actor: 'system', ...fields });
    this.paintDebug();
  }

  private sampleVoice(): void {
    const local = this.localMeter.read();
    const remote = this.remoteMeter.read();
    const fill = this.shell.viewport.querySelector<HTMLElement>('[data-local-meter-fill]');
    if (fill) fill.style.width = `${Math.min(100, Math.round((local / 0.2) * 100))}%`;
    const remoteFill = this.shell.viewport.querySelector<HTMLElement>('[data-remote-meter-fill]');
    if (remoteFill) remoteFill.style.width = `${Math.min(100, Math.round((remote / 0.2) * 100))}%`;
    this.paintMeterState();
    this.paintSilentMic(local);
    const badge = this.q('[data-speaking]');
    if (badge) {
      const on = remote >= 0.06 && this.voiceOpen();
      badge.hidden = !on;
      if (on) setText(badge, bi('Speaking'));
    }
    if (this.inbound.debug) this.paintDebug();
  }

  private playPartnerVoice(): void {
    this.onVoiceGesture();
    const el = this.partnerAudio;
    if (el?.srcObject) {
      el.muted = !this.voiceOpen();
      el.volume = 1;
      this.audioState.kicks += 1;
      void el.play().then(() => {
        this.audioState.playing = true;
        this.audioState.blocked = false;
        this.log.push(performance.now(), { type: 'partner_audio', actor: 'system', playing: true, source: 'button' });
        this.paintDebug();
      }).catch(() => {
        this.audioState.playing = false;
        this.audioState.blocked = true;
        this.log.push(performance.now(), { type: 'partner_audio', actor: 'system', playing: false, blocked: true, source: 'button' });
        this.paintDebug();
      });
    }
    this.log.push(performance.now(), { type: 'partner_voice_play', actor: 'participant' });
  }

  /** Open or resume the meter context. Must run inside the click, before await. */
  private primeMeter(): AudioContext | null {
    if (typeof AudioContext === 'undefined') return null;
    if (!this.meterCtx || this.meterCtx.state === 'closed') this.meterCtx = new AudioContext();
    if (this.meterCtx.state === 'suspended') void this.meterCtx.resume().catch(() => undefined);
    this.localMeter.prime(this.meterCtx);
    this.remoteMeter.prime(this.meterCtx);
    return this.meterCtx;
  }

  /** Local meter uses the original mic track. A clone of that track stays silent on Windows. */
  private bindLocalMeter(): void {
    const tracks = this.stream?.getAudioTracks().filter((track) => track.readyState === 'live') ?? [];
    this.localMeter.attach(tracks.length ? new MediaStream(tracks) : null, this.primeMeter(), false);
    this.startVoiceWatch();
  }

  private micPickerHtml(): string {
    if (!this.liveAudio) return '';
    return `<label class="mic-pick">${esc(bi('Microphone'))}<select data-mic-device></select></label>`;
  }

  private async refreshMicList(): Promise<void> {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      this.mics = devices.filter((device) => device.kind === 'audioinput');
    } catch {
      this.mics = [];
    }
    this.paintMicPicker();
  }

  private paintMicPicker(): void {
    const current = this.stream?.getAudioTracks()[0]?.getSettings().deviceId ?? '';
    const options = this.mics.length
      ? this.mics.map((device) => `<option value="${esc(device.deviceId)}">${esc(device.label || 'Microphone')}</option>`).join('')
      : `<option value="${esc(current)}">${esc(this.inputLabel && this.inputLabel !== 'none' ? this.inputLabel : 'Microphone')}</option>`;
    this.shell.viewport.querySelectorAll<HTMLSelectElement>('[data-mic-device]').forEach((select) => {
      const sig = this.mics.map((device) => device.deviceId).join('|') || current;
      if (select.dataset.sig !== sig) {
        select.innerHTML = options;
        select.dataset.sig = sig;
      }
      if (current && [...select.options].some((option) => option.value === current)) select.value = current;
    });
    const hint = this.shell.viewport.querySelector<HTMLElement>('[data-mic-hint]');
    const silent = this.micLooksSilent(this.inputLabel);
    if (hint) {
      hint.hidden = !silent;
      if (silent) setText(hint, bi('This input often stays silent. Choose your headset or built-in microphone.'));
    }
  }

  private micLooksSilent(label: string): boolean {
    return /stereo mix|nvidia broadcast|virtual|cable output|what u hear|loopback|vb-audio/i.test(label);
  }

  private paintMeterState(): void {
    const node = this.shell.viewport.querySelector<HTMLElement>('[data-meter-state]');
    if (!node) return;
    const state = this.localMeter.state;
    const text = state === 'running'
      ? 'Meter: running'
      : state === 'suspended'
        ? 'Meter: suspended — tap the page'
        : 'Meter: not started';
    setText(node, bi(text));
    node.classList.toggle('is-suspended', state !== 'running');
  }

  private async switchMic(deviceId: string): Promise<void> {
    const current = this.stream?.getAudioTracks()[0];
    if (!this.stream || !deviceId || current?.getSettings().deviceId === deviceId) return;
    this.primeMeter();
    let fresh: MediaStream;
    try {
      fresh = await navigator.mediaDevices.getUserMedia({
        audio: { deviceId: { exact: deviceId }, echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        video: false,
      });
    } catch {
      this.log.push(performance.now(), { type: 'mic_device', actor: 'participant', reason: 'switch_failed', deviceId });
      return;
    }
    const track = fresh.getAudioTracks()[0];
    if (!track) return;
    track.enabled = this.micOn;
    const previous = this.stream.getAudioTracks().filter((item) => item !== track);
    await this.link?.replaceMic(track);
    previous.forEach((item) => {
      this.stream?.removeTrack(item);
      item.stop();
    });
    if (!this.stream.getAudioTracks().includes(track)) this.stream.addTrack(track);
    if (this.shareTrack) this.noteOutgoing(new MediaStream([this.shareTrack, track]));
    this.bindLocalMeter();
    await this.noteInputDevice('switch');
    this.paintMicPicker();
  }

  /** In the store, a flat mic for 10 seconds is a small toast, not a blocking screen. */
  /** The silent-mic toast is not shown to participants: it covered the partner's picture. The debug panel keeps the level. */
  private paintSilentMic(_level: number): void {
    const toast = this.q('[data-mic-toast]');
    if (toast) toast.hidden = true;
  }


  private async noteInputDevice(reason: string): Promise<void> {
    const track = this.stream?.getAudioTracks()[0];
    if (!track) {
      this.inputLabel = 'none';
      this.paintDebug();
      return;
    }
    const settings = track.getSettings();
    const flag = (value: unknown): boolean | undefined => (typeof value === 'boolean' ? value : undefined);
    this.appliedAudio = {
      echoCancellation: flag(settings.echoCancellation),
      noiseSuppression: flag(settings.noiseSuppression),
      autoGainControl: flag(settings.autoGainControl),
    };
    let label = track.label;
    if (!label) {
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        label = devices.find((device) => device.kind === 'audioinput' && device.deviceId === settings.deviceId)?.label ?? '';
      } catch {
        label = '';
      }
    }
    this.inputLabel = label || 'microphone';
    this.log.push(performance.now(), {
      type: 'mic_device',
      actor: 'participant',
      reason,
      label: this.inputLabel,
      deviceId: settings.deviceId ?? '',
      sampleRate: settings.sampleRate ?? null,
      channelCount: settings.channelCount ?? null,
      echoCancellation: flag(settings.echoCancellation) ?? null,
      autoGainControl: flag(settings.autoGainControl) ?? null,
      noiseSuppression: flag(settings.noiseSuppression) ?? null,
      muted: track.muted,
      enabled: track.enabled,
      readyState: track.readyState,
      audioContext: this.localMeter.state,
    });
    this.paintDebug();
    this.paintMicPicker();
  }

  /** Joint rooms: a box to type the room code a partner sent, instead of opening a new room. */
  private joinRoomBox(): string {
    if (!this.liveCopy || this.plan.participation !== 'joint') return '';
    return `<div class="join-room">
      <div class="join-row"><label for="room-input">${esc(bi('Have a room code from your partner? Join their room:'))}</label><input id="room-input" type="text" autocomplete="off" autocapitalize="characters" maxlength="12" placeholder="${isEnglishOnly() ? 'Room code' : 'Room code 房間代碼'}"><button type="button" class="ghost" id="join-room">${esc(bi('Join room'))}</button></div>
      <p class="join-hint" data-join-hint hidden></p>
    </div>`;
  }

  private joinRoomFromInput(): void {
    const typed = this.q<HTMLInputElement>('#connect-id')?.value.trim();
    if (typed) { this.connectId = typed; saveConnectId(typed); }
    const input = this.q<HTMLInputElement>('#room-input');
    const hint = this.q('[data-join-hint]');
    const room = sanitizeRoom(input?.value ?? '');
    if (!room) {
      if (hint) { hint.hidden = false; setText(hint, bi('That code does not look right. Room codes are 4 to 12 letters or numbers.')); }
      input?.focus();
      return;
    }
    if (room === this.inbound.room) {
      if (hint) { hint.hidden = false; setText(hint, bi('That is already your room. Send the link above to your partner.')); }
      return;
    }
    this.log.push(performance.now(), { type: 'room_join_typed', actor: 'participant', room });
    // Same address the host's share link uses, plus an explicit microphone. A missing audio flag used to
    // look like "audio off" on this path; live mode treats anything except audio=off as on, and we set it.
    const url = new URL(window.location.href);
    url.searchParams.set('room', room);
    url.searchParams.set('partner', 'live');
    url.searchParams.delete('seat');
    if (url.searchParams.get('audio') !== 'off') url.searchParams.set('audio', 'on');
    void this.joinGroupOf(room, url);
  }

  /**
   * A room made through the shared duo link (duo.html) belongs to one group. A friend who types its code here
   * follows the host's group, so the pair is never split. Any other room, or no answer, leaves the link as is.
   */
  private async joinGroupOf(room: string, url: URL): Promise<void> {
    const endpoint = (this.config.session.duoEntryEndpoint ?? '').trim();
    if (endpoint && (DUO_GROUPS as readonly string[]).includes(this.plan.code)) {
      const cond = await askRoomGroup(endpoint, room);
      if (cond && cond !== this.plan.code) url.searchParams.set('cond', cond);
    }
    window.location.replace(url.toString());
  }

  private paintRoomLine(): void {
    const room = this.q('[data-room-code]');
    if (!room) return;
    const code = this.inbound.room ?? '';
    room.hidden = !code;
    if (code) setText(room, `Room ${code}\n房間 ${code}`);
  }

  private liveBanner(showRoom = true): string {
    if (!this.liveCopy) return '';
    const room = showRoom && this.inbound.room ? (isEnglishOnly()
      ? `<p class="live-room">Room <b>${esc(this.inbound.room.toUpperCase())}</b> · 2 people max</p>`
      : `<p class="live-room">Room 房間 <b>${esc(this.inbound.room.toUpperCase())}</b> · 2 people max 最多兩人</p>`) : '';
    return `<div class="live-banner"><p data-live-status></p>${room}<div class="live-share" data-live-share hidden><p>${esc(bi('Send this room link to your partner.'))}</p><p class="live-link" data-live-link></p><button type="button" class="live-copy" data-copy-link="1">${esc(bi('Copy room link'))}</button></div></div>`;
  }

  private liveStatusText(): string {
    if (!this.liveCopy) return '';
    if (this.liveStatus.state === 'waiting' && this.inbound.entry) return bi('Waiting for your partner. Send them the room link below.');
    if (this.liveStatus.state === 'waiting') return bi('Not connected yet. Your partner must open this same link (it contains the room). Opening the survey link again starts a different room, so microphones, emoji, and effects will not cross.');
    if (this.liveStatus.state === 'connecting') return bi('Connecting…');
    if (this.liveStatus.state === 'connected') return bi('Connected');
    if (this.liveStatus.state === 'reconnecting') return bi('Partner disconnected. Reconnecting…');
    if (this.liveStatus.state === 'full') return bi('This room already has two people.');
    return this.liveStatus.message;
  }

  private async copyShareLink(button: HTMLButtonElement): Promise<void> {
    if (!this.shareLink) return;
    try {
      await navigator.clipboard.writeText(this.shareLink);
      setText(button, bi('Copied'));
    } catch {
      setText(button, bi('Select the link and copy it'));
    }
    window.setTimeout(() => { setText(button, bi('Copy room link')); }, 2000);
  }

  private paintLiveStatus(): void {
    const text = this.liveStatusText();
    // Show the partner link until the room is full or connected.
    // Only the person waiting alone sees the partner link; it disappears once the partner joins.
    const link = this.liveStatus.state === 'waiting' ? this.shareLink : '';
    this.shell.stage.querySelectorAll<HTMLElement>('[data-live-share]').forEach((node) => {
      node.hidden = !link;
    });
    this.shell.stage.querySelectorAll<HTMLElement>('.live-banner').forEach((node) => {
      node.classList.toggle('is-connected', this.liveStatus.state === 'connected');
    });
    this.shell.stage.querySelectorAll<HTMLElement>('[data-live-status]').forEach((node) => {
      node.hidden = !text;
      setText(node, text);
    });
    this.shell.stage.querySelectorAll<HTMLElement>('[data-live-link]').forEach((node) => {
      node.hidden = !link;
      setText(node, link);
    });
    this.paintRoomLine();
    this.paintDebug();
    this.autoLeaveWebcam();
  }

  private audioDebugLine(): string {
    const local = this.outgoing?.getAudioTracks() ?? this.stream?.getAudioTracks() ?? [];
    const remoteEl = this.partnerAudio;
    const remote = remoteEl?.srcObject instanceof MediaStream ? remoteEl.srcObject.getAudioTracks() : [];
    const tracks = (list: MediaStreamTrack[]) => list.length === 0
      ? 'none'
      : list.map((track) => `${track.readyState} ${track.enabled ? 'enabled' : 'disabled'} ${track.muted ? 'muted' : 'unmuted'}`).join(', ');
    const element = !remoteEl
      ? 'no element'
      : `${remoteEl.paused ? 'paused' : 'playing'} ${remoteEl.muted ? 'muted' : 'unmuted'} volume ${remoteEl.volume}`;
    return `Local mic: ${tracks(local)} · Remote mic: ${tracks(remote)} · Remote audio: ${element}`;
  }

  private audioFlag(value: boolean | undefined): string {
    if (value === true) return 'on';
    if (value === false) return 'off';
    return 'unset';
  }

  private levelDebugLine(): string {
    const asked = this.requestedAudio;
    const constraints = asked
      ? `echoCancellation ${this.audioFlag(asked.echoCancellation)} · noiseSuppression ${this.audioFlag(asked.noiseSuppression)} · autoGainControl ${this.audioFlag(asked.autoGainControl)}`
      : 'none';
    const applied = asked
      ? ` · applied echoCancellation ${this.audioFlag(this.appliedAudio.echoCancellation)} · noiseSuppression ${this.audioFlag(this.appliedAudio.noiseSuppression)} · autoGainControl ${this.audioFlag(this.appliedAudio.autoGainControl)}`
      : '';
    return `Local mic level: ${this.localMeter.level.toFixed(3)} · Remote level: ${this.remoteMeter.level.toFixed(3)} · Input: ${this.inputLabel} · Constraints: ${constraints}${applied} · AudioContext: local ${this.localMeter.state} · remote ${this.remoteMeter.state}`;
  }

  private onRemoteAttempt(name: EffectName, _sent: number): void {
    if (!this.link || this.phase !== 'store') return;
    // Match on arrival time: two computers' clocks can differ by seconds, which made a partner's pick look stale.
    this.applyEffectInput({ type: 'select', name, actor: 'partner' }, performance.now());
  }

  private paintDebug(): void {
    if (!this.inbound.debug) return;
    const info = this.link?.diagnostics;
    const pick = (selector: string) => this.shell.viewport.querySelector<HTMLElement>(selector);
    const status = pick('[data-debug-status]');
    const offset = pick('[data-debug-offset]');
    const last = pick('[data-debug-last]');
    const attempt = pick('[data-debug-attempt]');
    const mode = this.link ? `live ${this.liveStatus.state}` : this.plan.participation;
    if (status) status.textContent = `Mode ${mode} · data ${info?.data ? 'up' : 'down'} · media ${info?.media ? 'up' : 'down'} · ${info?.path || 'no path'} · ${info?.role || 'no role'}`;
    if (offset) offset.textContent = `Clock offset ${Math.round(info?.offset ?? 0)} ms`;
    const counts = this.link?.counts;
    if (last) last.textContent = `Last sync ${info?.last || 'none'} · sent ${counts?.sent ?? 0} · received ${counts?.received ?? 0} (${counts?.lastReceived || '-'})`;
    const audioLine = pick('[data-debug-audio]');
    if (audioLine) audioLine.textContent = this.audioDebugLine();
    const levels = pick('[data-debug-levels]');
    if (levels) {
      levels.dataset.localLevel = this.localMeter.level.toFixed(3);
      levels.dataset.remoteLevel = this.remoteMeter.level.toFixed(3);
      levels.textContent = this.levelDebugLine();
    }
    const rtc = pick('[data-debug-rtc]');
    if (rtc) {
      rtc.textContent = this.rtcLine || 'RTC waiting';
      rtc.dataset.bytesReceived = String(this.rtcBytesReceived);
      rtc.dataset.bytesSent = String(this.rtcBytesSent);
      rtc.dataset.audioLevel = String(this.rtcAudioLevel);
    }
    const aec = pick('[data-debug-aec]');
    if (aec) aec.textContent = 'Same room: echo cancellation can erase a voice when both phones are together, even if the track says live and playing. Local mic level moves when this phone hears you. Remote level moves when the other phone\'s voice arrives. Echo cancellation stays on.';
    const armed = this.effectClock.attempt;
    if (attempt) {
      const playing = this.lastTriggered ? `Triggered ${this.lastTriggered.name} (${this.lastTriggered.source})` : 'No effect triggered';
      const pending = armed ? `Attempt ${armed.name} from ${armed.by}` : 'No effect attempt';
      attempt.textContent = `${pending} · ${playing}`;
    }
  }

  private shelfRects(): ShelfRect[] {
    const stage = this.shell.stage.getBoundingClientRect();
    if (stage.width < 2 || stage.height < 2) return [];
    return [...this.shell.stage.querySelectorAll<HTMLElement>('[data-item-id]')].flatMap((node) => {
      const id = node.dataset.itemId ?? '';
      if (!id) return [];
      const rect = node.getBoundingClientRect();
      return [{
        id,
        x: (rect.left - stage.left) / stage.width,
        y: (rect.top - stage.top) / stage.height,
        w: rect.width / stage.width,
        h: rect.height / stage.height,
      }];
    });
  }

  private paintGrab(): void {
    const cursor = this.q<HTMLElement>('[data-hand]');
    const ghost = this.q<HTMLElement>('[data-ghost]');
    if (cursor) {
      cursor.hidden = !this.handPoint;
      if (this.handPoint) {
        cursor.style.left = `${this.handPoint.x * 100}%`;
        cursor.style.top = `${this.handPoint.y * 100}%`;
        cursor.classList.toggle('is-pinching', this.handPoint.closed);
      }
    }
    if (!ghost) return;
    const show = !!this.carrying && !!this.handPoint;
    ghost.hidden = !show;
    if (!show || !this.handPoint || !this.carrying) {
      delete ghost.dataset.painted;
      return;
    }
    ghost.style.left = `${this.handPoint.x * 100}%`;
    ghost.style.top = `${this.handPoint.y * 100}%`;
    if (ghost.dataset.painted === this.carrying) return;
    ghost.dataset.painted = this.carrying;
    const canvas = ghost.querySelector('canvas');
    const item = itemById(this.config.catalog, this.carrying);
    const ctx = canvas?.getContext('2d');
    if (!canvas || !item || !ctx) return;
    const state = this.phase === 'store' ? this.storeState : this.practiceState;
    const color = item.colors[state.colorIndex[item.id] ?? 0];
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    ctx.translate(canvas.width / 2, canvas.height / 2);
    paintCatalogItem(ctx, item, color?.hex ?? '#333', canvas.width * 0.9);
    ctx.restore();
  }

  private markEffects(effects: { name: string }[]): void {
    const active = new Set(effects.map((effect) => effect.name));
    this.shell.stage.querySelectorAll<HTMLElement>('[data-effect]').forEach((node) => {
      node.classList.toggle('is-active', active.has(node.dataset.effect ?? ''));
    });
    const store = this.q('.store');
    if (!store) return;
    store.classList.toggle('is-spotlight', active.has('spotlight'));
    store.classList.toggle('is-window', active.has('window_display'));
    store.classList.toggle('is-lightshow', active.has('light_show'));
  }

  private resolveTarget(gesture: GestureEvent): GestureEvent['target'] {
    if (gesture.itemId) return { kind: 'item', itemId: gesture.itemId };
    if (gesture.target) return gesture.target;
    const canvas = this.canvas();
    if (!canvas) return null;
    const rect = canvas.getBoundingClientRect();
    const clientX = rect.left + gesture.x * rect.width;
    const clientY = rect.top + gesture.y * rect.height;
    const el = document.elementFromPoint(clientX, clientY);
    const itemId = el?.closest<HTMLElement>('[data-item-id]')?.dataset.itemId;
    if (itemId) return { kind: 'item', itemId };
    if (el?.closest('[data-target="stage"]')) return { kind: 'stage' };
    if (el?.closest('[data-target="look"]')) return { kind: 'look' };
    // Only a pinch whose point is on a product picks it. A pinch anywhere else (the face, the mirror) does nothing.
    return null;
  }

  private async ensureTracker(): Promise<void> {
    const base = assetUrl('models/wasm').replace(/\/$/, '');
    await this.tracker.init(base, assetUrl('models/face_landmarker.task'), assetUrl('models/hand_landmarker.task'), this.config.psc.minFaceConfidence);
  }

  private previewOnly: MediaStream | null = null;

  /** Picture only. The microphone must not be attached to this muted video, or the call sends silence. */
  private attachCameraPreview(): void {
    if (!this.video || !this.stream) return;
    const tracks = this.stream.getVideoTracks();
    if (!this.previewOnly || this.previewOnly.getVideoTracks()[0] !== tracks[0]) this.previewOnly = new MediaStream(tracks);
    this.video.muted = true;
    this.video.playsInline = true;
    if (this.video.srcObject !== this.previewOnly) this.video.srcObject = this.previewOnly;
  }

  private attachPreview(): void {
    const canvas = this.canvas();
    if (canvas) this.mirror.attach(canvas);
    this.video = this.q<HTMLVideoElement>('video.camera');
    if (this.video && this.stream) {
      this.attachCameraPreview();
      void this.video.play().catch(() => undefined);
    }
  }

  private mirrorHtml(): string {
    const badge = this.inbound.sim ? `<p class="sim-badge">${esc(bi('Simulation mode: no camera'))}</p>` : '';
    return `<video class="camera" playsinline autoplay muted></video><canvas data-mirror></canvas><div class="labels" data-labels></div><p class="lost" data-lost hidden>${esc(this.config.copy.trackingLost)}</p>${badge}`;
  }

  private frame(html: string): string {
    return html;
  }

  private brandLockup(): string {
    return `<p class="brand">${esc(this.config.brand.name)}</p>`;
  }

  private gateMessage(reason: 'browser' | 'mobile' | 'insecure'): string {
    if (reason === 'mobile') return this.config.copy.useDesktop;
    if (reason === 'insecure') return this.config.copy.httpsRequired;
    return this.config.copy.useChrome;
  }

  private setPhase(phase: Phase): void {
    if (phase !== 'handoff') this.lastStep = phase;
    this.phase = phase;
    this.log.setPhase(phase, performance.now());
    this.shell.stage.dataset.phase = phase;
    this.shell.stage.dataset.cond = this.plan.code;
    this.shell.stage.dataset.participation = this.plan.participation;
    this.noteStage();
  }

  /** Tell the partner when this person enters or leaves the try-on store, then mute or unmute their voice. */
  private noteStage(): void {
    const inStore = this.phase === 'store';
    if (this.link && this.sentInStore !== inStore) {
      this.sentInStore = inStore;
      try { this.link.sendStage(inStore); } catch { /* The channel may already be closed. */ }
    }
    this.applyVoiceGate();
  }

  /** Duo rooms: the partner's voice is heard only while both people are in the try-on store. */
  private voiceOpen(): boolean {
    return partnerVoiceOpen(this.phase, this.partnerInStore);
  }

  private applyVoiceGate(): void {
    if (!this.liveAudio) return;
    const open = this.voiceOpen();
    const el = this.partnerAudio;
    if (el) {
      el.muted = !open;
      if (open && el.srcObject && el.paused) this.kickPartnerAudio();
    }
    if (!open) {
      const badge = this.q('[data-speaking]');
      if (badge) badge.hidden = true;
    }
    if (this.voiceOpenNow !== open) {
      this.voiceOpenNow = open;
      this.log.push(performance.now(), { type: 'partner_voice', actor: 'system', open });
    }
  }

  private storeNow(): number {
    return Math.max(0, performance.now() - this.storeStartedPerf);
  }

  private canvas(): HTMLCanvasElement | null {
    return this.q<HTMLCanvasElement>('[data-mirror]');
  }

  private q<T extends Element = HTMLElement>(selector: string): T | null {
    return this.shell.stage.querySelector<T>(selector);
  }
}

function pinchSpan(landmarks: { x: number; y: number }[]): number {
  const thumb = landmarks[4];
  const index = landmarks[8];
  if (!thumb || !index) return 1;
  return Math.hypot(thumb.x - index.x, thumb.y - index.y);
}

/** Cart prices: US dollars on the English-only sites (IH, IL, JH-EN, JL), NT$ on the bilingual JH site. */
function cartCurrency(): Currency {
  return isEnglishOnly() ? 'USD' : 'NTD';
}

function esc(value: string): string {
  const safe = value.replace(/[&<>"']/g, (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char] ?? char);
  // Bilingual text arrives as "English\n中文": the Chinese line renders under the English one.
  // English-only conditions (IH, IL) drop the Chinese lines, including ones built inline in this file.
  const [first, ...all] = safe.split('\n');
  const rest = isEnglishOnly() ? all.filter((line) => !hasChinese(line)) : all;
  return rest.length ? `${first}${rest.map((line) => `<span class="zh">${line}</span>`).join('')}` : first;
}

/** Set bilingual text on a node (the Chinese line goes under the English line). */
function setText(node: Element, text: string): void {
  node.innerHTML = esc(text);
}

function clamp01(value: number): number {
  return Math.min(1, Math.max(0, value));
}

function poseFor(action: ScriptAction['action']): PoseName {
  if (action === 'present') return 'wave';
  if (action === 'lighting') return 'both_up';
  if (action === 'color') return 'one_up';
  if (action === 'tryon' || action === 'remove' || action === 'gesture') return 'pinch';
  if (action === 'browse') return 'swipe';
  return 'idle';
}

function doneKey(pid: string, cond: string): string {
  return `study4:done:${pid}:${cond}`;
}

function writeDone(pid: string, cond: string, params: SummaryParams): void {
  sessionStorage.setItem(doneKey(pid, cond), JSON.stringify(params));
}

function readDone(pid: string, cond: string): SummaryParams | null {
  const raw = sessionStorage.getItem(doneKey(pid, cond));
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SummaryParams;
  } catch {
    return null;
  }
}

function clearDone(pid: string, cond: string): void {
  sessionStorage.removeItem(doneKey(pid, cond));
}

function readLastLog(): Record<string, unknown> | null {
  const raw = sessionStorage.getItem('study4.lastLog');
  if (!raw) return null;
  try {
    return JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
}

function publicSummary(summary: SummaryNumbers, events: number): Record<string, number | boolean> {
  return {
    clips: summary.clipsSaved,
    tracklost: Math.round(summary.trackingLostMs / 1000),
    storems: summary.storeMs,
    tutok: summary.tutok ? 1 : 0,
    events,
    gestures: summary.gesturesN,
    effects: summary.effectsN,
    jointfx: summary.jointEffectsN,
  };
}

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

/** Left hand (screen left, sunglasses rail side) colors the sunglasses; right hand colors the hat. */
function railForHand(hand: GestureEvent['hand'] | undefined): 'sunglasses' | 'hats' {
  return hand === 'left' ? 'sunglasses' : 'hats';
}

/** After the countdown, the survey waits at most this long for the session row to be saved. */
const SAVE_WAIT_MAX_MS = 180000;
const CONNECT_KEY = 'study4.connectid';

/** Prolific ID from the link (connectid or participantId), else the one typed earlier in this tab. */
function readConnectId(): string {
  try {
    const q = new URLSearchParams(location.search);
    const fromLink = (q.get('connectid') ?? q.get('participantId') ?? '').trim();
    if (fromLink && !/^\{.*\}$|%/.test(fromLink)) return fromLink.slice(0, 64);
    return (sessionStorage.getItem(CONNECT_KEY) ?? '').slice(0, 64);
  } catch {
    return '';
  }
}

function saveConnectId(value: string): void {
  try { sessionStorage.setItem(CONNECT_KEY, value); } catch { /* Kept in memory only. */ }
}

/** The Sheet's laststep value for a page. */
function stepLabel(phase: Phase): string {
  const labels: Partial<Record<Phase, string>> = {
    consent: '1 consent 同意頁',
    webcam: '2 camera 鏡頭設定',
    tutorial: '3 tutorial 教學',
    tutorial_video: '3 tutorial 教學',
    interstitial: '4 waiting 進入商店前',
    store: '5 store 商店',
    cart: '6 cart 購物車',
    clips: '7 clips 精華片段',
  };
  return labels[phase] ?? phase;
}
