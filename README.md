# Serverless Redmine

**Cloudflare Workers + Hono + D1 (SQLite)** で構築された、軽量・月額 0 円運用の Redmine REST API 互換バックエンドです。  
既存の Redmine 対応スマートフォンアプリ（RedminePM 等）からそのまま接続してチケット管理を行うことを目的としています。

設計方針・コスト試算・ロードマップの詳細は [CONCEPT.md](./CONCEPT.md) を参照してください。

---

## 機能一覧（Phase 1: v0.1）

### 認証方式（すべて対応）
- `X-Redmine-API-Key: <api_key>` ヘッダ
- `?key=<api_key>` クエリパラメータ
- `Authorization: Basic <base64(api_key:anything)>`（ユーザー名部分を API キーとして評価）

### エンドポイント
| メソッド | エンドポイント | 説明 |
| :--- | :--- | :--- |
| `GET` | `/users/current.json` | ログインユーザー確認（接続テスト） |
| `GET` | `/projects.json` | プロジェクト一覧 (`limit`, `offset`) |
| `GET` | `/trackers.json` | トラッカー一覧 |
| `GET` | `/issue_statuses.json` | ステータス一覧 |
| `GET` | `/enumerations/issue_priorities.json` | 優先度一覧 |
| `GET` | `/issues.json` | チケット一覧 (`project_id`, `tracker_id`, `status_id`, `priority_id`, `assigned_to_id`, `author_id`, `sort`, `limit`, `offset`) |
| `POST` | `/issues.json` | チケット新規作成 |
| `GET` | `/issues/:id.json` | チケット詳細 |
| `PUT` | `/issues/:id.json` | チケット更新 |
| `DELETE` | `/issues/:id.json` | チケット削除 |

---

## セットアップ（ローカル開発）

### 1. 依存パッケージのインストール

```bash
npm install
```

### 2. ローカル D1 にスキーマと初期データを適用

```bash
npm run db:init:local
```

### 3. ローカル開発サーバーの起動

```bash
npm run dev
```

デフォルトで `http://localhost:8787` で起動します。

---

## 動作確認（curl 例）

初期データには以下のテスト用 API キーが登録されています。

- API Key: `test-api-key-12345`

```bash
# 1. ヘッダ認証でログインユーザー取得
curl -H "X-Redmine-API-Key: test-api-key-12345" \
  http://localhost:8787/users/current.json

# 2. クエリパラメータ認証でチケット一覧取得
curl "http://localhost:8787/issues.json?key=test-api-key-12345"

# 3. Basic認証でプロジェクト一覧取得
curl -u "test-api-key-12345:unused" \
  http://localhost:8787/projects.json

# 4. チケット新規作成
curl -X POST http://localhost:8787/issues.json \
  -H "X-Redmine-API-Key: test-api-key-12345" \
  -H "Content-Type: application/json" \
  -d '{"issue":{"project_id":1,"subject":"テストチケット","description":"API経由で作成"}}'
```

---

## Cloudflare 本番デプロイ手順

1. Cloudflare にログインします。
   ```bash
   npx wrangler login
   ```
2. 本番用 D1 データベースを作成し、出力された `database_id` を `wrangler.jsonc` に設定します。
   ```bash
   npx wrangler d1 create serverless-redmine-db
   ```
3. 本番 D1 にスキーマを適用します（運用時はテスト用 API キーを必ず強力な値に変更してください）。
   ```bash
   npm run db:init:remote
   ```
4. Workers にデプロイします。
   ```bash
   npm run deploy
   ```

---

## ファイル構成

```text
.
├── CONCEPT.md       # 設計方針・コスト試算・ロードマップ
├── README.md        # セットアップ・利用ガイド
├── package.json     # 依存関係・npm スクリプト
├── schema.sql       # D1 (SQLite) スキーマおよび初期データ
├── src/
│   └── index.ts     # Hono API 実装
├── tsconfig.json    # TypeScript 設定
└── wrangler.jsonc   # Cloudflare Workers / D1 設定
```
