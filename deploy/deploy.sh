#!/usr/bin/env bash
# main 의 커밋 하나를 이 서버에 배포한다. Jenkins 가 SSH 강제 명령(ssh-entry.sh)으로 부르거나, 사람이 직접 실행한다.
#
#   deploy/deploy.sh <40자리 SHA>
#
# 마지막으로 성공한 배포와 비교해 바뀐 서비스만 다시 빌드하고, 새 마이그레이션이 있으면 먼저 DB 를 백업한다.
# 모든 단계가 끝났을 때만 성공으로 기록하므로, 실패한 배포의 변경은 다음 배포에 다시 포함된다.
#
# 환경변수(기본값):
#   PODOR_DEPLOY_STATE=~/.podor-deploy   last-success(마지막 성공 SHA), deploy.lock
#   PODOR_BACKUP_DIR=~/podor-backups     마이그레이션 전 pg_dump 파일
#   PODOR_HEALTH_INTERVAL=5, PODOR_SPRING_TIMEOUT=180, PODOR_NEXT_TIMEOUT=60   헬스 체크(초)
#
# 다시 실행: 대상 커밋을 체크아웃한 뒤 그 커밋의 deploy.sh 로 처음부터 다시 실행한다. 그래서 배포 스크립트나
# 판단 규칙(lib.sh)을 바꾼 커밋도 그 배포부터 새 스크립트로 배포된다. 단, 이 기능을 넣은 커밋 자신은 옛 스크립트가
# 배포하므로 그다음 배포부터 적용된다.
# 옛 스크립트가 새 스크립트를 부르므로 아래 세 가지는 버전이 바뀌어도 유지해야 한다.
#   1. 다시 실행 표시: 환경변수 PODOR_DEPLOY_REEXEC=1
#   2. 인자: 40자리 SHA 하나
#   3. 잠금: 9번 파일 디스크립터로 물려준다(다시 실행된 쪽은 잠금 파일을 다시 열지 않음)
set -euo pipefail

say()  { printf '==> %s\n' "$*"; }
fail() { printf '실패: %s\n' "$*" >&2; exit 1; }

# 백업: pg_dump 가 실패했거나, 파일이 비었거나, pg_restore 가 읽지 못하면 중단한다(spring 을 건드리기 전).
# 덤프에는 회원 정보가 들어 있으므로 폴더는 700, 파일은 600 으로 배포 계정만 읽게 한다.
# 실패한 덤프는 지우고, pg_restore 확인만 실패한 파일은 조사용으로 남긴다.
backup_db() {
  local sha=$1 dir file old_umask
  dir=${PODOR_BACKUP_DIR:-$HOME/podor-backups}
  mkdir -p "$dir"
  chmod 700 "$dir"
  file="$dir/podor_$(date +%Y%m%d_%H%M%S)_${sha:0:7}.dump"
  say "DB 백업: $file"
  old_umask=$(umask)
  umask 077
  docker exec home-postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > "$file" \
    || { umask "$old_umask"; rm -f "$file"; fail "pg_dump 실패"; }
  umask "$old_umask"
  [ -s "$file" ] || { rm -f "$file"; fail "백업 파일이 비어 있음"; }
  docker exec -i home-postgres pg_restore --list < "$file" > /dev/null \
    || fail "백업 파일을 pg_restore 가 읽지 못함: $file"
}

# wait_healthy <컨테이너> <제한 초> <확인 명령...>
# 확인 명령이 성공할 때까지 반복한다. 그 사이 컨테이너가 재시작하면(RestartCount 증가) 바로 실패.
wait_healthy() {
  local container=$1 timeout=$2; shift 2
  local interval=${PODOR_HEALTH_INTERVAL:-5} start restarts now
  start=$SECONDS
  restarts=$(docker inspect -f '{{.RestartCount}}' "$container")
  while true; do
    now=$(docker inspect -f '{{.RestartCount}}' "$container")
    [ "$now" -gt "$restarts" ] && fail "$container 가 재시작을 반복함(RestartCount $restarts → $now)"
    if "$@"; then return 0; fi
    [ $((SECONDS - start)) -ge "$timeout" ] && fail "$container 헬스 체크 시간 초과(${timeout}초)"
    sleep "$interval"
  done
}

