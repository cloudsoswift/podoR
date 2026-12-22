# podoR 실행 · 배포 · 운영 안내

프로젝트 소개는 [README.md](README.md)를 참고하세요. 이 문서는 로컬 실행, 테스트, 서버 배포, DB·Redis 운영 방법을 다룹니다.

## 저장소 구조

| 경로 | 내용 |
| --- | --- |
| `backend/` | Spring Boot 앱. `src/main/resources/db/migration` 에 Flyway 마이그레이션 |
| `backend/podoR-config/` | 설정 파일(`application.yml`)을 담은 **private 서브모듈** |
| `frontend/` | Next.js 앱. `src/mocks` 에 MSW 모의 API |
| `infra/mediamtx/` | RTMP 수신(MediaMTX) 이미지, HLS 변환 스크립트(`on-available.sh`) |
| `nginx.conf` | TLS 종단과 라우팅(`/`, `/api/`, `/media/`) |
| `docker-compose.yml` | 운영 구성 전체 (nginx · postgres · redis · spring · next · mediamtx · jenkins) |
| `.env.example` | compose 용 환경변수 템플릿 |

## 요구 사항

- Java 17, Node.js 20
- Docker (운영 배포, 그리고 백엔드 테스트의 Testcontainers 용)
- `podoR-config` 서브모듈 접근 권한

## 로컬 실행

### 설정 가져오기

```bash
git submodule update --init
```

백엔드를 컴파일하면 `copyPrivate` 태스크가 `podoR-config/main/*.yml` 을 `src/main/resources` 로, `podoR-config/test/*.yml` 을 `src/test/resources` 로 복사합니다. 복사된 yml 에는 비밀값이 들어 있으므로 커밋하지 않습니다(gitignore 대상).

로컬 설정이 가리키는 PostgreSQL 과 Redis 가 떠 있어야 합니다. 스키마는 앱이 기동할 때 Flyway 가 만듭니다.

- PostgreSQL: 로컬에 설치한 서버(기본 5432 포트)
- Redis: Docker 컨테이너를 **16379** 포트로 띄웁니다(호스트 6379 와 겹치지 않게).

```bash
docker run -d --name podor-redis -p 16379:6379 redis:7-alpine   # 처음 한 번
docker start podor-redis                                        # 이후
```

### 백엔드

`local` 프로필로 실행하고, Redis 포트를 16379 로 지정합니다.

```bash
cd backend
SPRING_DATA_REDIS_PORT=16379 ./gradlew bootRun --args="--spring.profiles.active=local"
```

Windows PowerShell:

```powershell
cd backend
$env:SPRING_DATA_REDIS_PORT = "16379"
.\gradlew.bat bootRun --args="--spring.profiles.active=local"
```

### 프론트엔드

```bash
cd frontend
npm ci
npm run dev              # 실제 백엔드(기본 http://localhost:8080)에 연결
npm run dev:mock         # MSW 모의 API 로 백엔드 없이 실행
npm run both             # 백엔드 bootRun 과 next dev 를 함께 실행
```

`npm run both` 는 프로필·Redis 포트를 지정하지 않고 `bootRun` 을 실행합니다. 로컬 DB·Redis 에 붙이려면 백엔드를 위 명령으로 따로 띄우고 `npm run dev` 를 쓰세요.

프론트엔드 환경변수:

| 이름 | 설명 |
| --- | --- |
| `NEXT_PUBLIC_API_URL` | 브라우저가 호출할 백엔드 주소. 비우면 `http://localhost:8080` |
| `NEXT_PUBLIC_API_MOCKING` | `enabled` 면 MSW 모의 API 사용 (`dev:mock` 이 설정) |
| `NEXT_PUBLIC_TOSS_CLIENT_KEY` | 토스 클라이언트 키. 비우면 모의 결제 |

`NEXT_PUBLIC_*` 값은 `next build` 시점에 번들에 들어가므로, 바꾸면 다시 빌드해야 합니다.

## 테스트

```bash
# 백엔드 (Docker 실행 중이어야 함: 마이그레이션·Redis 통합 테스트가 Testcontainers 사용)
cd backend && ./gradlew test

# 프론트엔드
cd frontend
npx tsc --noEmit
npm run lint
npm test
```

### CI (GitHub Actions)

`.github/workflows/ci.yml` 이 PR 과 main push 마다 실행됩니다.

