import { Hono } from 'hono';
import { cors } from 'hono/cors';

type Bindings = {
  DB: D1Database;
};

type UserRow = {
  id: number;
  login: string;
  firstname: string;
  lastname: string;
  mail: string | null;
  api_key: string;
  admin: number;
  created_on: string;
};

type ProjectRow = {
  id: number;
  name: string;
  identifier: string;
  description: string | null;
  status: number;
  created_on: string;
  updated_on: string;
};

type TrackerRow = {
  id: number;
  name: string;
};

type IssueStatusRow = {
  id: number;
  name: string;
  is_closed: number;
};

type IssuePriorityRow = {
  id: number;
  name: string;
  is_default: number;
};

type IssueJoinRow = {
  id: number;
  project_id: number;
  project_name: string;
  tracker_id: number;
  tracker_name: string;
  status_id: number;
  status_name: string;
  status_is_closed: number;
  priority_id: number;
  priority_name: string;
  author_id: number;
  author_firstname: string;
  author_lastname: string;
  assigned_to_id: number | null;
  assigned_to_firstname: string | null;
  assigned_to_lastname: string | null;
  subject: string;
  description: string | null;
  done_ratio: number;
  created_on: string;
  updated_on: string;
};

type Variables = {
  user: UserRow;
};

const app = new Hono<{ Bindings: Bindings; Variables: Variables }>();

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;

const ISSUE_SELECT_SQL = `
  SELECT
    i.id,
    i.project_id,
    p.name AS project_name,
    i.tracker_id,
    t.name AS tracker_name,
    i.status_id,
    s.name AS status_name,
    s.is_closed AS status_is_closed,
    i.priority_id,
    pr.name AS priority_name,
    i.author_id,
    au.firstname AS author_firstname,
    au.lastname AS author_lastname,
    i.assigned_to_id,
    asu.firstname AS assigned_to_firstname,
    asu.lastname AS assigned_to_lastname,
    i.subject,
    i.description,
    i.done_ratio,
    i.created_on,
    i.updated_on
  FROM issues i
  INNER JOIN projects p ON p.id = i.project_id
  INNER JOIN trackers t ON t.id = i.tracker_id
  INNER JOIN issue_statuses s ON s.id = i.status_id
  INNER JOIN issue_priorities pr ON pr.id = i.priority_id
  INNER JOIN users au ON au.id = i.author_id
  LEFT JOIN users asu ON asu.id = i.assigned_to_id
`;

const SORT_COLUMNS: Record<string, string> = {
  id: 'i.id',
  project: 'i.project_id',
  tracker: 'i.tracker_id',
  status: 'i.status_id',
  priority: 'i.priority_id',
  author: 'i.author_id',
  assigned_to: 'i.assigned_to_id',
  subject: 'i.subject',
  done_ratio: 'i.done_ratio',
  created_on: 'i.created_on',
  updated_on: 'i.updated_on',
};

function nowUtcIso(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function formatFullName(firstname: string | null, lastname: string | null): string {
  return [firstname, lastname].filter(Boolean).join(' ').trim();
}

function parsePositiveInt(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value > 0 ? value : null;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    return parsed > 0 ? parsed : null;
  }
  return null;
}

function parseNonNegativeInt(value: unknown): number | null {
  if (typeof value === 'number') {
    return Number.isInteger(value) && value >= 0 ? value : null;
  }
  if (typeof value === 'string' && /^\d+$/.test(value.trim())) {
    const parsed = Number.parseInt(value.trim(), 10);
    return parsed >= 0 ? parsed : null;
  }
  return null;
}

function parsePagination(limitParam?: string, offsetParam?: string): { limit: number; offset: number } {
  const parsedLimit = parsePositiveInt(limitParam);
  const parsedOffset = parseNonNegativeInt(offsetParam);
  const limit = parsedLimit ? Math.min(parsedLimit, MAX_LIMIT) : DEFAULT_LIMIT;
  const offset = parsedOffset ?? 0;
  return { limit, offset };
}

function parseJsonIdParam(raw: string): number | null {
  const match = /^(\d+)\.json$/.exec(raw);
  if (!match) return null;
  const id = Number.parseInt(match[1], 10);
  return id > 0 ? id : null;
}

