#!/usr/bin/env bash
set -euo pipefail

# Shared Cross-Cloud Redmine API Compatibility Verification Suite
# Works identically against Cloudflare, AWS, and future OCI / Azure / GCP deployments.
#
# Usage:
#   BASE_URL=http://127.0.0.1:8787 ./scripts/verify-api.sh
#   BASE_URL=https://xxxx.execute-api.ap-northeast-1.amazonaws.com API_KEY=test-api-key-12345 ./scripts/verify-api.sh

BASE="${BASE_URL:-http://127.0.0.1:8787}"
BASE="${BASE%/}"
KEY="${API_KEY:-test-api-key-12345}"

TMP_DIR="$(mktemp -d)"
trap 'rm -rf "${TMP_DIR}"' EXIT

echo "Verifying Redmine API compatibility against: ${BASE}"

echo "[1/15] Health check (GET /)"
curl -sf "${BASE}/" | jq -e '.status == "ok" and .service == "serverless-redmine"' >/dev/null

echo "[2/15] Reject unauthenticated request (401)"
CODE=$(curl -s -o /dev/null -w "%{http_code}" "${BASE}/users/current.json")
test "${CODE}" -eq 401

echo "[3/15] Reject invalid API key (401)"
CODE=$(curl -s -o /dev/null -w "%{http_code}" -H "X-Redmine-API-Key: invalid-key" "${BASE}/users/current.json")
test "${CODE}" -eq 401

echo "[4/15] GET /users/current.json via X-Redmine-API-Key header + include"
curl -sf -H "X-Redmine-API-Key: ${KEY}" "${BASE}/users/current.json?include=memberships,groups" \
  | jq -e '.user.id == 1 and .user.login == "admin" and .user.admin == true and (.user.memberships | type == "array") and (.user.groups | type == "array")' >/dev/null

echo "[5/15] GET /projects.json via ?key= query parameter"
curl -sf "${BASE}/projects.json?key=${KEY}" \
  | jq -e '.total_count >= 1 and .projects[0].id == 1 and .projects[0].identifier == "sample"' >/dev/null

echo "[6/15] GET /trackers.json via HTTP Basic auth"
curl -sf -u "${KEY}:unused" "${BASE}/trackers.json" \
  | jq -e '(.trackers | length) >= 2 and .trackers[0].name == "タスク"' >/dev/null

echo "[7/15] GET /issue_statuses.json"
curl -sf -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issue_statuses.json" \
  | jq -e '(.issue_statuses | length) >= 3 and any(.issue_statuses[]; .id == 5 and .is_closed == true)' >/dev/null

echo "[8/15] GET /enumerations/issue_priorities.json"
curl -sf -H "X-Redmine-API-Key: ${KEY}" "${BASE}/enumerations/issue_priorities.json" \
  | jq -e '(.issue_priorities | length) >= 3 and any(.issue_priorities[]; .id == 2 and .is_default == true)' >/dev/null

echo "[9/15] GET /issues.json (project_id identifier filter)"
curl -sf -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issues.json?project_id=sample&limit=10&offset=0" \
  | jq -e '.total_count >= 1 and any(.issues[]; .id == 1 and (.subject | length > 0))' >/dev/null

echo "[10/15] POST /issues.json validation error (422)"
CODE=$(curl -s -o "${TMP_DIR}/err422.json" -w "%{http_code}" -X POST \
  -H "X-Redmine-API-Key: ${KEY}" \
  -H "Content-Type: application/json" \
  -d '{"issue":{"project_id":1}}' \
  "${BASE}/issues.json")
test "${CODE}" -eq 422
jq -e '.errors | length > 0' "${TMP_DIR}/err422.json" >/dev/null

echo "[11/15] POST /issues.json create new issue (201)"
curl -sf -X POST \
  -H "X-Redmine-API-Key: ${KEY}" \
  -H "Content-Type: application/json" \
  -d '{"issue":{"project_id":1,"tracker_id":2,"priority_id":3,"assigned_to_id":1,"subject":"マルチクラウド自動検証","description":"CRUDテスト","done_ratio":20}}' \
  "${BASE}/issues.json" > "${TMP_DIR}/created.json"

CREATED_ID=$(jq -r '.issue.id' "${TMP_DIR}/created.json")
jq -e '.issue.id > 1 and .issue.tracker.id == 2 and .issue.priority.id == 3 and .issue.assigned_to.id == 1 and .issue.done_ratio == 20' "${TMP_DIR}/created.json" >/dev/null

echo "[12/15] GET /issues/${CREATED_ID}.json with include=journals,attachments"
curl -sf -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issues/${CREATED_ID}.json?include=journals,attachments" \
  | jq -e ".issue.id == ${CREATED_ID} and (.issue.journals | type == \"array\") and (.issue.attachments | type == \"array\")" >/dev/null

echo "[13/15] PUT /issues/${CREATED_ID}.json update status to closed & clear assignee (204)"
CODE=$(curl -s -o /dev/null -w "%{http_code}" -X PUT \
  -H "X-Redmine-API-Key: ${KEY}" \
  -H "Content-Type: application/json" \
  -d '{"issue":{"status_id":5,"done_ratio":100,"assigned_to_id":""}}' \
  "${BASE}/issues/${CREATED_ID}.json")
test "${CODE}" -eq 204

echo "[14/15] Verify updated issue and status_id filters (open / closed / *)"
curl -sf -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issues/${CREATED_ID}.json" \
  | jq -e '.issue.status.id == 5 and .issue.status.is_closed == true and .issue.done_ratio == 100 and (.issue | has("assigned_to") | not)' >/dev/null
curl -sf -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issues.json?status_id=closed" \
  | jq -e "any(.issues[]; .id == ${CREATED_ID})" >/dev/null
curl -sf -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issues.json?status_id=*" \
  | jq -e "any(.issues[]; .id == ${CREATED_ID})" >/dev/null

echo "[15/15] DELETE /issues/${CREATED_ID}.json (204) and confirm 404"
CODE=$(curl -s -o /dev/null -w "%{http_code}" -X DELETE \
  -H "X-Redmine-API-Key: ${KEY}" \
  "${BASE}/issues/${CREATED_ID}.json")
test "${CODE}" -eq 204

CODE=$(curl -s -o /dev/null -w "%{http_code}" -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issues/${CREATED_ID}.json")
test "${CODE}" -eq 404

echo "SUCCESS: All 15 cross-cloud Redmine API compatibility checks passed!"
