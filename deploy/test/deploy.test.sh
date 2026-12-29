#!/usr/bin/env bash
# deploy.sh 시나리오 테스트. 임시 git 저장소(bare origin + 개발용 clone + 서버용 clone)와 가짜 docker 를 쓴다.
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
source "$here/assert.sh"

export GIT_AUTHOR_NAME=t GIT_AUTHOR_EMAIL=t@t GIT_COMMITTER_NAME=t GIT_COMMITTER_EMAIL=t@t
export PODOR_HEALTH_INTERVAL=0 PODOR_SPRING_TIMEOUT=1 PODOR_NEXT_TIMEOUT=1
MIG=backend/src/main/resources/db/migration

root=$(mktemp -d)
trap 'rm -rf "$root"' EXIT

# setup — 새 저장소 세트를 만들고 BASE(첫 커밋)를 남긴다
setup() {
  T=$(mktemp -d "$root/case.XXXX")
  git init -q --bare -b main "$T/origin.git"
  git clone -q "$T/origin.git" "$T/dev" 2>/dev/null
  mkdir -p "$T/dev/deploy" "$T/dev/backend" "$T/dev/frontend" "$T/dev/docs"
  cp "$here/../lib.sh" "$here/../deploy.sh" "$T/dev/deploy/"
  echo a > "$T/dev/backend/a.java"; echo a > "$T/dev/frontend/a.ts"; echo a > "$T/dev/docs/a.md"
  git -C "$T/dev" add -A && git -C "$T/dev" commit -qm base && git -C "$T/dev" push -q origin main
  BASE=$(git -C "$T/dev" rev-parse HEAD)
  git clone -q "$T/origin.git" "$T/server"
  bin="$T/bin"; mkdir -p "$bin"; cp "$here/fake-docker" "$bin/docker"; chmod +x "$bin/docker"
  export PATH="$bin:$ORIG_PATH"
  export PODOR_DEPLOY_STATE="$T/state" PODOR_BACKUP_DIR="$T/backups" FAKE_DOCKER_LOG="$T/docker.log"
  unset FAKE_PG_DUMP FAKE_PG_RESTORE_LIST FAKE_HEALTH FAKE_RESTART_GROW
  : > "$FAKE_DOCKER_LOG"
}
ORIG_PATH=$PATH

# change <경로...> — dev 에서 파일을 바꿔 push 하고 새 SHA 를 출력
change() {
  local p
  for p in "$@"; do mkdir -p "$T/dev/$(dirname "$p")"; echo "$RANDOM$RANDOM" >> "$T/dev/$p"; done
  git -C "$T/dev" add -A && git -C "$T/dev" commit -qm change && git -C "$T/dev" push -q origin main
  git -C "$T/dev" rev-parse HEAD
}

# push_dev — dev 에서 직접 바꾼 내용을 커밋·push 하고 새 SHA 를 출력
push_dev() {
  git -C "$T/dev" add -A && git -C "$T/dev" commit -qm change && git -C "$T/dev" push -q origin main
  git -C "$T/dev" rev-parse HEAD
}
# add_line <줄> — dev 의 deploy.sh 에서 첫 `set -euo pipefail` 바로 뒤에 줄을 넣는다
add_line() { sed -i "0,/^set -euo pipefail\$/s//&\n$1/" "$T/dev/deploy/deploy.sh"; }

# deploy <sha> — 서버 clone 의 deploy.sh 실행, 종료 코드를 CODE 에, 출력을 OUT 에
deploy() {
  OUT=$(bash "$T/server/deploy/deploy.sh" "$1" 2>&1); CODE=$?
}
# deployed — 첫 배포를 끝내고 로그를 비운다(마지막 성공 = BASE)
deployed() { deploy "$BASE"; : > "$FAKE_DOCKER_LOG"; }
last() { cat "$PODOR_DEPLOY_STATE/last-success" 2>/dev/null; }
log() { cat "$FAKE_DOCKER_LOG"; }
has() { grep -qF -- "$1" "$FAKE_DOCKER_LOG"; }
line_of() { grep -nF -- "$1" "$FAKE_DOCKER_LOG" | head -1 | cut -d: -f1; }

