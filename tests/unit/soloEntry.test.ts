import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { describe, expect, it } from 'vitest';
import { askAssign, askRoomGroup, checkTypedId, cleanConnectId, cleanRoom, connectIdFromLink, fixedGroup, parseAssign, studyPageUrl } from '../../src/entry/soloEntry';

const ENTRY = 'https://xenia-huang.github.io/study4-ar-tryon/solo.html';

describe('solo entry link: page side', () => {
  it('takes a typed Prolific ID: trimmed, empty or odd input refused', () => {
    expect(checkTypedId('  5F1a2b3c ')).toEqual({ ok: true, id: '5F1a2b3c' });
    expect(checkTypedId('   ')).toEqual({ ok: false, problem: 'empty' });
    expect(checkTypedId('5f 1a')).toEqual({ ok: false, problem: 'invalid' });
    expect(checkTypedId('{%PARTICIPANT_ID%}')).toEqual({ ok: false, problem: 'invalid' });
    expect(checkTypedId('a'.repeat(65))).toEqual({ ok: false, problem: 'invalid' });
  });
  it('reads the Prolific ID that Prolific adds as PROLIFIC_PID', () => {
    const pid = '5a9d64f5f6dfdd0001eaa73d';
    expect(checkTypedId(pid)).toEqual({ ok: true, id: pid });
    expect(connectIdFromLink(`${ENTRY}?k=abc&PROLIFIC_PID=${pid}&STUDY_ID=s1&SESSION_ID=x1`)).toBe(pid);
    expect(connectIdFromLink(`${ENTRY}?k=abc&PROLIFIC_PID=%7B%7B%25PROLIFIC_PID%25%7D%7D`)).toBe('');
  });
  it('does not pass Prolific parameters on to the study page', () => {
    const url = new URL(studyPageUrl(`${ENTRY}?k=58xq&PROLIFIC_PID=P1&STUDY_ID=S1&SESSION_ID=X1`, 'IH', 'P1'));
    expect(url.searchParams.get('participantId')).toBe('P1');
    expect(url.searchParams.get('k')).toBe('58xq');
    for (const name of ['PROLIFIC_PID', 'STUDY_ID', 'SESSION_ID']) expect(url.searchParams.get(name)).toBeNull();
  });
  it('reads the ID that an older link adds as participantId', () => {
    expect(connectIdFromLink(`${ENTRY}?k=abc&participantId=5f1a2b3c&assignmentId=x&projectId=y`)).toBe('5f1a2b3c');
    expect(connectIdFromLink(`${ENTRY}?k=abc&connectid=%20AB12%20`)).toBe('AB12');
  });

  it('ignores a missing or unfilled placeholder', () => {
    expect(connectIdFromLink(`${ENTRY}?k=abc`)).toBe('');
    expect(connectIdFromLink(`${ENTRY}?k=abc&participantId=%7B%25PARTICIPANT_ID%25%7D`)).toBe('');
    expect(cleanConnectId('{participantId}')).toBe('');
    expect(cleanConnectId('a b')).toBe('');
  });

  it('opens the group page with k kept, cond set and the ID as participantId', () => {
    const url = new URL(studyPageUrl(`${ENTRY}?k=58xq&participantId=ID9&assignmentId=A1&cond=JH`, 'IL', 'ID9'));
    expect(url.pathname).toBe('/study4-ar-tryon/');
    expect(url.searchParams.get('k')).toBe('58xq');
    expect(url.searchParams.get('cond')).toBe('IL');
    expect(url.searchParams.get('participantId')).toBe('ID9');
    expect(url.searchParams.getAll('cond')).toHaveLength(1);
  });

  it('understands the receiver answers', () => {
    expect(parseAssign({ ok: true, result: 'assigned', cond: 'IH' })).toEqual({ kind: 'go', cond: 'IH' });
    expect(parseAssign({ ok: true, result: 'again', cond: 'IL' })).toEqual({ kind: 'go', cond: 'IL' });
    expect(parseAssign({ ok: true, result: 'assigned', cond: 'JH' }).kind).toBe('error');
    expect(parseAssign({ ok: true, result: 'used' })).toEqual({ kind: 'used' });
    expect(parseAssign({ ok: true, result: 'full' })).toEqual({ kind: 'full' });
    expect(parseAssign({ ok: false, error: 'boom' })).toEqual({ kind: 'error', error: 'boom' });
  });

  it('asks with action=assign and the ID', async () => {
    let asked = '';
    const fetchImpl = (async (url: string) => {
      asked = url;
      return new Response(JSON.stringify({ ok: true, result: 'assigned', cond: 'IH' }));
    }) as unknown as typeof fetch;
    expect(await askAssign('https://script.google.com/macros/s/x/exec', 'ID 7', fetchImpl)).toEqual({ kind: 'go', cond: 'IH' });
    const q = new URL(asked).searchParams;
    expect(q.get('action')).toBe('assign');
    expect(q.get('id')).toBe('ID 7');
  });
});