function parseSortClause(sortParam?: string): string {
  if (!sortParam) return 'i.id DESC';
  const clauses: string[] = [];
  for (const part of sortParam.split(',')) {
    const [rawField, rawDir] = part.trim().split(':');
    const column = SORT_COLUMNS[rawField];
    if (!column) continue;
    const direction = rawDir?.toLowerCase() === 'desc' ? 'DESC' : 'ASC';
    clauses.push(`${column} ${direction}`);
  }
  return clauses.length > 0 ? clauses.join(', ') : 'i.id DESC';
}

function parseIncludes(includeParam?: string): Set<string> {
  if (!includeParam) return new Set();
  return new Set(
    includeParam
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean)
  );
}

function extractApiKey(
  headerKey: string | undefined,
  queryKey: string | undefined,
  authHeader: string | undefined
): string | null {
  if (headerKey && headerKey.trim().length > 0) {
    return headerKey.trim();
  }
  if (queryKey && queryKey.trim().length > 0) {
    return queryKey.trim();
  }
  if (authHeader && authHeader.startsWith('Basic ')) {
    const encoded = authHeader.slice(6).trim();
    if (!encoded) return null;
    try {
      const decoded = atob(encoded);
      const separatorIdx = decoded.indexOf(':');
      const username = separatorIdx >= 0 ? decoded.slice(0, separatorIdx) : decoded;
      return username.trim().length > 0 ? username.trim() : null;
    } catch {
      return null;
    }
  }
  return null;
}

function formatIssue(row: IssueJoinRow) {
  const issue: Record<string, unknown> = {
    id: Number(row.id),
    project: {
      id: Number(row.project_id),
      name: row.project_name,
    },
    tracker: {
      id: Number(row.tracker_id),
      name: row.tracker_name,
    },
    status: {
      id: Number(row.status_id),
      name: row.status_name,
      is_closed: Boolean(row.status_is_closed),
    },
    priority: {
      id: Number(row.priority_id),
      name: row.priority_name,
    },
    author: {
      id: Number(row.author_id),
      name: formatFullName(row.author_firstname, row.author_lastname),
    },
    subject: row.subject,
    description: row.description ?? '',
    done_ratio: Number(row.done_ratio),
    created_on: row.created_on,
    updated_on: row.updated_on,
  };

  if (row.assigned_to_id !== null) {
    issue.assigned_to = {
      id: Number(row.assigned_to_id),
      name: formatFullName(row.assigned_to_firstname, row.assigned_to_lastname),
    };
  }

  return issue;
}

async function fetchIssueById(db: D1Database, id: number): Promise<IssueJoinRow | null> {
  return db
    .prepare(`${ISSUE_SELECT_SQL} WHERE i.id = ?`)
    .bind(id)
    .first<IssueJoinRow>();
}

async function resolveProjectId(db: D1Database, raw: unknown): Promise<number | null> {
  const numericId = parsePositiveInt(raw);
  if (numericId !== null) {
    const row = await db
      .prepare('SELECT id FROM projects WHERE id = ?')
      .bind(numericId)
      .first<{ id: number }>();
    return row ? Number(row.id) : null;
  }
  if (typeof raw === 'string' && raw.trim().length > 0) {
    const row = await db
      .prepare('SELECT id FROM projects WHERE identifier = ?')
      .bind(raw.trim())
      .first<{ id: number }>();
    return row ? Number(row.id) : null;
  }
  return null;
}

async function recordExists(db: D1Database, table: 'trackers' | 'issue_statuses' | 'issue_priorities' | 'users', id: number): Promise<boolean> {
  const row = await db
    .prepare(`SELECT id FROM ${table} WHERE id = ?`)
    .bind(id)
    .first<{ id: number }>();
  return row !== null;
}

// CORS & lightweight request logging (useful for Phase 0 mobile client inspection)
app.use(
  '*',
  cors({
    origin: '*',
    allowMethods: ['GET', 'POST', 'PUT', 'DELETE', 'OPTIONS'],
    allowHeaders: ['Content-Type', 'Authorization', 'X-Redmine-API-Key'],
  })
);

app.use('*', async (c, next) => {
  const url = new URL(c.req.url);
  if (url.searchParams.has('key')) {
    url.searchParams.set('key', '***');
  }
  console.log(`[${c.req.method}] ${url.pathname}${url.search}`);
  await next();
});

