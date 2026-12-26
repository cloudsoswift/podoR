#!/usr/bin/env bash
# Jenkins 배포 키의 SSH 강제 명령(authorized_keys 의 command=)으로 실행되는 진입 래퍼.
#
#   command="<이 파일 절대 경로> <deploy.sh 절대 경로>",restrict,from="<jenkins IP>" ssh-ed25519 ...
#
# - 저장소 밖(예: ~/.podor-deploy/)에 복사해서 쓴다. checkout 으로 검증 코드가 바뀌지 않게 하기 위해서다.
#   그래서 lib.sh 를 불러오지 않고 검사를 직접 한다. 이 파일을 고치면 서버에 다시 복사해야 한다.
# - 강제 명령은 클라이언트가 보낸 명령을 대체하므로, 요청은 SSH_ORIGINAL_COMMAND 로만 들어온다.
#   정확히 "deploy <40자리 소문자 SHA>" 일 때만 배포 스크립트를 실행한다. eval·셸 재해석은 하지 않는다.
set -euo pipefail

reject() {
  echo "거부: 허용되지 않은 명령" >&2
  exit 1
}

[ "$#" -eq 1 ] || reject
deploy_script=$1
request=${SSH_ORIGINAL_COMMAND-}

[[ "$request" =~ ^deploy\ ([0-9a-f]{40})$ ]] || reject
# bash 로 직접 실행한다: git 이 실행 비트를 잃어도(Windows 에서 커밋 등) 배포가 멈추지 않게.
exec /bin/bash "$deploy_script" "${BASH_REMATCH[1]}"
