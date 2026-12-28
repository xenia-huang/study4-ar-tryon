import type { HandNotMouseCopy } from './handNotMouse';
import type { ClipEmailConfig } from './clips/mail';
export type Phase =
  | 'boot'
  | 'gate'
  | 'consent'
  | 'webcam'
  | 'tutorial'
  | 'tutorial_video'
  | 'interstitial'
  | 'store'
  | 'cart'
  | 'clips'
  | 'handoff'
  | 'resume';

export type Participation = 'joint' | 'individual' | 'watch';
export type Actor = 'participant' | 'partner' | 'system' | 'replay';
export type Rail = 'sunglasses' | 'hats';
export type GestureName = 'swipe' | 'pinch' | 'one_hand' | 'two_hands';
export type EffectName = 'spotlight' | 'window_display' | 'light_show';
export type PscProfileId = 'A' | 'B' | 'C' | 'D' | 'E' | 'F';
export type BlockReason =
  | 'browser'
  | 'mobile'
  | 'insecure'
  | 'camera'
  | 'bad_cond'
  | 'abandoned'
  | 'timeout'
  | 'left_page'
  | 'partner_disconnected'
  /** The camera worked, but no face was seen for webcamTimeoutMs. */
  | 'no_face'
  /** The partner was stopped at the camera check, so this person cannot go on either. */
  | 'partner_blocked'
  /** The store ended with no try-on by hand (sites listed in session.surveyNeedsTryOn): no survey. */
  | 'no_tryon'
  | 'other';
export type SessionStatus = 'complete' | 'incomplete' | 'blocked';
export type ActionSource = 'solo' | 'joint' | 'replay';
export type PoseName = 'idle' | 'wave' | 'swipe' | 'pinch' | 'one_up' | 'both_up';

export interface Colorway {
  id: string;
  label: string;
  /** Frame color. The swatch and the worn frame use this. */
  hex: string;
  /** Lens tint for sunglasses. The photo is shown unchanged when hex matches assetColor. */
  lens?: string;
}

export interface CatalogItem {
  id: string;
  name: string;
  category: Rail;
  /** Site-relative PNG. Null falls back to the built-in drawing. */
  asset: string | null;
  /** Hex of the photographed color. Other colorways are tinted from this image. */
  assetColor?: string;
  /** Point in the PNG, 0–1, that sits on the eyes or the top of the head. */
  anchor?: [number, number];
  /** Fraction down a hat PNG where the brim meets the hairline. */
  brim?: number;
  /** Hat width as a multiple of the face width. */
  wearScale?: number;
  /** Price in New Taiwan dollars (NT$): shown on the bilingual site and always the one saved to the Sheet. */
  price?: number;
  /** Price shown on the cart page of the English-only sites, in US dollars. */
  priceUsd?: number;
  colors: Colorway[];
}

export interface Catalog {
  sunglasses: CatalogItem[];
  hats: CatalogItem[];
}

export interface Brand {
  id: string;
  name: string;
  tagline: string;
  logo: string | null;
  colors: Record<string, string>;
}

export interface PscParams {
  responseDelayMs: number;
  locationJitterPx: number;
  consistency: number;
  delayJitterMs: number;
  jitterTryOn: boolean;
  yokedReplay: boolean;
  /** The three effect buttons get the delay only: no location jitter and no swapped effect. Other actions keep the full profile. */
  effectsDelayOnly?: boolean;
}

export interface PscConfig {
  lowProfile: PscProfileId;
  /** Variant profile for JL. 'A' until the joint variant is built. Defaults to lowProfile. */
  lowProfileJoint?: PscProfileId;
  minFaceConfidence: number;
  trackingLostGraceMs: number;
  reactiveJoin: boolean;
  reactiveJoinMinMs: number;
  reactiveJoinMaxMs: number;
  profiles: Record<PscProfileId, PscParams>;
}

export interface GestureThresholds {
  swipeMinWidthFrac: number;
  swipeMaxMs: number;
  swipeHorizontalRatio: number;
  pinchMaxWidthFrac: number;
  pinchMinHoldMs: number;
  pinchReleaseFrac: number;
  raiseHoldMs: number;
  /** After a raise fires, the same raise cannot fire again for this long (stops flicker from repeating it). */
  raiseCooldownMs?: number;
  /** One raised hand waits this long, so a second hand on its way up turns it into a both-hands raise. */
  oneHandHoldMs?: number;
  /** Left/right swipe to browse. Off in this study. */
  swipeEnabled?: boolean;
  raiseMargin: number;
  refractoryMs: number;
  basicCooldownMs: number;
  effectWindowMs: number;
}

