import { Hono } from 'hono';
import { cors } from 'hono/cors';
import type {
  IssuePriorityRecord,
  IssueRecord,
  IssueStatusRecord,
  ProjectRecord,
  RedmineRepository,
  TrackerRecord,
  UpdateIssueInput,
  UserRecord,
} from './types.js';

type Variables = {
  user: UserRecord;
};

const DEFAULT_LIMIT = 25;
const MAX_LIMIT = 100;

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
      const decoded = Buffer.from(encoded, 'base64').toString('utf8');
      const separatorIdx = decoded.indexOf(':');
      const username = separatorIdx >= 0 ? decoded.slice(0, separatorIdx) : decoded;
      return username.trim().length > 0 ? username.trim() : null;
    } catch {
      return null;
    }
  }
  return null;
}

type MasterMaps = {
  projects: Map<number, ProjectRecord>;
  trackers: Map<number, TrackerRecord>;
  statuses: Map<number, IssueStatusRecord>;
  priorities: Map<number, IssuePriorityRecord>;
  users: Map<number, UserRecord>;
};

function formatIssue(issue: IssueRecord, masters: MasterMaps) {
  const project = masters.projects.get(issue.project_id);
  const tracker = masters.trackers.get(issue.tracker_id);
  const status = masters.statuses.get(issue.status_id);
  const priority = masters.priorities.get(issue.priority_id);
  const author = masters.users.get(issue.author_id);
  const assignee = issue.assigned_to_id !== null ? masters.users.get(issue.assigned_to_id) : undefined;

  const formatted: Record<string, unknown> = {
    id: Number(issue.id),
    project: {
      id: Number(issue.project_id),
      name: project?.name ?? '',
    },
    tracker: {
      id: Number(issue.tracker_id),
      name: tracker?.name ?? '',
    },
    status: {
      id: Number(issue.status_id),
      name: status?.name ?? '',
      is_closed: Boolean(status?.is_closed),
    },
    priority: {
      id: Number(issue.priority_id),
      name: priority?.name ?? '',
    },
    author: {
      id: Number(issue.author_id),
      name: author ? formatFullName(author.firstname, author.lastname) : '',
    },
    subject: issue.subject,
    description: issue.description ?? '',
    done_ratio: Number(issue.done_ratio),
    created_on: issue.created_on,
    updated_on: issue.updated_on,
  };

  if (issue.assigned_to_id !== null) {
    formatted.assigned_to = {
      id: Number(issue.assigned_to_id),
      name: assignee ? formatFullName(assignee.firstname, assignee.lastname) : '',
    };
  }

  return formatted;
}

function sortIssues(issues: IssueRecord[], sortParam?: string): IssueRecord[] {
  const rules: { field: string; dir: 1 | -1 }[] = [];
  if (sortParam) {
    for (const part of sortParam.split(',')) {
      const [rawField, rawDir] = part.trim().split(':');
      if (!rawField) continue;
      rules.push({
        field: rawField,
        dir: rawDir?.toLowerCase() === 'desc' ? -1 : 1,
      });
    }
  }
  if (rules.length === 0) {
    rules.push({ field: 'id', dir: -1 });
  }

  const getValue = (issue: IssueRecord, field: string): number | string => {
    switch (field) {
      case 'id':
        return issue.id;
      case 'project':
        return issue.project_id;
      case 'tracker':
        return issue.tracker_id;
      case 'status':
        return issue.status_id;
      case 'priority':
        return issue.priority_id;
      case 'author':
        return issue.author_id;
      case 'assigned_to':
        return issue.assigned_to_id ?? 0;
      case 'subject':
        return issue.subject;
      case 'done_ratio':
        return issue.done_ratio;
      case 'created_on':
        return issue.created_on;
      case 'updated_on':
        return issue.updated_on;
      default:
        return issue.id;
    }
  };

  return [...issues].sort((a, b) => {
    for (const rule of rules) {
      const av = getValue(a, rule.field);
      const bv = getValue(b, rule.field);
      if (av < bv) return -1 * rule.dir;
      if (av > bv) return 1 * rule.dir;
    }
    return 0;
  });
}

