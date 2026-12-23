#!/usr/bin/env bash
set -euo pipefail

# Shared Cross-Cloud Redmine API Compatibility & Coverage Verification Suite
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

echo "Verifying Redmine API coverage against: ${BASE}"

echo "[1/22] Health check (GET /)"
curl -sf "${BASE}/" | jq -e '.status == "ok" and .service == "serverless-redmine"' >/dev/null

echo "[2/22] Reject unauthenticated request (401 + WWW-Authenticate)"
HDR=$(curl -s -D - -o /dev/null "${BASE}/users/current.json")
echo "${HDR}" | grep -q "401"
echo "${HDR}" | grep -qi "WWW-Authenticate: Basic"

echo "[3/22] Reject invalid API key (401)"
CODE=$(curl -s -o /dev/null -w "%{http_code}" -H "X-Redmine-API-Key: invalid-key" "${BASE}/users/current.json")
test "${CODE}" -eq 401

echo "[4/22] Reject invalid Basic Auth header (401)"
CODE=$(curl -s -o /dev/null -w "%{http_code}" -H "Authorization: Basic !!!invalid!!!" "${BASE}/users/current.json")
test "${CODE}" -eq 401

echo "[5/22] GET /users/current.json via X-Redmine-API-Key header + include=memberships,groups"
curl -sf -H "X-Redmine-API-Key: ${KEY}" "${BASE}/users/current.json?include=memberships,groups" \
  | jq -e '.user.id == 1 and .user.login == "admin" and .user.admin == true and (.user.memberships | type == "array") and (.user.groups | type == "array")' >/dev/null

echo "[6/22] GET /projects.json via ?key= query parameter (pagination wrapper)"
curl -sf "${BASE}/projects.json?key=${KEY}&limit=10&offset=0" \
  | jq -e '.total_count >= 1 and .limit == 10 and .offset == 0 and .projects[0].id == 1 and .projects[0].identifier == "sample"' >/dev/null

echo "[7/22] GET /trackers.json via HTTP Basic auth (default_status included)"
curl -sf -u "${KEY}:unused" "${BASE}/trackers.json" \
  | jq -e '(.trackers | length) >= 2 and .trackers[0].name == "タスク" and (.trackers[0].default_status.id | type == "number")' >/dev/null

echo "[8/22] GET /issue_statuses.json (is_closed boolean)"
curl -sf -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issue_statuses.json" \
  | jq -e '(.issue_statuses | length) >= 3 and any(.issue_statuses[]; .id == 5 and .is_closed == true)' >/dev/null

echo "[9/22] GET /enumerations/issue_priorities.json (is_default boolean)"
curl -sf -H "X-Redmine-API-Key: ${KEY}" "${BASE}/enumerations/issue_priorities.json" \
  | jq -e '(.issue_priorities | length) >= 3 and any(.issue_priorities[]; .id == 2 and .is_default == true)' >/dev/null

echo "[10/22] GET /issues.json (project_id identifier filter + ISO8601 Z timestamp)"
curl -sf -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issues.json?project_id=sample&limit=10&offset=0" \
  | jq -e '.total_count >= 1 and any(.issues[]; .id == 1 and (.created_on | test("Z$")))' >/dev/null

echo "[11/22] POST /issues.json malformed JSON (400)"
CODE=$(curl -s -o /dev/null -w "%{http_code}" -X POST \
  -H "X-Redmine-API-Key: ${KEY}" \
  -H "Content-Type: application/json" \
  -d '{invalid-json' \
  "${BASE}/issues.json")
test "${CODE}" -eq 400

echo "[12/22] POST /issues.json validation error (422 {errors:[...]})"
CODE=$(curl -s -o "${TMP_DIR}/err422.json" -w "%{http_code}" -X POST \
  -H "X-Redmine-API-Key: ${KEY}" \
  -H "Content-Type: application/json" \
  -d '{"issue":{"project_id":1}}' \
  "${BASE}/issues.json")
test "${CODE}" -eq 422
jq -e '.errors | length > 0' "${TMP_DIR}/err422.json" >/dev/null

echo "[13/22] POST /issues.json invalid done_ratio > 100 (422)"
CODE=$(curl -s -o /dev/null -w "%{http_code}" -X POST \
  -H "X-Redmine-API-Key: ${KEY}" \
  -H "Content-Type: application/json" \
  -d '{"issue":{"project_id":1,"subject":"invalid ratio","done_ratio":150}}' \
  "${BASE}/issues.json")
test "${CODE}" -eq 422

