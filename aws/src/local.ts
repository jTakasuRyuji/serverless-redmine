import { serve } from '@hono/node-server';
import { createApp } from './app.js';
import { InMemoryRedmineRepository } from './repository.js';

const port = Number(process.env.PORT ?? 8788);
const app = createApp(new InMemoryRedmineRepository());

serve({ fetch: app.fetch, port, hostname: '127.0.0.1' }, (info) => {
  console.log(`Serverless Redmine (AWS local in-memory mode) listening on http://127.0.0.1:${info.port}`);
});
