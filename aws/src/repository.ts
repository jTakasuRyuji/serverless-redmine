import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import {
  BatchGetCommand,
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  UpdateCommand,
} from '@aws-sdk/lib-dynamodb';
import type {
  CreateIssueInput,
  IssuePriorityRecord,
  IssueRecord,
  IssueStatusRecord,
  ProjectRecord,
  RedmineRepository,
  TrackerRecord,
  UpdateIssueInput,
  UserRecord,
} from './types.js';

export function padId(id: number): string {
  return String(id).padStart(10, '0');
}

export function createDynamoDocClient(): DynamoDBDocumentClient {
  const client = new DynamoDBClient({});
  return DynamoDBDocumentClient.from(client, {
    marshallOptions: {
      removeUndefinedValues: true,
    },
  });
}

/**
 * Amazon DynamoDB Single-Table Design Repository
 *
 * Key Layout:
 * - User:          PK=USER#<id>       SK=METADATA  GSI1PK=APIKEY#<api_key>  GSI1SK=USER#<id>
 * - Project:       PK=PROJECT#<id>    SK=METADATA  GSI1PK=ENTITY#PROJECT    GSI1SK=<padded_id>
 * - Tracker:       PK=TRACKER#<id>    SK=METADATA  GSI1PK=ENTITY#TRACKER    GSI1SK=<padded_id>
 * - IssueStatus:   PK=STATUS#<id>     SK=METADATA  GSI1PK=ENTITY#STATUS     GSI1SK=<padded_id>
 * - IssuePriority: PK=PRIORITY#<id>   SK=METADATA  GSI1PK=ENTITY#PRIORITY   GSI1SK=<padded_id>
 * - Issue:         PK=ISSUE#<id>      SK=METADATA  GSI1PK=ENTITY#ISSUE      GSI1SK=<padded_id>
 * - IssueCounter:  PK=COUNTER#ISSUE   SK=METADATA  (seq: Atomic Counter)
 */
export class DynamoRedmineRepository implements RedmineRepository {
  constructor(
    private readonly docClient: DynamoDBDocumentClient,
    private readonly tableName: string
  ) {}

  private async queryAllByGsi1<T>(gsi1pk: string, scanIndexForward = true): Promise<T[]> {
    const items: T[] = [];
    let exclusiveStartKey: Record<string, unknown> | undefined;

    do {
      const response = await this.docClient.send(
        new QueryCommand({
          TableName: this.tableName,
          IndexName: 'GSI1',
          KeyConditionExpression: 'GSI1PK = :pk',
          ExpressionAttributeValues: {
            ':pk': gsi1pk,
          },
          ScanIndexForward: scanIndexForward,
          ExclusiveStartKey: exclusiveStartKey,
        })
      );

      if (response.Items) {
        items.push(...(response.Items as T[]));
      }
      exclusiveStartKey = response.LastEvaluatedKey as Record<string, unknown> | undefined;
    } while (exclusiveStartKey);

    return items;
  }

  async findUserByApiKey(apiKey: string): Promise<UserRecord | null> {
    const response = await this.docClient.send(
      new QueryCommand({
        TableName: this.tableName,
        IndexName: 'GSI1',
        KeyConditionExpression: 'GSI1PK = :pk',
        ExpressionAttributeValues: {
          ':pk': `APIKEY#${apiKey}`,
        },
        Limit: 1,
      })
    );

    const item = response.Items?.[0];
    return item ? mapUserItem(item) : null;
  }

