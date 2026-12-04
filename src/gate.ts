export interface EnvInfo {
  userAgent: string;
  width: number;
  coarsePointer: boolean;
  secure: boolean;
  hasGetUserMedia: boolean;
}

export type GateResult = { ok: true } | { ok: false; reason: 'browser' | 'mobile' | 'insecure' };

export function evaluateGate(env: EnvInfo): GateResult {
  const mobileUa = /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini|Mobile|Tablet/i.test(env.userAgent);
  if (mobileUa || (env.coarsePointer && env.width < 1024)) {
    return { ok: false, reason: 'mobile' };
  }
  if (!env.secure) return { ok: false, reason: 'insecure' };
  if (!env.hasGetUserMedia) return { ok: false, reason: 'browser' };
  const edge = /Edg\//.test(env.userAgent);
  const chrome = /Chrome\//.test(env.userAgent) && !/Edg\/|OPR\/|Opera/.test(env.userAgent);
  if (!edge && !chrome) return { ok: false, reason: 'browser' };
  return { ok: true };
}

export function readEnv(): EnvInfo {
  return {
    userAgent: navigator.userAgent,
    width: window.innerWidth,
    coarsePointer: window.matchMedia('(pointer: coarse)').matches,
    secure: window.isSecureContext,
    hasGetUserMedia: typeof navigator.mediaDevices?.getUserMedia === 'function',
  };
}
