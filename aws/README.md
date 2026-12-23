# Serverless Redmine — AWS SAM (Lambda + HTTP API + DynamoDB) Edition

**AWS Lambda (Node.js 22 / arm64 Graviton2) + API Gateway HTTP API + Amazon DynamoDB + Hono** を **AWS SAM (IaC)** で構成した、Cloudflare 版と完全同一 API 仕様の AWS サーバーレス実装です。

---

## Cloudflare 版との設計対比ポイント

| 観点 | Cloudflare (`cloudflare/`) | AWS (`aws/`) |
| :--- | :--- | :--- |
| **Compute** | Cloudflare Workers (V8 Isolate) | AWS Lambda (`nodejs22.x`, `arm64`) |
| **HTTP ルーティング** | Workers 直接公開 + Hono | API Gateway HTTP API + `hono/aws-lambda` |
| **Database** | Cloudflare D1 (SQLite / RDBMS) | Amazon DynamoDB (NoSQL / Single-Table Design) |
| **連番チケット ID** | `INTEGER PRIMARY KEY AUTOINCREMENT` | Atomic Counter (`UpdateItem` `ADD seq :inc` on `COUNTER#ISSUE`) |
| **API キー検索** | `WHERE api_key = ?` (UNIQUE Index) | `GSI1` (`GSI1PK = APIKEY#<key>`) |
| **IaC / デプロイ** | `wrangler.jsonc` / `wrangler deploy` | `template.yaml` (SAM) / `sam deploy` |
| **想定月額コスト** | 0 円（無料枠） | ほぼ 0 円（無料枠 / On-Demand 月間数円未満） |

### DynamoDB Single-Table Design（全エンドポイントで `Scan` ゼロ）

| エンティティ | `PK` | `SK` | `GSI1PK` | `GSI1SK` |
| :--- | :--- | :--- | :--- | :--- |
| User | `USER#<id>` | `METADATA` | `APIKEY#<api_key>` | `USER#<id>` |
| Project | `PROJECT#<id>` | `METADATA` | `ENTITY#PROJECT` | `0000000001` |
| Tracker | `TRACKER#<id>` | `METADATA` | `ENTITY#TRACKER` | `0000000001` |
| IssueStatus | `STATUS#<id>` | `METADATA` | `ENTITY#STATUS` | `0000000001` |
| IssuePriority | `PRIORITY#<id>` | `METADATA` | `ENTITY#PRIORITY` | `0000000001` |
| Issue | `ISSUE#<id>` | `METADATA` | `ENTITY#ISSUE` | `0000000001` |
| IssueCounter | `COUNTER#ISSUE` | `METADATA` | *(なし)* | *(なし)* |

---

## デプロイプラン（用途に応じて 3 パターン対応）

### Plan A: AWS CloudShell ワンコマンドデプロイ（最速・環境構築不要）

AWS マネジメントコンソールで **CloudShell** を開き、そのまま実行できます。

```bash
git clone https://github.com/jTakasuRyuji/serverless-redmine.git
cd serverless-redmine/aws
chmod +x deploy.sh ../scripts/verify-api.sh
./deploy.sh
```

`deploy.sh` は以下を一貫実行します：
1. `npm ci`
2. `sam build`（TypeScript を `esbuild` で自動バンドル）
3. `sam deploy --resolve-s3 --capabilities CAPABILITY_IAM`
4. DynamoDB へ初期マスタを冪等投入（`scripts/seed.mjs`）
5. 共通検証スクリプト（`../scripts/verify-api.sh`）で本番エンドポイントを自動疎通確認

カスタマイズ例：

```bash
STACK_NAME=serverless-redmine-dev AWS_REGION=ap-northeast-1 INITIAL_API_KEY="my-secret-key" ./deploy.sh
```

---

### Plan B: GitHub Actions + AWS OIDC（鍵レス・モダン GitOps デプロイ）

静的な `AWS_ACCESS_KEY_ID` / `AWS_SECRET_ACCESS_KEY` を一切発行せず、GitHub OIDC による短命トークンで `aws/**` 変更時のみ自動デプロイするモダン構成です。

1. **初回のみ CloudShell から OIDC IAM Role を作成:**
   ```bash
   aws cloudformation deploy \
     --template-file aws/oidc-github-role.yaml \
     --stack-name serverless-redmine-github-oidc \
     --capabilities CAPABILITY_NAMED_IAM \
     --region ap-northeast-1 \
     --parameter-overrides GitHubOrg=jTakasuRyuji GitHubRepo=serverless-redmine GitHubBranch=main
   ```
   *(すでに AWS アカウントに GitHub OIDC Provider がある場合は `CreateOidcProvider=false ExistingOidcProviderArn=arn:aws:iam::<ACCOUNT_ID>:oidc-provider/token.actions.githubusercontent.com` を追加)*

2. **出力された `DeployRoleArn` を GitHub Repository Secrets に登録:**
   - Secret 名: `AWS_DEPLOY_ROLE_ARN`
   - （任意）`REDMINE_INITIAL_API_KEY`: 初期 API キーをカスタマイズする場合

3. **`main` ブランチへ `aws/**` の変更をプッシュ**すると [`.github/workflows/deploy-aws.yml`](../.github/workflows/deploy-aws.yml) がテスト → `sam build` → `sam deploy` → シード投入 → ライブ疎通検証まで自動実行します。

---

### Plan C: AWS SAM Accelerate (`sam sync --watch`)（高速クラウド開発ループ）

開発中にコードを書き換えるたび、CloudFormation 全体を再実行せず Lambda コードのみ数秒でクラウドへ同期できます。

```bash
cd aws
npm run sam:sync
```

---

## ローカルテスト（AWS アカウント不要）

In-Memory リポジトリを使ったユニットテストおよびローカル HTTP サーバー検証が可能です。

```bash
cd aws
npm install
npm run typecheck
npm test

# ローカルサーバー起動（ポート 8788）
npm run dev:local
# 別ターミナルから共通検証スクリプトを実行
BASE_URL=http://127.0.0.1:8788 ./scripts/verify-api.sh
```

## リソース削除（後片付け）

```bash
sam delete --stack-name serverless-redmine --region ap-northeast-1
```
