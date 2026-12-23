# Serverless Redmine — Cloudflare Workers + D1 Edition

**Cloudflare Workers + Hono + D1 (SQLite)** で実装した Redmine REST API 互換バックエンドです。

## 特徴・技術的見どころ
- **エッジ RDBMS (SQLite / D1):** `INTEGER PRIMARY KEY AUTOINCREMENT` による自然なチケット連番 ID と、標準 SQL（`JOIN` / `WHERE` / `ORDER BY` / `LIMIT OFFSET`）をそのまま活用。
- **超低レイテンシ & ゼロコールドスタート:** Cloudflare グローバルエッジネットワーク上で V8 Isolate として動作し、VPS やコンテナ管理が不要。
- **ランニングコスト 0 円:** Cloudflare Free Plan（100,000 req/日、D1 5GB / 5M 行読込/日）の範囲内で個人〜小規模チーム運用を完全にカバー。

## ローカル開発・動作確認

```bash
cd cloudflare
npm install
npm run db:init:local
npm run dev
```

別ターミナルから全クラウド共通の互換性検証スクリプトを実行できます。

```bash
BASE_URL=http://127.0.0.1:8787 ./scripts/verify-api.sh
```

## 本番デプロイ手順

### 1. 手動デプロイ（Wrangler CLI）

1. Cloudflare アカウントへログインします。
   ```bash
   cd cloudflare
   npx wrangler login
   ```
2. 本番用 D1 データベースを作成し、出力された `database_id` を `wrangler.jsonc` に設定します。
   ```bash
   npx wrangler d1 create serverless-redmine-db
   ```
3. 本番 D1 にスキーマと初期マスタを適用します。
   ```bash
   npm run db:init:remote
   ```
   > **セキュリティ注意:** 初期データにはテスト用 API キー `test-api-key-12345` が含まれます。本番公開後は必ず強力なランダム文字列へ更新してください：
   > ```bash
   > npx wrangler d1 execute serverless-redmine-db --remote \
   >   --command "UPDATE users SET api_key = '<YOUR_STRONG_API_KEY>' WHERE id = 1;"
   > ```
4. Workers へデプロイします。
   ```bash
   npm run deploy
   ```

### 2. GitHub Actions 自動デプロイ

[`.github/workflows/deploy-cloudflare.yml`](../.github/workflows/deploy-cloudflare.yml) により、`cloudflare/**` の変更を `main` へプッシュすると自動で D1 マイグレーション＆Workers デプロイが実行されます。  
GitHub Repository Secrets に以下 2 つを登録してください：
- `CLOUDFLARE_API_TOKEN`（Workers Scripts 編集 + D1 編集権限を持つ API トークン）
- `CLOUDFLARE_ACCOUNT_ID`（Cloudflare ダッシュボードのアカウント ID）
