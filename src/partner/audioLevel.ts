/** Root-mean-square of 8-bit analyser samples. Silence is near 0. */
export function rmsLevel(samples: Uint8Array): number {
  if (!samples.length) return 0;
  let sum = 0;
  for (let i = 0; i < samples.length; i += 1) {
    const centered = (samples[i] - 128) / 128;
    sum += centered * centered;
  }
  return Math.sqrt(sum / samples.length);
}

export function isSpeaking(samples: Uint8Array, threshold = 0.06): boolean {
  return rmsLevel(samples) >= threshold;
}
