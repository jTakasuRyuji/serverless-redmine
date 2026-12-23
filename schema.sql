-- Serverless Redmine: D1 (SQLite) Minimal Schema (Phase 1: v0.1)

CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  login TEXT NOT NULL UNIQUE,
  firstname TEXT NOT NULL,
  lastname TEXT NOT NULL,
  mail TEXT,
  api_key TEXT NOT NULL UNIQUE,
  admin INTEGER NOT NULL DEFAULT 0,
  created_on TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  identifier TEXT NOT NULL UNIQUE,
  description TEXT DEFAULT '',
  status INTEGER NOT NULL DEFAULT 1,
  created_on TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_on TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now'))
);

CREATE TABLE IF NOT EXISTS trackers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS issue_statuses (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  is_closed INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS issue_priorities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  is_default INTEGER NOT NULL DEFAULT 0
);

CREATE TABLE IF NOT EXISTS issues (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL,
  tracker_id INTEGER NOT NULL,
  status_id INTEGER NOT NULL,
  priority_id INTEGER NOT NULL,
  author_id INTEGER NOT NULL,
  assigned_to_id INTEGER,
  subject TEXT NOT NULL,
  description TEXT DEFAULT '',
  done_ratio INTEGER NOT NULL DEFAULT 0,
  created_on TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  updated_on TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ', 'now')),
  FOREIGN KEY (project_id) REFERENCES projects(id),
  FOREIGN KEY (tracker_id) REFERENCES trackers(id),
  FOREIGN KEY (status_id) REFERENCES issue_statuses(id),
  FOREIGN KEY (priority_id) REFERENCES issue_priorities(id),
  FOREIGN KEY (author_id) REFERENCES users(id),
  FOREIGN KEY (assigned_to_id) REFERENCES users(id)
);

CREATE INDEX IF NOT EXISTS idx_issues_project_id ON issues(project_id);
CREATE INDEX IF NOT EXISTS idx_issues_status_id ON issues(status_id);
CREATE INDEX IF NOT EXISTS idx_issues_assigned_to_id ON issues(assigned_to_id);
CREATE INDEX IF NOT EXISTS idx_issues_updated_on ON issues(updated_on);

-- 初期マスタ & テストデータ
INSERT OR IGNORE INTO users (id, login, firstname, lastname, mail, api_key, admin)
VALUES (1, 'admin', 'Jun-ichi', 'Takasu', 'admin@example.com', 'test-api-key-12345', 1);

INSERT OR IGNORE INTO projects (id, name, identifier)
VALUES (1, 'Sample Project', 'sample');

INSERT OR IGNORE INTO trackers (id, name)
VALUES (1, 'タスク'), (2, 'バグ');

INSERT OR IGNORE INTO issue_statuses (id, name, is_closed)
VALUES (1, '新規', 0), (2, '進行中', 0), (5, '終了', 1);

INSERT OR IGNORE INTO issue_priorities (id, name, is_default)
VALUES (1, '低め', 0), (2, '通常', 1), (3, '高め', 0);

INSERT OR IGNORE INTO issues (id, project_id, tracker_id, status_id, priority_id, author_id, subject, description)
VALUES (1, 1, 1, 1, 2, 1, 'Cloudflareで疎通確認', 'スマホアプリから見えたら成功');
