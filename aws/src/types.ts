export type UserRecord = {
  id: number;
  login: string;
  firstname: string;
  lastname: string;
  mail: string | null;
  api_key: string;
  admin: boolean;
  created_on: string;
};

export type ProjectRecord = {
  id: number;
  name: string;
  identifier: string;
  description: string;
  status: number;
  created_on: string;
  updated_on: string;
};

export type TrackerRecord = {
  id: number;
  name: string;
};

export type IssueStatusRecord = {
  id: number;
  name: string;
  is_closed: boolean;
};

export type IssuePriorityRecord = {
  id: number;
  name: string;
  is_default: boolean;
};

export type IssueRecord = {
  id: number;
  project_id: number;
  tracker_id: number;
  status_id: number;
  priority_id: number;
  author_id: number;
  assigned_to_id: number | null;
  subject: string;
  description: string;
  done_ratio: number;
  created_on: string;
  updated_on: string;
};

export type CreateIssueInput = Omit<IssueRecord, 'id'>;

export type UpdateIssueInput = Partial<
  Pick<
    IssueRecord,
    | 'project_id'
    | 'tracker_id'
    | 'status_id'
    | 'priority_id'
    | 'assigned_to_id'
    | 'subject'
    | 'description'
    | 'done_ratio'
  >
> & {
  updated_on: string;
};

export interface RedmineRepository {
  findUserByApiKey(apiKey: string): Promise<UserRecord | null>;
  findUserById(id: number): Promise<UserRecord | null>;
  findUsersByIds(ids: number[]): Promise<Map<number, UserRecord>>;
  listProjects(): Promise<ProjectRecord[]>;
  listTrackers(): Promise<TrackerRecord[]>;
  listIssueStatuses(): Promise<IssueStatusRecord[]>;
  listIssuePriorities(): Promise<IssuePriorityRecord[]>;
  listIssues(): Promise<IssueRecord[]>;
  findIssueById(id: number): Promise<IssueRecord | null>;
  createIssue(input: CreateIssueInput): Promise<IssueRecord>;
  updateIssue(id: number, patch: UpdateIssueInput): Promise<boolean>;
  deleteIssue(id: number): Promise<boolean>;
}