export interface LightingPreset {
  id: string;
  label: string;
  grade: string;
  stage: string;
  bg: string;
}

export interface SessionConfig {
  partnerLabel: string;
  emoji: string[];
  storeDurationMs: number;
  /** 'video': watch the gesture video instead of the hands-on practice. */
  tutorialMode?: 'video' | 'practice';
  tutorialVideo?: string;
  /** Joint conditions: the same video plus the partner rule. */
  tutorialVideoJoint?: string;
  /** English-only joint sites (JH-EN, JL): the English joint video, hold cue burned in. */
  tutorialVideoJointEn?: string;
  /**
   * Seconds in each tutorial video where the "hold your hand up for 1 second" caption shows
   * (the raise-a-hand-to-change-color scene). Times match the video files; update them if a video is re-cut.
   */
  tutorialHoldCue?: { individual?: { from: number; to: number }[]; joint?: { from: number; to: number }[]; jointEn?: { from: number; to: number }[] };
  tutorialHelpMs: number;
  tutorialSkipMs: number;
  interstitialMs: number;
  clipsPhaseMs: number;
  clipDurationMs: number;
  maxClips: number;
  webcamStableMs: number;
  /** Researcher test runs with facecheck=skip only: Continue opens after this long even without a face. */
  webcamFallbackMs: number;
  /** No steady face within this long on the camera check: the study stops. */
  webcamTimeoutMs?: number;
  webcamGapMs: number;
  handoffDelayMs: number;
  /**
   * Conditions whose survey needs at least one try-on by hand in the store (sunglasses or a hat).
   * With none, the person sees no highlight clips and no survey, only a page asking them to return the study.
   */
  surveyNeedsTryOn?: string[];
  /** Sites that send the ticked highlight clips to an email address instead of saving them to the computer. */
  clipEmail?: ClipEmailConfig;
  /** Survey to open from the Take survey button when the link has no return URL. Empty: not set yet. */
  /** One survey link for all, or one per condition ({ IH, IL, JH, JL }). PID / {pid} in the link becomes the participant code. */
  surveyUrl?: string | Partial<Record<string, string>>;
  /** Google Apps Script web app that writes each finished session into the condition's Google Sheet. Empty = off. */
  sheetsEndpoint?: string;
  /** Apps Script web app for the solo entry link (solo.html, ?action=assign). Falls back to sheetsEndpoint. */
  soloEntryEndpoint?: string;
  /** Apps Script web app for the shared duo link (duo.html, ?action=assign&kind=duo and ?action=room). Empty = off. */
  duoEntryEndpoint?: string;
  /** The Finish button appears after this long in the store; 0 = from the start. The store still ends at storeDurationMs. */
  minStoreMs?: number;
  /** SHA-256 of the study access key (the k= link parameter). Empty: no key needed. */
  accessKeySha256?: string;
  overlayHideMs: number;
  trackingSampleMs: number;
  viewportMinWidth: number;
  viewportMinHeight: number;
  smoothAlpha: number;
  lighting: LightingPreset[];
  effectDurationMs: { spotlight: number; window_display: number; light_show: number };
}

export interface PromptDef {
  tMs: number;
  id: string;
  text: string;
  jointExtra?: string;
}