  async findUserById(id: number): Promise<UserRecord | null> {
    const response = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: {
          PK: `USER#${id}`,
          SK: 'METADATA',
        },
      })
    );
    return response.Item ? mapUserItem(response.Item) : null;
  }

  async findUsersByIds(ids: number[]): Promise<Map<number, UserRecord>> {
    const uniqueIds = Array.from(new Set(ids));
    const result = new Map<number, UserRecord>();
    if (uniqueIds.length === 0) return result;

    // DynamoDB BatchGetItem supports up to 100 keys per call
    for (let i = 0; i < uniqueIds.length; i += 100) {
      const chunk = uniqueIds.slice(i, i + 100);
      const response = await this.docClient.send(
        new BatchGetCommand({
          RequestItems: {
            [this.tableName]: {
              Keys: chunk.map((id) => ({ PK: `USER#${id}`, SK: 'METADATA' })),
            },
          },
        })
      );

      const rows = response.Responses?.[this.tableName] ?? [];
      for (const item of rows) {
        const user = mapUserItem(item);
        result.set(user.id, user);
      }
    }

    return result;
  }

  async listProjects(): Promise<ProjectRecord[]> {
    const items = await this.queryAllByGsi1<Record<string, unknown>>('ENTITY#PROJECT', true);
    return items.map(mapProjectItem);
  }

  async listTrackers(): Promise<TrackerRecord[]> {
    const items = await this.queryAllByGsi1<Record<string, unknown>>('ENTITY#TRACKER', true);
    return items.map(mapTrackerItem);
  }

  async listIssueStatuses(): Promise<IssueStatusRecord[]> {
    const items = await this.queryAllByGsi1<Record<string, unknown>>('ENTITY#STATUS', true);
    return items.map(mapIssueStatusItem);
  }

  async listIssuePriorities(): Promise<IssuePriorityRecord[]> {
    const items = await this.queryAllByGsi1<Record<string, unknown>>('ENTITY#PRIORITY', true);
    return items.map(mapIssuePriorityItem);
  }

  async listIssues(): Promise<IssueRecord[]> {
    const items = await this.queryAllByGsi1<Record<string, unknown>>('ENTITY#ISSUE', false);
    return items.map(mapIssueItem);
  }

  async findIssueById(id: number): Promise<IssueRecord | null> {
    const response = await this.docClient.send(
      new GetCommand({
        TableName: this.tableName,
        Key: {
          PK: `ISSUE#${id}`,
          SK: 'METADATA',
        },
      })
    );
    return response.Item ? mapIssueItem(response.Item) : null;
  }

  private async nextIssueId(): Promise<number> {
    const response = await this.docClient.send(
      new UpdateCommand({
        TableName: this.tableName,
        Key: {
          PK: 'COUNTER#ISSUE',
          SK: 'METADATA',
        },
        UpdateExpression: 'ADD seq :inc',
        ExpressionAttributeValues: {
          ':inc': 1,
        },
        ReturnValues: 'UPDATED_NEW',
      })
    );

    return Number(response.Attributes?.seq ?? 1);
  }

  async createIssue(input: CreateIssueInput): Promise<IssueRecord> {
    const id = await this.nextIssueId();
    const record: IssueRecord = {
      id,
      ...input,
    };

    await this.docClient.send(
      new PutCommand({
        TableName: this.tableName,
        Item: {
          PK: `ISSUE#${id}`,
          SK: 'METADATA',
          GSI1PK: 'ENTITY#ISSUE',
          GSI1SK: padId(id),
          entityType: 'ISSUE',
          ...record,
        },
      })
    );

    return record;
  }

  async updateIssue(id: number, patch: UpdateIssueInput): Promise<boolean> {
    const setExpressions: string[] = [];
    const removeExpressions: string[] = [];
    const names: Record<string, string> = {};
    const values: Record<string, unknown> = {};

    const entries = Object.entries(patch) as [keyof UpdateIssueInput, unknown][];
    for (const [key, value] of entries) {
      if (value === undefined) continue;
      const attrName = `#${key}`;
      names[attrName] = key;

      if (key === 'assigned_to_id' && value === null) {
        removeExpressions.push(attrName);
      } else {
        const attrValue = `:${key}`;
        setExpressions.push(`${attrName} = ${attrValue}`);
        values[attrValue] = value;
      }
    }

    const clauses: string[] = [];
    if (setExpressions.length > 0) clauses.push(`SET ${setExpressions.join(', ')}`);
    if (removeExpressions.length > 0) clauses.push(`REMOVE ${removeExpressions.join(', ')}`);
    if (clauses.length === 0) return true;

    try {
      await this.docClient.send(
        new UpdateCommand({
          TableName: this.tableName,
          Key: {
            PK: `ISSUE#${id}`,
            SK: 'METADATA',
          },
          ConditionExpression: 'attribute_exists(PK)',
          UpdateExpression: clauses.join(' '),
          ExpressionAttributeNames: names,
          ExpressionAttributeValues: Object.keys(values).length > 0 ? values : undefined,
        })
      );
      return true;
    } catch (error) {
      if ((error as { name?: string })?.name === 'ConditionalCheckFailedException') {
        return false;
      }
      throw error;
    }
  }

  async deleteIssue(id: number): Promise<boolean> {
    try {
      await this.docClient.send(
        new DeleteCommand({
          TableName: this.tableName,
          Key: {
            PK: `ISSUE#${id}`,
            SK: 'METADATA',
          },
          ConditionExpression: 'attribute_exists(PK)',
        })
      );
      return true;
    } catch (error) {
      if ((error as { name?: string })?.name === 'ConditionalCheckFailedException') {
        return false;
      }
      throw error;
    }
  }
}

function mapUserItem(item: Record<string, unknown>): UserRecord {
  return {
    id: Number(item.id),
    login: String(item.login),
    firstname: String(item.firstname),
    lastname: String(item.lastname),
    mail: item.mail ? String(item.mail) : null,
    api_key: String(item.api_key),
    admin: Boolean(item.admin),
    created_on: String(item.created_on),
  };
}

function mapProjectItem(item: Record<string, unknown>): ProjectRecord {
  return {
    id: Number(item.id),
    name: String(item.name),
    identifier: String(item.identifier),
    description: item.description ? String(item.description) : '',
    status: Number(item.status ?? 1),
    created_on: String(item.created_on),
    updated_on: String(item.updated_on),
  };
}

function mapTrackerItem(item: Record<string, unknown>): TrackerRecord {
  return {
    id: Number(item.id),
    name: String(item.name),
  };
}

