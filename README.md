# Serverless Redmine (Multi-Cloud Comparison Lab)

既存の Redmine 対応スマートフォンアプリ（RedminePM 等）をそのまま接続できる **Redmine REST API 互換サーバーレスバックエンド** を、複数クラウドで並列実装・比較学習するためのモノレポです。

設計方針・クラウド別のアーキテクチャ対比・コスト試算は [concept/README.md](./concept/README.md) を参照してください。

---

## リポジトリ構成

```text
serverless-redmine/
├── AGENTS.md                         # AI エージェント・開発者向け運用ルール（CR Issue 起票義務等）
├── README.md                         # 本ファイル
├── concept/                          # 設計コンセプト・マルチクラウド比較・コスト試算・ロードマップ
│   └── README.md
├── scripts/
│   └── verify-api.sh                 # 全クラウド共通の Redmine API 互換性検証スイート (15項目)
├── cloudflare/                       # Cloudflare Workers + Hono + D1 (SQLite) 版
│   ├── src/index.ts
│   ├── schema.sql
│   ├── wrangler.jsonc
│   └── README.md
├── aws/                              # AWS Lambda (arm64) + HTTP API + DynamoDB + SAM (IaC) 版
│   ├── template.yaml                 # AWS SAM IaC テンプレート
│   ├── samconfig.toml                # SAM デプロイ設定
│   ├── deploy.sh                     # AWS CloudShell ワンコマンドデプロイ
│   ├── oidc-github-role.yaml         # GitHub Actions 鍵レス OIDC 用 IAM Role
│   ├── scripts/seed.mjs              # DynamoDB 初期マスタ冪等シード
│   ├── src/                          # Hono API + DynamoDB Single-Table Repository
│   └── README.md
└── .github/
    ├── ISSUE_TEMPLATE/               # Change Request 用 GitHub Issue Form
    ├── PULL_REQUEST_TEMPLATE.md      # Issue 紐付けチェック付き PR テンプレート
    └── workflows/
        ├── deploy-cloudflare.yml     # Cloudflare 自動デプロイ (cloudflare/** 変更時)
        └── deploy-aws.yml            # AWS SAM + OIDC 鍵レス自動デプロイ (aws/** 変更時)
```

> 将来的に `oracle/`（OCI）、`azure/`（Azure Functions）、`gcp/`（Cloud Run）を同列ディレクトリとして追加し、すべて同じ `scripts/verify-api.sh` で互換性を検証できる構造になっています。

---

## 変更管理（Change Request 運用）

本リポジトリでは変更理由（Why）の追跡性を高めるため、**すべての機能追加・仕様変更・構成変更を GitHub Issues（`change-request` ラベル）として記録**します。

1. GitHub の **Change Request** テンプレート（`.github/ISSUE_TEMPLATE/change_request.yml`）で Issue を起票し、**変更理由・対象クラウド・変更内容・受け入れ条件**を記載する。
2. コミットメッセージまたは PR 本文に `Closes #<issue_number>`（または `Refs #<issue_number>`）を記載して変更履歴と紐づける。
3. 詳細なエージェント向け運用ルールは [AGENTS.md](./AGENTS.md) を参照してください。

---

## クイックスタート

### 1. Cloudflare Workers + D1 版（詳細: [cloudflare/README.md](./cloudflare/README.md)）

```bash
cd cloudflare
npm install
npm run db:init:local
npm run dev
```

### 2. AWS SAM (Lambda + DynamoDB) 版（詳細: [aws/README.md](./aws/README.md)）

#### AWS CloudShell からワンコマンドデプロイ
```bash
git clone https://github.com/jTakasuRyuji/serverless-redmine.git
cd serverless-redmine/aws
./deploy.sh
```

#### ローカル動作確認（AWS アカウント不要）
```bash
cd aws
npm install
npm test
npm run dev:local
```

### 3. 共通互換性テストの実行（Cloudflare / AWS 共通）

```bash
# Cloudflare ローカルに対して実行
BASE_URL=http://127.0.0.1:8787 ./scripts/verify-api.sh

# AWS ローカルに対して実行
BASE_URL=http://127.0.0.1:8788 ./scripts/verify-api.sh

# 本番デプロイ済みエンドポイントに対して実行
BASE_URL=https://xxxx.execute-api.ap-northeast-1.amazonaws.com API_KEY=test-api-key-12345 ./scripts/verify-api.sh
```
