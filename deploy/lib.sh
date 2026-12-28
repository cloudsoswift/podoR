#!/usr/bin/env bash
# 배포 판단 로직. deploy.sh 와 테스트가 source 해서 쓴다(직접 실행하지 않음).

# 전체 배포 시 할 일(정렬된 순서). 첫 배포·모르는 경로가 섞인 배포에 쓴다.
ALL_ACTIONS="build:mediamtx build:next build:spring restart:nginx up:compose"

MIGRATION_DIR="backend/src/main/resources/db/migration"

# is_valid_sha <문자열> — 정확히 40자리 소문자 16진수면 0
is_valid_sha() {
  [[ "${1-}" =~ ^[0-9a-f]{40}$ ]]
}

# plan_actions — stdin: `git diff --name-only` 출력(한 줄에 경로 하나)
# stdout: 할 일 토큰(정렬·중복 제거, 한 줄에 하나). 빈 출력이면 컨테이너 변경 없음.
# 알려진 경로만 부분 배포하고, 모르는 경로가 하나라도 있으면 전체 배포.
plan_actions() {
  local path actions="" unknown=0
  while IFS= read -r path || [ -n "$path" ]; do
    [ -z "$path" ] && continue
    case "$path" in
      backend/*)                     actions+="build:spring"$'\n' ;;
      frontend/*)                    actions+="build:next"$'\n' ;;
      infra/mediamtx/*)              actions+="build:mediamtx"$'\n' ;;
      nginx.conf)                    actions+="restart:nginx"$'\n' ;;
      docker-compose.yml)            actions+="up:compose"$'\n' ;;
      # 컨테이너와 무관한 경로(명시 목록)
      docs/*|*.md|.github/*|Jenkinsfile|deploy/*|.gitignore|.gitattributes|.env.example) ;;
      *)                             unknown=1 ;;
    esac
  done
  if [ "$unknown" -eq 1 ]; then
    printf '%s\n' $ALL_ACTIONS
    return 0
  fi
  [ -n "$actions" ] && printf '%s' "$actions" | LC_ALL=C sort -u
  return 0
}

# needs_backup — stdin: `git diff --name-status` 출력
# 마이그레이션 폴더에 "추가(A)"된 파일이 하나라도 있으면 0. 수정·삭제·이름 변경은 대상 아님.
needs_backup() {
  local status path
  while IFS=$'\t' read -r status path _ || [ -n "$status" ]; do
    if [ "$status" == "A" ]; then
      case "$path" in
        "$MIGRATION_DIR"/*) return 0 ;;
      esac
    fi
  done
  return 1
}