function mapIssueStatusItem(item: Record<string, unknown>): IssueStatusRecord {
  return {
    id: Number(item.id),
    name: String(item.name),
    is_closed: Boolean(item.is_closed),
  };
}

function mapIssuePriorityItem(item: Record<string, unknown>): IssuePriorityRecord {
  return {
    id: Number(item.id),
    name: String(item.name),
    is_default: Boolean(item.is_default),
  };
}

function mapIssueItem(item: Record<string, unknown>): IssueRecord {
  return {
    id: Number(item.id),
    project_id: Number(item.project_id),
    tracker_id: Number(item.tracker_id),
    status_id: Number(item.status_id),
    priority_id: Number(item.priority_id),
    author_id: Number(item.author_id),
    assigned_to_id:
      item.assigned_to_id !== undefined && item.assigned_to_id !== null
        ? Number(item.assigned_to_id)
        : null,
    subject: String(item.subject),
    description: item.description ? String(item.description) : '',
    done_ratio: Number(item.done_ratio ?? 0),
    created_on: String(item.created_on),
    updated_on: String(item.updated_on),
  };
}

/**
 * In-Memory Repository for local development and automated testing without AWS credentials.
 * Seeded with the exact same initial master data as `aws/scripts/seed.mjs` and `cloudflare/schema.sql`.
 */
export class InMemoryRedmineRepository implements RedmineRepository {
  private users: UserRecord[];
  private projects: ProjectRecord[];
  private trackers: TrackerRecord[];
  private statuses: IssueStatusRecord[];
  private priorities: IssuePriorityRecord[];
  private issues: IssueRecord[];
  private issueSeq: number;

  constructor(now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')) {
    this.users = [
      {
        id: 1,
        login: 'admin',
        firstname: 'Jun-ichi',
        lastname: 'Takasu',
        mail: 'admin@example.com',
        api_key: 'test-api-key-12345',
        admin: true,
        created_on: now,
      },
    ];
    this.projects = [
      {
        id: 1,
        name: 'Sample Project',
        identifier: 'sample',
        description: '',
        status: 1,
        created_on: now,
        updated_on: now,
      },
    ];
    this.trackers = [
      { id: 1, name: 'タスク' },
      { id: 2, name: 'バグ' },
    ];
    this.statuses = [
      { id: 1, name: '新規', is_closed: false },
      { id: 2, name: '進行中', is_closed: false },
      { id: 5, name: '終了', is_closed: true },
    ];
    this.priorities = [
      { id: 1, name: '低め', is_default: false },
      { id: 2, name: '通常', is_default: true },
      { id: 3, name: '高め', is_default: false },
    ];
    this.issues = [
      {
        id: 1,
        project_id: 1,
        tracker_id: 1,
        status_id: 1,
        priority_id: 2,
        author_id: 1,
        assigned_to_id: null,
        subject: 'AWSで疎通確認',
        description: 'スマホアプリから見えたら成功',
        done_ratio: 0,
        created_on: now,
        updated_on: now,
      },
    ];
    this.issueSeq = 1;
  }

  async findUserByApiKey(apiKey: string): Promise<UserRecord | null> {
    return this.users.find((u) => u.api_key === apiKey) ?? null;
  }

  async findUserById(id: number): Promise<UserRecord | null> {
    return this.users.find((u) => u.id === id) ?? null;
  }

  async findUsersByIds(ids: number[]): Promise<Map<number, UserRecord>> {
    const idSet = new Set(ids);
    const map = new Map<number, UserRecord>();
    for (const user of this.users) {
      if (idSet.has(user.id)) map.set(user.id, user);
    }
    return map;
  }

  async listProjects(): Promise<ProjectRecord[]> {
    return [...this.projects].sort((a, b) => a.id - b.id);
  }

  async listTrackers(): Promise<TrackerRecord[]> {
    return [...this.trackers].sort((a, b) => a.id - b.id);
  }

  async listIssueStatuses(): Promise<IssueStatusRecord[]> {
    return [...this.statuses].sort((a, b) => a.id - b.id);
  }

  async listIssuePriorities(): Promise<IssuePriorityRecord[]> {
    return [...this.priorities].sort((a, b) => a.id - b.id);
  }

  async listIssues(): Promise<IssueRecord[]> {
    return [...this.issues].sort((a, b) => b.id - a.id);
  }

  async findIssueById(id: number): Promise<IssueRecord | null> {
    return this.issues.find((i) => i.id === id) ?? null;
  }

  async createIssue(input: CreateIssueInput): Promise<IssueRecord> {
    this.issueSeq += 1;
    const created: IssueRecord = { id: this.issueSeq, ...input };
    this.issues.push(created);
    return created;
  }

  async updateIssue(id: number, patch: UpdateIssueInput): Promise<boolean> {
    const target = this.issues.find((i) => i.id === id);
    if (!target) return false;
    Object.assign(target, patch);
    return true;
  }

  async deleteIssue(id: number): Promise<boolean> {
    const idx = this.issues.findIndex((i) => i.id === id);
    if (idx === -1) return false;
    this.issues.splice(idx, 1);
    return true;
  }
}