# 1. 잘못된 SHA
setup; deploy "not-a-sha"
assert_eq 1 "$CODE" "1. 잘못된 SHA → 1"; assert_eq "" "$(log)" "1. docker 호출 없음"

# 2. 작업 트리에 추적 파일 수정
setup; echo dirty >> "$T/server/backend/a.java"; deploy "$BASE"
assert_eq 1 "$CODE" "2. 작업 트리 수정 → 1"; assert_eq "" "$(log)" "2. docker 호출 없음"

# 3. origin/main 에 없는 커밋
setup; git -C "$T/dev" checkout -qb side; echo x > "$T/dev/side.txt"; git -C "$T/dev" add -A; git -C "$T/dev" commit -qm side
git -C "$T/dev" push -q origin side; side=$(git -C "$T/dev" rev-parse HEAD); git -C "$T/dev" checkout -q main
deploy "$side"
assert_eq 1 "$CODE" "3. main 에 없는 커밋 → 1"; assert_eq "" "$(log)" "3. docker 호출 없음"

# 4. 마지막 성공보다 과거
setup; new=$(change frontend/a.ts); deploy "$new"; : > "$FAKE_DOCKER_LOG"; deploy "$BASE"
assert_eq 1 "$CODE" "4. 과거 커밋 → 1"; assert_eq "$new" "$(last)" "4. 기록 그대로"

# 5. 같은 SHA
setup; deployed; deploy "$BASE"
assert_eq 0 "$CODE" "5. 같은 SHA → 0"; assert_eq "" "$(log)" "5. docker 호출 없음"
assert_fail "5. 다시 실행 안 함" grep -q "다시 실행" <<<"$OUT"

# 6. 첫 배포 → 전체
setup; deploy "$BASE"
assert_eq 0 "$CODE" "6. 첫 배포 → 0"; assert_eq "$BASE" "$(last)" "6. 기록됨"
for s in "pg_dump" "compose up -d --build mediamtx next spring" "compose restart nginx"; do
  assert_ok "6. $s 실행" has "$s"; done
assert_ok "6. compose up(jenkins 제외)" has "compose up -d postgres redis spring mediamtx next nginx"
assert_fail "6. jenkins 는 건드리지 않음" grep -qE 'up -d.*jenkins|restart.*jenkins' "$FAKE_DOCKER_LOG"
assert_ok "6. 백업이 빌드보다 먼저" test "$(line_of pg_dump)" -lt "$(line_of "--build")"
assert_eq 1 "$(ls "$PODOR_BACKUP_DIR" | wc -l | tr -d ' ')" "6. 백업 파일 1개"

# 7. docs 만
setup; deployed; new=$(change docs/b.md); deploy "$new"
assert_eq 0 "$CODE" "7. docs 만 → 0"; assert_eq "" "$(log)" "7. docker 호출 없음"; assert_eq "$new" "$(last)" "7. 기록 갱신"

# 8. frontend 만
setup; deployed; new=$(change frontend/a.ts); deploy "$new"
assert_eq 0 "$CODE" "8. frontend → 0"
assert_ok   "8. next 만 빌드" has "compose up -d --build next"
assert_fail "8. spring 빌드 안 함" has "spring"
assert_ok   "8. next 헬스 체크" has "http://next:3000/"
assert_fail "8. 백업 안 함" has "pg_dump"

# 9. 마이그레이션 추가 + backend
setup; deployed; new=$(change "$MIG/V7__x.sql" backend/a.java); deploy "$new"
assert_eq 0 "$CODE" "9. 마이그레이션 → 0"
assert_ok "9. 백업 후 spring 빌드" test "$(line_of pg_dump)" -lt "$(line_of 'compose up -d --build spring')"
assert_ok "9. spring 헬스 체크" has "http://spring:8080/api/actuator/health"

# 10. 빈 백업
setup; deployed; new=$(change "$MIG/V7__x.sql"); export FAKE_PG_DUMP=empty; deploy "$new"
assert_eq 1 "$CODE" "10. 빈 백업 → 1"; assert_fail "10. 빌드 안 함" has "--build"; assert_eq "$BASE" "$(last)" "10. 기록 그대로"
assert_eq 0 "$(ls "$PODOR_BACKUP_DIR" | grep -c "_${new:0:7}\.dump$")" "10. 빈 백업 파일 남기지 않음"

