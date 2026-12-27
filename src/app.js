import express from 'express';
import path from 'node:path';
import { openDb } from './db.js';
import { TtlCache } from './cache.js';
import { createRateLimiter } from './rate-limit.js';
import * as links from './links.js';

export function createApp({
  dbPath = ':memory:',
  baseUrl = 'http://localhost:3000',
  now = Date.now,
  cache = new TtlCache({ now }),
  limiter = createRateLimiter({ now }),
} = {}) {
  const db = openDb(dbPath);
  const app = express();

  app.disable('x-powered-by');
  app.use(express.json({ limit: '64kb' }));
  app.use(express.static(path.join(import.meta.dirname, '..', 'public'), { index: 'index.html' }));

  app.get('/healthz', (_req, res) => res.json({ ok: true, uptime: process.uptime() }));

  app.get('/readyz', (_req, res) => {
    try {
      db.prepare('SELECT 1 AS ok').get();
      res.json({ ok: true, db: 'up' });
    } catch {
      res.status(503).json({ ok: false, db: 'down' });
    }
  });

  app.post('/api/links', (req, res) => {
    const verdict = limiter(req.ip || 'unknown');
    if (!verdict.allowed) {
      res.set('Retry-After', String(verdict.retryAfterSeconds));
      return res.status(429).json({ error: 'rate_limited', retryAfterSeconds: verdict.retryAfterSeconds });
    }

    const { url, slug, expiresAt } = req.body ?? {};
    if (!url) return res.status(422).json({ error: 'url_required' });

    try {
      const link = links.createLink(db, {
        url,
        slug: slug || null,
        expiresAt: expiresAt ? Number(expiresAt) : null,
        now: now(),
      });
      cache.set(link.code, link);
      res.status(201).json({
        code: link.code,
        shortUrl: `${baseUrl.replace(/\/$/, '')}/${link.code}`,
        url: link.url,
        expiresAt: link.expires_at,
      });
    } catch (error) {
      const status = ['reserved_slug', 'invalid_slug', 'slug_taken'].includes(error.message) ? 409 : 422;
      res.status(status).json({ error: error.message });
    }
  });

  app.get('/api/links', (_req, res) => {
    res.json({ links: links.listLinks(db) });
  });

  app.get('/api/links/:code/stats', (req, res) => {
    const stats = links.statsFor(db, req.params.code);
    if (!stats) return res.status(404).json({ error: 'not_found' });
    res.json(stats);
  });

  app.delete('/api/links/:code', (req, res) => {
    const removed = links.deactivate(db, req.params.code);
    cache.delete(req.params.code);
    if (!removed) return res.status(404).json({ error: 'not_found' });
    res.json({ ok: true });
  });

  // The redirect path. Kept last so /api, /healthz and the dashboard win.
  app.get('/:code', (req, res) => {
    const code = req.params.code;
    let link = cache.get(code);
    if (link === undefined) {
      link = links.findLink(db, code);
      if (link) cache.set(code, link);
    }

    if (!link) return res.status(404).json({ error: 'not_found' });
    if (!links.isUsable(link, now())) {
      const expired = link.expires_at !== null && link.expires_at <= now();
      return res.status(expired ? 410 : 404).json({ error: expired ? 'expired' : 'not_found' });
    }

    links.recordClick(db, link, {
      now: now(),
      referer: req.get('referer') || '',
      userAgent: req.get('user-agent') || '',
      ip: req.ip || '',
    });

    // 302 rather than 301 on purpose: a permanent redirect is cached by the
    // browser and the click never reaches us again, which would silently break
    // the analytics this service exists for.
    res.set('Cache-Control', 'no-store');
    res.redirect(302, link.url);
  });

  return { app, db, cache };
}
