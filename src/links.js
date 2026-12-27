import crypto from 'node:crypto';

const ALPHABET = 'abcdefghijkmnopqrstuvwxyzABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/l/I
const RESERVED = new Set(['api', 'healthz', 'readyz', 'app', 'static', 'assets', 'favicon.ico', 'openapi.json']);
const SLUG_PATTERN = /^[a-z0-9][a-z0-9-]{1,39}$/;

export function randomCode(length = 7, random = crypto.randomBytes) {
  const bytes = random(length);
  let out = '';
  for (let i = 0; i < length; i += 1) out += ALPHABET[bytes[i] % ALPHABET.length];
  return out;
}

export function assertUsableUrl(raw) {
  let parsed;
  try {
    parsed = new URL(raw);
  } catch {
    throw new Error('invalid_url');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) throw new Error('invalid_url_scheme');
  if (parsed.hostname === 'localhost' || parsed.hostname.endsWith('.localhost')) throw new Error('invalid_url_host');
  return parsed.toString();
}

export function assertUsableSlug(slug) {
  const value = String(slug).toLowerCase();
  if (!SLUG_PATTERN.test(value)) throw new Error('invalid_slug');
  if (RESERVED.has(value)) throw new Error('reserved_slug');
  return value;
}

/** Creates a link, retrying on the (very unlikely) code collision. */
export function createLink(db, { url, slug = null, expiresAt = null, now = Date.now(), random = crypto.randomBytes }) {
  const target = assertUsableUrl(url);
  const code = slug ? assertUsableSlug(slug) : null;
  const insert = db.prepare(
    'INSERT INTO links (code, url, created_at, expires_at) VALUES (?, ?, ?, ?) RETURNING *'
  );

  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = code ?? randomCode(7, random);
    try {
      return insert.get(candidate, target, now, expiresAt);
    } catch (error) {
      if (code && String(error.message).includes('UNIQUE')) throw new Error('slug_taken');
      if (code || !String(error.message).includes('UNIQUE')) throw error;
      // collision on a generated code: try another one
    }
  }
  throw new Error('code_generation_failed');
}

export function findLink(db, code) {
  return db.prepare('SELECT * FROM links WHERE code = ?').get(code) ?? null;
}

export function isUsable(link, now = Date.now()) {
  return Boolean(link) && link.active === 1 && (link.expires_at === null || link.expires_at > now);
}

export function recordClick(db, link, { now = Date.now(), referer = '', userAgent = '', ip = '' } = {}) {
  const refererHost = safeHost(referer);
  const device = /mobile|android|iphone|ipad/i.test(userAgent) ? 'mobile' : 'desktop';
  const isBot = /bot|crawler|spider|preview|headless|curl|wget|python-requests|facebookexternalhit|slackbot/i.test(userAgent) ? 1 : 0;
  const ipHash = ip ? crypto.createHash('sha256').update(ip).digest('hex').slice(0, 16) : null;

  db.prepare(
    'INSERT INTO clicks (link_id, ts, referer_host, device, is_bot, ip_hash) VALUES (?, ?, ?, ?, ?, ?)'
  ).run(link.id, now, refererHost, device, isBot, ipHash);
}

function safeHost(referer) {
  if (!referer) return null;
  try {
    return new URL(referer).hostname || null;
  } catch {
    return null;
  }
}

export function statsFor(db, code) {
  const link = findLink(db, code);
  if (!link) return null;

  const totals = db
    .prepare(
      `SELECT COUNT(*) AS total,
              SUM(CASE WHEN is_bot = 0 THEN 1 ELSE 0 END) AS humans,
              SUM(CASE WHEN is_bot = 1 THEN 1 ELSE 0 END) AS bots
         FROM clicks WHERE link_id = ?`
    )
    .get(link.id);

  const perDay = db
    .prepare(
      `SELECT date(ts / 1000, 'unixepoch') AS day, COUNT(*) AS clicks
         FROM clicks WHERE link_id = ? AND is_bot = 0
        GROUP BY day ORDER BY day DESC LIMIT 14`
    )
    .all(link.id);

  const referers = db
    .prepare(
      `SELECT COALESCE(referer_host, 'مباشر') AS source, COUNT(*) AS clicks
         FROM clicks WHERE link_id = ? AND is_bot = 0
        GROUP BY source ORDER BY clicks DESC LIMIT 6`
    )
    .all(link.id);

  const devices = db
    .prepare(
      `SELECT device, COUNT(*) AS clicks FROM clicks
        WHERE link_id = ? AND is_bot = 0 GROUP BY device`
    )
    .all(link.id);

  return {
    code: link.code,
    url: link.url,
    createdAt: link.created_at,
    expiresAt: link.expires_at,
    active: link.active === 1,
    total: totals.total ?? 0,
    humans: totals.humans ?? 0,
    bots: totals.bots ?? 0,
    perDay,
    referers,
    devices,
  };
}

export function listLinks(db, limit = 50) {
  return db
    .prepare(
      `SELECT l.*,
              (SELECT COUNT(*) FROM clicks c WHERE c.link_id = l.id AND c.is_bot = 0) AS humans,
              (SELECT COUNT(*) FROM clicks c WHERE c.link_id = l.id) AS total
         FROM links l ORDER BY l.id DESC LIMIT ?`
    )
    .all(limit);
}

export function deactivate(db, code) {
  const result = db.prepare('UPDATE links SET active = 0 WHERE code = ?').run(code);
  return result.changes === 1;
}
