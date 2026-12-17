/**
 * "Use your hands, not the mouse" copy for the sites listed in copy.json handNotMouse.conds.
 * Add a condition code to that list (for example "JH-EN" or "JL") to turn it on there. Nothing here is logged.
 */
export interface HandNotMouseCopy {
  /** Condition codes that get the extra start step and the store hint (IH, IL, JH-EN, JL, JH). */
  conds?: string[];
  /** Extra start-page step. */
  step?: string;
  /** Position of the extra step in consentSteps (0 = first). Missing or out of range puts it last. */
  insertAt?: number;
  /** Short note shown in the store when someone clicks an item or the store with the mouse. */
  hint?: string;
}

const strip = (code: string): string => code.split('\n')[0].trim().toUpperCase();

/** True when any of `codes` is in the list. Condition codes are compared case-insensitively. */
export function handNotMouseOn(copy: HandNotMouseCopy | undefined, codes: readonly string[]): boolean {
  const list = (copy?.conds ?? []).map(strip);
  return codes.some((code) => list.includes(strip(code)));
}

/** consentSteps with the extra step put in, for pages whose condition is on the list. */
export function stepsWithHandNotMouse(steps: readonly string[], copy: HandNotMouseCopy | undefined, codes: readonly string[]): string[] {
  const out = [...steps];
  const step = copy?.step;
  if (!step || !handNotMouseOn(copy, codes) || out.includes(step)) return out;
  const at = Number.isInteger(copy?.insertAt) && (copy?.insertAt as number) >= 0 && (copy?.insertAt as number) <= out.length ? (copy?.insertAt as number) : out.length;
  out.splice(at, 0, step);
  return out;
}

/**
 * A real mouse click in the store that should get the hint: on a product, an effect, the mirror or an empty part of the
 * store. Not on a working button (Finish shopping, Save clip, mic), a field or the end dialog, and not a click the app
 * makes itself when a pinch presses a button (those are not trusted events).
 */
export function wantsMouseHint(target: Element, trusted: boolean): boolean {
  if (!trusted || !target.closest('.store')) return false;
  const control = target.closest('button, a, input, select, textarea, label, [role="dialog"], .hud');
  return !control || control.matches('[data-item-id], [data-emoji]');
}
