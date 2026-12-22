#!/usr/bin/env bash
# 작은 assert 도구. 테스트 파일이 source 해서 쓰고, 마지막에 assert_summary 를 호출한다.
ASSERT_PASS=0
ASSERT_FAIL=0

_ok()   { ASSERT_PASS=$((ASSERT_PASS + 1)); }
_fail() { ASSERT_FAIL=$((ASSERT_FAIL + 1)); printf '  FAIL: %s\n' "$1" >&2; [ -n "${2:-}" ] && printf '%s\n' "$2" >&2; return 0; }

# assert_eq <기대> <실제> <이름>
assert_eq() {
  if [ "$1" == "$2" ]; then _ok; else _fail "$3" "    기대: $(printf '%q' "$1")
    실제: $(printf '%q' "$2")"; fi
}

# assert_ok <이름> <명령...> — 종료 코드 0 이어야 한다
assert_ok() {
  local name=$1; shift
  if "$@" >/dev/null 2>&1; then _ok; else _fail "$name"; fi
}

# assert_fail <이름> <명령...> — 종료 코드가 0 이 아니어야 한다
assert_fail() {
  local name=$1; shift
  if "$@" >/dev/null 2>&1; then _fail "$name"; else _ok; fi
}

assert_summary() {
  printf '%s: 통과 %d, 실패 %d\n' "${0##*/}" "$ASSERT_PASS" "$ASSERT_FAIL"
  [ "$ASSERT_FAIL" -eq 0 ]
}
