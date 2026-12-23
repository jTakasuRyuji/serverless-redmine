# Serverless Redmine — Multi-Cloud Comparison Showcase

**「既存の Redmine 対応スマートフォンアプリ（RedminePM 等）をそのまま接続できる REST API バックエンド」を題材に、主要クラウドのサーバーレス設計思想・データモデリング・IaC・CI/CD を並列実装で比較する技術ショーケースです。**

月間数百リクエスト規模の運用を想定し、**Cloudflare・AWS・（今後追加予定の OCI / Azure / GCP）すべての環境で無料枠〜月額数円（実質 0 円）** を維持しながら、同一の API 契約・共通 E2E テストスイート（[`scripts/verify-api.sh`](./scripts/verify-api.sh)）を通過させることを目標としています。

---

## なぜこのプロジェクトを作ったか（技術的テーマ）

1. **既存エコシステムを活かす「API 互換バックエンド」というアプローチ**
   - 個人や小規模チームでチケット管理をしたいが、Rails + PostgreSQL の Redmine 本体を常時稼働（VPS 等）させるのはコスト・保守ともに過剰。
   - **UI は既存の優秀なスマホアプリ（RedminePM 等）に委ね、バックエンドだけをサーバーレスで軽量実装**することで、運用負荷・維持費をゼロに近づけます。
2. **「同じ仕様を異なるクラウドで実装する」比較学習**
   - 同じ Redmine REST API 仕様を **RDBMS ベース（Cloudflare D1 / SQLite）** と **NoSQL ベース（AWS DynamoDB Single-Table）** でそれぞれ実装し、キー設計・連番採番・認証・IaC・デプロイ体験の違いをコードレベルで対比できます。
3. **共通テストスイートによるマルチクラウド互換性保証**
   - どのクラウドにデプロイしても、[`scripts/verify-api.sh`](./scripts/verify-api.sh)（15 項目の HTTP 互換テスト）がそのまま通り、クライアントアプリから透過的に切り替えられる設計です。

---

## アーキテクチャ全体像

```mermaid
flowchart LR
    Client["📱 Redmine スマホアプリ<br/>(RedminePM / curl / CI)"]

    subgraph CF["Cloudflare Edition (cloudflare/)"]
        CFW["Cloudflare Workers<br/>+ Hono (TypeScript)"]
        CFD1[("Cloudflare D1<br/>SQLite / AUTOINCREMENT")]
        CFW --> CFD1
    end

    subgraph AWS["AWS Edition (aws/)"]
        APIGW["API Gateway<br/>HTTP API"]
        Lambda["AWS Lambda (arm64)<br/>Node.js 22 + Hono"]
        DDB[("Amazon DynamoDB<br/>Single-Table + GSI1")]
        APIGW --> Lambda --> DDB
    end

    subgraph Future["Future Editions (Planned)"]
        OCI["Oracle Cloud (oracle/)<br/>Functions + Autonomous DB"]
        AZ["Azure (azure/)<br/>Functions + Cosmos DB"]
        GCP["Google Cloud (gcp/)<br/>Cloud Run + Firestore"]
    end

    Client -- "REST API (.json)<br/>Header / Query / Basic Auth" --> CFW
    Client -- "REST API (.json)<br/>Header / Query / Basic Auth" --> APIGW
    Client -. "Same API Contract" .-> Future
```

---

## マルチクラウド実装の比較（Cloudflare vs AWS vs Future）

