#!/usr/bin/env bash
set -uo pipefail
here=$(cd "$(dirname "$0")" && pwd)
source "$here/assert.sh"

ENTRY="$here/../ssh-entry.sh"
SHA=0123456789abcdef0123456789abcdef01234567
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT

# 가짜 배포 스크립트: 받은 인자를 한 줄에 하나씩 기록한다.
target="$tmp/fake-deploy.sh"
cat > "$target" <<'SH'
#!/usr/bin/env bash
printf '%s\n' "$@" > "$CALLED"
SH
chmod +x "$target"
export CALLED="$tmp/called"

# run <SSH_ORIGINAL_COMMAND 값> [래퍼 인자...] → 종료 코드를 출력
run() {
  rm -f "$CALLED"
  local cmd=$1; shift
  SSH_ORIGINAL_COMMAND="$cmd" bash "$ENTRY" "$@" >/dev/null 2>&1
  echo $?
}

assert_eq 0 "$(run "deploy $SHA" "$target")" "정상 형식 → 0"
assert_eq "$SHA" "$(cat "$CALLED" 2>/dev/null)" "정상 형식 → SHA 하나로 호출"

reject() {
  local name=$1 cmd=$2; shift 2
  local code; code=$(run "$cmd" "$@")
  assert_eq 1 "$code" "$name → 1"
  if [ -e "$CALLED" ]; then assert_eq "호출 안 됨" "호출됨" "$name → 대상 호출 안 됨"; fi
}

reject "빈 값"            ""                         "$target"
reject "ls"               "ls"                       "$target"
reject "deploy 만"        "deploy"                   "$target"
reject "대문자 SHA"       "deploy ${SHA^^}"          "$target"
reject "뒤에 인자 추가"    "deploy $SHA extra"        "$target"
reject "세미콜론"         "deploy $SHA;id"           "$target"
reject "명령 치환"        'deploy $(id)'             "$target"
reject "줄바꿈 뒤 명령"   "deploy $SHA"$'\n'"ls"     "$target"
reject "앞 공백"          " deploy $SHA"             "$target"
reject "래퍼 인자 없음"   "deploy $SHA"

# 미설정
rm -f "$CALLED"
env -u SSH_ORIGINAL_COMMAND bash "$ENTRY" "$target" >/dev/null 2>&1
assert_eq 1 "$?" "SSH_ORIGINAL_COMMAND 미설정 → 1"
assert_fail "미설정 → 대상 호출 안 됨" test -e "$CALLED"

# 실행 비트가 없는 배포 스크립트도 실행한다(git 이 실행 비트를 잃어도 배포가 멈추지 않게)
chmod -x "$target"
assert_eq 0 "$(run "deploy $SHA" "$target")" "실행 비트 없는 대상 → 0"
assert_eq "$SHA" "$(cat "$CALLED" 2>/dev/null)" "실행 비트 없는 대상 → 호출됨"

assert_summary
