# Agent Guidelines (`serverless-redmine`)

このリポジトリで開発・構成変更を行う AI エージェントおよびコントリビューターは、以下のルールに従ってください。

## 1. Change Request の GitHub Issues 管理（必須）

すべての機能追加・仕様変更・IaC 変更・リファクタリング・バグ修正は、**変更理由（Why）を追跡可能にするため GitHub Issue（Change Request）として記録する**こと。

1. **変更着手前（または変更完了時）に GitHub Issue を起票する**
   - タイトル形式: `[CR] <変更内容の要約>`
   - ラベル: `change-request` を必須とし、対象クラウドに応じて `cloud:cloudflare` / `cloud:aws` / `cloud:oci` / `cloud:azure` / `cloud:gcp` を付与する。
   - 本文には必ず以下を含める：
     - **変更理由（Why）**: なぜこの変更を行うのか（背景・意図・学習目的）
     - **対象範囲（Scope）**: 影響するディレクトリ・クラウド
     - **変更内容（What）**: 具体的な実施事項
     - **受け入れ条件（Acceptance Criteria）**: テストや疎通確認の基準
2. **コミットおよび PR に Issue 番号を紐づける**
   - コミットメッセージ末尾または PR 本文に `Closes #<issue_number>`（部分対応の場合は `Refs #<issue_number>`）を記載する。
   - Issue に記録した変更理由と実装内容が 1 対 1 で辿れる状態を維持する。

## 2. マルチクラウド互換性の維持

- Redmine REST API の挙動を変更する場合は、原則として全クラウド実装（`cloudflare/`, `aws/`, および将来追加される `oracle/`, `azure/`, `gcp/`）の互換性を保ち、共通検証スクリプト `scripts/verify-api.sh` を更新・実行して確認すること。
