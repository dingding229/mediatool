#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
mkdir -p web/src/api/generated
npx --yes openapi-typescript@7.6.1 api/openapi.yaml -o web/src/api/generated/schema.d.ts
echo "Generated web/src/api/generated/schema.d.ts from api/openapi.yaml"