| 比較軸 | Cloudflare (`cloudflare/`) | AWS (`aws/`) | OCI / Azure / GCP *(Planned)* |
| :--- | :--- | :--- | :--- |
| **ステータス** | ✅ **実装・検証済 (v0.1)** | ✅ **実装・検証済 (v0.1)** | 🔜 順次追加予定 |
| **Compute** | Cloudflare Workers (V8 Isolate) | AWS Lambda (`nodejs22.x`, `arm64`) | OCI Functions / Azure Functions / Cloud Run |
| **HTTP ルーティング** | Hono（Workers ネイティブ） | API Gateway HTTP API + `hono/aws-lambda` | Hono アダプタ / 各クラウド標準 |
| **Database** | Cloudflare D1（SQLite / RDBMS） | Amazon DynamoDB（NoSQL / On-Demand） | Autonomous DB / Cosmos DB / Firestore |
| **連番チケット ID** | `INTEGER PRIMARY KEY AUTOINCREMENT` | **Atomic Counter** (`ADD seq :inc` on `COUNTER#ISSUE`) | Sequence / Transaction Counter |
| **API キー検索** | `WHERE api_key = ?`（UNIQUE Index） | **`GSI1`** (`GSI1PK = APIKEY#<key>`) | Index / Query |
| **IaC / 設定** | `wrangler.jsonc` | `template.yaml`（**AWS SAM**）+ `samconfig.toml` | Terraform / Bicep |
| **デプロイ手段** | `wrangler deploy` / GitHub Actions | CloudShell `deploy.sh` / **GitHub Actions OIDC** / `sam sync` | Terraform / Workload Identity |
| **想定月額コスト** | **0 円**（Free Plan 枠内） | **0 円**（常時無料枠内・実質 $0.001 未満） | **0 円**（Always Free / 無料枠想定） |

---

## 技術的ハイライト（Showcase Points）

### 1. RDBMS (D1) vs NoSQL (DynamoDB Single-Table Design) の実践的対比
- **Cloudflare 版 (`cloudflare/schema.sql`)**: SQLite の `AUTOINCREMENT` と `JOIN`・`WHERE`・`LIMIT OFFSET` により、Redmine のリレーショナル構造をシンプルに表現。
- **AWS 版 (`aws/src/repository.ts`)**: DynamoDB の Single-Table Design を採用し、**全エンドポイントで `Scan` を一切使わず** `Query` / `GetItem` / `BatchGetItem` のみで完結。連番チケット ID は `PK=COUNTER#ISSUE` へのアトミック更新で再現し、テスト時には `InMemoryRedmineRepository` へ差し替え可能な Repository パターンを採用しています。

### 2. Hono によるフレームワーク可搬性
- Cloudflare Workers と AWS Lambda の双方で **Hono** を採用。ルーティング・Redmine 互換の 3 系統認証ミドルウェア（`X-Redmine-API-Key` ヘッダ / `?key=` クエリ / HTTP Basic 認証）・レスポンス整形ロジックを同等の構造で実装し、ランタイム固有部分（`hono/aws-lambda` や DB ドライバ）を疎結合に分離しています。

### 3. モダンな IaC と「鍵レス」CI/CD
- **AWS CloudShell ワンコマンド (`aws/deploy.sh`)**: `npm ci` → `sam build`（`esbuild` で Docker 不要バンドル）→ `sam deploy` → 冪等シード (`seed.mjs`) → `verify-api.sh` による本番疎通確認まで自動化。
- **GitHub Actions + AWS OIDC (`aws/oidc-github-role.yaml` / `.github/workflows/deploy-aws.yml`)**: 静的な AWS アクセスキーを一切発行しない、OIDC フェデレーションによる短命トークン認証を採用。

### 4. Change Request 駆動の変更管理（GitHub Issues）
- リポジトリの意思決定・変更理由（Why）をコードと同じ粒度で追跡できるよう、すべての変更を **Change Request Issue（`change-request` ラベル）** として起票し、コミット／PR に `Closes #N` で紐づける運用（[`AGENTS.md`](./AGENTS.md)）を導入しています。

---

## 開発ロードマップ（Roadmap）

### Phase 0: 互換仕様調査 & 設計基盤（✅ 完了）
- [x] Redmine スマホアプリ（RedminePM 等）が要求する認証 3 パターン・`.json` レスポンス規約・最小エンドポイント群の定義
- [x] リクエストログ出力による実機クライアント挙動の観測基盤