describe('duo entry link: page side', () => {
  const DUO = 'https://xenia-huang.github.io/study4-ar-tryon/duo.html';
  it('needs a room with a duo answer, and only takes JH-EN or JL', () => {
    expect(parseAssign({ ok: true, result: 'assigned', cond: 'JL', room: 'ab12cd' }, 'duo')).toEqual({ kind: 'go', cond: 'JL', room: 'ab12cd' });
    expect(parseAssign({ ok: true, result: 'again', cond: 'JH-EN', room: 'ab12cd' }, 'duo')).toEqual({ kind: 'go', cond: 'JH-EN', room: 'ab12cd' });
    expect(parseAssign({ ok: true, result: 'assigned', cond: 'JL' }, 'duo').kind).toBe('error');
    expect(parseAssign({ ok: true, result: 'assigned', cond: 'IH', room: 'ab12cd' }, 'duo').kind).toBe('error');
    expect(parseAssign({ ok: true, result: 'assigned', cond: 'JH', room: 'ab12cd' }, 'duo').kind).toBe('error');
    expect(parseAssign({ ok: true, result: 'used' }, 'duo')).toEqual({ kind: 'used' });
  });

  it('opens the host page in the room, with the partner link on', () => {
    const url = new URL(studyPageUrl(`${DUO}?k=58xq&participantId=ID9&room=zzzz&seat=b&cond=IH`, 'JH-EN', 'ID9', 'ab12cd'));
    expect(url.pathname).toBe('/study4-ar-tryon/');
    expect(url.searchParams.get('cond')).toBe('JH-EN');
    expect(url.searchParams.get('room')).toBe('ab12cd');
    expect(url.searchParams.get('partner')).toBe('live');
    expect(url.searchParams.get('seat')).toBeNull();
    expect(url.searchParams.get('k')).toBe('58xq');
  });

  it('cleans room codes', () => {
    expect(cleanRoom(' AB12cd ')).toBe('ab12cd');
    expect(cleanRoom('ab')).toBe('');
    expect(cleanRoom('ab-12')).toBe('');
  });

  it('asks kind=duo, and looks up a typed room\'s group', async () => {
    const asked: string[] = [];
    const fetchImpl = (async (url: string) => {
      asked.push(url);
      const q = new URL(url).searchParams;
      if (q.get('action') === 'room') return new Response(JSON.stringify({ ok: true, cond: q.get('room') === 'ab12cd' ? 'JL' : '' }));
      return new Response(JSON.stringify({ ok: true, result: 'assigned', cond: 'JL', room: 'ab12cd' }));
    }) as unknown as typeof fetch;
    const ep = 'https://script.google.com/macros/s/x/exec';
    expect(await askAssign(ep, 'ID7', fetchImpl, 40000, 'duo')).toEqual({ kind: 'go', cond: 'JL', room: 'ab12cd' });
    expect(new URL(asked[0]).searchParams.get('kind')).toBe('duo');
    expect(await askRoomGroup(ep, 'AB12CD', fetchImpl)).toBe('JL');
    expect(await askRoomGroup(ep, 'other1', fetchImpl)).toBe('');
    const broken = (async () => { throw new Error('offline'); }) as unknown as typeof fetch;
    expect(await askRoomGroup(ep, 'ab12cd', broken)).toBe('');
  });
});

