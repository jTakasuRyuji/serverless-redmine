import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  BatchGetCommand,
  DeleteCommand,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
  type DynamoDBDocumentClient,
} from '@aws-sdk/lib-dynamodb';
import { createApp } from '../app.js';
import { DynamoRedmineRepository, InMemoryRedmineRepository, padId } from '../repository.js';

const API_KEY = 'test-api-key-12345';

describe('Serverless Redmine AWS Hono API', () => {
  it('supports health check and rejects unauthenticated requests with 401', async () => {
    const app = createApp(new InMemoryRedmineRepository());

    const healthRes = await app.request('/');
    assert.equal(healthRes.status, 200);
    const health = (await healthRes.json()) as { status: string; provider: string };
    assert.equal(health.status, 'ok');
    assert.equal(health.provider, 'aws');

    const unauthRes = await app.request('/users/current.json');
    assert.equal(unauthRes.status, 401);
    assert.match(unauthRes.headers.get('WWW-Authenticate') ?? '', /Basic/);
  });

  it('accepts all three Redmine authentication methods (Header, Query, HTTP Basic)', async () => {
    const app = createApp(new InMemoryRedmineRepository());

    // 1. Header
    const res1 = await app.request('/users/current.json?include=memberships,groups', {
      headers: { 'X-Redmine-API-Key': API_KEY },
    });
    assert.equal(res1.status, 200);
    const body1 = (await res1.json()) as { user: { id: number; admin: boolean; memberships: unknown[] } };
    assert.equal(body1.user.id, 1);
    assert.equal(body1.user.admin, true);
    assert.deepEqual(body1.user.memberships, []);

    // 2. Query param
    const res2 = await app.request(`/projects.json?key=${API_KEY}`);
    assert.equal(res2.status, 200);
    const body2 = (await res2.json()) as { total_count: number; projects: { identifier: string }[] };
    assert.equal(body2.total_count, 1);
    assert.equal(body2.projects[0].identifier, 'sample');

    // 3. HTTP Basic
    const basic = Buffer.from(`${API_KEY}:unused`).toString('base64');
    const res3 = await app.request('/trackers.json', {
      headers: { Authorization: `Basic ${basic}` },
    });
    assert.equal(res3.status, 200);
    const body3 = (await res3.json()) as { trackers: { name: string }[] };
    assert.equal(body3.trackers.length, 2);
    assert.equal(body3.trackers[0].name, 'タスク');
  });

  it('executes full issue CRUD lifecycle and filters identically to Cloudflare D1 edition', async () => {
    const app = createApp(new InMemoryRedmineRepository());
    const authHeaders = {
      'X-Redmine-API-Key': API_KEY,
      'Content-Type': 'application/json',
    };

    // Validation error -> 422
    const invalidRes = await app.request('/issues.json', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({ issue: { project_id: 1 } }),
    });
    assert.equal(invalidRes.status, 422);

    // Create -> 201
    const createRes = await app.request('/issues.json', {
      method: 'POST',
      headers: authHeaders,
      body: JSON.stringify({
        issue: {
          project_id: 'sample',
          tracker_id: 2,
          priority_id: 3,
          assigned_to_id: 1,
          subject: 'Lambda ユニットテスト',
          description: 'DynamoDB 互換確認',
          done_ratio: 30,
        },
      }),
    });
    assert.equal(createRes.status, 201);
    const created = (await createRes.json()) as { issue: { id: number; assigned_to: { id: number }; done_ratio: number } };
    assert.equal(created.issue.id, 2);
    assert.equal(created.issue.assigned_to.id, 1);
    assert.equal(created.issue.done_ratio, 30);

    // Update -> 204
    const updateRes = await app.request('/issues/2.json', {
      method: 'PUT',
      headers: authHeaders,
      body: JSON.stringify({
        issue: { status_id: 5, done_ratio: 100, assigned_to_id: '' },
      }),
    });
    assert.equal(updateRes.status, 204);

    // Verify closed filter & cleared assignee
    const getRes = await app.request('/issues/2.json?include=journals,attachments', {
      headers: { 'X-Redmine-API-Key': API_KEY },
    });
    assert.equal(getRes.status, 200);
    const updated = (await getRes.json()) as {
      issue: { status: { id: number; is_closed: boolean }; assigned_to?: unknown; journals: unknown[] };
    };
    assert.equal(updated.issue.status.id, 5);
    assert.equal(updated.issue.status.is_closed, true);
    assert.equal(updated.issue.assigned_to, undefined);
    assert.deepEqual(updated.issue.journals, []);

    const closedListRes = await app.request('/issues.json?status_id=closed', {
      headers: { 'X-Redmine-API-Key': API_KEY },
    });
    const closedList = (await closedListRes.json()) as { total_count: number; issues: { id: number }[] };
    assert.equal(closedList.total_count, 1);
    assert.equal(closedList.issues[0].id, 2);

    // Delete -> 204 -> 404
    const deleteRes = await app.request('/issues/2.json', {
      method: 'DELETE',
      headers: { 'X-Redmine-API-Key': API_KEY },
    });
    assert.equal(deleteRes.status, 204);

    const missingRes = await app.request('/issues/2.json', {
      headers: { 'X-Redmine-API-Key': API_KEY },
    });
    assert.equal(missingRes.status, 404);
  });
});

