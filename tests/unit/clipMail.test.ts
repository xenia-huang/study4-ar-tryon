import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { blobToBase64, clipEmailOn, clipsPageMs, isEmail, sendClipMail } from '../../src/clips/mail';

const session = JSON.parse(readFileSync('config/session.json', 'utf8')) as { clipsPhaseMs: number; clipEmail?: { conds: string[]; endpoint: string; phaseMs?: number } };

describe('clips by email', () => {
  it('is set up for the two bilingual two-person sites only', () => {
    expect(session.clipEmail?.conds.sort()).toEqual(['JH', 'JL-ZH']);
    const on = { conds: ['JH', 'JL-ZH'], endpoint: 'https://example.test/exec' };
    for (const code of ['JH', 'jl-zh']) expect(clipEmailOn(on, code)).toBe(true);
    for (const code of ['IH', 'IL', 'JH-EN', 'JL']) expect(clipEmailOn(on, code)).toBe(false);
  });

  it('stays off (download buttons) while the mailer URL is empty', () => {
    expect(clipEmailOn({ conds: ['JH'], endpoint: '' }, 'JH')).toBe(false);
    expect(clipEmailOn(undefined, 'JH')).toBe(false);
  });

  it('gives JH and JL-ZH 120 s on the clips page, the other sites keep 60 s', () => {
    expect(session.clipsPhaseMs).toBe(60000);
    for (const code of ['JH', 'JL-ZH']) expect(clipsPageMs(session.clipEmail, code, session.clipsPhaseMs)).toBe(120000);
    for (const code of ['IH', 'IL', 'JH-EN', 'JL']) expect(clipsPageMs(session.clipEmail, code, session.clipsPhaseMs)).toBe(60000);
  });

  it('takes one plain address', () => {
    for (const ok of ['a@b.co', 'name.surname+x@mail.ntut.edu.tw', ' x@gmail.com ']) expect(isEmail(ok)).toBe(true);
    for (const bad of ['', 'a@b', 'a b@c.com', 'a@b.com,c@d.com', 'a@b.com; c@d.com', '<a@b.com>', 'a@@b.com', 'a@b.c']) expect(isEmail(bad)).toBe(false);
  });

  it('encodes clip bytes as base64', async () => {
    const blob = new Blob([new Uint8Array([0, 1, 2, 250, 255])], { type: 'video/webm' });
    expect(await blobToBase64(blob)).toBe('AAEC+v8=');
  });

  it('posts text/plain JSON and reads the answer', async () => {
    const seen: { url: string; init: RequestInit }[] = [];
    const req = { action: 'clipmail' as const, key: 'k', cond: 'JH', pid: 'p1', email: 'a@b.co', clips: [{ name: 'c.webm', mime: 'video/webm', data: 'AA==' }] };
    const ok = await sendClipMail('https://m/exec', req, async (url, init) => { seen.push({ url, init }); return { text: async () => '{"ok":true}' }; });
    expect(ok).toEqual({ ok: true });
    expect((seen[0].init.headers as Record<string, string>)['Content-Type']).toBe('text/plain');
    expect(JSON.parse(String(seen[0].init.body)).email).toBe('a@b.co');
    expect(await sendClipMail('u', req, async () => ({ text: async () => '{"ok":false,"error":"quota"}' }))).toEqual({ ok: false, error: 'quota' });
    expect(await sendClipMail('u', req, async () => { throw new Error('net'); })).toEqual({ ok: false, error: 'network' });
    expect(await sendClipMail('u', req, async () => ({ text: async () => '<html>' }))).toEqual({ ok: false, error: 'network' });
  });
});