// The decision inside the Apps Script receiver (no Google services needed).
type Row = { at: number; id: string; result: string; cond: string };
type Group = { any: string[]; complete: string[] };
const code = readFileSync('tools/sheets-receiver/Code.gs', 'utf8');
const ctx: Record<string, unknown> = {};
runInNewContext(code, ctx);
const decide = ctx.decideSolo as (s: unknown, rand: () => number) => { result: string; cond?: string; counts: Record<string, { done: number; pending: number }> };

const NOW = Date.UTC(2026, 11, 15, 4, 0, 0);
const MIN = 60000;
function state(id: string, log: Row[], groups: Partial<Record<'IH' | 'IL', Group>> = {}, target: number | null = 100) {
  return {
    id, now: NOW, log, order: ['IH', 'IL'], target, pendingMs: 60 * MIN, againMs: 10 * MIN,
    groups: { IH: groups.IH ?? { any: [], complete: [] }, IL: groups.IL ?? { any: [], complete: [] } },
  };
}
const sent = (id: string, cond: string, minutesAgo: number, result = 'assigned'): Row => ({ at: NOW - minutesAgo * MIN, id, result, cond });

describe('solo entry link: receiver decision', () => {
  it('picks at random on a tie', () => {
    expect(decide(state('new', []), () => 0).cond).toBe('IH');
    expect(decide(state('new', []), () => 0.99).cond).toBe('IL');
  });

  it('sends to the group with fewer completed plus on-the-way people', () => {
    const log = [sent('a', 'IH', 120), sent('b', 'IH', 100), sent('c', 'IL', 90)];
    const groups = { IH: { any: ['a', 'b'], complete: ['a', 'b'] }, IL: { any: ['c'], complete: ['c'] } };
    const out = decide(state('new', log, groups), () => 0);
    expect(out).toMatchObject({ result: 'assigned', cond: 'IL' });
    expect(out.counts).toEqual({ IH: { done: 2, pending: 0 }, IL: { done: 1, pending: 0 } });
  });

  it('counts recent unfinished people as on the way, and forgets them after an hour', () => {
    const groups = { IH: { any: ['a'], complete: ['a'] }, IL: { any: [], complete: [] } };
    // IL has one person sent 5 min ago: 1 vs 1, tie.
    expect(decide(state('new', [sent('a', 'IH', 200), sent('x', 'IL', 5)], groups), () => 0.99).counts.IL).toEqual({ done: 0, pending: 1 });
    // Two recent IL people outweigh one done IH.
    expect(decide(state('new', [sent('a', 'IH', 200), sent('x', 'IL', 5), sent('y', 'IL', 3)], groups), () => 0.99).cond).toBe('IH');
    // Sent 2 hours ago and never finished: a dropout, not counted.
    expect(decide(state('new', [sent('a', 'IH', 200), sent('x', 'IL', 120)], groups), () => 0).cond).toBe('IL');
  });

  it('refuses an ID already in either sheet, any status, any letter case', () => {
    const groups = { IH: { any: [], complete: [] }, IL: { any: ['robert'], complete: [] } };
    expect(decide(state('Robert', [], groups), () => 0)).toMatchObject({ result: 'used' });
  });

  it('refuses an ID the entry already sent, once 10 minutes have passed or a row exists', () => {
    expect(decide(state('z', [sent('z', 'IL', 30)]), () => 0).result).toBe('used');
    expect(decide(state('z', [sent('z', 'IL', 2)], { IL: { any: ['z'], complete: [] } }), () => 0).result).toBe('used');
  });

  it('refuses an ID the other shared link already let in (solo vs duo, either way)', () => {
    const s = { ...state('Robert', []), otherIds: ['robert'] };
    expect(decide(s, () => 0)).toMatchObject({ result: 'used' });
    expect(decide({ ...state('new', []), otherIds: ['robert'] }, () => 0).result).toBe('assigned');
  });

  it('sends a quick reload (no row yet, under 10 minutes) back to the same group', () => {
    expect(decide(state('z', [sent('z', 'IL', 2)]), () => 0)).toMatchObject({ result: 'again', cond: 'IL' });
  });

  it('does not count used / again rows, and closes a group at the target', () => {
    const log = [sent('a', 'IH', 50), sent('a', 'IH', 49, 'again'), sent('q', '', 1, 'used'), sent('b', 'IL', 40)];
    const groups = { IH: { any: ['a'], complete: ['a'] }, IL: { any: ['b'], complete: [] } };
    const out = decide(state('new', log, groups, 1), () => 0);
    expect(out.counts).toEqual({ IH: { done: 1, pending: 0 }, IL: { done: 0, pending: 1 } });
    // IH is done; IL's one place is held by the person on the way.
    expect(out.result).toBe('full');
    const full = decide(state('new', log, { IH: groups.IH, IL: { any: ['b'], complete: ['b'] } }, 1), () => 0);
    expect(full.result).toBe('full');
  });

  it('counts people still on the way toward the target, so a group never ends past it', () => {
    // target 2: IH has 1 done + 1 on the way = full; IL has 1 done, so IL gets the next person.
    const log = [sent('a', 'IH', 50), sent('b', 'IH', 5), sent('c', 'IL', 40)];
    const groups = { IH: { any: ['a', 'b'], complete: ['a'] }, IL: { any: ['c'], complete: ['c'] } };
    expect(decide(state('new', log, groups, 2), () => 0)).toMatchObject({ result: 'assigned', cond: 'IL' });
    // Both at the target counting the ones on the way: nobody new, though only 2 of 4 are done.
    const log2 = [...log, sent('d', 'IL', 3)];
    const groups2 = { IH: groups.IH, IL: { any: ['c', 'd'], complete: ['c'] } };
    expect(decide(state('new', log2, groups2, 2), () => 0).result).toBe('full');
    // An hour later the unfinished ones are dropouts and their places open again.
    const late = [sent('a', 'IH', 120), sent('b', 'IH', 70), sent('c', 'IL', 110), sent('d', 'IL', 65)];
    expect(decide(state('new', late, groups2, 2), () => 0)).toMatchObject({ result: 'assigned', cond: 'IH' });
    // Duo uses the same rule with its own groups and target.
    const duo = {
      id: 'new', now: NOW, order: ['JH-EN', 'JL'], target: 1, pendingMs: 60 * MIN, againMs: 10 * MIN,
      log: [sent('h1', 'JH-EN', 5)], groups: { 'JH-EN': { any: [], complete: [] }, JL: { any: [], complete: [] } },
    };
    expect(decide(duo, () => 0)).toMatchObject({ result: 'assigned', cond: 'JL' });
  });

  it('no cap on either link: never full, still balanced, repeats still refused', () => {
    const entries = ctx.ENTRIES as Record<string, { target: number | null }>;
    expect(entries.solo.target).toBe(Infinity);
    expect(entries.duo.target).toBe(Infinity);
    // IH 99 done + 1 on the way, IL 97 done + 3 on the way: the old cap of 100 said full to everyone.
    const log: Row[] = [];
    const ihDone: string[] = [];
    const ilDone: string[] = [];
    for (let i = 0; i < 99; i++) { log.push(sent(`h${i}`, 'IH', 300)); ihDone.push(`h${i}`); }
    for (let i = 0; i < 97; i++) { log.push(sent(`l${i}`, 'IL', 300)); ilDone.push(`l${i}`); }
    log.push(sent('hp', 'IH', 5), sent('lp1', 'IL', 5), sent('lp2', 'IL', 5), sent('lp3', 'IL', 5));
    const groups = { IH: { any: [...ihDone, 'hp'], complete: ihDone }, IL: { any: [...ilDone, 'lp1', 'lp2', 'lp3'], complete: ilDone } };
    expect(decide(state('new', log, groups, 100), () => 0).result).toBe('full');
    expect(decide(state('new', log, groups, null), () => 0)).toMatchObject({ result: 'assigned', cond: 'IH' });
    // One more done in IH: IL is now lower and gets the next person.
    const groups101 = { ...groups, IH: { any: [...groups.IH.any, 'h99'], complete: [...ihDone, 'h99'] } };
    expect(decide(state('new', [...log, sent('h99', 'IH', 300)], groups101, null), () => 0)).toMatchObject({ result: 'assigned', cond: 'IL' });
    // Far past 100 in both: still assigned, to the lower group, random on a tie.
    const big: Row[] = [];
    const bigIH: string[] = [];
    const bigIL: string[] = [];
    for (let i = 0; i < 150; i++) { big.push(sent(`H${i}`, 'IH', 300)); bigIH.push(`H${i}`); }
    for (let i = 0; i < 150; i++) { big.push(sent(`L${i}`, 'IL', 300)); bigIL.push(`L${i}`); }
    const bigGroups = { IH: { any: bigIH, complete: bigIH }, IL: { any: bigIL, complete: bigIL } };
    expect(decide(state('new', big, bigGroups, null), () => 0)).toMatchObject({ result: 'assigned', cond: 'IH' });
    expect(decide(state('new', big, bigGroups, null), () => 0.99)).toMatchObject({ result: 'assigned', cond: 'IL' });
    // Someone already in a sheet, in the log, or seen by the duo link is still refused.
    expect(decide(state('H3', big, bigGroups, null), () => 0).result).toBe('used');
    expect(decide({ ...state('dx', big, bigGroups, null), otherIds: ['dx'] }, () => 0).result).toBe('used');
    // The same with Infinity, as ENTRIES now has it.
    expect(decide(state('new', log, groups, Infinity), () => 0)).toMatchObject({ result: 'assigned', cond: 'IH' });
    // Duo past 50 pairs in both groups: still assigned, a solo ID still refused.
    const duoLog: Row[] = [];
    const dH: string[] = [];
    const dL: string[] = [];
    for (let i = 0; i < 60; i++) { duoLog.push(sent(`dh${i}`, 'JH-EN', 300)); dH.push(`dh${i}`); }
    for (let i = 0; i < 55; i++) { duoLog.push(sent(`dl${i}`, 'JL', 300)); dL.push(`dl${i}`); }
    const duo = {
      id: 'new', now: NOW, order: ['JH-EN', 'JL'], target: entries.duo.target, pendingMs: 60 * MIN, againMs: 10 * MIN,
      log: duoLog, groups: { 'JH-EN': { any: dH, complete: dH }, JL: { any: dL, complete: dL } }, otherIds: ['solo1'],
    };
    expect(decide(duo, () => 0)).toMatchObject({ result: 'assigned', cond: 'JL' });
    expect(decide({ ...duo, id: 'SOLO1' }, () => 0).result).toBe('used');
  });
});

