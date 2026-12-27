import test from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { createRateLimiter } from '../src/rate-limit.js';
import { randomCode } from '../src/links.js';

async function start(overrides = {}) {
  const { app, db, cache } = createApp({ dbPath: ':memory:', baseUrl: 'http://sho.rt', ...overrides });
  const server = app.listen(0);
  await new Promise((resolve) => server.once('listening', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    db,
    cache,
    async close() {
      await new Promise((resolve) => server.close(resolve));
      db.close();
    },
  };
}

const post = (base, path, body) =>
  fetch(`${base}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
    redirect: 'manual',
  });

test('creating a link returns a code and the redirect works', async () => {
  const app = await start();
  const response = await post(app.base, '/api/links', { url: 'https://example.com/landing' });
  assert.equal(response.status, 201);
  const body = await response.json();
  assert.match(body.code, /^[a-zA-Z0-9]{7}$/);
  assert.equal(body.shortUrl, `http://sho.rt/${body.code}`);

  const redirect = await fetch(`${app.base}/${body.code}`, { redirect: 'manual' });
  assert.equal(redirect.status, 302);
  assert.equal(redirect.headers.get('location'), 'https://example.com/landing');
  assert.equal(redirect.headers.get('cache-control'), 'no-store');
  await app.close();
});

test('a custom slug is accepted, reserved and duplicate slugs are rejected', async () => {
  const app = await start();
  const created = await post(app.base, '/api/links', { url: 'https://example.com/a', slug: 'offers' });
  assert.equal(created.status, 201);

  const duplicate = await post(app.base, '/api/links', { url: 'https://example.com/b', slug: 'offers' });
  assert.equal(duplicate.status, 409);
  assert.equal((await duplicate.json()).error, 'slug_taken');

  const reserved = await post(app.base, '/api/links', { url: 'https://example.com/c', slug: 'api' });
  assert.equal(reserved.status, 409);

  const badSlug = await post(app.base, '/api/links', { url: 'https://example.com/d', slug: 'UPPER CASE' });
  assert.equal(badSlug.status, 409);
  await app.close();
});

test('non-http targets are refused', async () => {
  const app = await start();
  const js = await post(app.base, '/api/links', { url: 'javascript:alert(1)' });
  assert.equal(js.status, 422);
  assert.equal((await js.json()).error, 'invalid_url_scheme');

  const ftp = await post(app.base, '/api/links', { url: 'ftp://example.com/file' });
  assert.equal(ftp.status, 422);

  const garbage = await post(app.base, '/api/links', { url: 'not a url' });
  assert.equal(garbage.status, 422);
  await app.close();
});

test('unknown codes are 404, expired codes are 410, deleted codes stop resolving', async () => {
  const app = await start();
  assert.equal((await fetch(`${app.base}/nope123`, { redirect: 'manual' })).status, 404);

  const expired = await post(app.base, '/api/links', { url: 'https://example.com/x', slug: 'old', expiresAt: Date.now() - 1000 });
  assert.equal(expired.status, 201);
  assert.equal((await fetch(`${app.base}/old`, { redirect: 'manual' })).status, 410);

  const live = await post(app.base, '/api/links', { url: 'https://example.com/y', slug: 'gone' });
  assert.equal(live.status, 201);
  assert.equal((await fetch(`${app.base}/gone`, { redirect: 'manual' })).status, 302, 'cached after the first redirect');

  const removed = await fetch(`${app.base}/api/links/gone`, { method: 'DELETE' });
  assert.equal(removed.status, 200);
  assert.equal((await fetch(`${app.base}/gone`, { redirect: 'manual' })).status, 404, 'the cache was invalidated');
  await app.close();
});

test('clicks are recorded with source, device and bot separation', async () => {
  const app = await start();
  const created = await post(app.base, '/api/links', { url: 'https://example.com/stats', slug: 'stats' });
  assert.equal(created.status, 201);

  const hit = (headers) => fetch(`${app.base}/stats`, { headers, redirect: 'manual' });
  await hit({ referer: 'https://twitter.com/post/1', 'user-agent': 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0)' });
  await hit({ referer: 'https://twitter.com/post/2', 'user-agent': 'Mozilla/5.0 (Macintosh)' });
  await hit({ 'user-agent': 'Mozilla/5.0 (Windows NT 10.0)' });
  await hit({ 'user-agent': 'Mozilla/5.0 (compatible; Googlebot/2.1)' });

  const stats = await fetch(`${app.base}/api/links/stats/stats`).then((r) => r.json());
  assert.equal(stats.total, 4);
  assert.equal(stats.humans, 3);
  assert.equal(stats.bots, 1);
  assert.equal(stats.perDay.length, 1);
  assert.equal(stats.perDay[0].clicks, 3);
  assert.equal(stats.referers.find((r) => r.source === 'twitter.com').clicks, 2);
  assert.equal(stats.devices.find((d) => d.device === 'mobile').clicks, 1);
  await app.close();
});

test('creating links is rate limited per client', async () => {
  const app = await start({ limiter: createRateLimiter({ capacity: 2, refillPerMinute: 1 }) });
  assert.equal((await post(app.base, '/api/links', { url: 'https://example.com/1' })).status, 201);
  assert.equal((await post(app.base, '/api/links', { url: 'https://example.com/2' })).status, 201);
  const limited = await post(app.base, '/api/links', { url: 'https://example.com/3' });
  assert.equal(limited.status, 429);
  assert.ok(Number(limited.headers.get('retry-after')) >= 1);
  await app.close();
});

test('generated codes avoid the ambiguous characters', () => {
  for (let i = 0; i < 50; i += 1) {
    assert.doesNotMatch(randomCode(7), /[0O1lI]/);
  }
});

test('health and readiness endpoints answer', async () => {
  const app = await start();
  assert.equal((await fetch(`${app.base}/healthz`)).status, 200);
  const ready = await fetch(`${app.base}/readyz`);
  assert.equal(ready.status, 200);
  assert.equal((await ready.json()).db, 'up');
  await app.close();
});