# 11. 백업 파일을 pg_restore 가 못 읽음
setup; deployed; new=$(change "$MIG/V7__x.sql"); export FAKE_PG_RESTORE_LIST=fail; deploy "$new"
assert_eq 1 "$CODE" "11. 읽을 수 없는 백업 → 1"; assert_fail "11. 빌드 안 함" has "--build"

# 12·13. 헬스 체크 실패 → 다음 배포가 실패분까지 포함
setup; deployed; bad=$(change backend/a.java); export FAKE_HEALTH=down; deploy "$bad"
assert_eq 1 "$CODE" "12. 헬스 체크 실패 → 1"; assert_eq "$BASE" "$(last)" "12. 기록 그대로"
: > "$FAKE_DOCKER_LOG"; unset FAKE_HEALTH; new=$(change frontend/a.ts); deploy "$new"
assert_eq 0 "$CODE" "13. 다음 배포 → 0"
assert_ok "13. 실패분 backend 도 포함" has "compose up -d --build next spring"

# 14. 재시작 반복 → 제한 시간 전에 실패
setup; deployed; new=$(change backend/a.java); export FAKE_HEALTH=down FAKE_RESTART_GROW=1 PODOR_SPRING_TIMEOUT=30
start=$SECONDS; deploy "$new"; took=$((SECONDS - start)); export PODOR_SPRING_TIMEOUT=1
assert_eq 1 "$CODE" "14. 재시작 반복 → 1"; assert_ok "14. 30초를 기다리지 않음($took초)" test "$took" -lt 10

# 15. 다른 배포가 진행 중
setup; mkdir -p "$PODOR_DEPLOY_STATE"
( flock -x 8; sleep 3 ) 8>"$PODOR_DEPLOY_STATE/deploy.lock" & holder=$!
sleep 0.5; deploy "$BASE"; wait "$holder"
assert_eq 1 "$CODE" "15. 잠금 중 → 1"; assert_ok "15. 안내 문구" grep -q "다른 배포가 진행 중" <<<"$OUT"

# 16. 파일 이동(rename)도 양쪽 경로를 본다: frontend → docs 이동이면 next 빌드
setup; deployed; git -C "$T/dev" mv frontend/a.ts docs/a.ts; git -C "$T/dev" commit -qm mv; git -C "$T/dev" push -q origin main
new=$(git -C "$T/dev" rev-parse HEAD); deploy "$new"
assert_eq 0 "$CODE" "16. 이동 → 0"; assert_ok "16. 이동 원래 경로(frontend)로 next 빌드" has "compose up -d --build next"

# 17. 다른 곳의 파일을 마이그레이션 폴더로 이동해도 "추가"로 보고 백업
setup; deployed; mkdir -p "$T/dev/$MIG"; git -C "$T/dev" mv backend/a.java "$MIG/V9__new.sql"; git -C "$T/dev" commit -qm mv; git -C "$T/dev" push -q origin main
new=$(git -C "$T/dev" rev-parse HEAD); deploy "$new"
assert_ok "17. 마이그레이션 폴더로 이동 → 백업" has "pg_dump"

# 18. nginx.conf 변경 → nginx 를 거친 요청으로 확인, 실패면 기록하지 않음
setup; deployed; new=$(change nginx.conf); deploy "$new"
assert_eq 0 "$CODE" "18. nginx 변경 → 0"; assert_ok "18. nginx 경유 확인" has "https://localhost/"
setup; deployed; new=$(change nginx.conf); export FAKE_HEALTH=down; deploy "$new"
assert_eq 1 "$CODE" "18. nginx 확인 실패 → 1"; assert_eq "$BASE" "$(last)" "18. 기록 그대로"

# 19. docker-compose.yml 변경 → spring·next·nginx 모두 확인
setup; deployed; new=$(change docker-compose.yml); deploy "$new"
assert_eq 0 "$CODE" "19. compose 변경 → 0"
for u in "http://spring:8080/api/actuator/health" "http://next:3000/" "https://localhost/"; do
  assert_ok "19. $u 확인" has "$u"; done