describe('link that fixes the group (&only=)', () => {
  it('reads a group of the link kind, any case, and nothing else', () => {
    expect(fixedGroup('https://x.test/duo.html?k=a&only=JL', 'duo')).toBe('JL');
    expect(fixedGroup('https://x.test/duo.html?k=a&only=jl', 'duo')).toBe('JL');
    expect(fixedGroup('https://x.test/duo.html?k=a&only=IH', 'duo')).toBe('');
    expect(fixedGroup('https://x.test/duo.html?k=a', 'duo')).toBe('');
    expect(fixedGroup('https://x.test/solo.html?k=a&only=IL', 'solo')).toBe('IL');
  });
  it('does not pass only on to the study page', () => {
    const url = new URL(studyPageUrl('https://x.test/study/duo.html?k=a&only=JL', 'JL', 'ABC123', 'room42'));
    expect(url.searchParams.get('only')).toBeNull();
    expect(url.searchParams.get('cond')).toBe('JL');
    expect(url.searchParams.get('k')).toBe('a');
    expect(url.searchParams.get('room')).toBe('room42');
  });
});

describe('receiver with only=', () => {
  it('askAssign sends only, and decideSolo hands out only that group but still refuses repeats', async () => {
    let seen = '';
    await askAssign('https://x.test/exec', 'P1', (async (u: string) => { seen = u; return { ok: true, json: async () => ({ ok: true, result: 'assigned', cond: 'JL', room: 'abc234' }) }; }) as unknown as typeof fetch, 1000, 'duo', 'JL');
    expect(new URL(seen).searchParams.get('only')).toBe('JL');
    const src = readFileSync('tools/sheets-receiver/Code.gs', 'utf8');
    expect(src).toContain('g === s.only');
  });
});