### Phase 1: MVP v0.1 — マルチクラウド並列コア実装（✅ 完了）
- [x] **Cloudflare 版 (`cloudflare/`)**: Workers + Hono + D1 スキーマ・初期マスタ・10 エンドポイント実装
- [x] **AWS 版 (`aws/`)**: SAM IaC (`template.yaml`) + Lambda (`arm64`) + DynamoDB Single-Table + Atomic Counter + 冪等シード実装
- [x] **デプロイ基盤**: CloudShell ワンコマンド (`deploy.sh`)、GitHub Actions (Cloudflare / AWS OIDC 鍵レス) 整備
- [x] **共通検証スイート**: [`scripts/verify-api.sh`](./scripts/verify-api.sh) による 15 項目のクロス・クラウド互換検証
- [x] **Change Request 運用**: Issue テンプレート・PR テンプレート・`AGENTS.md` 整備

### Phase 2: 実用化 v0.2 — コメント履歴 & 検索強化（🔜 Next）
- [ ] `journals` / `journal_details`（チケットコメント・ステータス変更履歴）のデータモデル追加（D1 テーブル & DynamoDB アイテム設計）
- [ ] `GET /issues/:id.json?include=journals` および `PUT /issues/:id.json` の `notes` 記録対応
- [ ] `issues.json` のフィルタ強化（キーワード検索、更新日時範囲、複数ステータス・トラッカー指定）
- [ ] 共通検証スイート (`scripts/verify-api.sh`) への Phase 2 テスト追加

### Phase 3: 運用機能 v1.0 — 添付ファイル & 軽量管理 UI（🔜 Planned）
- [ ] 添付ファイル API（`POST /uploads.json`, `GET /attachments/download/:id/:filename`）
  - Cloudflare: **Cloudflare R2**（エグレス無料）
  - AWS: **Amazon S3** + Pre-signed URL / Lambda ストリーミング
- [ ] ユーザー・プロジェクト・API キー管理用の静的軽量 UI（Cloudflare Pages / S3 + CloudFront）

### Phase 4: マルチクラウド拡張 — 5 大プラットフォーム完全対比（🔜 Planned）
- [ ] **Oracle Cloud (`oracle/`)**: OCI Functions + API Gateway + Autonomous Database (Always Free) / Terraform
- [ ] **Microsoft Azure (`azure/`)**: Azure Functions + Cosmos DB (Free Tier) or Azure SQL Serverless / Bicep
- [ ] **Google Cloud (`gcp/`)**: Cloud Run + Firestore (Native) / Terraform + Workload Identity Federation
- [ ] 全 5 クラウドのレイテンシ・コールドスタート・DX・運用コスト実測レポートを [`concept/`](./concept/) に追加

---

## クイックスタート & デプロイ

### 1. Cloudflare Workers + D1 版（詳細: [cloudflare/README.md](./cloudflare/README.md)）

```bash
cd cloudflare
npm install
npm run db:init:local   # ローカル D1 にスキーマと初期マスタを適用
npm run dev             # http://127.0.0.1:8787 で起動
```

### 2. AWS SAM (Lambda + DynamoDB) 版（詳細: [aws/README.md](./aws/README.md)）

**AWS CloudShell からワンコマンドでデプロイ:**
```bash
git clone https://github.com/jTakasuRyuji/serverless-redmine.git
cd serverless-redmine/aws
./deploy.sh
```

**ローカル動作確認（AWS アカウント不要 / In-Memory モード）:**
```bash
cd aws
npm install
npm test          # ユニットテスト & DynamoDB Single-Table コマンド検証
npm run dev:local # http://127.0.0.1:8788 で起動
```

# 共通互換性テスト（22 項目）の実行（全クラウド共通）
```bash
# Cloudflare ローカルに対して実行
BASE_URL=http://127.0.0.1:8787 ./scripts/verify-api.sh

# AWS ローカルに対して実行
BASE_URL=http://127.0.0.1:8788 ./scripts/verify-api.sh

# 本番デプロイ済みエンドポイントに対して実行
BASE_URL=https://your-endpoint.example.com API_KEY=test-api-key-12345 ./scripts/verify-api.sh
```