export function createApp(repo: RedmineRepository) {
  const app = new Hono<{ Variables: Variables }>();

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
      provider: 'aws',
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

    const user = await repo.findUserByApiKey(apiKey);
    if (!user) {
      c.header('WWW-Authenticate', 'Basic realm="Redmine API"');
      return c.json({ errors: ['Unauthorized'] }, 401);
    }

    c.set('user', user);
    await next();
  });

  async function loadMasterMapsForIssues(issues: IssueRecord[]): Promise<MasterMaps> {
    const userIds: number[] = [];
    for (const issue of issues) {
      userIds.push(issue.author_id);
      if (issue.assigned_to_id !== null) userIds.push(issue.assigned_to_id);
    }

    const [projects, trackers, statuses, priorities, users] = await Promise.all([
      repo.listProjects(),
      repo.listTrackers(),
      repo.listIssueStatuses(),
      repo.listIssuePriorities(),
      repo.findUsersByIds(userIds),
    ]);

    return {
      projects: new Map(projects.map((p) => [p.id, p])),
      trackers: new Map(trackers.map((t) => [t.id, t])),
      statuses: new Map(statuses.map((s) => [s.id, s])),
      priorities: new Map(priorities.map((p) => [p.id, p])),
      users,
    };
  }

  function resolveProject(projects: ProjectRecord[], raw: unknown): ProjectRecord | null {
    const numericId = parsePositiveInt(raw);
    if (numericId !== null) {
      return projects.find((p) => p.id === numericId) ?? null;
    }
    if (typeof raw === 'string' && raw.trim().length > 0) {
      const identifier = raw.trim();
      return projects.find((p) => p.identifier === identifier) ?? null;
    }
    return null;
  }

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
    const allProjects = (await repo.listProjects()).filter((p) => p.status === 1);
    const paged = allProjects.slice(offset, offset + limit).map((row) => ({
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
      projects: paged,
      total_count: allProjects.length,
      offset,
      limit,
    });
  });

  // 3. GET /trackers.json
  app.get('/trackers.json', async (c) => {
    const [trackerRows, statuses] = await Promise.all([
      repo.listTrackers(),
      repo.listIssueStatuses(),
    ]);
    const defaultStatus = statuses.find((s) => !s.is_closed);

    const trackers = trackerRows.map((row) => ({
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
    const rows = await repo.listIssueStatuses();
    const issue_statuses = rows.map((row) => ({
      id: Number(row.id),
      name: row.name,
      is_closed: Boolean(row.is_closed),
    }));

    return c.json({ issue_statuses });
  });

  // 5. GET /enumerations/issue_priorities.json
  app.get('/enumerations/issue_priorities.json', async (c) => {
    const rows = await repo.listIssuePriorities();
    const issue_priorities = rows.map((row) => ({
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

    const [allIssues, projects, trackers, statuses, priorities] = await Promise.all([
      repo.listIssues(),
      repo.listProjects(),
      repo.listTrackers(),
      repo.listIssueStatuses(),
      repo.listIssuePriorities(),
    ]);

    const projectMap = new Map(projects.map((p) => [p.id, p]));
    const statusMap = new Map(statuses.map((s) => [s.id, s]));

    const projectIdParam = c.req.query('project_id');
    const trackerIdParam = c.req.query('tracker_id');
    const statusIdParam = c.req.query('status_id') ?? 'open';
    const priorityIdParam = c.req.query('priority_id');
    const assignedToParam = c.req.query('assigned_to_id');
    const authorIdParam = c.req.query('author_id');

    const filtered = allIssues.filter((issue) => {
      if (projectIdParam) {
        const numericProjectId = parsePositiveInt(projectIdParam);
        if (numericProjectId !== null) {
          if (issue.project_id !== numericProjectId) return false;
        } else {
          const proj = projectMap.get(issue.project_id);
          if (!proj || proj.identifier !== projectIdParam.trim()) return false;
        }
      }

      if (trackerIdParam) {
        const trackerId = parsePositiveInt(trackerIdParam);
        if (trackerId !== null && issue.tracker_id !== trackerId) return false;
      }

      const status = statusMap.get(issue.status_id);
      if (statusIdParam === 'open') {
        if (status?.is_closed) return false;
      } else if (statusIdParam === 'closed') {
        if (!status?.is_closed) return false;
      } else if (statusIdParam !== '*') {
        const statusId = parsePositiveInt(statusIdParam);
        if (statusId !== null && issue.status_id !== statusId) return false;
      }

      if (priorityIdParam) {
        const priorityId = parsePositiveInt(priorityIdParam);
        if (priorityId !== null && issue.priority_id !== priorityId) return false;
      }

      if (assignedToParam) {
        const targetId =
          assignedToParam === 'me' ? currentUser.id : parsePositiveInt(assignedToParam);
        if (targetId !== null && issue.assigned_to_id !== targetId) return false;
      }

      if (authorIdParam) {
        const targetId = authorIdParam === 'me' ? currentUser.id : parsePositiveInt(authorIdParam);
        if (targetId !== null && issue.author_id !== targetId) return false;
      }

      return true;
    });

    const sorted = sortIssues(filtered, c.req.query('sort'));
    const paged = sorted.slice(offset, offset + limit);

    const userIds: number[] = [];
    for (const issue of paged) {
      userIds.push(issue.author_id);
      if (issue.assigned_to_id !== null) userIds.push(issue.assigned_to_id);
    }
    const users = await repo.findUsersByIds(userIds);

    const masters: MasterMaps = {
      projects: projectMap,
      trackers: new Map(trackers.map((t) => [t.id, t])),
      statuses: statusMap,
      priorities: new Map(priorities.map((p) => [p.id, p])),
      users,
    };

    return c.json({
      issues: paged.map((item) => formatIssue(item, masters)),
      total_count: filtered.length,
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

    const [projects, trackers, statuses, priorities] = await Promise.all([
      repo.listProjects(),
      repo.listTrackers(),
      repo.listIssueStatuses(),
      repo.listIssuePriorities(),
    ]);

    const errors: string[] = [];

    const subject = typeof input.subject === 'string' ? input.subject.trim() : '';
    if (!subject) {
      errors.push('Subject cannot be blank');
    }

    const project = resolveProject(projects, input.project_id);
    if (!project) {
      errors.push('Project cannot be blank or does not exist');
    }

    let trackerId = parsePositiveInt(input.tracker_id);
    if (input.tracker_id !== undefined && input.tracker_id !== null && input.tracker_id !== '') {
      if (trackerId === null || !trackers.some((t) => t.id === trackerId)) {
        errors.push('Tracker is invalid');
      }
    } else {
      trackerId = trackers[0]?.id ?? null;
      if (trackerId === null) errors.push('Tracker is not configured');
    }

    let statusId = parsePositiveInt(input.status_id);
    if (input.status_id !== undefined && input.status_id !== null && input.status_id !== '') {
      if (statusId === null || !statuses.some((s) => s.id === statusId)) {
        errors.push('Status is invalid');
      }
    } else {
      statusId = (statuses.find((s) => !s.is_closed) ?? statuses[0])?.id ?? null;
      if (statusId === null) errors.push('Status is not configured');
    }

    let priorityId = parsePositiveInt(input.priority_id);
    if (input.priority_id !== undefined && input.priority_id !== null && input.priority_id !== '') {
      if (priorityId === null || !priorities.some((p) => p.id === priorityId)) {
        errors.push('Priority is invalid');
      }
    } else {
      priorityId = (priorities.find((p) => p.is_default) ?? priorities[0])?.id ?? null;
      if (priorityId === null) errors.push('Priority is not configured');
    }

    let assignedToId: number | null = null;
    if (
      input.assigned_to_id !== undefined &&
      input.assigned_to_id !== null &&
      input.assigned_to_id !== ''
    ) {
      assignedToId = parsePositiveInt(input.assigned_to_id);
      if (assignedToId === null || !(await repo.findUserById(assignedToId))) {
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

    if (errors.length > 0 || !project || trackerId === null || statusId === null || priorityId === null) {
      return c.json({ errors }, 422);
    }

    const description = typeof input.description === 'string' ? input.description : '';
    const timestamp = nowUtcIso();

    const created = await repo.createIssue({
      project_id: project.id,
      tracker_id: trackerId,
      status_id: statusId,
      priority_id: priorityId,
      author_id: currentUser.id,
      assigned_to_id: assignedToId,
      subject,
      description,
      done_ratio: doneRatio,
      created_on: timestamp,
      updated_on: timestamp,
    });

    const userIds = [created.author_id];
    if (created.assigned_to_id !== null) userIds.push(created.assigned_to_id);
    const users = await repo.findUsersByIds(userIds);

    const masters: MasterMaps = {
      projects: new Map(projects.map((p) => [p.id, p])),
      trackers: new Map(trackers.map((t) => [t.id, t])),
      statuses: new Map(statuses.map((s) => [s.id, s])),
      priorities: new Map(priorities.map((p) => [p.id, p])),
      users,
    };

    return c.json({ issue: formatIssue(created, masters) }, 201);
  });

  // 8. GET /issues/:id.json
  app.get('/issues/:id', async (c) => {
    const issueId = parseJsonIdParam(c.req.param('id'));
    if (issueId === null) {
      return c.notFound();
    }

    const row = await repo.findIssueById(issueId);
    if (!row) {
      return c.notFound();
    }

    const masters = await loadMasterMapsForIssues([row]);
    const issue = formatIssue(row, masters);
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

    const existing = await repo.findIssueById(issueId);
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

    const [projects, trackers, statuses, priorities] = await Promise.all([
      repo.listProjects(),
      repo.listTrackers(),
      repo.listIssueStatuses(),
      repo.listIssuePriorities(),
    ]);

    const patch: UpdateIssueInput = { updated_on: nowUtcIso() };
    const errors: string[] = [];

    if ('project_id' in input) {
      const project = resolveProject(projects, input.project_id);
      if (!project) {
        errors.push('Project is invalid');
      } else {
        patch.project_id = project.id;
      }
    }

    if ('tracker_id' in input) {
      const trackerId = parsePositiveInt(input.tracker_id);
      if (trackerId === null || !trackers.some((t) => t.id === trackerId)) {
        errors.push('Tracker is invalid');
      } else {
        patch.tracker_id = trackerId;
      }
    }

    if ('status_id' in input) {
      const statusId = parsePositiveInt(input.status_id);
      if (statusId === null || !statuses.some((s) => s.id === statusId)) {
        errors.push('Status is invalid');
      } else {
        patch.status_id = statusId;
      }
    }

    if ('priority_id' in input) {
      const priorityId = parsePositiveInt(input.priority_id);
      if (priorityId === null || !priorities.some((p) => p.id === priorityId)) {
        errors.push('Priority is invalid');
      } else {
        patch.priority_id = priorityId;
      }
    }

    if ('assigned_to_id' in input) {
      if (input.assigned_to_id === null || input.assigned_to_id === '') {
        patch.assigned_to_id = null;
      } else {
        const assignedToId = parsePositiveInt(input.assigned_to_id);
        if (assignedToId === null || !(await repo.findUserById(assignedToId))) {
          errors.push('Assignee is invalid');
        } else {
          patch.assigned_to_id = assignedToId;
        }
      }
    }

    if ('subject' in input) {
      const subject = typeof input.subject === 'string' ? input.subject.trim() : '';
      if (!subject) {
        errors.push('Subject cannot be blank');
      } else {
        patch.subject = subject;
      }
    }

    if ('description' in input) {
      patch.description = typeof input.description === 'string' ? input.description : '';
    }

    if ('done_ratio' in input) {
      const doneRatio = parseNonNegativeInt(input.done_ratio);
      if (doneRatio === null || doneRatio > 100) {
        errors.push('Done ratio must be an integer between 0 and 100');
      } else {
        patch.done_ratio = doneRatio;
      }
    }

    if (errors.length > 0) {
      return c.json({ errors }, 422);
    }

    const updated = await repo.updateIssue(issueId, patch);
    if (!updated) {
      return c.notFound();
    }

    return c.body(null, 204);
  });

  // 10. DELETE /issues/:id.json
  app.delete('/issues/:id', async (c) => {
    const issueId = parseJsonIdParam(c.req.param('id'));
    if (issueId === null) {
      return c.notFound();
    }

    const deleted = await repo.deleteIssue(issueId);
    if (!deleted) {
      return c.notFound();
    }

    return c.body(null, 204);
  });

  return app;
}
