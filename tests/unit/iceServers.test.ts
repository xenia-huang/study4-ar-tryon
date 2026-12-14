import { describe, expect, it } from 'vitest';
import { STUN_ONLY, hasRelay, loadIceServers, parseIceServers } from '../../src/partner/iceServers';

const answer = {
  ok: true,
  iceServers: [
    { urls: ['stun:stun.cloudflare.com:3478', 'stun:stun.cloudflare.com:53'] },
    {
      urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turn:turn.cloudflare.com:53?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp', 'javascript:alert(1)'],
      username: 'u',
      credential: 'c',
    },
  ],
};
const respond = (body: unknown) => (async () => new Response(JSON.stringify(body))) as unknown as typeof fetch;

describe('relay (TURN) servers', () => {
  it('keeps STUN/TURN addresses, drops port 53 and anything else', () => {
    const servers = parseIceServers(answer);
    expect(servers).toEqual([
      { urls: ['stun:stun.cloudflare.com:3478'] },
      { urls: ['turn:turn.cloudflare.com:3478?transport=udp', 'turns:turn.cloudflare.com:443?transport=tcp'], username: 'u', credential: 'c' },
    ]);
    expect(hasRelay(servers)).toBe(true);
  });

  it('asks the receiver with action=turn and adds Google STUN in front', async () => {
    let asked = '';
    const fetchImpl = (async (url: string) => {
      asked = url;
      return new Response(JSON.stringify(answer));
    }) as unknown as typeof fetch;
    const setup = await loadIceServers('https://script.google.com/macros/s/x/exec', 1000, fetchImpl);
    expect(new URL(asked).searchParams.get('action')).toBe('turn');
    expect(setup.relay).toBe(true);
    expect(setup.servers[0]).toEqual(STUN_ONLY[0]);
    expect(setup.servers).toHaveLength(3);
  });

  it('falls back to STUN only when the relay is not set up or the call fails', async () => {
    const notSet = await loadIceServers('https://example.test/exec', 1000, respond({ ok: false, error: 'relay not set up' }));
    expect(notSet).toEqual({ servers: STUN_ONLY, relay: false, error: 'relay not set up' });
    const broken = await loadIceServers('https://example.test/exec', 1000, (async () => { throw new Error('offline'); }) as unknown as typeof fetch);
    expect(broken.relay).toBe(false);
    expect(broken.servers).toEqual(STUN_ONLY);
    expect((await loadIceServers(undefined)).relay).toBe(false);
  });
});