export interface CopyConfig {
  documentTitle: string;
  allowCamera: string;
  leave: string;
  enterStore: string;
  continue: string;
  continueAnyway: string;
  returnToSurvey: string;
  consentHeading: string;
  consentLead: string;
  /** Shown instead of consentLead when two browsers share a live room with voice. */
  consentLive: string;
  /** Live room with the microphone turned off by audio=off. */
  consentLiveQuiet: string;
  consentNext: string;
  consentSteps: string[];
  /** Extra start step and store hint, only for the condition codes it lists. */
  handNotMouse?: HandNotMouseCopy;
  lightingHint: string;
  webcamHeading: string;
  modelsFailed: string;
  lookingForFace: string;
  webcamHolding: string;
  webcamFallback: string;
  faceDetected: string;
  cameraDenied: string;
  cameraMissing: string;
  noFace: string;
  /** No try-on in the store on a site that needs one: no survey (host or solo). */
  noTryOn?: string;
  /** The same for an invited friend. */
  noTryOnFriend?: string;
  partnerBlocked: string;
  httpsRequired: string;
  useChrome: string;
  useDesktop: string;
  badCond: string;
  pscDisabled: string;
  missingPid: string;
  invalidPid: string;
  trackingLost: string;
  yourLookEmpty: string;
  widen: string;
  nothingToColor: string;
  nothingToColorGlasses: string;
  tutorialVideoTitle: string;
  tutorialVideoBody: string;
  tutorialVideoReplay: string;
  tutorialVideoWait: string;
  nothingToColorHat: string;
  stageEmpty: string;
  clipFull: string;
  partnerJoined: string;
  interstitial: string;
  interstitialPartner: string;
  practiceEyebrow: string;
  effectCues: string[];
  tutorialSteps: { gesture: GestureName | 'effect'; title: string; body: string }[];
  tutorialHelp: string;
  clipsHeading: string;
  clipsBody: string;
  clipsEmpty: string;
  clipsMarked: string;
  saveClip: string;
  savedClip: string;
  deleteClip: string;
  confirmClips: string;
  clipButton: string;
  returning: string;
  completeHeading: string;
  returnFallback: string;
  downloadLog: string;
  continueSurvey: string;
  redirectStuck: string;
  resumeHeading: string;
  resumeBody: string;
  tutorialDone: string;
  simKeys: string;
}

export interface ScriptAction {
  tMs: number;
  action: 'browse' | 'tryon' | 'remove' | 'color' | 'lighting' | 'gesture' | 'emoji' | 'idle' | 'present';
  rail?: Rail;
  direction?: 'next' | 'prev';
  itemId?: string;
  gesture?: GestureName;
  code?: string;
  pose?: PoseName;
  prompt?: string;
}

export interface PartnerScript {
  id: string;
  actions: ScriptAction[];
}

export interface AppConfig {
  brand: Brand;
  catalog: Catalog;
  psc: PscConfig;
  gestures: GestureThresholds;
  session: SessionConfig;
  prompts: { prompts: PromptDef[] };
  script: PartnerScript;
  copy: CopyConfig;
}

export interface Inbound {
  pid: string | null;
  rid: string | null;
  condRaw: string | null;
  returnUrl: string | null;
  debug: boolean;
  key: string | null;
  researcher: boolean;
  sim: boolean;
  hud: boolean;
  storeMs: number | null;
  handoffMs: number | null;
  clipsMs: number | null;
  stableMs: number | null;
  /** Researcher-only (facecheck=skip): the old face check that lets Continue open after webcamFallbackMs. For tests with a fake camera. */
  faceFallback: boolean;
  /** `live` only when the URL asks for a real partner. Otherwise the scripted partner stays. */
  partnerMode: 'scripted' | 'live';
  room: string | null;
  /** `local` is a same-browser test channel. Participants always use PeerJS. */
  signal: 'peerjs' | 'local';
  seat: 'host' | 'guest' | null;
  /** null means the live-mode default, which is on. */
  audio: 'on' | 'off' | null;
  /** Opened from the shared start page (solo.html or duo.html), or from a room link it made (entry=1). */
  entry: boolean;
  /** go=camera: the start page already took the Prolific ID and the camera, so start at the camera check. */
  goCamera: boolean;
}

export interface ConditionPlan {
  code: string;
  participation: Participation;
  /** Profile id this condition would use once the variant is implemented. */
  assignedProfile: PscProfileId;
  runnable: boolean;
  /** When set, the session must stop before the store. */
  block: 'bad_cond' | 'psc_disabled' | null;
}

export type HitTarget =
  | { kind: 'item'; itemId: string }
  | { kind: 'stage' }
  | { kind: 'look' }
  | { kind: 'worn'; itemId: string }
  | { kind: 'highlight'; itemId: string };

export interface GestureEvent {
  gesture: GestureName;
  actor: 'participant' | 'partner';
  hand: 'left' | 'right' | 'both';
  x: number;
  y: number;
  direction?: 'next' | 'prev';
  rail?: Rail;
  target?: HitTarget | null;
  itemId?: string;
}

export interface ActionIntent {
  action: 'browse' | 'tryon' | 'remove' | 'color' | 'lighting' | 'effect';
  itemId?: string;
  rail?: Rail;
  direction?: 'next' | 'prev';
  from?: string;
  to?: string;
  colorIndex?: number;
  lightingIndex?: number;
  effect?: EffectName;
  noop?: boolean;
}

export interface StudyEvent {
  tMs: number;
  tAbsMs: number;
  phase: Phase;
  type: string;
  actor: Actor;
  [key: string]: unknown;
}
