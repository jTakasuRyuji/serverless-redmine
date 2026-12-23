# CONCEPT: Serverless Redmine (Multi-Cloud Edition)

## 1. プロジェクト概要・ゴール

**Serverless Redmine** は、Redmine の REST API 仕様をサーバーレス環境で再現し、**既存のサードパーティ製スマートフォンアプリ（RedminePM 等）をそのままフロントエンドとして利用できる**軽量・超低コストなバックエンドを構築・比較学習するプロジェクトです。

- **運用規模想定:** 月 100 チケット / 1 日 10 リクエスト（月間約 300 リクエスト）
- **ランニングコスト目標:** 各クラウドの無料枠を活用し **月額 0 円〜数円** を維持
- **マルチクラウド学習目的:** 同一の Redmine REST API 仕様と共通検証スイート（`scripts/verify-api.sh`）を軸に、主要クラウドのサーバーレス設計思想・DB モデル・IaC・CI/CD を並列比較する
- **対象外（Out of Scope）:** Redmine プラグイン互換、Wiki、リポジトリ連携、Gantt チャート、XML レスポンス

---

## 2. マルチクラウド並列アーキテクチャ比較

| クラウド | ディレクトリ | 状態 | Compute | API Gateway / Routing | Database | 連番 ID 戦略 | IaC / デプロイ |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| **Cloudflare** | `cloudflare/` | ✅ 実装済 (v0.1) | Workers (V8 Isolate) | Workers + Hono | D1 (SQLite) | `AUTOINCREMENT` | `wrangler.jsonc` / Wrangler / GitHub Actions |
| **AWS** | `aws/` | ✅ 実装済 (v0.1) | Lambda (`nodejs22.x`, `arm64`) | API Gateway HTTP API + Hono | DynamoDB (Single-Table) | Atomic Counter (`ADD seq :inc`) | `template.yaml` (AWS SAM) / CloudShell `deploy.sh` / GitHub Actions OIDC |
| **Oracle (OCI)** | `oracle/` *(予定)* | 🔜 Planned | OCI Functions | OCI API Gateway | Autonomous DB (Always Free) or NoSQL | Sequence / Identity | Terraform / OCI Resource Manager |
| **Azure** | `azure/` *(予定)* | 🔜 Planned | Azure Functions (Flex Consumption) | Azure Functions HTTP / APIM | Cosmos DB (Free Tier) or Azure SQL Serverless | Counter / Identity | Bicep / `azd up` / GitHub OIDC |
| **Google Cloud** | `gcp/` *(予定)* | 🔜 Planned | Cloud Run (scale-to-zero) | Cloud Run HTTPS + Hono | Firestore (Native) | Transaction Counter | Terraform / `gcloud run deploy` / Workload Identity Federation |

### 設計対比から学べるポイント（Cloudflare D1 vs AWS DynamoDB）

1. **同一フレームワーク（Hono）の可搬性**
   - Cloudflare Workers では `export default app`、AWS Lambda では `export const handler = handle(app)`（`hono/aws-lambda`）と、エントリポイント数行の差でほぼ同一の HTTP ルーティング・認証ミドルウェアが動く。
2. **RDBMS (D1 / SQLite) vs NoSQL (DynamoDB Single-Table)**
   - **D1 (SQLite):** `JOIN`・`WHERE`・`ORDER BY`・`LIMIT OFFSET`・`COUNT(*)`・`AUTOINCREMENT` が SQL で自然に表現でき、Redmine のリレーショナル構造と非常に相性が良い。
   - **DynamoDB:** VPC / NAT Gateway 不要で完全スケール・トゥ・ゼロ＆超低コストだが、連番 ID のために **Atomic Counter (`COUNTER#ISSUE`)** が必要になり、API キー検索や一覧取得のために **Single-Table Design + GSI1** を設計する実践力が身につく。
3. **IaC とデプロイ体験の違い**
   - Cloudflare は `wrangler.jsonc` の最小設定で数秒デプロイ。
   - AWS は **AWS SAM (`template.yaml`)** により API Gateway・Lambda・IAM 最小権限・CloudWatch Logs 保持期間・DynamoDB テーブルを完全にコード管理でき、CloudShell からの `deploy.sh`、高速開発の `sam sync --watch`、さらに **GitHub OIDC（静的アクセスキー不要）** のモダン CI/CD まで学べる。

