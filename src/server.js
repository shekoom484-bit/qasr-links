import { createApp } from './app.js';

const port = Number(process.env.PORT || 3000);
const dbPath = process.env.DB_PATH || 'qasr.db';
const baseUrl = process.env.BASE_URL || `http://localhost:${port}`;

const { app, db } = createApp({ dbPath, baseUrl });

const server = app.listen(port, () => {
  console.log(`qasr-links on ${baseUrl} (db: ${dbPath})`);
});

let shuttingDown = false;
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.on(signal, () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(`${signal} received: draining connections`);
    server.close(() => {
      db.close();
      console.log('closed cleanly');
      process.exit(0);
    });
    setTimeout(() => process.exit(1), 10_000).unref();
  });
}
