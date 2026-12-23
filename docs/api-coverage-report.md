# Redmine REST API 網羅性テストレポート (Phase 1: v0.1)

- **実施日:** 2026-12-23
- **対象リポジトリ:** `serverless-redmine`
- **検証スイート:** [`scripts/verify-api.sh`](../scripts/verify-api.sh)（全 22 項目） + [`aws/src/__tests__/api.test.ts`](../aws/src/__tests__/api.test.ts)（単体テスト 4 項目）
- **検証対象環境:**
  - **Cloudflare 版 (`cloudflare/`):** `wrangler dev` + ローカル D1 (SQLite)
  - **AWS 版 (`aws/`):** Hono App + `InMemoryRedmineRepository`（ローカル HTTP）および `DynamoRedmineRepository`（モックコマンド検証）

---

## 1. エグゼクティブサマリー

| 検証対象 | テスト総数 | 成功 (PASS) | 失敗 (FAIL) | 合格率 |
| :--- | :---: | :---: | :---: | :---: |
| **Cloudflare Workers + D1 (`scripts/verify-api.sh`)** | 22 | 22 | 0 | **100%** |
| **AWS Lambda + Hono (`scripts/verify-api.sh`)** | 22 | 22 | 0 | **100%** |
| **AWS 単体 & DynamoDB Single-Table コマンド検証 (`npm test`)** | 4 | 4 | 0 | **100%** |
| **TypeScript 型チェック (`tsc --noEmit`: Cloudflare / AWS)** | 2 | 2 | 0 | **100%** |

> **結論:** Phase 1 (v0.1) で定義した **全 10 エンドポイント・認証 3 方式・主要フィルタ / ソート / ページネーション・異常系ステータスコード (`400`, `401`, `404`, `422`)** について、Cloudflare 版と AWS 版が **完全に同一のレスポンス仕様で動作する** ことを確認しました。

---

## 2. エンドポイント網羅マトリクス

### Phase 1 (v0.1) 必須エンドポイント（カバレッジ: 10 / 10 = 100%）

| # | メソッド | エンドポイント | Cloudflare | AWS | 主な検証内容 |
| :---: | :--- | :--- | :---: | :---: | :--- |
| 0 | `GET` | `/` *(Health Check)* | ✅ PASS | ✅ PASS | 非認証での生存確認 (`status: "ok"`) |
| 1 | `GET` | `/users/current.json` | ✅ PASS | ✅ PASS | ログインユーザー取得、`include=memberships,groups` 空配列フォールバック |
| 2 | `GET` | `/projects.json` | ✅ PASS | ✅ PASS | プロジェクト一覧、`total_count` / `limit` / `offset` ラッパー |
| 3 | `GET` | `/trackers.json` | ✅ PASS | ✅ PASS | トラッカー一覧、`default_status` オブジェクト付与 |
| 4 | `GET` | `/issue_statuses.json` | ✅ PASS | ✅ PASS | ステータス一覧、`is_closed` 真偽値変換 |
| 5 | `GET` | `/enumerations/issue_priorities.json` | ✅ PASS | ✅ PASS | 優先度一覧、`is_default` 真偽値変換 |
| 6 | `GET` | `/issues.json` | ✅ PASS | ✅ PASS | チケット一覧、各種フィルタ、ソート、ISO 8601 (`Z`) 日時 |
| 7 | `POST` | `/issues.json` | ✅ PASS | ✅ PASS | チケット新規作成（デフォルト補完 / 明示指定 / `201` / `400` / `422`） |
| 8 | `GET` | `/issues/:id.json` | ✅ PASS | ✅ PASS | チケット詳細、`include=journals,attachments`、存在しない ID (`404`) |
| 9 | `PUT` | `/issues/:id.json` | ✅ PASS | ✅ PASS | 部分更新、担当者クリア (`assigned_to_id: ""`)、`updated_on` 更新 (`204`) |
| 10 | `DELETE` | `/issues/:id.json` | ✅ PASS | ✅ PASS | チケット削除 (`204`)、削除後アクセス (`404`)、存在しない ID (`404`) |

### Phase 2〜3 予定エンドポイント（現時点の対象外）

| Phase | メソッド | エンドポイント | 現状 |
| :--- | :--- | :--- | :--- |
| Phase 2 (v0.2) | `PUT` | `/issues/:id.json` (`notes` / `journals` 記録) | 🔜 Phase 2 で実装予定（`include=journals` は空配列返却で互換維持） |
| Phase 3 (v1.0) | `POST` | `/uploads.json` | 🔜 Phase 3 で実装予定（R2 / S3 連携） |
| Phase 3 (v1.0) | `GET` | `/attachments/download/:id/:filename` | 🔜 Phase 3 で実装予定（R2 / S3 連携） |

---

## 3. 認証・クエリ・異常系網羅状況

| カテゴリ | 項目 | 期待仕様 | Cloudflare | AWS |
| :--- | :--- | :--- | :---: | :---: |
| **認証方式** | `X-Redmine-API-Key` ヘッダ | 正常認証 (`200`) | ✅ | ✅ |
| **認証方式** | `?key=<api_key>` クエリ | 正常認証 (`200`) | ✅ | ✅ |
| **認証方式** | `Authorization: Basic <base64(key:any)>` | ユーザー名部分をキー評価 (`200`) | ✅ | ✅ |
| **認証異常系** | 認証情報なし | `401` + `WWW-Authenticate: Basic` | ✅ | ✅ |
| **認証異常系** | 不正 API キー / 不正 Basic ヘッダ | `401 Unauthorized` | ✅ | ✅ |
| **フィルタ** | `project_id`（数値 ID & `identifier` 文字列） | 両形式での絞り込み | ✅ | ✅ |
| **フィルタ** | `status_id`（`open` / `closed` / `*` / 数値） | 既定 `open` および全パターン | ✅ | ✅ |
| **フィルタ** | `tracker_id` / `priority_id` | 各マスタ ID で絞り込み | ✅ | ✅ |
| **フィルタ** | `assigned_to_id=me` / `author_id=me` | ログインユーザー ID へ自動解決 | ✅ | ✅ |
| **ソート / ページング** | `sort=id:asc` 等、`limit` / `offset` | 順序制御・`total_count` 返却 | ✅ | ✅ |
| **異常系レスポンス** | 不正 JSON ペイロード | `400 Bad Request` | ✅ | ✅ |
| **異常系レスポンス** | 必須欠落 / `done_ratio > 100` | `422 { "errors": [...] }` | ✅ | ✅ |
| **異常系レスポンス** | 存在しないチケット ID への `GET` / `DELETE` | `404 Not Found` | ✅ | ✅ |

