# Serverless Redmine — Static PWA Frontend (`frontend/`)

ビルド不要の **純粋な静的 Web アプリ（PWA）** です。Cloudflare Pages・Amazon S3 + CloudFront・GitHub Pages のいずれにもそのまま配置して月額 0 円でホストでき、バックエンドの **Cloudflare 版 / AWS 版をブラウザ上から切り替えて操作**できます。

## 主な機能
- **マルチクラウド接続切替:** 接続設定モーダルから Base URL（Cloudflare / AWS / ローカル）を切り替え可能
- **Redmine 3 方式認証の切り替えテスト:**
  - `X-Redmine-API-Key` ヘッダ
  - `?key=` クエリパラメータ
  - `Authorization: Basic`
- **チケット CRUD & 絞り込み:** プロジェクト / ステータス / トラッカー / 優先度フィルタ、ソート、ページネーション、新規作成・編集・削除
- **PWA 対応:** `manifest.webmanifest` + `sw.js`（App Shell キャッシュ、API リクエストは常に最新をネットワーク取得）

## ローカル起動方法

1. いずれかのバックエンドを起動します（例: AWS ローカル版ポート `8788` または Cloudflare ローカル版ポート `8787`）。
   ```bash
   # AWS ローカル版
   cd aws && npm run dev:local

   # または Cloudflare ローカル版
   cd cloudflare && npm run dev
   ```
2. 別ターミナルで `frontend/` を静的配信します。
   ```bash
   python3 -m http.server 8080 --directory frontend
   ```
3. ブラウザで `http://127.0.0.1:8080` を開きます。
