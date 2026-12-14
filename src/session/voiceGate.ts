/**
 * Duo rooms: the partner's voice is heard only while both people are in the try-on store.
 * Silent before the store (consent, webcam, tutorial video, the page before the store) and from the cart on
 * (cart, highlights, end). If one person is in the store and the other is not, both hear nothing.
 */
export function partnerVoiceOpen(localPhase: string, partnerInStore: boolean): boolean {
  return localPhase === 'store' && partnerInStore;
}
