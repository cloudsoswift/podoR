#!/usr/bin/env bash
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
source "$here/assert.sh"
source "$here/../lib.sh"

SHA=0123456789abcdef0123456789abcdef01234567
MIG=backend/src/main/resources/db/migration

# --- is_valid_sha ---
assert_ok   "40자리 소문자 SHA" is_valid_sha "$SHA"
assert_fail "대문자"            is_valid_sha "${SHA^^}"
assert_fail "39자리"            is_valid_sha "${SHA:0:39}"
assert_fail "41자리"            is_valid_sha "${SHA}0"
assert_fail "빈 값"             is_valid_sha ""
assert_fail "세미콜론 붙음"     is_valid_sha "$SHA;id"
assert_fail "줄바꿈 붙음"       is_valid_sha "$SHA"$'\n'
assert_fail "줄바꿈 뒤 명령"    is_valid_sha "$SHA"$'\n'"ls"

# --- plan_actions ---
plan() { printf '%s' "$1" | plan_actions; }
ALL=$'build:mediamtx\nbuild:next\nbuild:spring\nrestart:nginx\nup:compose'

assert_eq ""               "$(plan $'docs/a.md\n')"                        "docs 만 → 변경 없음"
assert_eq ""               "$(plan $'README.md\nDEPLOYMENT.md\n.github/workflows/ci.yml\nJenkinsfile\ndeploy/deploy.sh\n.gitignore\n.gitattributes\n.env.example\n')" "명시 목록만 → 변경 없음"
assert_eq "build:next"     "$(plan $'frontend/src/x.ts\n')"                "frontend → next"
assert_eq "build:spring"   "$(plan $'backend/podoR-config\n')"             "서브모듈 포인터 → spring"
assert_eq "build:spring"   "$(plan $'backend/src/a.java\nbackend/b.gradle\n')" "backend 여러 파일 → spring 한 줄"
assert_eq "build:mediamtx" "$(plan $'infra/mediamtx/run.sh\n')"            "mediamtx"
assert_eq "restart:nginx"  "$(plan $'nginx.conf\n')"                       "nginx.conf → 재시작"
assert_eq "up:compose"     "$(plan $'docker-compose.yml\n')"               "compose 파일"
assert_eq "$ALL"           "$(plan $'frontend/x\netc/database-initializer.sql\n')" "모르는 경로 섞임 → 전체"
assert_eq "build:next"     "$(plan $'frontend/a b.tsx\n')"                 "공백 경로도 한 경로"
assert_eq ""               "$(plan '')"                                    "빈 입력 → 변경 없음"
assert_eq $'build:next\nbuild:spring' "$(plan $'frontend/x\nbackend/y\ndocs/z\n')" "정렬·중복 제거"
assert_eq "$ALL"           "$(printf '%s\n' $ALL_ACTIONS)"                 "ALL_ACTIONS"

# --- needs_backup ---
nb() { printf '%s' "$1" | needs_backup; }
assert_ok   "마이그레이션 추가"     nb "A	$MIG/V7__x.sql"$'\n'
assert_ok   "여러 줄 중 추가 있음"  nb "M	backend/a.java"$'\n'"A	$MIG/V7__x.sql"$'\n'
assert_fail "마이그레이션 수정"     nb "M	$MIG/V6__x.sql"$'\n'
assert_fail "마이그레이션 이름 변경" nb "R100	$MIG/V6__x.sql	$MIG/V7__x.sql"$'\n'
assert_fail "마이그레이션 삭제"     nb "D	$MIG/V6__x.sql"$'\n'
assert_fail "다른 경로 추가"        nb $'A\tbackend/src/main/java/X.java\n'
assert_fail "빈 입력"               nb ""

assert_summary