// Unauthenticated health check endpoint
app.get('/', (c) => {
  return c.json({
    status: 'ok',
    service: 'serverless-redmine',
    version: '0.1.0',
  });
});

// Redmine API Authentication Middleware (Header / Query / HTTP Basic)
app.use('/*', async (c, next) => {
  if (c.req.path === '/' || c.req.method === 'OPTIONS') {
    await next();
    return;
  }

  const apiKey = extractApiKey(
    c.req.header('X-Redmine-API-Key'),
    c.req.query('key'),
    c.req.header('Authorization')
  );

  if (!apiKey) {
    c.header('WWW-Authenticate', 'Basic realm="Redmine API"');
    return c.json({ errors: ['Unauthorized'] }, 401);
  }

  const user = await c.env.DB.prepare(
    'SELECT id, login, firstname, lastname, mail, api_key, admin, created_on FROM users WHERE api_key = ?'
  )
    .bind(apiKey)
    .first<UserRow>();

  if (!user) {
    c.header('WWW-Authenticate', 'Basic realm="Redmine API"');
    return c.json({ errors: ['Unauthorized'] }, 401);
  }

  c.set('user', user);
  await next();
});

// 1. GET /users/current.json
app.get('/users/current.json', (c) => {
  const user = c.get('user');
  const includes = parseIncludes(c.req.query('include'));

  const payload: Record<string, unknown> = {
    id: Number(user.id),
    login: user.login,
    admin: Boolean(user.admin),
    firstname: user.firstname,
    lastname: user.lastname,
    mail: user.mail ?? '',
    created_on: user.created_on,
    updated_on: user.created_on,
    last_login_on: nowUtcIso(),
    api_key: user.api_key,
  };

  if (includes.has('memberships')) {
    payload.memberships = [];
  }
  if (includes.has('groups')) {
    payload.groups = [];
  }

  return c.json({ user: payload });
});

// 2. GET /projects.json
app.get('/projects.json', async (c) => {
  const { limit, offset } = parsePagination(c.req.query('limit'), c.req.query('offset'));

  const countResult = await c.env.DB.prepare(
    'SELECT COUNT(*) AS count FROM projects WHERE status = 1'
  ).first<{ count: number }>();

  const rows = await c.env.DB.prepare(
    'SELECT id, name, identifier, description, status, created_on, updated_on FROM projects WHERE status = 1 ORDER BY id ASC LIMIT ? OFFSET ?'
  )
    .bind(limit, offset)
    .all<ProjectRow>();

  const projects = (rows.results ?? []).map((row) => ({
    id: Number(row.id),
    name: row.name,
    identifier: row.identifier,
    description: row.description ?? '',
    status: Number(row.status),
    is_public: true,
    inherit_members: false,
    created_on: row.created_on,
    updated_on: row.updated_on,
  }));

  return c.json({
    projects,
    total_count: Number(countResult?.count ?? 0),
    offset,
    limit,
  });
});

// 3. GET /trackers.json
app.get('/trackers.json', async (c) => {
  const [trackerRows, defaultStatus] = await Promise.all([
    c.env.DB.prepare('SELECT id, name FROM trackers ORDER BY id ASC').all<TrackerRow>(),
    c.env.DB.prepare(
      'SELECT id, name FROM issue_statuses WHERE is_closed = 0 ORDER BY id ASC LIMIT 1'
    ).first<{ id: number; name: string }>(),
  ]);

  const trackers = (trackerRows.results ?? []).map((row) => ({
    id: Number(row.id),
    name: row.name,
    ...(defaultStatus
      ? {
          default_status: {
            id: Number(defaultStatus.id),
            name: defaultStatus.name,
          },
        }
      : {}),
  }));

  return c.json({ trackers });
});

// 4. GET /issue_statuses.json
app.get('/issue_statuses.json', async (c) => {
  const rows = await c.env.DB.prepare(
    'SELECT id, name, is_closed FROM issue_statuses ORDER BY id ASC'
  ).all<IssueStatusRow>();

  const issue_statuses = (rows.results ?? []).map((row) => ({
    id: Number(row.id),
    name: row.name,
    is_closed: Boolean(row.is_closed),
  }));

  return c.json({ issue_statuses });
});

