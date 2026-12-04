import type { AppConfig } from '../types';
import { assetUrl } from '../util';
import { biDeep } from '../i18n';

const FILES = [
  'brand.json',
  'catalog.json',
  'psc.json',
  'gestures.json',
  'session.json',
  'prompts.json',
  'partner-script.json',
  'copy.json',
] as const;

export async function loadConfig(): Promise<AppConfig> {
  const entries = await Promise.all(
    FILES.map(async (name) => {
      const response = await fetch(assetUrl(`config/${name}`));
      if (!response.ok) throw new Error(`Missing config/${name}`);
      return [name, await response.json()] as const;
    }),
  );
  const map = Object.fromEntries(entries) as Record<(typeof FILES)[number], unknown>;
  return {
    brand: map['brand.json'] as AppConfig['brand'],
    catalog: map['catalog.json'] as AppConfig['catalog'],
    psc: map['psc.json'] as AppConfig['psc'],
    gestures: map['gestures.json'] as AppConfig['gestures'],
    session: map['session.json'] as AppConfig['session'],
    prompts: map['prompts.json'] as AppConfig['prompts'],
    script: map['partner-script.json'] as AppConfig['script'],
    copy: biDeep(map['copy.json'] as AppConfig['copy']),
  };
}
