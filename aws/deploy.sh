#!/usr/bin/env bash
set -euo pipefail

# AWS CloudShell / Local one-shot deployment script for Serverless Redmine (AWS Edition)
#
# Usage:
#   ./deploy.sh
#   STACK_NAME=serverless-redmine-dev AWS_REGION=ap-northeast-1 ./deploy.sh
#   INITIAL_API_KEY="my-strong-secret-key" ./deploy.sh
#   SKIP_VERIFY=1 ./deploy.sh

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "${SCRIPT_DIR}/.." && pwd)"

STACK_NAME="${STACK_NAME:-serverless-redmine}"
AWS_REGION="${AWS_REGION:-${AWS_DEFAULT_REGION:-ap-northeast-1}}"
ENVIRONMENT="${ENVIRONMENT:-prod}"
LOG_RETENTION_DAYS="${LOG_RETENTION_DAYS:-14}"
INITIAL_API_KEY="${INITIAL_API_KEY:-test-api-key-12345}"
SKIP_VERIFY="${SKIP_VERIFY:-0}"

echo "============================================================"
echo " Serverless Redmine (AWS SAM Edition) - Deploy"
echo "------------------------------------------------------------"
echo " Stack  : ${STACK_NAME}"
echo " Region : ${AWS_REGION}"
echo " Env    : ${ENVIRONMENT}"
echo "============================================================"

for cmd in aws sam node npm; do
  if ! command -v "$cmd" >/dev/null 2>&1; then
    echo "ERROR: Required command '${cmd}' not found in PATH." >&2
    exit 1
  fi
done

echo ""
echo "[1/5] Checking AWS caller identity..."
aws sts get-caller-identity --region "${AWS_REGION}"

cd "${SCRIPT_DIR}"

echo ""
echo "[2/5] Installing Node.js dependencies..."
if [ -f package-lock.json ]; then
  npm ci
else
  npm install
fi

echo ""
echo "[3/5] Building AWS SAM application (esbuild + TypeScript)..."
sam build --template-file template.yaml

echo ""
echo "[4/5] Deploying CloudFormation stack via SAM..."
sam deploy \
  --stack-name "${STACK_NAME}" \
  --region "${AWS_REGION}" \
  --resolve-s3 \
  --capabilities CAPABILITY_IAM \
  --no-confirm-changeset \
  --no-fail-on-empty-changeset \
  --parameter-overrides "Environment=${ENVIRONMENT} LogRetentionDays=${LOG_RETENTION_DAYS}"

API_URL="$(aws cloudformation describe-stacks \
  --stack-name "${STACK_NAME}" \
  --region "${AWS_REGION}" \
  --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue" \
  --output text)"

TABLE_NAME="$(aws cloudformation describe-stacks \
  --stack-name "${STACK_NAME}" \
  --region "${AWS_REGION}" \
  --query "Stacks[0].Outputs[?OutputKey=='TableName'].OutputValue" \
  --output text)"

echo ""
echo "[5/5] Seeding DynamoDB initial master data (idempotent)..."
INITIAL_API_KEY="${INITIAL_API_KEY}" node scripts/seed.mjs "${TABLE_NAME}" "${AWS_REGION}"

echo ""
echo "============================================================"
echo " Deploy Complete!"
echo "------------------------------------------------------------"
echo " API URL    : ${API_URL}"
echo " DynamoDB   : ${TABLE_NAME}"
echo " Health     : curl ${API_URL}/"
echo " Test Auth  : curl -H 'X-Redmine-API-Key: ${INITIAL_API_KEY}' ${API_URL}/users/current.json"
echo " Teardown   : sam delete --stack-name ${STACK_NAME} --region ${AWS_REGION}"
echo "============================================================"

if [ "${SKIP_VERIFY}" != "1" ] && [ -x "${ROOT_DIR}/scripts/verify-api.sh" ]; then
  if command -v jq >/dev/null 2>&1; then
    echo ""
    echo "Running shared cross-cloud Redmine API compatibility checks..."
    BASE_URL="${API_URL}" API_KEY="${INITIAL_API_KEY}" "${ROOT_DIR}/scripts/verify-api.sh"
  else
    echo ""
    echo "Note: Install jq to run automated verification: BASE_URL=${API_URL} ${ROOT_DIR}/scripts/verify-api.sh"
  fi
fi