# R1. 다음 커밋이 deploy.sh 를 바꾸면 그 배포부터 새 deploy.sh 로 다시 실행(한 번만)
setup; deployed; add_line 'echo NEW-SCRIPT-RAN'; new=$(push_dev); deploy "$new"
assert_eq 0 "$CODE" "R1. 새 스크립트 → 0"
assert_eq 1 "$(grep -c NEW-SCRIPT-RAN <<<"$OUT")" "R1. 새 스크립트가 한 번 실행"
assert_eq 1 "$(grep -c "체크아웃한 배포 스크립트로 다시 실행" <<<"$OUT")" "R1. 다시 실행은 한 번"

# R2. 다음 커밋이 lib.sh 의 판단 규칙을 바꾸면 그 배포부터 새 규칙
setup; deployed; sed -i 's#docs/\*|#docs/*|extra/*|#' "$T/dev/deploy/lib.sh"; mkdir -p "$T/dev/extra"; echo x > "$T/dev/extra/x.txt"
new=$(push_dev); deploy "$new"
assert_eq 0 "$CODE" "R2. 새 규칙 → 0"; assert_ok "R2. 컨테이너 변경 없음" grep -q "컨테이너 변경 없음" <<<"$OUT"
assert_fail "R2. 전체 빌드 안 함" has "--build"

# R3. 다시 실행된 스크립트도 잠금을 쥐고 있음(다시 여는 틈이 없음)
setup; deployed
add_line 'if [ "${PODOR_DEPLOY_REEXEC-}" = 1 ]; then if flock -n "$PODOR_DEPLOY_STATE\/deploy.lock" true; then echo LOCK-FREE; else echo LOCK-HELD; fi; fi'
new=$(push_dev); deploy "$new"
assert_ok "R3. 잠금 유지" grep -q LOCK-HELD <<<"$OUT"; assert_fail "R3. 잠금 풀린 적 없음" grep -q LOCK-FREE <<<"$OUT"

# R4. 다시 실행 표시만 붙여 직접 실행 → 물려받은 잠금이 없어 거부
setup; OUT=$(PODOR_DEPLOY_REEXEC=1 bash "$T/server/deploy/deploy.sh" "$BASE" 2>&1); CODE=$?
assert_eq 1 "$CODE" "R4. 잠금 없이 다시 실행 → 1"; assert_ok "R4. 안내 문구" grep -q "잠금 없이 다시 실행됨" <<<"$OUT"
assert_eq "" "$(log)" "R4. docker 호출 없음"

# R5. 다음 커밋이 deploy.sh 를 지우면 실패, 기록 그대로
setup; deployed; git -C "$T/dev" rm -q deploy/deploy.sh; new=$(push_dev); deploy "$new"
assert_fail "R5. deploy.sh 삭제 → 실패" test "$CODE" -eq 0; assert_eq "$BASE" "$(last)" "R5. 기록 그대로"

# R6. 다음 커밋의 deploy.sh 에 문법 오류 → 실패, 기록 그대로
setup; deployed; add_line 'if'; new=$(push_dev); deploy "$new"
assert_fail "R6. 문법 오류 → 실패" test "$CODE" -eq 0; assert_eq "$BASE" "$(last)" "R6. 기록 그대로"

# B1. 백업 폴더는 700, 백업 파일은 600(예전 배포가 755 로 만든 폴더도 고침)
setup; mkdir -m 755 "$PODOR_BACKUP_DIR"; deploy "$BASE"
assert_eq 0 "$CODE" "B1. 첫 배포 → 0"
assert_eq 700 "$(stat -c %a "$PODOR_BACKUP_DIR")" "B1. 백업 폴더 700"
assert_eq 600 "$(stat -c %a "$PODOR_BACKUP_DIR"/*.dump)" "B1. 백업 파일 600"

# B2. pg_dump 실패 → 덤프 파일을 남기지 않고 중단
setup; export FAKE_PG_DUMP=fail; deploy "$BASE"
assert_eq 1 "$CODE" "B2. pg_dump 실패 → 1"
assert_eq 0 "$(ls "$PODOR_BACKUP_DIR" | wc -l | tr -d ' ')" "B2. 백업 파일 남기지 않음"
assert_fail "B2. 빌드 안 함" has "--build"

assert_summary