spring_up() {
  local out
  out=$(docker exec home-nginx curl -fsS --max-time 5 http://spring:8080/api/actuator/health 2>/dev/null) || return 1
  [[ "$out" == *'"status":"UP"'* ]]
}
next_up() {
  docker exec home-nginx curl -fsS -o /dev/null --max-time 5 http://next:3000/ 2>/dev/null
}
# nginx 를 거친 요청(설정이 깨져 nginx 가 못 뜨면 실패)
nginx_up() {
  docker exec home-nginx curl -fsSk -o /dev/null --max-time 5 https://localhost/ 2>/dev/null
}

main() {
  local sha=${1-} repo state last actions builds=() action svc backup=0
  repo=$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)
  # shellcheck source=deploy/lib.sh
  source "$repo/deploy/lib.sh"

  [ "$#" -eq 1 ] && is_valid_sha "$sha" || fail "사용법: deploy.sh <40자리 소문자 SHA>"

  state=${PODOR_DEPLOY_STATE:-$HOME/.podor-deploy}
  mkdir -p "$state"
  if [ "${PODOR_DEPLOY_REEXEC-}" = 1 ]; then
    # 물려받은 잠금을 그대로 쓴다. 다시 열면 그 사이 잠금이 풀리는 틈이 생긴다.
    { : >&9; } 2>/dev/null || fail "잠금 없이 다시 실행됨"
  else
    exec 9>"$state/deploy.lock"
  fi
  flock -n 9 || fail "다른 배포가 진행 중"

  last=$(cat "$state/last-success" 2>/dev/null || true)
  if [ -n "$last" ] && ! is_valid_sha "$last"; then fail "기록 파일이 손상됨: $state/last-success"; fi
  if [ "$sha" == "$last" ]; then say "이미 배포된 커밋: $sha"; exit 0; fi

  cd "$repo"
  say "작업 트리 확인"
  [ -z "$(git status --porcelain --untracked-files=no)" ] || fail "서버 작업 트리에 수정된 파일이 있음(git status 확인)"

  say "git fetch"
  git fetch --quiet origin
  git merge-base --is-ancestor "$sha" origin/main 2>/dev/null || fail "origin/main 에 없는 커밋: $sha"
  if [ -n "$last" ]; then
    git merge-base --is-ancestor "$last" "$sha" || fail "마지막 성공 배포($last)보다 과거이거나 갈라진 커밋. 되돌리기는 수동 절차로"
  fi

  say "checkout $sha"
  git checkout --quiet --detach "$sha"
  git submodule update --init --quiet
  if [ "${PODOR_DEPLOY_REEXEC-}" != 1 ]; then
    say "체크아웃한 배포 스크립트로 다시 실행"
    PODOR_DEPLOY_REEXEC=1 exec /bin/bash "$repo/deploy/deploy.sh" "$sha"
  fi

  if [ -n "$last" ]; then
    # --no-renames: 이동은 "삭제 + 추가" 로 봐야 원래 경로의 서비스와 새 마이그레이션을 놓치지 않는다.
    actions=$(git -c core.quotePath=false diff --no-renames --name-only "$last" "$sha" | plan_actions)
    if git -c core.quotePath=false diff --no-renames --name-status "$last" "$sha" | needs_backup; then backup=1; fi
  else
    say "첫 배포: 전체 배포"
    actions=$(printf '%s\n' $ALL_ACTIONS)
    backup=1
  fi

  if [ -z "$actions" ] && [ "$backup" -eq 0 ]; then
    say "컨테이너 변경 없음"
  else
    say "할 일: $(echo $actions)"
    [ "$backup" -eq 1 ] && backup_db "$sha"

    for action in $actions; do
      case "$action" in build:*) builds+=("${action#build:}") ;; esac
    done
    if [ "${#builds[@]}" -gt 0 ]; then
      say "빌드·재시작: ${builds[*]}"
      docker compose up -d --build "${builds[@]}"
    fi
    if [[ " $(echo $actions) " == *" up:compose "* ]]; then
      local services=()
      while IFS= read -r svc; do [ "$svc" != "jenkins" ] && services+=("$svc"); done \
        < <(docker compose config --services)
      say "compose 설정 반영(jenkins 제외)"
      docker compose up -d "${services[@]}"
    fi
    if [[ " $(echo $actions) " == *" restart:nginx "* ]]; then
      say "nginx 재시작"
      docker compose restart nginx
    fi

    # 다시 만든 컨테이너를 확인한다. compose 설정이 바뀌었으면 어느 컨테이너든 다시 만들어졌을 수 있어 모두 확인.
    local check=" ${builds[*]-} "
    [[ " $(echo $actions) " == *" up:compose "* ]] && check+=" spring next nginx "
    [[ " $(echo $actions) " == *" restart:nginx "* ]] && check+=" nginx "
    if [[ "$check" == *" spring "* ]]; then say "spring 헬스 체크"; wait_healthy home-spring "${PODOR_SPRING_TIMEOUT:-180}" spring_up; fi
    if [[ "$check" == *" next "* ]];   then say "next 헬스 체크";   wait_healthy home-next "${PODOR_NEXT_TIMEOUT:-60}" next_up; fi
    if [[ "$check" == *" nginx "* ]];  then say "nginx 확인";       wait_healthy home-nginx "${PODOR_NEXT_TIMEOUT:-60}" nginx_up; fi
  fi

  printf '%s\n' "$sha" > "$state/last-success.tmp"
  mv "$state/last-success.tmp" "$state/last-success"
  say "배포 완료: $sha"
}

main "$@"
