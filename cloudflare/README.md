# Serverless Redmine — Cloudflare Workers + D1 Edition

**Cloudflare Workers + Hono + D1 (SQLite)** で実装した Redmine REST API 互換バックエンドです。

## 特徴
- **RDBMS (SQLite / D1):** `INTEGER PRIMARY KEY AUTOINCREMENT` による自然な連番 ID と標準 SQL (`JOIN` / `WHERE` / `ORDER BY` / `LIMIT OFFSET`) をそのまま活用
- **エッジ実行:** Cloudflare グローバルネットワーク上でコールドスタートほぼゼロで動作
- **コスト:** 無料枠（100,000 req/日、D1 5GB）内で月額 0 円

## ローカル開発・動作確認

```bash
cd cloudflare
npm install
npm run db:init:local
npm run dev
```

別ターミナルから共通検証スクリプトを実行して互換性を確認できます。

```bash
BASE_URL=http://127.0.0.1:8787 ./scripts/verify-api.sh
```

## 本番デプロイ

```bash
cd cloudflare
npx wrangler login
npx wrangler d1 create serverless-redmine-db
# 出力された database_id を wrangler.jsonc に設定後:
npm run db:init:remote
npm run deploy
```

GitHub Actions による自動デプロイ設定は [`.github/workflows/deploy-cloudflare.yml`](../.github/workflows/deploy-cloudflare.yml) を参照してください。
