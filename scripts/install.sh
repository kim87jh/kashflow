#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
node -e 'if(process.version!=="v24.19.0"){console.error("Node.js 24.19.0이 필요합니다.");process.exit(1)}'
if [[ "$(npm --version)" != '11.9.0' ]]; then
  echo 'npm 11.9.0이 필요합니다.' >&2
  exit 1
fi
npm ci --cache .cache/npm --no-audit
if [[ -x /usr/bin/chromium ]]; then
  echo '시스템 Chromium을 사용합니다. Playwright 설정에서 이 경로를 선택합니다.'
else
  PLAYWRIGHT_BROWSERS_PATH=.cache/playwright node node_modules/@playwright/test/cli.js install chromium
fi