---

## 4. クロス・クラウド共通テスト 22 項目 実行結果詳細

実行コマンド: `BASE_URL=<target> ./scripts/verify-api.sh`

| No. | テスト項目 | 期待結果 | Cloudflare | AWS |
| :---: | :--- | :--- | :---: | :---: |
| 1 | `GET /` ヘルスチェック | `200`, `status == "ok"` | ✅ PASS | ✅ PASS |
| 2 | 認証なしリクエスト拒否 | `401`, `WWW-Authenticate: Basic` | ✅ PASS | ✅ PASS |
| 3 | 無効 API キー拒否 | `401` | ✅ PASS | ✅ PASS |
| 4 | 壊れた Basic 認証ヘッダ拒否 | `401` | ✅ PASS | ✅ PASS |
| 5 | `GET /users/current.json`（ヘッダ認証 + `include`） | `user.id == 1`, `memberships`/`groups` 配列 | ✅ PASS | ✅ PASS |
| 6 | `GET /projects.json`（クエリ `?key=` + ページネーション） | `total_count >= 1`, `identifier == "sample"` | ✅ PASS | ✅ PASS |
| 7 | `GET /trackers.json`（Basic 認証） | 2 件以上、`default_status.id` 数値 | ✅ PASS | ✅ PASS |
| 8 | `GET /issue_statuses.json` | `id == 5` が `is_closed == true` | ✅ PASS | ✅ PASS |
| 9 | `GET /enumerations/issue_priorities.json` | `id == 2` が `is_default == true` | ✅ PASS | ✅ PASS |
| 10 | `GET /issues.json`（`project_id=sample` + UTC `Z` 形式） | シードチケット取得、`created_on` 末尾 `Z` | ✅ PASS | ✅ PASS |
| 11 | `POST /issues.json` 不正 JSON 送信 | `400` | ✅ PASS | ✅ PASS |
| 12 | `POST /issues.json` 件名欠落バリデーション | `422`, `.errors` 非空配列 | ✅ PASS | ✅ PASS |
| 13 | `POST /issues.json` `done_ratio=150` バリデーション | `422` | ✅ PASS | ✅ PASS |
| 14 | `POST /issues.json` 最小入力（マスタ既定値補完） | `201`, デフォルト tracker/status/priority | ✅ PASS | ✅ PASS |
| 15 | `POST /issues.json` 全項目明示指定作成 | `201`, `assigned_to.id == 1`, `done_ratio == 20` | ✅ PASS | ✅ PASS |
| 16 | `GET /issues.json` 複合フィルタ + `sort=id:asc` | 指定条件に一致する作成チケット取得 | ✅ PASS | ✅ PASS |
| 17 | `GET /issues/:id.json?include=journals,attachments` | `200`, 空配列互換フィールド返却 | ✅ PASS | ✅ PASS |
| 18 | `GET /issues/999999.json` 存在しない ID | `404` | ✅ PASS | ✅ PASS |
| 19 | `PUT /issues/:id.json` クローズ & 担当者クリア | `204` | ✅ PASS | ✅ PASS |
| 20 | 更新後取得 & `status_id=closed` / `*` フィルタ確認 | `is_closed == true`, `assigned_to` 削除確認 | ✅ PASS | ✅ PASS |
| 21 | `DELETE /issues/:id.json` & 削除後 `GET` | `204` → `404` | ✅ PASS | ✅ PASS |
| 22 | `DELETE /issues/999999.json` 存在しない ID | `404` | ✅ PASS | ✅ PASS |

---

## 5. AWS DynamoDB Single-Table Design コマンド検証

[`aws/src/__tests__/api.test.ts`](../aws/src/__tests__/api.test.ts) にて以下 4 テストを検証済み（4/4 PASS）：
- Hono API ヘルスチェック・`401` 応答
- 3 方式認証の透過動作
- `InMemoryRedmineRepository` での CRUD ライフサイクル
- `DynamoRedmineRepository` が生成する DynamoDB SDK コマンドの検証：
  - `COUNTER#ISSUE` に対する `UpdateCommand`（Atomic Counter）
  - `ISSUE#<id>` + `GSI1SK` ゼロ埋めパディングでの `PutCommand`
  - `assigned_to_id: null` 更新時の `REMOVE #assigned_to_id` 式生成
  - `ConditionExpression: 'attribute_exists(PK)'` 付きの安全な `DeleteCommand`

---

## 6. 今後のテスト拡張計画

1. **実 AWS 環境（CloudFormation + 実 DynamoDB）E2E:** `./aws/deploy.sh` 実行時に本レポートの `scripts/verify-api.sh` が自動で実 API Gateway + Lambda + DynamoDB に対して実行されます。
2. **Phase 2 追加時:** `journals`（コメント投稿・履歴取得）の網羅ケースを `scripts/verify-api.sh` に追加し、全クラウド同時テストを維持します。