- **backend:** 테스트 설정이 private 서브모듈에 있으므로, 저장소 시크릿 `TEST_APPLICATION_YML` 에서 복원합니다. 값은 `base64 -w0 backend/src/test/resources/application.yml` 결과입니다. 테스트 설정을 바꾸면 이 시크릿도 갱신해야 합니다.
- **frontend:** 타입 검사 → lint → 테스트 → `next build`.

## 서버 배포

운영 서버는 Linux 이고, 저장소 루트의 `docker-compose.yml` 로 모든 컨테이너를 띄웁니다.

### 최초 설치

```bash
git clone <저장소 주소> podoR && cd podoR
git submodule update --init
cp .env.example .env     # 값 채우기 (아래 "환경변수" 참고)

# TLS 인증서: tailscale cert 결과를 certs/ 에 일반 이름으로 복사 (git 미추적)
tailscale cert <host>
mkdir -p certs && cp <host>.crt certs/tls.crt && cp <host>.key certs/tls.key

docker compose up -d --build
```

### 환경변수 (`.env`)

| 이름 | 설명 |
| --- | --- |
| `POSTGRES_DB`, `POSTGRES_USER`, `POSTGRES_PASSWORD` | PostgreSQL 접속 정보 |
| `SPRING_PROFILES_ACTIVE` | 컨테이너용 Spring 프로필. datasource·redis 주소는 compose 가 덮어씀 |
| `NEXT_PUBLIC_API_URL` | `https://<host>/api` (단일 오리진) |
| `STREAM_INTERNAL_TOKEN` | MediaMTX ↔ Spring 내부 콜백 공유 비밀. URL 쿼리로 전달되므로 hex 로 생성 (`openssl rand -hex 32`) |
| `STREAM_MEDIA_COOKIE_SECRET` | 관람 쿠키 HMAC 서명 키 (`openssl rand -hex 32`) |
| `STREAM_ENCODER` | 480p 인코더. `vaapi`(Intel Quick Sync) 또는 `x264`(CPU) |
| `STREAM_SRC_VIDEO_BITRATE` | 원본 화질의 표시용 비트레이트. 주최자 OBS 비트레이트와 맞춤 (예: `10M`) |
| `PAYMENT_GATEWAY` | `mock` 또는 `toss` |
| `TOSS_SECRET_KEY`, `NEXT_PUBLIC_TOSS_CLIENT_KEY` | 같은 토스 키 세트의 시크릿·클라이언트 키. BE 와 FE 를 반드시 짝으로 설정 |

### 업데이트 배포

main 에 병합된 변경을 서버에 반영하는 순서입니다.

```bash
cd <podoR 경로>
git checkout main
git pull origin main
git submodule update --init

# 새 마이그레이션이 있으면 반드시 먼저 백업 (spring 기동 시 Flyway 가 바로 적용)
docker exec home-postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" -Fc' > podor_$(date +%Y%m%d_%H%M).dump

# 바뀐 서비스만 다시 빌드 (보통 spring, next)
docker compose up -d --build spring next
docker compose ps

# 마이그레이션 적용과 기동 확인
docker logs home-spring 2>&1 | grep -i -E "flyway|migrat|Started"
```

- `infra/mediamtx` 가 바뀌었으면 `mediamtx` 도, `nginx.conf` 만 바뀌었으면 `docker compose restart nginx` 를 실행합니다.
- nginx 는 upstream 을 `resolve` 로 주기적으로 다시 조회하므로, spring·next 컨테이너를 다시 만들어도 nginx 를 재시작할 필요가 없습니다.

### 되돌리기

```bash
docker compose stop spring
docker exec -i home-postgres sh -c 'pg_restore -U "$POSTGRES_USER" -d "$POSTGRES_DB" --clean --if-exists' < podor_XXXX.dump
git checkout <이전 커밋>
docker compose up -d --build spring next
```

코드를 이전 버전으로 돌릴 때는 DB 도 같은 시점의 백업으로 복원합니다. 마이그레이션은 되돌리는 스크립트가 없습니다.

## 데이터베이스

### 마이그레이션 규칙

- 스키마는 Flyway 가 관리하고, Hibernate 는 `ddl-auto: validate` 로 검증만 합니다.
- 새 변경은 `V{다음 번호}__{설명}.sql` 로 추가합니다. **이미 적용된 마이그레이션 파일은 수정하지 않습니다.**
- 컬럼을 NOT NULL 로 추가할 때는 nullable 로 추가 → 기존 행 채우기 → NOT NULL 지정 순서로 씁니다(V6 참고).
- `MigrationDriftTest` 가 마이그레이션 결과와 JPA 엔티티가 일치하는지 PostgreSQL 컨테이너로 검사합니다. 버전별 데이터 변환은 `V5…MigrationTest`, `V6…MigrationTest` 처럼 개별 테스트를 둡니다.
- `etc/database-initializer.sql` 은 Flyway 도입 전의 초기 스키마 초안으로, 지금은 쓰지 않습니다.