echo "[14/22] POST /issues.json create new issue with defaults (201)"
curl -sf -X POST \
  -H "X-Redmine-API-Key: ${KEY}" \
  -H "Content-Type: application/json" \
  -d '{"issue":{"project_id":1,"subject":"デフォルト補完テスト"}}' \
  "${BASE}/issues.json" > "${TMP_DIR}/created_default.json"
DEFAULT_ID=$(jq -r '.issue.id' "${TMP_DIR}/created_default.json")
jq -e '.issue.tracker.id == 1 and .issue.status.id == 1 and .issue.priority.id == 2 and .issue.done_ratio == 0' "${TMP_DIR}/created_default.json" >/dev/null

echo "[15/22] POST /issues.json create new issue with explicit fields (201)"
curl -sf -X POST \
  -H "X-Redmine-API-Key: ${KEY}" \
  -H "Content-Type: application/json" \
  -d '{"issue":{"project_id":1,"tracker_id":2,"priority_id":3,"assigned_to_id":1,"subject":"マルチクラウド自動検証","description":"CRUDテスト","done_ratio":20}}' \
  "${BASE}/issues.json" > "${TMP_DIR}/created.json"

CREATED_ID=$(jq -r '.issue.id' "${TMP_DIR}/created.json")
jq -e '.issue.id > 1 and .issue.tracker.id == 2 and .issue.priority.id == 3 and .issue.assigned_to.id == 1 and .issue.done_ratio == 20' "${TMP_DIR}/created.json" >/dev/null

echo "[16/22] GET /issues.json filters (tracker_id, priority_id, assigned_to_id=me, author_id=me, sort=id:asc)"
curl -sf -H "X-Redmine-API-Key: ${KEY}" \
  "${BASE}/issues.json?tracker_id=2&priority_id=3&assigned_to_id=me&author_id=me&sort=id:asc" \
  | jq -e ".total_count >= 1 and any(.issues[]; .id == ${CREATED_ID})" >/dev/null

echo "[17/22] GET /issues/${CREATED_ID}.json with include=journals,attachments"
curl -sf -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issues/${CREATED_ID}.json?include=journals,attachments" \
  | jq -e ".issue.id == ${CREATED_ID} and (.issue.journals | type == \"array\") and (.issue.attachments | type == \"array\")" >/dev/null

echo "[18/22] GET /issues/999999.json non-existent ID (404)"
CODE=$(curl -s -o /dev/null -w "%{http_code}" -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issues/999999.json")
test "${CODE}" -eq 404

echo "[19/22] PUT /issues/${CREATED_ID}.json update status to closed & clear assignee (204)"
CODE=$(curl -s -o /dev/null -w "%{http_code}" -X PUT \
  -H "X-Redmine-API-Key: ${KEY}" \
  -H "Content-Type: application/json" \
  -d '{"issue":{"status_id":5,"done_ratio":100,"assigned_to_id":""}}' \
  "${BASE}/issues/${CREATED_ID}.json")
test "${CODE}" -eq 204

echo "[20/22] Verify updated issue and status_id filters (open / closed / *)"
curl -sf -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issues/${CREATED_ID}.json" \
  | jq -e '.issue.status.id == 5 and .issue.status.is_closed == true and .issue.done_ratio == 100 and (.issue | has("assigned_to") | not)' >/dev/null
curl -sf -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issues.json?status_id=closed" \
  | jq -e "any(.issues[]; .id == ${CREATED_ID})" >/dev/null
curl -sf -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issues.json?status_id=*" \
  | jq -e "any(.issues[]; .id == ${CREATED_ID})" >/dev/null

echo "[21/22] DELETE /issues/${CREATED_ID}.json & cleanup (204) and confirm 404"
CODE=$(curl -s -o /dev/null -w "%{http_code}" -X DELETE -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issues/${CREATED_ID}.json")
test "${CODE}" -eq 204
CODE=$(curl -s -o /dev/null -w "%{http_code}" -X DELETE -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issues/${DEFAULT_ID}.json")
test "${CODE}" -eq 204
CODE=$(curl -s -o /dev/null -w "%{http_code}" -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issues/${CREATED_ID}.json")
test "${CODE}" -eq 404

echo "[22/22] DELETE /issues/999999.json non-existent ID (404)"
CODE=$(curl -s -o /dev/null -w "%{http_code}" -X DELETE -H "X-Redmine-API-Key: ${KEY}" "${BASE}/issues/999999.json")
test "${CODE}" -eq 404

echo "SUCCESS: All 22 cross-cloud Redmine API coverage checks passed!"
