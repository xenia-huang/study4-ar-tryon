import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { canonicalizeCond, isLowCond, planCondition } from '../../src/conditions';
import { evaluateGate } from '../../src/gate';
import { makeHand, GestureRecognizer } from '../../src/gestures/recognizer';
import { buildSummary, Logger } from '../../src/log/logger';
import { createPartner, LivePartner, partnerActionTouchesStore } from '../../src/partner/adapters';
import { applyPsc, resolveSessionPsc } from '../../src/psc/pipeline';
import { effectPoint, findMatch, reactiveDelayMs } from '../../src/effects/match';
import { ClipBook } from '../../src/clips/book';
import { LossClock } from '../../src/tracking/loss';
import { buildHandoffUrl, newParticipantCode, parseInbound, partnerShareLink, summarySearchParams } from '../../src/survey/url';
import { createHash } from 'node:crypto';
import { faceRoll, hatOrigin, tryOnPlacement } from '../../src/store/mirror';
import { hitShelf, mirroredPinch, stepCarry } from '../../src/store/grab';
import { chooseFace } from '../../src/tracking/tracker';
import { advanceWebcamGate, freshWebcamGate } from '../../src/session/webcamGate';
import { isSpeaking, rmsLevel } from '../../src/partner/audioLevel';
import { clockSample, hostPeerId, sharedPlayDate } from '../../src/partner/protocol';
import { freshEffectClock, stepEffect } from '../../src/effects/activate';
import { formatRemaining, joinPublicUrl, keyMatches, sha256Hex } from '../../src/util';
import {
  applyIntent,
  browseIntent,
  colorIntent,
  createStoreState,
  lightingIntent,
  pinchIntent,
  setColorIntent,
  wearSlot,
} from '../../src/store/state';
import type { AppConfig, GestureThresholds, PscConfig } from '../../src/types';

const gestures = JSON.parse(readFileSync('config/gestures.json', 'utf8')) as GestureThresholds;
const baseGestures = gestures;
const psc = JSON.parse(readFileSync('config/psc.json', 'utf8')) as PscConfig;
const catalog = JSON.parse(readFileSync('config/catalog.json', 'utf8')) as AppConfig['catalog'];
const session = JSON.parse(readFileSync('config/session.json', 'utf8')) as AppConfig['session'];
const script = JSON.parse(readFileSync('config/partner-script.json', 'utf8')) as AppConfig['script'];

describe('conditions', () => {
  it('canonicalizes aliases', () => {
    expect(canonicalizeCond('jl')).toBe('JL');
    expect(canonicalizeCond('2')).toBe('JL');
    expect(canonicalizeCond('A')).toBe('PA');
    expect(canonicalizeCond('pjsMOKE')).toBe('PJSMOKE');
    expect(canonicalizeCond('nope')).toBeNull();
    expect(canonicalizeCond('jh-en')).toBe('JH-EN');
    expect(canonicalizeCond('JHEN')).toBe('JH-EN');
    expect(canonicalizeCond('jl-zh')).toBe('JL-ZH');
    expect(canonicalizeCond('JLZH')).toBe('JL-ZH');
  });

  it('runs JH-EN as joint standard, like JH', () => {
    expect(planCondition('JH-EN', 'C')).toMatchObject({ code: 'JH-EN', participation: 'joint', assignedProfile: 'A', runnable: true, block: null });
  });

  it('maps the 2x2 and blocks unimplemented pretest profiles', () => {
    expect(planCondition('JH', 'C')).toMatchObject({ participation: 'joint', assignedProfile: 'A', runnable: true });
    expect(planCondition('JL', 'C')).toMatchObject({ participation: 'joint', assignedProfile: 'C', runnable: true });
    expect(planCondition('JL-ZH', 'C')).toMatchObject({ code: 'JL-ZH', participation: 'joint', assignedProfile: 'C', runnable: true });
    expect(planCondition('JL-ZH', 'C', 'F').assignedProfile).toBe('F');
    expect(['JL', 'JL-ZH', 'IL', 'WL'].every((c) => isLowCond(c))).toBe(true);
    expect(['JH', 'JH-EN', 'IH', 'WH', 'PA', 'PJSMOKE'].some((c) => isLowCond(c))).toBe(false);
    expect(planCondition('IH', 'C')).toMatchObject({ participation: 'individual', assignedProfile: 'A' });
    expect(planCondition('4', 'B')).toMatchObject({ code: 'IL', assignedProfile: 'B' });
    expect(planCondition('WH', 'C')).toMatchObject({ participation: 'watch', assignedProfile: 'A' });
    expect(planCondition('WL', 'C')).toMatchObject({ participation: 'watch', assignedProfile: 'C' });
    expect(planCondition('PB', 'C').block).toBe('psc_disabled');
    expect(planCondition('PC', 'C').runnable).toBe(false);
    expect(planCondition('PD', 'C').runnable).toBe(false);
    expect(planCondition('PA', 'C')).toMatchObject({ participation: 'individual', assignedProfile: 'A', runnable: true });
    expect(planCondition('', 'C').block).toBe('bad_cond');
  });
});