### psql 접속

```bash
docker exec -it home-postgres sh -c 'psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"'
```

```sql
SET search_path TO podor;
\dt                      -- 테이블 목록
SELECT version, description, success
FROM flyway_schema_history ORDER BY installed_rank DESC LIMIT 5;
```

- 스키마는 `podor` 입니다.
- 시각 컬럼은 한국 시간(KST) 벽시계 값으로 저장됩니다. spring 컨테이너는 `TZ=Asia/Seoul` 이고 postgres 는 UTC 이므로, SQL 에서 현재 시각이 필요하면 `now() AT TIME ZONE 'Asia/Seoul'` 을 씁니다.
- 데이터를 직접 고칠 때는 `BEGIN;` → 수정 → 확인 → `COMMIT;`(또는 `ROLLBACK;`) 순서로 합니다.

## Redis

```bash
docker exec -it home-redis redis-cli
```

| 키 | 용도 | 만료 |
| --- | --- | --- |
| `wq:wait:{eventId}`, `wq:hb:{eventId}`, `wq:active:{eventId}`, `wq:seq:{eventId}` | 가상 대기실(대기 순번·생존 확인·입장 인원·순번 발급) | 키 TTL |
| `event:ticketingDate:{eventId}` | 회차의 예매 오픈·마감 시각 캐시 (`오픈|마감`) | 5분 |
| `hold:{eventSeatSeq}` | 좌석 선점 (값 = 사용자) | 5분 |
| `holds:user:{userSeq}:series:{seriesId}` | 사용자별 선점 좌석 목록 | — |
| `seatview:snapshot:{eventId}` | 좌석 화면 전체 스냅샷 | 30초 |
| `seatver:{eventSeq}` | 좌석 변경 버전(증분 조회용) | — |
| `rl:{ip}:{eventId}:{section}` | 좌석 조회 요청 제한 | 1초 |

DB 에서 회차의 예매 오픈·마감 시각을 직접 바꿨다면, 대기열 판정에 바로 반영되도록 캐시를 지웁니다.

```bash
docker exec home-redis redis-cli DEL "event:ticketingDate:<EVENT_ID>"
```

## 라이브 스트리밍 운영

- 주최자는 회차 관리 화면의 송출 패널에서 서버 주소와 스트림 키를 받습니다.
- OBS 설정
  - 방송 → 서비스 "사용자 지정", 서버 주소와 스트림 키 입력
  - 출력 → 키프레임 간격 2초, 비트레이트는 `STREAM_SRC_VIDEO_BITRATE` 와 맞춤(예: 10000 Kbps, CBR)
- RTMP 는 1935 포트로 받습니다. 송출은 스트림 키 허가로 막혀 있습니다.
- `STREAM_ENCODER=vaapi` 는 `/dev/dri` 가 있는 Intel GPU 서버용입니다. GPU 가 없는 PC(로컬 Windows 등)에서는 compose 의 `devices` 블록을 지우고 `x264` 를 씁니다.
- HLS 조각과 VOD(mp4)는 `media_data` 볼륨에 쌓입니다. VOD 생성에 성공하면 HLS 조각은 지우지만, VOD 파일은 지우지 않으므로 디스크 사용량을 주기적으로 확인합니다(10 Mbps 기준 시간당 약 4.5GB).

## 문제 해결

| 증상 | 확인할 것 |
| --- | --- |
| spring 이 기동하지 않음 | `docker logs --tail 200 home-spring`. Flyway 실패면 마이그레이션 SQL 과 백업 확인 |
| 대기열 화면이 계속 재입장함 | spring 컨테이너 `TZ` 가 `Asia/Seoul` 인지 확인 |
| 영상이 401/403 | 관람 쿠키 만료, 또는 `STREAM_MEDIA_COOKIE_SECRET` 변경 여부 |
| 송출이 모두 거부됨 | `STREAM_INTERNAL_TOKEN` 에 `+` 같은 URL 특수문자가 있는지 (hex 로 다시 생성) |
| 결제창이 뜨지 않음 | `NEXT_PUBLIC_TOSS_CLIENT_KEY` 와 `PAYMENT_GATEWAY`·`TOSS_SECRET_KEY` 짝, next 재빌드 여부 |
