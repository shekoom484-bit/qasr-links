import { openDb } from '../src/db.js';
import * as links from '../src/links.js';

const db = openDb(process.env.DB_PATH || 'qasr.db');
db.exec('DELETE FROM clicks; DELETE FROM links;');

const DAY = 24 * 60 * 60 * 1000;
const now = Date.now();

const sources = [
  { referer: 'https://twitter.com/', userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)' },
  { referer: 'https://www.linkedin.com/feed/', userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)' },
  { referer: 'https://t.me/', userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8)' },
  { referer: '', userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64)' },
];

const catalog = [
  { url: 'https://shop.example.com/offers/ramadan', slug: 'ramadan', days: [9, 14, 21, 18, 25, 31, 12] },
  { url: 'https://blog.example.com/2026/12/laravel-queues', slug: 'queues', days: [0, 3, 6, 5, 9, 7, 4] },
  { url: 'https://shop.example.com/product/daftar-erp-kit', slug: null, days: [2, 5, 3, 8, 6, 11, 9] },
  { url: 'https://example.com/webinar/register', slug: 'webinar', days: [1, 0, 2, 1, 0, 3, 2] },
  { url: 'https://shop.example.com/returns-policy', slug: null, days: [0, 1, 0, 0, 2, 1, 1] },
];

let seed = 42;
const rand = () => {
  seed = (seed * 1103515245 + 12345) % 2147483648;
  return seed / 2147483648;
};

for (const item of catalog) {
  const link = links.createLink(db, { url: item.url, slug: item.slug, now: now - 8 * DAY });
  item.days.forEach((count, index) => {
    const dayStart = now - (6 - index) * DAY;
    for (let i = 0; i < count; i += 1) {
      const source = sources[Math.floor(rand() * sources.length)];
      links.recordClick(db, link, {
        now: dayStart + Math.floor(rand() * DAY * 0.9),
        referer: source.referer,
        userAgent: source.userAgent,
        ip: `10.0.${Math.floor(rand() * 255)}.${Math.floor(rand() * 255)}`,
      });
    }
    // A few crawlers, to show that bot traffic is separated from humans.
    for (let i = 0; i < Math.floor(count / 6); i += 1) {
      links.recordClick(db, link, {
        now: dayStart + Math.floor(rand() * DAY * 0.9),
        referer: '',
        userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)',
        ip: '66.249.66.1',
      });
    }
  });
}

const totals = db.prepare('SELECT COUNT(*) AS clicks FROM clicks').get();
console.log(`seeded ${catalog.length} links and ${totals.clicks} clicks`);
db.close();
