#!/usr/bin/env bash
# deploy/test/*.test.sh 를 각각 실행한다. 하나라도 실패하면 1.
set -uo pipefail
dir=$(cd "$(dirname "$0")" && pwd)
status=0
for t in "$dir"/*.test.sh; do
  bash "$t" || status=1
done
exit "$status"
