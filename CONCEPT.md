# CONCEPT: Serverless Redmine

## 1. プロジェクト概要・ゴール

**Serverless Redmine** は、Redmine の REST API 仕様をサーバーレス環境で軽量に再現し、**既存のサードパーティ製スマートフォンアプリ（RedminePM 等）をそのままフロントエンドとして利用できるバックエンド**を構築するプロジェクトです。

- **運用規模想定:** 月 100 チケット / 1 日 10 リクエスト（月間約 300 リクエスト）
- **ランニングコスト目標:** Cloudflare 無料枠内で **月額 0 円** を維持
- **対象外（Out of Scope）:**
  - Redmine プラグイン互換
  - Wiki、リポジトリ連携、Gantt チャート等の重厚な Web 管理画面
  - XML レスポンス（`.xml` は必要時のみ追加）

---

## 2. アーキテクチャ & 技術選定

```text
[既存スマホアプリ (RedminePM 等)]
        │  REST API (.json / API Key or Basic Auth)
        ▼
[Cloudflare Workers + Hono (TypeScript)]
        │
        ├──► [Cloudflare D1 (SQLite)]   … チケット・プロジェクト・マスタ・ユーザー
        └──► [Cloudflare R2] (Phase 3)  … 添付ファイルストレージ（エグレス無料）

[Cloudflare Pages (静的PWA)] (Phase 3) … 初期マスタ・APIキー管理用の軽量UI
```

### Cloudflare Workers + Hono
- コールドスタートが極めて速く、常時起動サーバー（VPS / コンテナ）不要で運用コストをゼロに抑えられる。
- TypeScript + Hono により、軽量かつ型安全に REST API ルーティング・ミドルウェアを構成できる。

### Cloudflare D1（SQLite）
- `INTEGER PRIMARY KEY AUTOINCREMENT` による整数連番 ID をそのまま利用できる（Redmine のチケット番号 `#1`, `#2`... と完全互換）。
- `JOIN` / `WHERE` / `ORDER BY` / `LIMIT OFFSET` による絞り込み・ページネーションが標準 SQL で簡潔に記述でき、Redmine のデータモデルと親和性が高い。

---

## 3. コスト試算（Cloudflare 無料枠との比較）

想定規模：**月 100 チケット作成・更新 / 1 日 10 リクエスト（月間約 300 リクエスト）**

| サービス | Cloudflare 無料枠（Free Plan） | 本プロジェクトの想定利用量 | 想定月額コスト |
| :--- | :--- | :--- | :--- |
| **Workers** | 100,000 リクエスト / 日 | 約 10 リクエスト / 日（0.01%） | **0 円** |
| **D1 (読込)** | 5,000,000 行読込 / 日 | 数百〜数千行 / 日（0.1% 未満） | **0 円** |
| **D1 (書込)** | 100,000 行書込 / 日 | 数十行 / 日（0.1% 未満） | **0 円** |
| **D1 (容量)** | 5 GB ストレージ | 数 MB 未満（年間 1,200 チケットでも数 MB） | **0 円** |
| **R2 (Phase 3)** | 10 GB ストレージ / エグレス無料 | 画像添付中心で数 GB 以内 | **0 円** |
| **Pages (Phase 3)** | 静的リクエスト無制限 | 個人管理用 UI のみ | **0 円** |

> 想定利用量は無料枠に対して 1% 未満であり、個人〜小規模チームのチケット管理用途であれば継続的に **月額 0 円** で運用可能です。

---

## 4. API 互換仕様（MVP / v0.1）

### 認証方式（3 パターンすべて受理）
1. **リクエストヘッダ:** `X-Redmine-API-Key: <api_key>`
2. **クエリパラメータ:** `?key=<api_key>`
3. **HTTP Basic 認証:** `Authorization: Basic <base64(api_key:anything)>`（ユーザー名部分を API キーとして評価）

### レスポンス規約
- エンドポイント末尾は `.json`
- ID フィールドはすべて **整数（Integer）**
- 日時は ISO 8601（UTC、`Z` 付き: 例 `2026-12-24T00:00:00Z`）
- ページネーション付き一覧 API は `{ "<resource>": [...], "total_count": N, "offset": N, "limit": N }` 形式
- バリデーションエラー時は HTTP `422` + `{ "errors": [...] }`、更新・削除成功時は HTTP `204 No Content`

### 実装対象エンドポイント（Phase 1: v0.1）

| メソッド | エンドポイント | 役割 |
| :--- | :--- | :--- |
| `GET` | `/users/current.json` | 接続テスト・ログインユーザー確認 |
| `GET` | `/projects.json` | プロジェクト一覧 |
| `GET` | `/trackers.json` | トラッカー一覧 |
| `GET` | `/issue_statuses.json` | ステータス一覧 |
| `GET` | `/enumerations/issue_priorities.json` | 優先度一覧 |
| `GET` | `/issues.json` | チケット一覧（フィルタ・ソート・ページネーション対応） |
| `POST` | `/issues.json` | チケット新規作成 |
| `GET` | `/issues/:id.json` | チケット詳細 |
| `PUT` | `/issues/:id.json` | チケット更新 |
| `DELETE` | `/issues/:id.json` | チケット削除 |

---

## 5. 開発ロードマップ

- **Phase 0: 検証**
  - 実際に使用するスマホアプリが発行するリクエスト（パス・クエリ・ヘッダ）を Workers ログで確認し、必要な互換仕様を特定する。
- **Phase 1: MVP (v0.1)** *(本リポジトリ初期構築)*
  - リポジトリ初期化、`CONCEPT.md` / `README.md` 配置
  - D1 スキーマ (`schema.sql`) と最小エンドポイント実装 (`src/index.ts`)
  - ローカル D1 疎通確認および Workers デプロイ基盤の整備
- **Phase 2: 実用化 (v0.2)**
  - `journals` / `journal_details` テーブル追加によるコメント・変更履歴記録
  - `GET /issues/:id.json?include=journals,attachments` の完全対応
  - フィルタ・検索条件（カスタムクエリ、更新日時範囲、キーワード等）の強化
- **Phase 3: 運用 (v1.0)**
  - Cloudflare R2 連携による添付ファイル機能（`POST /uploads.json`, `GET /attachments/download/:id/:filename`）
  - Cloudflare Pages 上の静的 PWA によるマスタ・ユーザー・API キー管理 UI