---

## 3. コスト試算（月 100 チケット / 月間約 300 リクエスト想定）

### Cloudflare（Free Plan）
| サービス | 無料枠 | 想定利用量 | 月額コスト |
| :--- | :--- | :--- | :--- |
| Workers | 100,000 req / 日 | 約 10 req / 日 | **0 円** |
| D1 | 5M 行読込・100K 行書込 / 日、5 GB | 0.1% 未満 | **0 円** |

### AWS（東京リージョン `ap-northeast-1`）
| サービス | 無料枠 / 単価 | 想定利用量 | 月額コスト |
| :--- | :--- | :--- | :--- |
| Lambda (`arm64`, 256MB) | 常時無料枠: 100 万 req + 40 万 GB-秒 / 月 | 約 300 req / 月 | **0 円** |
| API Gateway (HTTP API) | 無料枠 100 万 req/月（12 ヶ月）、以降 $1.00 / 100 万 req | 約 300 req / 月 | **0 円**（無料枠終了後も $0.0003/月） |
| DynamoDB (On-Demand) | 25 GB ストレージ無料 / オンデマンド従量 | 数千 RRU/WRU / 月 | **0 円**（実質 $0.001 未満） |
| CloudWatch Logs (14 日保持) | 常時無料枠: 5 GB 取込 / 月 | 数 MB / 月 | **0 円** |

---

## 4. 共通 API 互換仕様（MVP / v0.1）

全クラウド実装で以下の仕様を厳密に揃え、`scripts/verify-api.sh` で同一テストを通過させる。

### 認証方式（3 パターンすべて受理）
1. `X-Redmine-API-Key: <api_key>` ヘッダ
2. `?key=<api_key>` クエリパラメータ
3. `Authorization: Basic <base64(api_key:anything)>`

### 必須エンドポイント（Phase 1: v0.1）
| メソッド | エンドポイント | 役割 |
| :--- | :--- | :--- |
| `GET` | `/users/current.json` | 接続テスト・ログインユーザー確認 |
| `GET` | `/projects.json` | プロジェクト一覧 |
| `GET` | `/trackers.json` | トラッカー一覧 |
| `GET` | `/issue_statuses.json` | ステータス一覧 |
| `GET` | `/enumerations/issue_priorities.json` | 優先度一覧 |
| `GET` | `/issues.json` | チケット一覧（フィルタ・ソート・ページネーション） |
| `POST` | `/issues.json` | チケット新規作成 |
| `GET` | `/issues/:id.json` | チケット詳細 |
| `PUT` | `/issues/:id.json` | チケット更新 |
| `DELETE` | `/issues/:id.json` | チケット削除 |

---

## 5. 詳細開発ロードマップ

| Phase | バージョン | テーマ | 主な実施項目 | 状態 |
| :--- | :--- | :--- | :--- | :--- |
| **Phase 0** | — | 仕様観測・設計基盤 | スマホアプリ（RedminePM 等）の認証・API 要件定義、リクエスト観測ログ仕込み | ✅ 完了 |
| **Phase 1** | **v0.1** | MVP マルチクラウド並列実装 | Cloudflare (Workers + D1) / AWS (SAM + Lambda + DynamoDB Single-Table) 並列構築、CloudShell `deploy.sh`、GitHub Actions OIDC、共通検証スイート (`verify-api.sh`)、Change Request Issue 運用 | ✅ 完了 |
| **Phase 2** | **v0.2** | 実用化（履歴・検索） | `journals` / `journal_details` 実装（コメント・変更履歴）、`include=journals` 対応、`issues.json` フィルタ強化（キーワード・日付・複数値） | 🔜 Next |
| **Phase 3** | **v1.0** | 運用（添付・管理 UI） | Cloudflare R2 / Amazon S3 による添付ファイル対応（`/uploads.json`, `/attachments/download/:id/:filename`）、静的 PWA 管理 UI | 🔜 Planned |
| **Phase 4** | **v2.0** | 5 大クラウド完全対比 | `oracle/` (OCI Functions + Autonomous DB)、`azure/` (Azure Functions + Cosmos DB)、`gcp/` (Cloud Run + Firestore) 追加＆実測ベンチマーク比較 | 🔜 Planned |