> 実測結果レポートは [docs/api-coverage-report.md](./docs/api-coverage-report.md) を参照してください（Cloudflare / AWS ともに 22/22 全項目 PASS）。

### 4. PWA フロントエンドの起動（詳細: [frontend/README.md](./frontend/README.md)）

```bash
# バックエンド（例: AWS ローカル :8788 または Cloudflare ローカル :8787）を起動した状態で:
python3 -m http.server 8080 --directory frontend
```

ブラウザで `http://127.0.0.1:8080` を開くと、Cloudflare / AWS バックエンドや認証 3 方式を切り替えながらチケット CRUD を操作できます。

---

## スマホアプリ（RedminePM 等）からの接続方法

デプロイ完了後、スマホアプリ側の Redmine 接続設定に以下を入力するだけで利用できます。

| 設定項目 | 入力値 |
| :--- | :--- |
| **Redmine URL** | デプロイされた Workers URL または AWS API Gateway `ApiUrl`（末尾スラッシュなし） |
| **API アクセスキー** | `test-api-key-12345`（初期データ）※本番運用時は必ず変更してください |
| **認証方式** | API キー / HTTP Basic 認証（ユーザー名に API キー、パスワードは任意文字）のいずれにも対応 |

---

## リポジトリ構成

```text
serverless-redmine/
├── AGENTS.md                         # AI エージェント・開発者向け運用ルール（CR Issue 起票義務等）
├── README.md                         # 本ファイル（技術ショーケース概要・ロードマップ）
├── concept/                          # 設計コンセプト・マルチクラウド比較・コスト試算
│   └── README.md
├── docs/                             # 検証レポート・技術ドキュメント
│   └── api-coverage-report.md        # API 網羅性テストレポート（22項目 + 単体テスト）
├── frontend/                         # ビルド不要の静的 PWA フロントエンド
│   ├── index.html
│   ├── app.js
│   ├── styles.css
│   ├── manifest.webmanifest
│   ├── sw.js
│   ├── icons/icon.svg
│   └── README.md
├── scripts/
│   └── verify-api.sh                 # 全クラウド共通の Redmine API 互換性検証スイート (22項目)
├── cloudflare/                       # Cloudflare Workers + Hono + D1 (SQLite) 版
│   ├── src/index.ts                  # Hono API + D1 クエリ実装
│   ├── schema.sql                    # SQLite テーブル定義 & 初期シード
│   ├── wrangler.jsonc                # Workers / D1 設定
│   └── README.md
├── aws/                              # AWS Lambda (arm64) + HTTP API + DynamoDB + SAM (IaC) 版
│   ├── template.yaml                 # AWS SAM IaC テンプレート
│   ├── samconfig.toml                # SAM デプロイ設定
│   ├── deploy.sh                     # AWS CloudShell ワンコマンドデプロイ
│   ├── oidc-github-role.yaml         # GitHub Actions 鍵レス OIDC 用 IAM Role
│   ├── scripts/seed.mjs              # DynamoDB 初期マスタ冪等シード
│   ├── src/                          # Hono API + DynamoDB Single-Table Repository + Tests
│   └── README.md
└── .github/
    ├── ISSUE_TEMPLATE/               # Change Request 用 GitHub Issue Form
    ├── PULL_REQUEST_TEMPLATE.md      # Issue 紐付けチェック付き PR テンプレート
    └── workflows/
        ├── deploy-cloudflare.yml     # Cloudflare 自動デプロイ (cloudflare/** 変更時)
        └── deploy-aws.yml            # AWS SAM + OIDC 鍵レス自動デプロイ (aws/** 変更時)
```

---

## 変更管理（Change Request 運用）

本リポジトリでは変更理由（Why）の追跡性を高めるため、**すべての機能追加・仕様変更・構成変更を GitHub Issues（`change-request` ラベル）として記録**します。  
詳細は [AGENTS.md](./AGENTS.md) および [Issues 一覧](https://github.com/jTakasuRyuji/serverless-redmine/issues) を参照してください。