describe('gate', () => {
  const desktop = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
  const edge = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36 Edg/120.0.0.0';
  it('allows desktop Chrome and Edge on HTTPS', () => {
    expect(evaluateGate({ userAgent: desktop, width: 1440, coarsePointer: false, secure: true, hasGetUserMedia: true })).toEqual({ ok: true });
    expect(evaluateGate({ userAgent: edge, width: 1440, coarsePointer: false, secure: true, hasGetUserMedia: true })).toEqual({ ok: true });
  });
  it('blocks mobile, insecure, and non-Chromium browsers', () => {
    expect(evaluateGate({ userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1', width: 390, coarsePointer: true, secure: true, hasGetUserMedia: true }).ok).toBe(false);
    expect(evaluateGate({ userAgent: desktop, width: 800, coarsePointer: true, secure: true, hasGetUserMedia: true })).toMatchObject({ reason: 'mobile' });
    expect(evaluateGate({ userAgent: desktop, width: 1440, coarsePointer: false, secure: false, hasGetUserMedia: true })).toMatchObject({ reason: 'insecure' });
    expect(evaluateGate({ userAgent: 'Mozilla/5.0 Firefox/121.0', width: 1440, coarsePointer: false, secure: true, hasGetUserMedia: true })).toMatchObject({ reason: 'browser' });
  });
});

describe('survey url', () => {
  it('resolves models and config under the GitHub Pages base', () => {
    const page = 'https://xenia-huang.github.io/study4-ar-tryon/index.html';
    const base = '/study4-ar-tryon/';
    expect(joinPublicUrl(base, 'models/wasm', page)).toBe('https://xenia-huang.github.io/study4-ar-tryon/models/wasm');
    expect(joinPublicUrl(base, 'models/face_landmarker.task', page)).toBe('https://xenia-huang.github.io/study4-ar-tryon/models/face_landmarker.task');
    expect(joinPublicUrl(base, 'models/hand_landmarker.task', page)).toBe('https://xenia-huang.github.io/study4-ar-tryon/models/hand_landmarker.task');
    expect(joinPublicUrl(base, 'config/brand.json', page)).toBe('https://xenia-huang.github.io/study4-ar-tryon/config/brand.json');
    expect(joinPublicUrl(base, 'models/wasm/vision_wasm_internal.wasm', page)).toBe(
      'https://xenia-huang.github.io/study4-ar-tryon/models/wasm/vision_wasm_internal.wasm',
    );
  });

  it('accepts a researcher session only when the passphrase hash matches', async () => {
    const passphrase = 'not-stored-in-git';
    const hash = await sha256Hex(passphrase);
    expect(hash).toBe(createHash('sha256').update(passphrase).digest('hex'));
    expect(keyMatches('', hash)).toBe(false);
    expect(keyMatches(hash, await sha256Hex('other'))).toBe(false);
    const inbound = parseInbound(
      'https://xenia-huang.github.io/study4-ar-tryon/?pid=abc&cond=JH&sim=1&storeMs=2000',
      hash,
      hash,
    );
    expect(inbound.researcher).toBe(true);
    expect(inbound.sim).toBe(true);
    expect(inbound.storeMs).toBe(2000);
  });

  it('ignores sim and duration overrides without the researcher key', () => {
    const inbound = parseInbound('https://study.example/?pid=abc&cond=jh&sim=1&storeMs=2000&key=nope&return=https%3A%2F%2Fsurvey.example%2Fnext%3Fkeep%3D1', 'study4-dev');
    expect(inbound.researcher).toBe(false);
    expect(inbound.sim).toBe(false);
    expect(inbound.storeMs).toBeNull();
    expect(inbound.returnUrl).toBe('https://survey.example/next?keep=1');
    expect(inbound.partnerMode).toBe('live');
    expect(inbound.audio).toBeNull();
  });

  it('uses a live room for joint links unless the URL asks for the scripted partner', () => {
    expect(parseInbound('https://study.example/?pid=abc&cond=JH&partner=scripted', 'hash').partnerMode).toBe('scripted');
    const share = new URL(partnerShareLink('https://study.example/?pid=abc&cond=JH&seat=host&return=https%3A%2F%2Fs.example%2Fx', 'ab12cd'));
    expect(share.searchParams.get('pid')).toBeNull();
    expect(share.searchParams.get('room')).toBe('ab12cd');
    expect(share.searchParams.get('partner')).toBe('live');
    expect(share.searchParams.get('seat')).toBeNull();
    expect(share.searchParams.get('return')).toBe('https://s.example/x');
    expect(share.searchParams.get('hostid')).toBeNull();
    // From the duo link: the host's Prolific ID goes along as hostid, never as participantId.
    const duo = new URL(partnerShareLink('https://study.example/?k=x&cond=JL&entry=1&participantId=HOSTID1&go=camera', 'ab12cd'));
    expect(duo.searchParams.get('hostid')).toBe('HOSTID1');
    expect(duo.searchParams.get('participantId')).toBeNull();
    expect(duo.searchParams.get('go')).toBeNull();
    expect(duo.searchParams.get('entry')).toBe('1');
    // Prolific's own parameters on the host's page never reach the friend's room link.
    const pro = new URL(partnerShareLink('https://study.example/?k=x&cond=JL&entry=1&participantId=HOSTID1&PROLIFIC_PID=HOSTID1&STUDY_ID=S1&SESSION_ID=X1', 'ab12cd'));
    for (const name of ['PROLIFIC_PID', 'STUDY_ID', 'SESSION_ID', 'participantId']) expect(pro.searchParams.get(name)).toBeNull();
    expect(pro.searchParams.get('hostid')).toBe('HOSTID1');
    expect(newParticipantCode()).toMatch(/^S4[A-HJ-NP-Z2-9]{8}$/);
  });

  it('treats k= as the study key, not a shared room', () => {
    const href = 'https://xenia-huang.github.io/study4-ar-tryon/?k=58xq5vbeut&cond=JH';
    const first = parseInbound(href, 'hash');
    const second = parseInbound(href, 'hash');
    expect(first.partnerMode).toBe('live');
    expect(first.room).toBeNull();
    expect(second.room).toBeNull();
    expect(first.audio).toBeNull();
    expect(parseInbound('https://xenia-huang.github.io/study4-ar-tryon/?k=58xq5vbeut&cond=IH', 'hash').partnerMode).toBe('live');
  });

  it('names the host peer from the room, not the participant id', () => {
    expect(hostPeerId('5f6z6k')).toBe('s45f6z6k');
    expect(hostPeerId('5f6z6k')).toBe(hostPeerId('5f6z6k'));
    expect(hostPeerId('5f6z6k')).not.toBe(hostPeerId('otherroom'));
  });

  it('reads a live room from the URL', () => {
    const live = parseInbound('https://study.example/?pid=abc&cond=JH&partner=live&room=ab12cd&audio=off', 'hash');
    expect(live.partnerMode).toBe('live');
    expect(live.room).toBe('ab12cd');
    expect(live.audio).toBe('off');
    expect(live.signal).toBe('peerjs');
    const quiet = parseInbound('https://study.example/?pid=abc&cond=JH&partner=live&room=bad', 'hash');
    expect(quiet.room).toBeNull();
  });

  it('measures partner speech without treating silence as speech', () => {
    const silence = new Uint8Array(32).fill(128);
    expect(rmsLevel(silence)).toBe(0);
    expect(isSpeaking(silence)).toBe(false);
    const loud = new Uint8Array(32);
    for (let i = 0; i < loud.length; i += 1) loud[i] = i % 2 ? 200 : 40;
    expect(isSpeaking(loud)).toBe(true);
    const sample = clockSample(1000, 1100, 1110, 1200);
    expect(sample.rtt).toBe(190);
    expect(sample.offset).toBe(5);
    expect(sharedPlayDate(5000, 5200, 0)).toBe(5500);
  });

  it('sends one row of numbers back to the survey, without the event log', () => {
    const built = buildHandoffUrl('https://survey.example/next?keep=1&pid=old', {
      pid: 'abc', mode: 2, psc: 1, cond: 'JH', status: 'complete', clips: 2, tracklost: '12.4', storesec: 300, replays: 1, tutok: 1, gestures: 20, tried: 5, effects: 3, jointfx: 2, emoji: 4,
      room: 'k3m9xz', seat: 'host', partnerpid: 'abc-b', buy: 1, buyqty: 3, buyval: 4570, buyitems: 'sunglass-aviator:black:2,hat-cap:khaki:1',
    });
    const url = new URL(built.url);
    expect(url.searchParams.get('pid')).toBe('abc');
    expect(url.searchParams.get('keep')).toBe('1');
    expect(url.searchParams.get('tried')).toBe('5');
    expect(url.searchParams.get('storesec')).toBe('300');
    expect(url.searchParams.get('replays')).toBe('1');
    expect(url.searchParams.has('storems')).toBe(false);
    expect([...url.searchParams.keys()].slice(1, 4)).toEqual(['pid', 'mode', 'psc']);
    expect(url.searchParams.get('buyitems')).toBe('sunglass-aviator:black:2,hat-cap:khaki:1');
    expect(url.searchParams.has('log')).toBe(false);
    expect(url.searchParams.has('events')).toBe(false);
    expect(summarySearchParams({ pid: 'a', mode: 1, psc: 1, cond: 'IH', status: 'complete', clips: 0, tracklost: '0.0', storesec: 1, tutok: 1, gestures: 0, tried: 0, effects: 0, jointfx: 0, emoji: 0 }).room).toBeUndefined();
  });
});

describe('psc hook', () => {
  const ctx = (rolls: number[]) => {
    let i = 0;
    return { params: resolveSessionPsc(planCondition('IL', 'E', 'A'), psc).params, rand: () => rolls[i++ % rolls.length], actionIndex: 0, catalog: catalog as never, lightingLabels: ['Neutral', 'Warm', 'Cool', 'Bright'] };
  };
  it('IL uses the low profile; JL stays high until the joint version is built', () => {
    expect(resolveSessionPsc(planCondition('IL', 'E', 'A'), psc)).toMatchObject({ appliedProfile: 'E', implementation: 'low-psc', deferred: false });
    expect(resolveSessionPsc(planCondition('JL', 'E', 'A'), psc).appliedProfile).toBe('A');
    expect(resolveSessionPsc(planCondition('JH', 'E', 'A'), psc).params.responseDelayMs).toBe(0);
  });
  it('variant: 5 s late, placed off the gesture, same result when the roll passes', () => {
    const out = applyPsc({ action: 'effect', effect: 'spotlight', from: 'spotlight', to: 'spotlight' }, ctx([1, 0, 0.1]));
    expect(out.delayMs).toBe(5000);
    expect(out.jitterX).toBe(80);
    expect(out.jitterY).toBe(-80);
    expect(out.consistent).toBe(true);
    expect(out.actual).toEqual(out.intended);
  });
  it('variant: a failed roll gives a different legal outcome', () => {
    const effect = applyPsc({ action: 'effect', effect: 'spotlight', from: 'spotlight', to: 'spotlight' }, ctx([0.5, 0.5, 0.9, 0]));
    expect(effect.consistent).toBe(false);
    expect(effect.actual.effect).not.toBe('spotlight');
    const color = applyPsc({ action: 'color', itemId: 'hat-cap', from: 'black', to: 'khaki', colorIndex: 1 }, ctx([0.5, 0.5, 0.9, 0]));
    expect(color.actual.colorIndex).not.toBe(1);
    const light = applyPsc({ action: 'lighting', from: 'Neutral', to: 'Warm', lightingIndex: 1 }, ctx([0.5, 0.5, 0.9, 0.6]));
    expect(light.actual.lightingIndex).not.toBe(1);
    expect(light.actual.to).toBe(['Neutral', 'Warm', 'Cool', 'Bright'][light.actual.lightingIndex ?? 0]);
    const tryon = applyPsc({ action: 'tryon', itemId: 'sunglass-round', rail: 'sunglasses', from: '', to: 'sunglass-round' }, ctx([0.5, 0.5, 0.9, 0.3]));
    expect(tryon.actual.itemId).not.toBe('sunglass-round');
    expect(tryon.actual.itemId?.startsWith('sunglass-')).toBe(true);
  });
});

describe('psc profile F (IL and JL): effect buttons only late', () => {
  const ctxF = (rolls: number[]) => {
    let i = 0;
    return { params: resolveSessionPsc(planCondition('IL', 'F', 'E'), psc).params, rand: () => rolls[i++ % rolls.length], actionIndex: 0, catalog: catalog as never, lightingLabels: ['Neutral', 'Warm', 'Cool', 'Bright'] };
  };
  it('the shipped config gives IL and JL profile F, with the same 5 s delay as before', () => {
    expect(psc.lowProfile).toBe('F');
    expect(psc.lowProfileJoint).toBe('F');
    expect(planCondition('IL', psc.lowProfile, psc.lowProfileJoint).assignedProfile).toBe('F');
    expect(planCondition('JL', psc.lowProfile, psc.lowProfileJoint).assignedProfile).toBe('F');
    expect(planCondition('JH', psc.lowProfile, psc.lowProfileJoint).assignedProfile).toBe('A');
    const { effectsDelayOnly, ...rest } = psc.profiles.F;
    expect(effectsDelayOnly).toBe(true);
    expect(rest).toEqual(psc.profiles.E);
  });
  it('on JL an effect is only late too', () => {
    const params = resolveSessionPsc(planCondition('JL', psc.lowProfile, psc.lowProfileJoint), psc).params;
    const out = applyPsc({ action: 'effect', effect: 'spotlight', from: 'spotlight', to: 'spotlight' }, { params, rand: () => 0.95, actionIndex: 0, catalog: catalog as never, lightingLabels: ['Neutral', 'Warm', 'Cool', 'Bright'] });
    expect(out.delayMs).toBe(5000);
    expect(out.jitterX).toBe(0);
    expect(out.jitterY).toBe(0);
    expect(out.actual).toEqual(out.intended);
  });
  it('an effect waits 5 s, stays on its button and plays the effect that was picked, even on a failed roll', () => {
    const out = applyPsc({ action: 'effect', effect: 'spotlight', from: 'spotlight', to: 'spotlight' }, ctxF([1, 0, 0.9, 0]));
    expect(out.delayMs).toBe(5000);
    expect(out.jitterX).toBe(0);
    expect(out.jitterY).toBe(0);
    expect(out.consistent).toBe(true);
    expect(out.actual).toEqual(out.intended);
  });
  it('other actions on IL keep the full low profile', () => {
    const color = applyPsc({ action: 'color', itemId: 'hat-cap', from: 'black', to: 'khaki', colorIndex: 1 }, ctxF([0.5, 0.5, 0.9, 0]));
    expect(color.delayMs).toBe(5000);
    expect(color.actual.colorIndex).not.toBe(1);
  });
});

describe('gestures', () => {
  // Face with the forehead top at y 0.3: a raised wrist must be above it with the fingers pointing up.
  const face = { nose: { x: 0.5, y: 0.45 }, chin: { x: 0.5, y: 0.7 }, top: { x: 0.5, y: 0.3 } };
  const up = (x: number, handedness?: 'Left' | 'Right') => makeHand({ handedness, 0: { x, y: 0.2 }, 4: { x: x + 0.04, y: 0.14 }, 8: { x: x - 0.04, y: 0.1 }, 12: { x, y: 0.08 } });
  const fire = (r: GestureRecognizer, t: number, hands: ReturnType<typeof makeHand>[], th = gestures) => r.update({ now: t, hands, face, thresholds: th }).map((e) => [e.gesture, e.hand]);

  it('swipe is off: a fast horizontal sweep does nothing', () => {
    const recognizer = new GestureRecognizer();
    const seen: string[] = [];
    for (let step = 0; step <= 4; step += 1) {
      const x = 0.2 + step * 0.08;
      const hands = [makeHand({ 0: { x, y: 0.7 }, 4: { x: x - 0.08, y: 0.62 }, 8: { x, y: 0.5 } })];
      seen.push(...recognizer.update({ now: step * 80, hands, face, thresholds: gestures }).map((e) => e.gesture));
    }
    expect(seen).not.toContain('swipe');
  });

  it('one hand above the forehead fires after a short hold, and reports the screen side', () => {
    const a = new GestureRecognizer();
    expect(fire(a, 0, [up(0.7)])).toEqual([]);
    expect(fire(a, 250, [up(0.7)])).toEqual([]);
    expect(fire(a, 460, [up(0.7)])).toEqual([['one_hand', 'left']]);
    expect(fire(a, 600, [up(0.7)])).toEqual([]);
    const b = new GestureRecognizer();
    fire(b, 0, [up(0.3)]);
    expect(fire(b, 460, [up(0.3)])).toEqual([['one_hand', 'right']]);
  });

  it('ignores hands at face height, hands pointing down, and one-frame flickers', () => {
    const r = new GestureRecognizer();
    const chinHigh = makeHand({ 0: { x: 0.7, y: 0.4 }, 4: { x: 0.74, y: 0.35 }, 8: { x: 0.66, y: 0.3 }, 12: { x: 0.7, y: 0.28 } });
    const pointingDown = makeHand({ 0: { x: 0.7, y: 0.2 }, 4: { x: 0.74, y: 0.26 }, 8: { x: 0.66, y: 0.3 }, 12: { x: 0.7, y: 0.32 } });
    expect([...fire(r, 0, [chinHigh]), ...fire(r, 300, [chinHigh])]).toEqual([]);
    expect([...fire(r, 400, [pointingDown]), ...fire(r, 700, [pointingDown])]).toEqual([]);
    const flicker = new GestureRecognizer();
    expect([...fire(flicker, 0, [up(0.7), up(0.3)]), ...fire(flicker, 33, []), ...fire(flicker, 66, [up(0.7), up(0.3)])]).toEqual([]);
  });

  it('raising both hands, one slightly after the other, changes only the light', () => {
    const r = new GestureRecognizer();
    const rising = makeHand({ 0: { x: 0.3, y: 0.5 }, 4: { x: 0.34, y: 0.44 }, 8: { x: 0.26, y: 0.4 }, 12: { x: 0.3, y: 0.38 } });
    const seen = [...fire(r, 0, [up(0.7), rising]), ...fire(r, 150, [up(0.7), rising]), ...fire(r, 300, [up(0.7), rising]), ...fire(r, 350, [up(0.7), up(0.3)]), ...fire(r, 600, [up(0.7), up(0.3)])];
    expect(seen).toEqual([['two_hands', 'both']]);
  });

  it('both hands take priority, and a quick second raise waits for the cooldown', () => {
    const r = new GestureRecognizer();
    fire(r, 0, [up(0.7), up(0.3)]);
    expect(fire(r, 220, [up(0.7), up(0.3)])).toEqual([['two_hands', 'both']]);
    fire(r, 300, []);
    fire(r, 400, [up(0.7), up(0.3)]);
    expect(fire(r, 650, [up(0.7), up(0.3)])).toEqual([]);
    fire(r, 1000, []);
    fire(r, 1300, [up(0.7), up(0.3)]);
    expect(fire(r, 1550, [up(0.7), up(0.3)])).toEqual([['two_hands', 'both']]);
  });
});

describe('effects and partner', () => {
  it('matches a partner gesture in joint mode and a repeat in individual mode', () => {
    const pending = [{ gesture: 'two_hands' as const, actor: 'partner' as const, tMs: 1000, x: 0.7, y: 0.3 }];
    expect(findMatch('joint', pending, 'two_hands', 'participant', 1600, 1000)?.actor).toBe('partner');
    expect(findMatch('individual', pending, 'two_hands', 'participant', 1600, 1000)).toBeNull();
    const solo = [{ gesture: 'one_hand' as const, actor: 'participant' as const, tMs: 1000, x: 0.4, y: 0.2 }];
    expect(findMatch('individual', solo, 'one_hand', 'participant', 1700, 1000)).toBeTruthy();
    expect(findMatch('watch', solo, 'one_hand', 'participant', 1700, 1000)).toBeTruthy();
    expect(effectPoint('partner', { x: 0.2, y: 0.2 }, solo[0])).toEqual({ x: 0.4, y: 0.2 });
  });

  it('keeps reactive join off unless asked', () => {
    expect(reactiveDelayMs({ enabled: false, actor: 'participant', matched: false, gesture: 'one_hand', rand: () => 0, minMs: 300, maxMs: 800 })).toBeNull();
    expect(reactiveDelayMs({ enabled: true, actor: 'participant', matched: false, gesture: 'one_hand', rand: () => 0, minMs: 300, maxMs: 800 })).toBe(300);
  });

  it('shares one script across joint conditions and lets watch-only ignore the store', () => {
    const seen: number[] = [];
    const partner = createPartner('joint', script.actions, (action) => seen.push(action.tMs));
    partner.start(0);
    partner.tick(300000);
    expect(seen).toEqual(script.actions.map((action) => action.tMs));
    expect(script.actions.filter((action) => action.action === 'tryon').length).toBeGreaterThanOrEqual(2);
    expect(script.actions.filter((action) => action.action === 'emoji').length).toBeGreaterThanOrEqual(2);
    expect(new Set(script.actions.filter((action) => action.action === 'browse').map((action) => action.rail))).toEqual(new Set(['hats', 'sunglasses']));
    const prompted = script.actions.filter((action) => action.action === 'gesture' && action.prompt);
    expect(prompted.map((action) => action.gesture).sort()).toEqual(['one_hand', 'pinch', 'two_hands']);
    expect(partnerActionTouchesStore(script.actions[1], 'scripted')).toBe(true);
    expect(partnerActionTouchesStore(script.actions[1], 'watch')).toBe(false);
    const live = new LivePartner();
    expect(live.kind).toBe('live');
    expect(live.stream).toBeNull();
  });
});

describe('try-on placement', () => {
  it('follows the head and grows with the face', () => {
    const near = faceLandmarks({ eyeL: 0.46, eyeR: 0.54, eyeY: 0.4, cheekL: 0.58, cheekR: 0.42, foreheadY: 0.3 });
    const shifted = faceLandmarks({ eyeL: 0.62, eyeR: 0.78, eyeY: 0.35, cheekL: 0.86, cheekR: 0.54, foreheadY: 0.22 });
    const small = tryOnPlacement(near, 640, 480);
    const large = tryOnPlacement(shifted, 640, 480);
    expect(small).not.toBeNull();
    expect(large).not.toBeNull();
    expect(large!.glassesX).toBeGreaterThan(small!.glassesX + 40);
    expect(large!.hatX).toBeGreaterThan(small!.hatX + 40);
    expect(large!.glassesWidth).toBeGreaterThan(small!.glassesWidth * 1.4);
    expect(large!.hatWidth).toBeGreaterThan(small!.hatWidth * 1.4);
    const faceW = Math.hypot((0.58 - 0.42) * 640, 0);
    expect(small!.glassesWidth).toBeCloseTo(faceW * 0.95, 3);
  });

  it('centers glasses on the eyes at the temple span and ignores yaw', () => {
    const marks = faceLandmarks({ eyeL: 0.62, eyeR: 0.38, eyeY: 0.42, cheekL: 0.72, cheekR: 0.28, foreheadY: 0.28 });
    marks[127] = { x: 0.74, y: 0.4 };
    marks[356] = { x: 0.26, y: 0.4 };
    const matrix = new Array(16).fill(0);
    matrix[10] = 1;
    matrix[8] = Math.tan(0.4);
    const placed = tryOnPlacement(marks, 640, 480, matrix);
    expect(placed!.glassesX).toBeCloseTo(0.5 * 640, 3);
    expect(placed!.glassesY).toBeCloseTo(0.42 * 480, 3);
    expect(placed!.glassesWidth).toBeCloseTo(0.48 * 640 * 0.95, 3);
    expect(placed!.hatX).not.toBeCloseTo(placed!.glassesX, 1);
  });

  it('follows the mirrored eye line at plus and minus 10 degrees', () => {
    const width = 640;
    const height = 480;
    for (const degrees of [10, -10, 0]) {
      const rad = (degrees * Math.PI) / 180;
      const half = 100;
      const dy = Math.tan(rad) * half;
      const screenL = { x: 320 - half, y: 200 - dy };
      const screenR = { x: 320 + half, y: 200 + dy };
      const marks = faceLandmarks({
        eyeL: (width - screenL.x) / width,
        eyeR: (width - screenR.x) / width,
        eyeY: 200 / height,
        eyeLy: screenL.y / height,
        eyeRy: screenR.y / height,
        cheekL: 0.72,
        cheekR: 0.28,
        foreheadY: 0.28,
      });
      expect(faceRoll(marks, width, height)).toBeCloseTo(-rad, 2);
    }
  });

  it('keeps a level face upright when the eye order is reversed', () => {
    const usual = faceLandmarks({ eyeL: 0.62, eyeR: 0.38, eyeY: 0.4, cheekL: 0.7, cheekR: 0.3, foreheadY: 0.28 });
    const reversed = faceLandmarks({ eyeL: 0.38, eyeR: 0.62, eyeY: 0.4, cheekL: 0.7, cheekR: 0.3, foreheadY: 0.28 });
    expect(Math.abs(faceRoll(usual, 640, 480) ?? 9)).toBeLessThan(0.05);
    expect(Math.abs(faceRoll(reversed, 640, 480) ?? 9)).toBeLessThan(0.05);
    const tilted = faceLandmarks({
      eyeL: 0.62,
      eyeR: 0.38,
      eyeY: 0.4,
      cheekL: 0.7,
      cheekR: 0.3,
      foreheadY: 0.28,
      eyeLy: 0.46,
      eyeRy: 0.34,
    });
    const roll = faceRoll(tilted, 640, 480) ?? 0;
    expect(roll).toBeGreaterThan(0.2);
    expect(roll).toBeLessThan(Math.PI / 2);
  });

  it('puts the crown above the skull and the band on the upper forehead', () => {
    const marks = faceLandmarks({ eyeL: 0.42, eyeR: 0.58, eyeY: 0.42, cheekL: 0.66, cheekR: 0.34, foreheadY: 0.3 });
    marks[152] = { x: 0.5, y: 0.64 };
    const placed = tryOnPlacement(marks, 640, 480);
    expect(placed).not.toBeNull();
    const forehead = 0.3 * 480;
    const faceH = 0.34 * 480;
    const brim = 0.86;
    const aspect = 0.8;
    const top = placed!.hatY - brim * placed!.hatWidth * aspect;
    const bottom = placed!.hatY + (1 - brim) * placed!.hatWidth * aspect;
    expect(top).toBeLessThanOrEqual(forehead - faceH * 0.3 + 1);
    expect(placed!.hatY).toBeGreaterThanOrEqual(forehead - faceH * 0.03);
    expect(hatOrigin(forehead, faceH, 200, 0.8, 0.5, forehead + 20) + 0.5 * 200 * 0.8).toBeLessThanOrEqual(forehead + 20.01);
    expect(bottom).toBeLessThan(0.42 * 480 - 8);
    expect(hatOrigin(forehead, faceH, placed!.hatWidth, aspect, brim)).toBeCloseTo(placed!.hatY, 3);
  });
});

describe('effect activation', () => {
  const windowMs = 2000;
  it('individual: one pinch starts the effect', () => {
    const step = stepEffect(freshEffectClock(), { participation: 'individual', now: 0, windowMs, input: { type: 'select', name: 'spotlight' } });
    expect(step.trigger).toBe('spotlight');
    expect(step.source).toBe('solo');
  });

  it('joint: both pinch the same effect within the window, in either order', () => {
    let step = stepEffect(freshEffectClock(), { participation: 'joint', now: 0, windowMs, input: { type: 'select', name: 'light_show' } });
    expect(step.trigger).toBeNull();
    expect(step.logs.map((entry) => entry.type)).toEqual(['effect_attempt']);
    step = stepEffect(step.clock, { participation: 'joint', now: 300, windowMs, input: { type: 'gesture', gesture: 'two_hands', actor: 'partner' } });
    expect(step.trigger).toBeNull();
    step = stepEffect(step.clock, { participation: 'joint', now: 1500, windowMs, input: { type: 'select', name: 'light_show', actor: 'partner' } });
    expect(step.trigger).toBe('light_show');
    expect(step.source).toBe('joint');
    expect(step.logs.map((entry) => entry.type)).toEqual(['effect_partner_match', 'effect_triggered']);

    step = stepEffect(freshEffectClock(), { participation: 'joint', now: 0, windowMs, input: { type: 'select', name: 'spotlight', actor: 'partner' } });
    expect(step.clock.attempt?.by).toBe('partner');
    step = stepEffect(step.clock, { participation: 'joint', now: 900, windowMs, input: { type: 'select', name: 'spotlight' } });
    expect(step.trigger).toBe('spotlight');
  });

  it('joint: a different effect or a late pinch does not start it', () => {
    let step = stepEffect(freshEffectClock(), { participation: 'joint', now: 0, windowMs, input: { type: 'select', name: 'spotlight' } });
    step = stepEffect(step.clock, { participation: 'joint', now: 500, windowMs, input: { type: 'select', name: 'window_display', actor: 'partner' } });
    expect(step.trigger).toBeNull();
    step = stepEffect(step.clock, { participation: 'joint', now: windowMs + 600, windowMs, input: { type: 'select', name: 'spotlight', actor: 'partner' } });
    expect(step.trigger).toBeNull();
    expect(gestures.effectWindowMs).toBe(4000);
  });
});

describe('grab and wear', () => {
  it('maps a camera-left hand onto the right-hand hats shelf', () => {
    const point = mirroredPinch([
      { x: 0.5, y: 0.4 },
      { x: 0.5, y: 0.4 },
      { x: 0.5, y: 0.4 },
      { x: 0.5, y: 0.4 },
      { x: 0.05, y: 0.45 },
      { x: 0.5, y: 0.4 },
      { x: 0.5, y: 0.4 },
      { x: 0.5, y: 0.4 },
      { x: 0.11, y: 0.45 },
    ]);
    expect(point).not.toBeNull();
    expect(point!.x).toBeGreaterThan(0.85);
    const hats = { id: 'hat-newsboy', x: 0.8, y: 0.3, w: 0.16, h: 0.2 };
    const glasses = { id: 'sunglass-aviator', x: 0.04, y: 0.3, w: 0.16, h: 0.2 };
    expect(hitShelf(point!.x, point!.y, [glasses, hats], 0.04)).toBe('hat-newsboy');
    expect(hitShelf(0.08, point!.y, [glasses, hats], 0.04)).toBe('sunglass-aviator');
  });

  it('wears on release over the face and swaps the slot', () => {
    const close = { x: 0.9, y: 0.4, dist: 0.02 };
    const grabbed = stepCarry({ carrying: null, point: close, hit: 'hat-cap', onFace: false, closeDist: 0.045, openDist: 0.07 });
    expect(grabbed).toMatchObject({ carrying: 'hat-cap', event: 'grab' });
    const worn = stepCarry({ carrying: grabbed.carrying, point: { x: 0.5, y: 0.4, dist: 0.12 }, hit: null, onFace: true, closeDist: 0.045, openDist: 0.07 });
    expect(worn).toMatchObject({ carrying: null, event: 'wear', itemId: 'hat-cap' });
    const dropped = stepCarry({ carrying: 'hat-cap', point: { x: 0.1, y: 0.8, dist: 0.12 }, hit: null, onFace: false, closeDist: 0.045, openDist: 0.07 });
    expect(dropped.event).toBe('drop');
    const lifted = stepCarry({ carrying: null, point: close, hit: null, wornHit: 'hat-newsboy', onFace: true, closeDist: 0.045, openDist: 0.07 });
    expect(lifted).toMatchObject({ carrying: 'hat-newsboy', fromWorn: true, event: 'grab' });
    const removed = stepCarry({ carrying: 'hat-newsboy', fromWorn: true, point: { x: 0.1, y: 0.85, dist: 0.12 }, hit: 'hat-cap', onFace: false, closeDist: 0.045, openDist: 0.07 });
    expect(removed).toMatchObject({ event: 'remove', itemId: 'hat-newsboy', carrying: null });
    const kept = stepCarry({ carrying: 'hat-newsboy', fromWorn: true, point: { x: 0.5, y: 0.3, dist: 0.12 }, hit: null, onFace: true, closeDist: 0.045, openDist: 0.07 });
    expect(kept.event).toBeNull();
    const state = createStoreState();
    wearSlot(state, catalog, 'hat-cap');
    wearSlot(state, catalog, 'sunglass-aviator');
    wearSlot(state, catalog, 'hat-newsboy');
    expect(state.worn).toEqual({ sunglasses: 'sunglass-aviator', hats: 'hat-newsboy' });
  });

  it('gives every item three colors and keeps the photo as the first swatch', () => {
    const items = [...catalog.sunglasses, ...catalog.hats];
    expect(items).toHaveLength(12);
    for (const item of items) {
      expect(item.colors).toHaveLength(3);
      expect(item.colors[0].hex.toLowerCase()).toBe(item.assetColor?.toLowerCase());
    }
    expect(catalog.sunglasses.find((item) => item.id === 'sunglass-aviator')?.colors.map((color) => color.label)).toEqual(['Gold', 'Silver', 'Black metal']);
    for (const item of catalog.sunglasses) {
      expect(item.colors.every((color) => /^#[0-9a-f]{6}$/i.test(color.lens ?? ''))).toBe(true);
    }
    expect(catalog.sunglasses.map((item) => item.id)).toEqual([
      'sunglass-aviator', 'sunglass-wayfarer', 'sunglass-rectangle', 'sunglass-round', 'sunglass-cateye', 'sunglass-square',
    ]);
    expect(catalog.sunglasses.find((item) => item.id === 'sunglass-wayfarer')?.colors.map((color) => color.label)).toEqual(['Black', 'Tortoise', 'Grey']);
    expect(catalog.sunglasses.every((item) => item.anchor?.[0] === 0.5 && item.anchor?.[1] === 0.5)).toBe(true);
    expect(catalog.hats.find((item) => item.id === 'hat-beret')?.colors.map((color) => color.label)).toEqual(['Brown', 'Black', 'Burgundy']);
    expect(catalog.hats.find((item) => item.id === 'hat-beanie')?.colors.map((color) => color.label)).toEqual(['Charcoal', 'Green', 'Burgundy']);
    expect(catalog.hats.find((item) => item.id === 'hat-western')?.colors.map((color) => color.label)).toEqual(['Brown', 'Tan', 'Black']);
    const state = createStoreState();
    wearSlot(state, catalog, 'hat-newsboy');
    const next = setColorIntent(state, catalog, 'hat-newsboy', 1);
    expect(next).toMatchObject({ action: 'color', to: 'grey', colorIndex: 1 });
    expect(setColorIntent(state, catalog, 'hat-newsboy', 0).noop).toBe(true);
    applyIntent(state, setColorIntent(state, catalog, 'hat-newsboy', 2), catalog);
    wearSlot(state, catalog, 'hat-cap');
    wearSlot(state, catalog, 'hat-newsboy');
    expect(state.colorIndex['hat-newsboy']).toBe(2);
    expect(state.worn.hats).toBe('hat-newsboy');
  });
});

describe('webcam continue gate', () => {
  const stableMs = 2000;
  const fallbackMs = 10000;
  const gapMs = 400;

  it('enables after a steady face and does not disable when the face drops', () => {
    let gate = freshWebcamGate();
    let step = advanceWebcamGate(gate, true, 0, 0, stableMs, fallbackMs, gapMs);
    expect(step.status).toBe('holding');
    expect(step.gate.passed).toBe(false);
    step = advanceWebcamGate(step.gate, false, 200, 0, stableMs, fallbackMs, gapMs);
    expect(step.gate.stableSince).not.toBeNull();
    step = advanceWebcamGate(step.gate, true, stableMs, 0, stableMs, fallbackMs, gapMs);
    expect(step.status).toBe('detected');
    gate = step.gate;
    step = advanceWebcamGate(gate, false, stableMs + 5000, 0, stableMs, fallbackMs, gapMs);
    expect(step.gate.passed).toBe(true);
    expect(step.status).toBe('detected');
  });

  it('resets a broken stare and still opens Continue after the fallback', () => {
    let step = advanceWebcamGate(freshWebcamGate(), true, 0, 0, stableMs, fallbackMs, gapMs);
    step = advanceWebcamGate(step.gate, false, 100, 0, stableMs, fallbackMs, gapMs);
    step = advanceWebcamGate(step.gate, false, 100 + gapMs, 0, stableMs, fallbackMs, gapMs);
    expect(step.gate.stableSince).toBeNull();
    expect(step.status).toBe('looking');
    step = advanceWebcamGate(step.gate, false, fallbackMs, 0, stableMs, fallbackMs, gapMs);
    expect(step.status).toBe('fallback');
    expect(step.gate.passed).toBe(true);
    expect(step.gate.fallback).toBe(true);
  });

  it('never opens Continue without a face when there is no fallback (participants)', () => {
    let step = advanceWebcamGate(freshWebcamGate(), false, 0, 0, stableMs, null, gapMs);
    step = advanceWebcamGate(step.gate, false, 120000, 0, stableMs, null, gapMs);
    expect(step.gate.passed).toBe(false);
    expect(step.status).toBe('looking');
    step = advanceWebcamGate(step.gate, true, 120000, 0, stableMs, null, gapMs);
    step = advanceWebcamGate(step.gate, true, 120000 + stableMs, 0, stableMs, null, gapMs);
    expect(step.status).toBe('detected');
  });

  it('tracks the larger central face when another face is at the edge', () => {
    const edge = [
      { x: 0.02, y: 0.4 },
      { x: 0.08, y: 0.48 },
    ];
    const main = [
      { x: 0.35, y: 0.3 },
      { x: 0.65, y: 0.7 },
    ];
    expect(chooseFace([edge, main])).toBe(1);
    expect(chooseFace([main, edge])).toBe(0);
  });
});

function faceLandmarks(part: {
  eyeL: number;
  eyeR: number;
  eyeY: number;
  cheekL: number;
  cheekR: number;
  foreheadY: number;
  eyeLy?: number;
  eyeRy?: number;
}): { x: number; y: number }[] {
  const points = Array.from({ length: 478 }, () => ({ x: 0.5, y: 0.45 }));
  const mid = (part.eyeL + part.eyeR) / 2;
  points[33] = { x: part.eyeL, y: part.eyeLy ?? part.eyeY };
  points[263] = { x: part.eyeR, y: part.eyeRy ?? part.eyeY };
  points[1] = { x: mid, y: part.eyeY + 0.06 };
  points[10] = { x: mid, y: part.foreheadY };
  points[234] = { x: part.cheekL, y: part.eyeY + 0.04 };
  points[454] = { x: part.cheekR, y: part.eyeY + 0.04 };
  return points;
}

describe('store, clips, tracking, log', () => {
  it('wears one sunglass and one hat, cycles color and light, and toggles off', () => {
    const state = createStoreState();
    applyIntent(state, pinchIntent(state, catalog, 'sunglass-aviator'), catalog);
    applyIntent(state, pinchIntent(state, catalog, 'hat-beret'), catalog);
    expect(state.worn).toEqual({ sunglasses: 'sunglass-aviator', hats: 'hat-beret' });
    applyIntent(state, pinchIntent(state, catalog, 'sunglass-round'), catalog);
    expect(state.worn.sunglasses).toBe('sunglass-round');
    const color = colorIntent(state, catalog);
    applyIntent(state, color, catalog);
    expect(color.from).not.toBe(color.to);
    const before = state.lightingIndex;
    applyIntent(state, lightingIntent(state, session), catalog);
    expect(state.lightingIndex).toBe((before + 1) % session.lighting.length);
    expect(session.lighting.map((item) => item.label)).toEqual(['Neutral', 'Warm', 'Cool', 'Bright']);
    applyIntent(state, pinchIntent(state, catalog, 'hat-beret'), catalog);
    expect(state.worn.hats).toBeNull();
    const browse = browseIntent(state, catalog, 'hats', 'next');
    applyIntent(state, browse, catalog);
    expect(browse.from).not.toBe(browse.to);
  });

  it('caps clips at three and counts a save once', () => {
    const book = new ClipBook(3, 8000);
    expect(book.mark(10000).ok).toBe(true);
    expect(book.mark(20000).ok).toBe(true);
    expect(book.mark(30000).ok).toBe(true);
    expect(book.mark(40000)).toMatchObject({ ok: false, reason: 'full' });
    expect(book.discard(0)).toBe(true);
    expect(book.mark(45000).ok).toBe(true);
    expect(book.save(0)).toBe(true);
    expect(book.save(0)).toBe(false);
    expect(book.savedCount).toBe(1);
  });

  it('ignores face loss shorter than the grace and does not use hand loss', () => {
    const face = new LossClock(200);
    expect(face.update(false, 0)).toBeNull();
    expect(face.update(true, 100)).toBeNull();
    expect(face.total(100)).toBe(0);
    expect(face.update(false, 100)).toBeNull();
    expect(face.update(false, 300)).toBe('start');
    expect(face.update(true, 5300)).toBe('end');
    expect(face.total(5300)).toBe(5200);
    const hands = new LossClock(0);
    expect(hands.update(false, 0)).toBe('start');
    expect(hands.total(1000)).toBe(1000);
  });

  it('builds a summary with the required fields and no media', () => {
    const logger = new Logger(0);
    logger.setPhase('store', 0);
    logger.push(10, { type: 'gesture', actor: 'participant', gesture: 'pinch', hand: 'right', x: 0.2, y: 0.4 });
    logger.push(20, {
      type: 'action', actor: 'participant', action: 'tryon', itemId: 'hat-cap', from: '', to: 'hat-cap',
      delayMs: 0, jitterX: 0, jitterY: 0, consistent: true, source: 'solo', intended: { action: 'tryon' }, actual: { action: 'tryon' },
    });
    logger.push(30, {
      type: 'effect', actor: 'participant', name: 'spotlight', action: 'effect', source: 'joint',
      delayMs: 0, jitterX: 0, jitterY: 0, consistent: true, intended: { action: 'effect' }, actual: { action: 'effect' },
    });
    const summary = buildSummary(logger.events, {
      tutok: true, tutorialMs: 1000, storeMs: 300000, storeStartedAt: null, storeEndedAt: null,
      trackingLostMs: 60000, handLostMs: 10, clipsSaved: 2,
    });
    expect(summary.trackingLostPct).toBe(20);
    expect(summary.gesturesN).toBe(1);
    expect(summary.effectsN).toBe(1);
    expect(summary.jointEffectsN).toBe(1);
    expect(summary.itemsTriedN).toBe(1);
    expect(summary.meanDelayMsApplied).toBe(0);
    expect(JSON.stringify(logger.events)).not.toContain('data:image');
  });

  it('ships a lightweight transparent PNG for every product', () => {
    const catalog = JSON.parse(readFileSync('config/catalog.json', 'utf8')) as {
      sunglasses: { asset: string }[];
      hats: { asset: string }[];
    };
    const items = [...catalog.sunglasses, ...catalog.hats];
    expect(items).toHaveLength(12);
    for (const item of items) {
      expect(item.asset?.endsWith('.png')).toBe(true);
      const bytes = readFileSync(`public/${item.asset}`);
      expect(bytes.length).toBeLessThan(200_000);
      expect(bytes.subarray(0, 8).toString('hex')).toBe('89504e470d0a1a0a');
      expect(bytes[25]).toBe(6);
    }
  });

  it('does not hardcode the store name in source', () => {
    const files = walk('src').filter((file) => file.endsWith('.ts') || file.endsWith('.css'));
    const hits = files.filter((file) => readFileSync(file, 'utf8').includes('AR Store'));
    expect(hits).toEqual([]);
  });
});

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

describe('sizes follow the head', () => {
  it('hat width grows with a wider or longer face and is not shrunk by a turned head', async () => {
    const { headWidth, glassesWidthFor } = await import('../../src/store/mirror');
    expect(headWidth(200, 230, 0)).toBe(200);
    expect(headWidth(240, 230, 0)).toBe(240);
    expect(headWidth(200, 300, 0)).toBeCloseTo(234, 0);
    expect(headWidth(170, 230, 0.3)).toBeGreaterThan(180);
    expect(headWidth(170, 230, 0.3)).toBeGreaterThan(headWidth(170, 230, 0));
    expect(glassesWidthFor(200)).toBe(190);
  });
});

describe('Google Form pre-filled participant code', () => {
  const summary = { pid: 'P-7KQ2', mode: 2 as const, psc: 0 as const, status: 'complete' as const };
  it('puts the code where the pre-filled link says PID and sends nothing else', () => {
    const url = buildHandoffUrl('https://docs.google.com/forms/d/e/ABC/viewform?usp=pp_url&entry.111=PID&entry.222=COND', summary as never).url;
    const q = new URL(url).searchParams;
    expect(q.get('entry.111')).toBe('P-7KQ2');
    expect(q.get('entry.222')).toBe('JL');
    expect(q.get('usp')).toBe('pp_url');
    expect(q.has('psc')).toBe(false);
  });
  it('fills COND-PID as group then code in one answer (Session reference)', () => {
    const url = buildHandoffUrl('https://docs.google.com/forms/d/e/ABC/viewform?usp=pp_url&entry.333=COND-PID', summary as never).url;
    expect(new URL(url).searchParams.get('entry.333')).toBe('JL-P-7KQ2');
    const en = buildHandoffUrl('https://docs.google.com/forms/d/e/ABC/viewform?usp=pp_url&entry.333=COND-PID', { ...summary, psc: 1, cond: 'JH-EN' } as never).url;
    expect(new URL(en).searchParams.get('entry.333')).toBe('JH-EN-P-7KQ2');
  });
  it('the bilingual low joint site (JL-ZH) fills COND as JL in the JH bilingual form', () => {
    const session = JSON.parse(readFileSync('config/session.json', 'utf8')) as { surveyUrl: Record<string, string> };
    expect(session.surveyUrl['JL-ZH']).toBe(session.surveyUrl.JH);
    const url = buildHandoffUrl(session.surveyUrl['JL-ZH'], { ...summary, cond: 'JL-ZH' } as never).url;
    expect(new URL(url).searchParams.get('entry.1386010221')).toBe('JL');
    expect(new URL(url).searchParams.get('entry.114413608')).toBe('P-7KQ2');
  });
  it('fills COND with JH-EN on the English joint site, so its answers stay apart from JH', () => {
    const url = buildHandoffUrl('https://docs.google.com/forms/d/e/ABC/viewform?usp=pp_url&entry.111=PID&entry.222=COND', { ...summary, psc: 1, cond: 'JH-EN' } as never).url;
    expect(new URL(url).searchParams.get('entry.222')).toBe('JH-EN');
    const jh = buildHandoffUrl('https://docs.google.com/forms/d/e/ABC/viewform?usp=pp_url&entry.111=PID&entry.222=COND', { ...summary, psc: 1, cond: 'JH' } as never).url;
    expect(new URL(jh).searchParams.get('entry.222')).toBe('JH');
  });
  it('adds -H or -G for a two-person room and fills the Connect ID for the invited friend only', () => {
    const link = 'https://docs.google.com/forms/d/e/ABC/viewform?usp=pp_url&entry.333=COND-PID&entry.444=GUEST-CONNECTID';
    const guest = new URL(buildHandoffUrl(link, { ...summary, connectid: 'HOSTID1', pair: 'G' } as never).url).searchParams;
    expect(guest.get('entry.333')).toBe('JL-P-7KQ2-G');
    expect(guest.get('entry.444')).toBe('HOSTID1');
    const host = new URL(buildHandoffUrl(link, { ...summary, connectid: 'HOSTID1', pair: 'H' } as never).url).searchParams;
    expect(host.get('entry.333')).toBe('JL-P-7KQ2-H');
    expect(host.has('entry.444')).toBe(false);
    const solo = new URL(buildHandoffUrl(link, { ...summary, mode: 1, connectid: 'SOLO1' } as never).url).searchParams;
    expect(solo.get('entry.333')).toBe('IL-P-7KQ2');
    expect(solo.has('entry.444')).toBe(false);
  });
  it('accepts {pid} written in the link', () => {
    const url = buildHandoffUrl('https://docs.google.com/forms/d/e/ABC/viewform?usp=pp_url&entry.111=%7Bpid%7D', summary as never).url;
    expect(new URL(url).searchParams.get('entry.111')).toBe('P-7KQ2');
  });
});

describe('survey links per site', () => {
  const session = JSON.parse(readFileSync(join(__dirname, '../../config/session.json'), 'utf8')) as { surveyUrl: Record<string, string> };
  const english = 'https://docs.google.com/forms/d/e/1FAIpQLSfy6fBe1YbH-kdr0YjlE44GeBmbwhK7XXgDVMet4-n_UA7ODg/viewform';

  it('the four English sites open the English questionnaire, the bilingual joint site keeps its own', () => {
    for (const code of ['IH', 'IL']) expect(session.surveyUrl[code]).toBe(`${english}?usp=pp_url&entry.1530557777=COND-PID`);
    // Two-person English sites: the invited friend also gets the host's Connect ID in Q3.
    for (const code of ['JH-EN', 'JL']) expect(session.surveyUrl[code]).toBe(`${english}?usp=pp_url&entry.1530557777=COND-PID&entry.114413608=GUEST-CONNECTID`);
    expect(session.surveyUrl.JH).toContain('1FAIpQLSc56DFS1ucynHsMJiAqTVUAtg0k49mRq_plniFjwwxnSsrhEw');
    expect(session.surveyUrl.JH).toContain('entry.114413608=PID');
  });
});
