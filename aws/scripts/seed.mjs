import { DynamoDBClient } from '@aws-sdk/client-dynamodb';
import { DynamoDBDocumentClient, PutCommand } from '@aws-sdk/lib-dynamodb';

const tableName = process.argv[2] || process.env.TABLE_NAME;
const region = process.argv[3] || process.env.AWS_REGION || process.env.AWS_DEFAULT_REGION || 'ap-northeast-1';
const apiKey = process.env.INITIAL_API_KEY || 'test-api-key-12345';

if (!tableName) {
  console.error('Usage: node scripts/seed.mjs <TABLE_NAME> [AWS_REGION]');
  process.exit(1);
}

const client = new DynamoDBClient({ region });
const docClient = DynamoDBDocumentClient.from(client);

const now = new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const padId = (id) => String(id).padStart(10, '0');

const seedItems = [
  {
    PK: 'USER#1',
    SK: 'METADATA',
    GSI1PK: `APIKEY#${apiKey}`,
    GSI1SK: 'USER#1',
    entityType: 'USER',
    id: 1,
    login: 'admin',
    firstname: 'Jun-ichi',
    lastname: 'Takasu',
    mail: 'admin@example.com',
    api_key: apiKey,
    admin: true,
    created_on: now,
  },
  {
    PK: 'PROJECT#1',
    SK: 'METADATA',
    GSI1PK: 'ENTITY#PROJECT',
    GSI1SK: padId(1),
    entityType: 'PROJECT',
    id: 1,
    name: 'Sample Project',
    identifier: 'sample',
    description: '',
    status: 1,
    created_on: now,
    updated_on: now,
  },
  {
    PK: 'TRACKER#1',
    SK: 'METADATA',
    GSI1PK: 'ENTITY#TRACKER',
    GSI1SK: padId(1),
    entityType: 'TRACKER',
    id: 1,
    name: 'タスク',
  },
  {
    PK: 'TRACKER#2',
    SK: 'METADATA',
    GSI1PK: 'ENTITY#TRACKER',
    GSI1SK: padId(2),
    entityType: 'TRACKER',
    id: 2,
    name: 'バグ',
  },
  {
    PK: 'STATUS#1',
    SK: 'METADATA',
    GSI1PK: 'ENTITY#STATUS',
    GSI1SK: padId(1),
    entityType: 'STATUS',
    id: 1,
    name: '新規',
    is_closed: false,
  },
  {
    PK: 'STATUS#2',
    SK: 'METADATA',
    GSI1PK: 'ENTITY#STATUS',
    GSI1SK: padId(2),
    entityType: 'STATUS',
    id: 2,
    name: '進行中',
    is_closed: false,
  },
  {
    PK: 'STATUS#5',
    SK: 'METADATA',
    GSI1PK: 'ENTITY#STATUS',
    GSI1SK: padId(5),
    entityType: 'STATUS',
    id: 5,
    name: '終了',
    is_closed: true,
  },
  {
    PK: 'PRIORITY#1',
    SK: 'METADATA',
    GSI1PK: 'ENTITY#PRIORITY',
    GSI1SK: padId(1),
    entityType: 'PRIORITY',
    id: 1,
    name: '低め',
    is_default: false,
  },
  {
    PK: 'PRIORITY#2',
    SK: 'METADATA',
    GSI1PK: 'ENTITY#PRIORITY',
    GSI1SK: padId(2),
    entityType: 'PRIORITY',
    id: 2,
    name: '通常',
    is_default: true,
  },
  {
    PK: 'PRIORITY#3',
    SK: 'METADATA',
    GSI1PK: 'ENTITY#PRIORITY',
    GSI1SK: padId(3),
    entityType: 'PRIORITY',
    id: 3,
    name: '高め',
    is_default: false,
  },
  {
    PK: 'ISSUE#1',
    SK: 'METADATA',
    GSI1PK: 'ENTITY#ISSUE',
    GSI1SK: padId(1),
    entityType: 'ISSUE',
    id: 1,
    project_id: 1,
    tracker_id: 1,
    status_id: 1,
    priority_id: 2,
    author_id: 1,
    subject: 'AWSで疎通確認',
    description: 'スマホアプリから見えたら成功',
    done_ratio: 0,
    created_on: now,
    updated_on: now,
  },
  {
    PK: 'COUNTER#ISSUE',
    SK: 'METADATA',
    entityType: 'COUNTER',
    seq: 1,
  },
];

async function run() {
  let inserted = 0;
  let skipped = 0;

  for (const item of seedItems) {
    try {
      await docClient.send(
        new PutCommand({
          TableName: tableName,
          Item: item,
          ConditionExpression: 'attribute_not_exists(PK)',
        })
      );
      inserted += 1;
    } catch (error) {
      if (error?.name === 'ConditionalCheckFailedException') {
        skipped += 1;
      } else {
        throw error;
      }
    }
  }

  console.log(`Seed complete on ${tableName} (${region}): inserted=${inserted}, skipped=${skipped}`);
}

run().catch((err) => {
  console.error('Seed failed:', err);
  process.exit(1);
});