// 5. GET /enumerations/issue_priorities.json
app.get('/enumerations/issue_priorities.json', async (c) => {
  const rows = await c.env.DB.prepare(
    'SELECT id, name, is_default FROM issue_priorities ORDER BY id ASC'
  ).all<IssuePriorityRow>();

  const issue_priorities = (rows.results ?? []).map((row) => ({
    id: Number(row.id),
    name: row.name,
    is_default: Boolean(row.is_default),
  }));

  return c.json({ issue_priorities });
});

// 6. GET /issues.json
app.get('/issues.json', async (c) => {
  const currentUser = c.get('user');
  const { limit, offset } = parsePagination(c.req.query('limit'), c.req.query('offset'));

  const conditions: string[] = [];
  const params: unknown[] = [];

  const projectIdParam = c.req.query('project_id');
  if (projectIdParam) {
    const numericProjectId = parsePositiveInt(projectIdParam);
    if (numericProjectId !== null) {
      conditions.push('i.project_id = ?');
      params.push(numericProjectId);
    } else {
      conditions.push('p.identifier = ?');
      params.push(projectIdParam.trim());
    }
  }

  const trackerIdParam = c.req.query('tracker_id');
  if (trackerIdParam) {
    const trackerId = parsePositiveInt(trackerIdParam);
    if (trackerId !== null) {
      conditions.push('i.tracker_id = ?');
      params.push(trackerId);
    }
  }

  const statusIdParam = c.req.query('status_id') ?? 'open';
  if (statusIdParam === 'open') {
    conditions.push('s.is_closed = 0');
  } else if (statusIdParam === 'closed') {
    conditions.push('s.is_closed = 1');
  } else if (statusIdParam !== '*') {
    const statusId = parsePositiveInt(statusIdParam);
    if (statusId !== null) {
      conditions.push('i.status_id = ?');
      params.push(statusId);
    }
  }

  const priorityIdParam = c.req.query('priority_id');
  if (priorityIdParam) {
    const priorityId = parsePositiveInt(priorityIdParam);
    if (priorityId !== null) {
      conditions.push('i.priority_id = ?');
      params.push(priorityId);
    }
  }

  const assignedToParam = c.req.query('assigned_to_id');
  if (assignedToParam) {
    if (assignedToParam === 'me') {
      conditions.push('i.assigned_to_id = ?');
      params.push(Number(currentUser.id));
    } else {
      const assignedToId = parsePositiveInt(assignedToParam);
      if (assignedToId !== null) {
        conditions.push('i.assigned_to_id = ?');
        params.push(assignedToId);
      }
    }
  }

  const authorIdParam = c.req.query('author_id');
  if (authorIdParam) {
    if (authorIdParam === 'me') {
      conditions.push('i.author_id = ?');
      params.push(Number(currentUser.id));
    } else {
      const authorId = parsePositiveInt(authorIdParam);
      if (authorId !== null) {
        conditions.push('i.author_id = ?');
        params.push(authorId);
      }
    }
  }

  const whereClause = conditions.length > 0 ? `WHERE ${conditions.join(' AND ')}` : '';
  const orderByClause = parseSortClause(c.req.query('sort'));

  const countSql = `
    SELECT COUNT(*) AS count
    FROM issues i
    INNER JOIN projects p ON p.id = i.project_id
    INNER JOIN issue_statuses s ON s.id = i.status_id
    ${whereClause}
  `;

  const listSql = `
    ${ISSUE_SELECT_SQL}
    ${whereClause}
    ORDER BY ${orderByClause}
    LIMIT ? OFFSET ?
  `;

  const [countResult, rows] = await Promise.all([
    c.env.DB.prepare(countSql)
      .bind(...params)
      .first<{ count: number }>(),
    c.env.DB.prepare(listSql)
      .bind(...params, limit, offset)
      .all<IssueJoinRow>(),
  ]);

  const issues = (rows.results ?? []).map(formatIssue);

  return c.json({
    issues,
    total_count: Number(countResult?.count ?? 0),
    offset,
    limit,
  });
});

