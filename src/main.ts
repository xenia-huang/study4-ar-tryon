import './styles.css';
import { loadConfig } from './config/load';
import { Session } from './session/session';
import type { PscProfileId } from './types';
import { isValidPid, newParticipantCode, parseInbound } from './survey/url';
import { canonicalizeCond, planCondition } from './conditions';
import { ENGLISH_ONLY_CONDS, isEnglishOnly, setEnglishOnly } from './i18n';
import { randomRoom } from './partner/protocol';
import { sha256Hex } from './util';

const root = document.querySelector<HTMLElement>('#app');

async function boot(): Promise<void> {
  if (!root) return;
  const providedKey = new URL(window.location.href).searchParams.get('key') ?? '';
  let inbound = parseInbound(window.location.href, __RESEARCHER_KEY_SHA256__, await sha256Hex(providedKey));
  // IH, IL, JL and JH-EN show English only (JH stays bilingual). Set this before the config loads, because copy.json is translated at load time.
  const englishOnly = ENGLISH_ONLY_CONDS.has(canonicalizeCond(inbound.condRaw) ?? '');
  setEnglishOnly(englishOnly);
  document.body.classList.toggle('en-only', englishOnly);
  try {
    const config = await loadConfig();
    if (inbound.researcher) applyResearcherOverrides(config);
    // Only links that carry the study access key (k=…) can open the study.
    const needKey = config.session.accessKeySha256 ?? '';
    if (needKey && !inbound.researcher) {
      const given = new URL(window.location.href).searchParams.get('k') ?? '';
      if ((await sha256Hex(given)) !== needKey) {
        root.innerHTML = englishOnly
          ? '<section class="card" style="margin:auto"><h1>This link is not valid</h1><p>Please open the study from the link in your survey.</p></section>'
          : '<section class="card" style="margin:auto"><h1>This link is not valid<span class="zh">此連結無效</span></h1><p>Please open the study from the link in your survey.<span class="zh">請從問卷裡的連結進入本實驗。</span></p></section>';
        return;
      }
    }
    // Joint conditions: open a fresh two-person room when the link has none, and keep it in the address bar.
    if (planCondition(inbound.condRaw, config.psc.lowProfile, config.psc.lowProfileJoint).participation === 'joint' && inbound.partnerMode === 'live' && !inbound.room) {
      inbound = { ...inbound, room: randomRoom() };
      const url = new URL(window.location.href);
      url.searchParams.set('room', inbound.room ?? '');
      url.searchParams.set('partner', 'live');
      history.replaceState(history.state, '', url.toString());
    }
    // Every participant gets a code: from the link, or a new one kept in the address bar so a reload keeps it.
    if (!inbound.pid) {
      inbound = { ...inbound, pid: newParticipantCode() };
      const url = new URL(window.location.href);
      url.searchParams.set('pid', inbound.pid ?? '');
      history.replaceState(history.state, '', url.toString());
    }
    const pid = isValidPid(inbound.pid) ? inbound.pid : inbound.researcher ? `debug-${Date.now().toString(36)}` : (inbound.pid ?? '');
    const session = new Session(config, inbound, pid);
    session.mount(root);
    session.start();
  } catch (error) {
    root.textContent = error instanceof Error ? error.message : isEnglishOnly() ? 'The study files could not be loaded.' : 'The study files could not be loaded. 實驗檔案無法載入。';
  }
}

function applyResearcherOverrides(config: Awaited<ReturnType<typeof loadConfig>>): void {
  const raw = sessionStorage.getItem('study4.pscOverride');
  if (raw) {
    try {
      const override = JSON.parse(raw) as Partial<(typeof config.psc.profiles)['A']>;
      (Object.keys(config.psc.profiles) as PscProfileId[]).forEach((id) => {
        config.psc.profiles[id] = { ...config.psc.profiles[id], ...override };
      });
    } catch {
      /* Ignore a bad override and keep the file. */
    }
  }
  if (sessionStorage.getItem('study4.reactiveSet') === '1') {
    config.psc.reactiveJoin = sessionStorage.getItem('study4.reactive') === '1';
  }
  const script = sessionStorage.getItem('study4.script');
  if (script) {
    try {
      const parsed = JSON.parse(script) as { id?: string; actions?: unknown[] };
      if (parsed && Array.isArray(parsed.actions)) {
        config.script = { id: parsed.id || 'override', actions: parsed.actions as typeof config.script.actions };
      }
    } catch {
      /* Keep the packaged script. */
    }
  }
}

void boot();
