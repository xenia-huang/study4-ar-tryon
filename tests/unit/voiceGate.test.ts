import { describe, expect, it } from 'vitest';
import { isLiveWire } from '../../src/partner/protocol';
import { partnerVoiceOpen } from '../../src/session/voiceGate';

describe('duo partner voice', () => {
  it('is heard only while both people are in the try-on store', () => {
    expect(partnerVoiceOpen('store', true)).toBe(true);
  });

  it('is silent before the store, whatever the partner is doing', () => {
    for (const phase of ['consent', 'webcam', 'tutorial', 'tutorial_video', 'interstitial']) {
      expect(partnerVoiceOpen(phase, true)).toBe(false);
      expect(partnerVoiceOpen(phase, false)).toBe(false);
    }
  });

  it('is silent from the cart on (cart, highlights, end)', () => {
    for (const phase of ['cart', 'clips', 'handoff']) {
      expect(partnerVoiceOpen(phase, true)).toBe(false);
    }
  });

  it('is silent in the store while the partner is not there yet, or has gone to the cart', () => {
    expect(partnerVoiceOpen('store', false)).toBe(false);
  });

  it('carries the store state on the wire', () => {
    expect(isLiveWire({ type: 'stage', store: true })).toBe(true);
    expect(isLiveWire({ type: 'stage', store: false })).toBe(true);
  });
});