describe('DynamoRedmineRepository Single-Table Design commands', () => {
  it('generates expected DynamoDB Single-Table & Atomic Counter commands', async () => {
    const sentCommands: unknown[] = [];

    const mockDocClient = {
      send: async (command: unknown) => {
        sentCommands.push(command);
        if (command instanceof QueryCommand) {
          if (command.input.ExpressionAttributeValues?.[':pk'] === `APIKEY#${API_KEY}`) {
            return {
              Items: [
                {
                  id: 1,
                  login: 'admin',
                  firstname: 'Jun-ichi',
                  lastname: 'Takasu',
                  mail: 'admin@example.com',
                  api_key: API_KEY,
                  admin: true,
                  created_on: '2026-12-23T00:00:00Z',
                },
              ],
            };
          }
          return { Items: [] };
        }
        if (command instanceof UpdateCommand) {
          return { Attributes: { seq: 42 } };
        }
        if (command instanceof PutCommand || command instanceof DeleteCommand) {
          return {};
        }
        if (command instanceof GetCommand) {
          return { Item: undefined };
        }
        if (command instanceof BatchGetCommand) {
          return { Responses: { 'test-table': [] } };
        }
        return {};
      },
    } as unknown as DynamoDBDocumentClient;

    const repo = new DynamoRedmineRepository(mockDocClient, 'test-table');

    const user = await repo.findUserByApiKey(API_KEY);
    assert.equal(user?.id, 1);

    const created = await repo.createIssue({
      project_id: 1,
      tracker_id: 1,
      status_id: 1,
      priority_id: 2,
      author_id: 1,
      assigned_to_id: null,
      subject: 'Atomic Counter Check',
      description: '',
      done_ratio: 0,
      created_on: '2026-12-23T00:00:00Z',
      updated_on: '2026-12-23T00:00:00Z',
    });

    assert.equal(created.id, 42);
    assert.ok(sentCommands[1] instanceof UpdateCommand);
    assert.deepEqual((sentCommands[1] as UpdateCommand).input.Key, {
      PK: 'COUNTER#ISSUE',
      SK: 'METADATA',
    });

    assert.ok(sentCommands[2] instanceof PutCommand);
    assert.equal((sentCommands[2] as PutCommand).input.Item?.PK, 'ISSUE#42');
    assert.equal((sentCommands[2] as PutCommand).input.Item?.GSI1SK, padId(42));

    await repo.updateIssue(42, { assigned_to_id: null, updated_on: '2026-12-23T01:00:00Z' });
    assert.ok(sentCommands[3] instanceof UpdateCommand);
    assert.match((sentCommands[3] as UpdateCommand).input.UpdateExpression ?? '', /REMOVE #assigned_to_id/);

    const deleted = await repo.deleteIssue(42);
    assert.equal(deleted, true);
    assert.ok(sentCommands[4] instanceof DeleteCommand);
    assert.equal((sentCommands[4] as DeleteCommand).input.ConditionExpression, 'attribute_exists(PK)');
  });
});