// 7. POST /issues.json
app.post('/issues.json', async (c) => {
  const currentUser = c.get('user');

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ errors: ['Invalid JSON payload'] }, 400);
  }

  const input = (body as { issue?: Record<string, unknown> })?.issue;
  if (!input || typeof input !== 'object') {
    return c.json({ errors: ['Missing issue object'] }, 422);
  }

  const errors: string[] = [];

  const subject = typeof input.subject === 'string' ? input.subject.trim() : '';
  if (!subject) {
    errors.push('Subject cannot be blank');
  }

  const projectId = await resolveProjectId(c.env.DB, input.project_id);
  if (projectId === null) {
    errors.push('Project cannot be blank or does not exist');
  }

  let trackerId = parsePositiveInt(input.tracker_id);
  if (input.tracker_id !== undefined && input.tracker_id !== null && input.tracker_id !== '') {
    if (trackerId === null || !(await recordExists(c.env.DB, 'trackers', trackerId))) {
      errors.push('Tracker is invalid');
    }
  } else {
    const defaultTracker = await c.env.DB.prepare(
      'SELECT id FROM trackers ORDER BY id ASC LIMIT 1'
    ).first<{ id: number }>();
    trackerId = defaultTracker ? Number(defaultTracker.id) : null;
    if (trackerId === null) errors.push('Tracker is not configured');
  }

  let statusId = parsePositiveInt(input.status_id);
  if (input.status_id !== undefined && input.status_id !== null && input.status_id !== '') {
    if (statusId === null || !(await recordExists(c.env.DB, 'issue_statuses', statusId))) {
      errors.push('Status is invalid');
    }
  } else {
    const defaultStatus = await c.env.DB.prepare(
      'SELECT id FROM issue_statuses WHERE is_closed = 0 ORDER BY id ASC LIMIT 1'
    ).first<{ id: number }>();
    statusId = defaultStatus ? Number(defaultStatus.id) : null;
    if (statusId === null) errors.push('Status is not configured');
  }

  let priorityId = parsePositiveInt(input.priority_id);
  if (input.priority_id !== undefined && input.priority_id !== null && input.priority_id !== '') {
    if (priorityId === null || !(await recordExists(c.env.DB, 'issue_priorities', priorityId))) {
      errors.push('Priority is invalid');
    }
  } else {
    const defaultPriority = await c.env.DB.prepare(
      'SELECT id FROM issue_priorities ORDER BY is_default DESC, id ASC LIMIT 1'
    ).first<{ id: number }>();
    priorityId = defaultPriority ? Number(defaultPriority.id) : null;
    if (priorityId === null) errors.push('Priority is not configured');
  }

  let assignedToId: number | null = null;
  if (
    input.assigned_to_id !== undefined &&
    input.assigned_to_id !== null &&
    input.assigned_to_id !== ''
  ) {
    assignedToId = parsePositiveInt(input.assigned_to_id);
    if (assignedToId === null || !(await recordExists(c.env.DB, 'users', assignedToId))) {
      errors.push('Assignee is invalid');
    }
  }

  let doneRatio = 0;
  if (input.done_ratio !== undefined && input.done_ratio !== null && input.done_ratio !== '') {
    const parsedRatio = parseNonNegativeInt(input.done_ratio);
    if (parsedRatio === null || parsedRatio > 100) {
      errors.push('Done ratio must be an integer between 0 and 100');
    } else {
      doneRatio = parsedRatio;
    }
  }

  if (errors.length > 0) {
    return c.json({ errors }, 422);
  }

  const description = typeof input.description === 'string' ? input.description : '';
  const timestamp = nowUtcIso();

  const insertResult = await c.env.DB.prepare(
    `INSERT INTO issues (
      project_id, tracker_id, status_id, priority_id, author_id, assigned_to_id,
      subject, description, done_ratio, created_on, updated_on
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  )
    .bind(
      projectId,
      trackerId,
      statusId,
      priorityId,
      Number(currentUser.id),
      assignedToId,
      subject,
      description,
      doneRatio,
      timestamp,
      timestamp
    )
    .run();

  const createdId = Number(insertResult.meta.last_row_id);
  const createdIssue = await fetchIssueById(c.env.DB, createdId);

  if (!createdIssue) {
    return c.json({ errors: ['Failed to load created issue'] }, 500);
  }

  return c.json({ issue: formatIssue(createdIssue) }, 201);
});

// 8. GET /issues/:id.json
app.get('/issues/:id', async (c) => {
  const issueId = parseJsonIdParam(c.req.param('id'));
  if (issueId === null) {
    return c.notFound();
  }

  const row = await fetchIssueById(c.env.DB, issueId);
  if (!row) {
    return c.notFound();
  }

  const issue = formatIssue(row);
  const includes = parseIncludes(c.req.query('include'));
  if (includes.has('journals')) {
    issue.journals = [];
  }
  if (includes.has('attachments')) {
    issue.attachments = [];
  }

  return c.json({ issue });
});

// 9. PUT /issues/:id.json
app.put('/issues/:id', async (c) => {
  const issueId = parseJsonIdParam(c.req.param('id'));
  if (issueId === null) {
    return c.notFound();
  }

  const existing = await c.env.DB.prepare('SELECT id FROM issues WHERE id = ?')
    .bind(issueId)
    .first<{ id: number }>();
  if (!existing) {
    return c.notFound();
  }

  let body: unknown;
  try {
    body = await c.req.json();
  } catch {
    return c.json({ errors: ['Invalid JSON payload'] }, 400);
  }

  const input = (body as { issue?: Record<string, unknown> })?.issue;
  if (!input || typeof input !== 'object') {
    return c.json({ errors: ['Missing issue object'] }, 422);
  }

  const sets: string[] = [];
  const params: unknown[] = [];
  const errors: string[] = [];

  if ('project_id' in input) {
    const projectId = await resolveProjectId(c.env.DB, input.project_id);
    if (projectId === null) {
      errors.push('Project is invalid');
    } else {
      sets.push('project_id = ?');
      params.push(projectId);
    }
  }

  if ('tracker_id' in input) {
    const trackerId = parsePositiveInt(input.tracker_id);
    if (trackerId === null || !(await recordExists(c.env.DB, 'trackers', trackerId))) {
      errors.push('Tracker is invalid');
    } else {
      sets.push('tracker_id = ?');
      params.push(trackerId);
    }
  }

  if ('status_id' in input) {
    const statusId = parsePositiveInt(input.status_id);
    if (statusId === null || !(await recordExists(c.env.DB, 'issue_statuses', statusId))) {
      errors.push('Status is invalid');
    } else {
      sets.push('status_id = ?');
      params.push(statusId);
    }
  }

  if ('priority_id' in input) {
    const priorityId = parsePositiveInt(input.priority_id);
    if (priorityId === null || !(await recordExists(c.env.DB, 'issue_priorities', priorityId))) {
      errors.push('Priority is invalid');
    } else {
      sets.push('priority_id = ?');
      params.push(priorityId);
    }
  }

  if ('assigned_to_id' in input) {
    if (input.assigned_to_id === null || input.assigned_to_id === '') {
      sets.push('assigned_to_id = NULL');
    } else {
      const assignedToId = parsePositiveInt(input.assigned_to_id);
      if (assignedToId === null || !(await recordExists(c.env.DB, 'users', assignedToId))) {
        errors.push('Assignee is invalid');
      } else {
        sets.push('assigned_to_id = ?');
        params.push(assignedToId);
      }
    }
  }

  if ('subject' in input) {
    const subject = typeof input.subject === 'string' ? input.subject.trim() : '';
    if (!subject) {
      errors.push('Subject cannot be blank');
    } else {
      sets.push('subject = ?');
      params.push(subject);
    }
  }

  if ('description' in input) {
    sets.push('description = ?');
    params.push(typeof input.description === 'string' ? input.description : '');
  }

  if ('done_ratio' in input) {
    const doneRatio = parseNonNegativeInt(input.done_ratio);
    if (doneRatio === null || doneRatio > 100) {
      errors.push('Done ratio must be an integer between 0 and 100');
    } else {
      sets.push('done_ratio = ?');
      params.push(doneRatio);
    }
  }

  if (errors.length > 0) {
    return c.json({ errors }, 422);
  }

  sets.push('updated_on = ?');
  params.push(nowUtcIso());
  params.push(issueId);

  await c.env.DB.prepare(`UPDATE issues SET ${sets.join(', ')} WHERE id = ?`)
    .bind(...params)
    .run();

  return c.body(null, 204);
});

// 10. DELETE /issues/:id.json
app.delete('/issues/:id', async (c) => {
  const issueId = parseJsonIdParam(c.req.param('id'));
  if (issueId === null) {
    return c.notFound();
  }

  const result = await c.env.DB.prepare('DELETE FROM issues WHERE id = ?')
    .bind(issueId)
    .run();

  if ((result.meta.changes ?? 0) === 0) {
    return c.notFound();
  }

  return c.body(null, 204);
});

export default app;
