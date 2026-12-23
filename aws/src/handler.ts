import { handle } from 'hono/aws-lambda';
import { createApp } from './app.js';
import { createDynamoDocClient, DynamoRedmineRepository } from './repository.js';

const tableName = process.env.TABLE_NAME;
if (!tableName) {
  throw new Error('TABLE_NAME environment variable is required');
}

const repo = new DynamoRedmineRepository(createDynamoDocClient(), tableName);
const app = createApp(repo);

export const handler = handle(app);
