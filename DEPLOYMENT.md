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
| `Jenkinsfile`, `deploy/` | 자동 배포 파이프라인과 서버 배포 스크립트(`deploy.sh`), SSH 진입 래퍼(`ssh-entry.sh`), 그 테스트 |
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
- **deploy-scripts:** `deploy/test/run-tests.sh`. 배포 스크립트의 판단 로직·래퍼·시나리오를 가짜 docker 로 검사합니다. 로컬(Windows)에서는 `flock` 이 없으므로 컨테이너에서 실행합니다.

```bash
docker run --rm -v "$PWD":/w -w /w buildpack-deps:bookworm-scm bash deploy/test/run-tests.sh
```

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
| `JENKINS_BIND_ADDR` | Jenkins 관리 화면(8081)을 열 주소. 서버의 Tailscale IP(`tailscale ip -4`). 비우면 `127.0.0.1` |

`.env` 는 git 밖이라 자동 배포가 변경을 감지하지 못합니다. 값을 바꾸면 해당 서비스를 직접 다시 띄웁니다(`NEXT_PUBLIC_*` 는 `docker compose up -d --build next`).

### 업데이트 배포

평소에는 [자동 배포](#자동-배포-jenkins)가 반영합니다. 아래는 손으로 반영하는 순서입니다.
같은 일을 스크립트로 하려면 `git fetch && deploy/deploy.sh $(git rev-parse origin/main)` 을 실행합니다(백업·빌드·헬스 체크 포함).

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

자동 배포를 쓰는 중이라면 함께 합니다.

- 되돌린 상태를 유지하려면 Jenkins 에서 `podor-deploy` 잡을 **비활성화**합니다(안 하면 다음 main 커밋이 자동 배포됨).
- 자동 배포 기록을 지웁니다: `rm ~/.podor-deploy/last-success`. 기록이 되돌리기 전 커밋을 가리키면, 다음 배포가 되돌린 서비스를 다시 빌드하지 않을 수 있습니다. 기록이 없으면 다음 배포는 전체 배포(백업 포함)입니다.
- 자동 배포 백업은 `~/podor-backups/podor_<시각>_<커밋7자리>.dump` 에 있습니다.

### 자동 배포 (Jenkins)

main 에 병합되면 Jenkins 가 배포합니다.

1. Jenkins 가 2분마다 main 을 확인하고, 새 커밋이 있으면 그 커밋의 GitHub Actions CI 결과를 기다립니다(최대 30분). 실패한 커밋은 배포하지 않습니다(빌드 상태 `NOT_BUILT`).
2. CI 를 통과하면 호스트에 SSH 로 `deploy <SHA>` 를 보냅니다. 키에 걸린 강제 명령(`ssh-entry.sh`)이 형식을 확인하고 `deploy/deploy.sh <SHA>` 를 실행합니다.
3. `deploy.sh` 가 마지막 성공 배포와 비교해 바뀐 서비스만 처리합니다.

| 바뀐 경로 | 동작 |
| --- | --- |
| `backend/`(서브모듈 포인터 포함) | spring 빌드 |
| `frontend/` | next 빌드 |
| `infra/mediamtx/` | mediamtx 빌드 |
| `nginx.conf` | nginx 재시작 |
| `docker-compose.yml` | jenkins 를 뺀 서비스에 `docker compose up -d` |
| 마이그레이션 파일 **추가** | 빌드 전에 `pg_dump` 백업(`~/podor-backups`, 폴더 700·파일 600. 덤프 실패·빈 파일·읽기 실패면 중단) |
| `docs/`, `*.md`, `.github/`, `Jenkinsfile`, `deploy/`, `.gitignore`, `.gitattributes`, `.env.example` | 코드만 갱신 |
| 그 외 모든 경로 | 전체 배포 |

- 다시 만든 컨테이너는 확인을 통과해야 성공입니다: spring `actuator/health`(3분), next `/`(1분), nginx 를 재시작했거나 compose 설정이 바뀌었으면 nginx 를 거친 `https://localhost/`(1분). compose 설정이 바뀐 배포는 셋 다 확인합니다.
- 파일 이동은 "원래 경로 삭제 + 새 경로 추가"로 봅니다(예: `frontend/` 의 파일을 옮겨도 next 빌드, 마이그레이션 폴더로 옮겨 오면 백업). 성공했을 때만 `~/.podor-deploy/last-success` 에 기록하므로, 실패한 배포의 변경은 다음 배포에 다시 포함됩니다.
- 배포 단위는 "확인한 시점의 main 최신 커밋"입니다. CI 를 기다리는 사이 들어온 커밋들은 다음 배포 한 번에 합쳐집니다.
- `deploy.sh` 는 대상 커밋을 checkout 한 뒤 그 커밋의 `deploy.sh` 로 한 번 다시 실행합니다(콘솔의 `==> 체크아웃한 배포 스크립트로 다시 실행`). 그래서 `deploy/` 의 배포 스크립트나 위 판단 규칙을 바꾼 커밋도 그 배포부터 새 스크립트로 배포됩니다. 이 동작을 넣은 커밋 자신은 옛 스크립트가 배포하므로 그다음 배포부터 적용됩니다.
- 서버는 배포한 커밋으로 checkout 된 상태(detached HEAD)가 됩니다. 서버에서 추적 파일을 고쳐 두면 배포가 멈춥니다.
- jenkins 서비스 자체의 변경은 배포하지 않습니다. `docker compose up -d jenkins` 로 직접 반영합니다.

**보안 범위.** 배포 키로는 임의 명령을 실행할 수 없고, `origin/main` 에 있으며 마지막 성공 배포 이후인 커밋의 배포만 시작할 수 있습니다. 다만 배포되는 커밋의 `deploy.sh`·`docker-compose.yml` 은 docker 그룹 권한(사실상 root)으로 실행되므로, main 에 들어가는 코드가 곧 서버 권한입니다. Jenkins 컨테이너에는 docker 권한을 주지 않습니다.

#### 최초 설정 (서버에서 한 번)

1. Jenkins 를 새로 만듭니다. 예전 구성은 root 로 실행돼 볼륨 파일 소유자가 달라 그대로 쓸 수 없습니다(아직 쓰던 잡이 없을 때 기준).

   ```bash
   docker compose stop jenkins && docker compose rm -f jenkins
   docker volume rm "$(basename "$PWD")_jenkins_home"     # compose 프로젝트 이름이 다르면 docker volume ls 로 확인
   # .env 에 JENKINS_BIND_ADDR=<tailscale ip -4 결과> 추가
   docker compose up -d jenkins
   docker exec home-jenkins cat /var/jenkins_home/secrets/initialAdminPassword
   ```

   `http://<Tailscale IP>:8081` 에서 초기 설정을 마치고, 플러그인 **Pipeline, Git, SSH Agent, Pipeline Utility Steps** 를 설치합니다.

   - MagicDNS 전체 주소(`*.ts.net`)로는 열리지 않습니다. `ts.net` 은 브라우저의 HSTS preload 목록에 있어 `http://` 로 입력해도 HTTPS 로 바뀌고, 평문 HTTP 인 Jenkins 는 `ERR_SSL_PROTOCOL_ERROR` 가 납니다. Tailscale IP(`tailscale ip -4`)나 짧은 호스트 이름(`http://<호스트 이름>:8081/`)으로 접속합니다.
   - 초기 설정 마법사의 추천 목록에는 **SSH Agent, Pipeline Utility Steps** 가 없을 수 있습니다. 마법사를 마친 뒤 관리 → Plugins → Available plugins 에서 검색해 설치합니다. 없으면 첫 빌드가 `No such DSL method 'sshagent'`·`'readJSON'` 으로 실패합니다.

2. 배포 키와 진입 래퍼를 준비합니다(배포 사용자 = 지금 배포하는 계정, docker 그룹).

   ```bash
   mkdir -p ~/.podor-deploy && chmod 700 ~/.podor-deploy
   cp /srv/apps/podor/deploy/ssh-entry.sh ~/.podor-deploy/ && chmod 700 ~/.podor-deploy/ssh-entry.sh
   ssh-keygen -t ed25519 -N '' -C podor-jenkins-deploy -f ~/.podor-deploy/jenkins_key
   ```

   `~/.ssh/authorized_keys` 에 한 줄을 추가합니다(공개키는 `~/.podor-deploy/jenkins_key.pub`).

   ```
   command="/home/<사용자>/.podor-deploy/ssh-entry.sh /srv/apps/podor/deploy/deploy.sh",restrict,from="172.31.250.10" ssh-ed25519 AAAA... podor-jenkins-deploy
   ```

   - `ssh-entry.sh` 는 저장소 밖 복사본이 실행됩니다. 저장소의 `deploy/ssh-entry.sh` 가 바뀌면 다시 복사합니다.
   - `172.31.250.10` 은 compose 의 `deploy-net` 에서 jenkins 에 고정한 주소입니다. 대역이 서버의 다른 네트워크와 겹치면 compose 와 이 줄을 함께 바꿉니다.
   - 방화벽(ufw 등)을 쓰면 `172.31.250.0/24` 에서 22번 포트로 오는 접속을 허용합니다.

3. Jenkins 에 자격 증명 2개를 등록합니다(관리 → Credentials, ID 는 `Jenkinsfile` 과 같아야 함).

   | ID | 종류 | 값 |
   | --- | --- | --- |
   | `podor-deploy-ssh` | SSH Username with private key | 사용자 이름 = 배포 계정, 키 = `~/.podor-deploy/jenkins_key` 내용 |
   | `github-read-token` | Secret text | 이 저장소만 읽을 수 있는 fine-grained 토큰(Actions: Read, Contents: Read) |

   개인키는 자격 증명에 넣은 뒤 바로 서버에서 지웁니다(`rm ~/.podor-deploy/jenkins_key`). "설치 후 확인"의 다른 명령 거부 확인도 Jenkins 에 등록한 자격 증명으로 하므로 서버에 남겨 둘 필요가 없습니다.

4. Jenkins 가 호스트 키를 알도록 등록합니다(첫 접속 자동 수락은 하지 않음).

   ```bash
   docker exec home-jenkins sh -c 'mkdir -p ~/.ssh && ssh-keyscan -t ed25519 host.docker.internal >> ~/.ssh/known_hosts'
   ```

   배포 계정이 `cloudsoswift` 가 아니면 잡 설정의 환경변수 `DEPLOY_SSH_TARGET=<계정>@host.docker.internal` 을 지정합니다.

5. 잡을 만들기 **전에** 기록을 정합니다. 기록이 없으면 첫 배포가 전체 배포(백업 포함)가 됩니다. 지금 서버가 main 최신과 같다면 기록만 만들어 둡니다.

   ```bash
   cd /srv/apps/podor && git fetch && git rev-parse origin/main > ~/.podor-deploy/last-success
   ```

6. 잡을 만듭니다: 새 Item → Pipeline, 이름 `podor-deploy`, Definition **Pipeline script from SCM**, Git 저장소 `https://github.com/cloudsoswift/podoR.git`(자격 증명 없음), 브랜치 `*/main`, Script Path `Jenkinsfile`, Additional Behaviours 에서 서브모듈은 받지 않음. 한 번 **지금 빌드**를 눌러 트리거(2분 폴링)를 등록합니다. 5에서 기록을 만들었다면 이 빌드는 "이미 배포된 커밋"으로 끝납니다. 기록을 만든 뒤 main 이 바뀌었다면, 그 커밋의 CI 가 통과한 경우 이 빌드가 그 차이를 실제로 배포합니다. Jenkinsfile 이 main 에 들어가기 전에 누른 빌드는 "Unable to find Jenkinsfile" 로 실패하고 트리거도 등록되지 않으니, 병합 후에 다시 누릅니다.

#### 설치 후 확인

- 빌드 색만 보지 말고 콘솔에서 `CI 통과: …` 줄과, 그 뒤 `==> 배포 완료` 또는 `==> 이미 배포된 커밋` 줄이 있는지 확인합니다. 초록인데 이 줄들이 없다면 배포 단계가 건너뛰어진 것입니다.
- 다른 명령이 거부되는지: `from=` 때문에 jenkins 컨테이너에서, 등록한 자격 증명으로 확인합니다. 새 Item → Pipeline, 이름 `podor-ssh-check`, Definition **Pipeline script**(SCM 아님)에 아래를 넣고 **지금 빌드**를 누릅니다.

  ```groovy
  pipeline {
      agent any
      stages {
          stage('다른 명령 거부') {
              steps {
                  sshagent(credentials: ['podor-deploy-ssh']) {
                      sh '''
                          set +e
                          T=cloudsoswift@host.docker.internal   # 배포 계정이 다르면 바꿈
                          ssh -o BatchMode=yes "$T" ls;                 echo "exit=$?"
                          ssh -o BatchMode=yes -tt "$T";               echo "exit=$?"
                          ssh -o BatchMode=yes "$T" "deploy abc; ls";  echo "exit=$?"
                          ssh -o BatchMode=yes "$T" 'deploy $(id)';    echo "exit=$?"
                      '''
                  }
              }
          }
      }
  }
  ```

  - 기대: `-tt` 를 뺀 셋은 `거부: 허용되지 않은 명령` 과 `exit=1`, `-tt` 는 `PTY allocation request failed` 와 `exit=255`.
  - 파일 목록이나 `uid=` 같은 `ls`·`id` 출력이 보이면 강제 명령이 걸리지 않은 것입니다. `authorized_keys` 줄을 다시 확인합니다.
  - 확인이 끝나면 이 잡을 지웁니다.
- docs 만 바뀐 커밋 → 콘솔에 "컨테이너 변경 없음"
- frontend 만 바뀐 커밋 → next 만 빌드·헬스 체크
- CI 가 실패한 커밋 → `NOT_BUILT`, 배포 단계 건너뜀
- `docker compose up -d --force-recreate jenkins` 후에도 배포 접속이 되는지(고정 IP)

#### 운영

- 손으로 배포: `/srv/apps/podor/deploy/deploy.sh <SHA>`(자동 배포와 같은 잠금을 써서 겹치지 않음).
- 배포가 "다른 배포가 진행 중" 으로 멈추면 진행 중인 `deploy.sh` 가 있는지 확인합니다. 잠금은 프로세스가 끝나면 자동으로 풀립니다.
- 서버를 재부팅한 뒤 Jenkins 가 안 떠 있으면(docker 가 Tailscale 보다 먼저 떠 `JENKINS_BIND_ADDR` 주소에 바인딩하지 못한 경우) `docker compose up -d jenkins` 로 띄웁니다.
- 배포가 "작업 트리에 수정된 파일이 있음" 으로 멈추면 `git status` 를 봅니다. 서브모듈 갱신이 중간에 실패했다면 `git submodule update --init` 후 다시 배포합니다.
- 배포 스크립트가 깨진 커밋(`deploy.sh` 삭제·문법 오류)을 배포하다 실패하면, 서버 작업 트리가 그 커밋에 남아 있어 이후 배포도 깨진 스크립트로 시작해 실패합니다. 마지막 성공 커밋으로 돌려 둔 뒤 고친 커밋을 다시 배포합니다.

  ```bash
  git -C /srv/apps/podor checkout --detach "$(cat ~/.podor-deploy/last-success)"
  git -C /srv/apps/podor submodule update --init
  ```
- CI 가 실패해 `NOT_BUILT` 로 끝난 커밋을 GitHub 에서 CI 만 다시 돌려 통과시켰다면, 새 커밋이 없어 폴링이 다시 빌드하지 않습니다. `podor-deploy` 잡에서 **지금 빌드**를 누릅니다.
- 같은 커밋을 다시 배포하려면 `~/.podor-deploy/last-success` 를 그 이전 커밋으로 바꾸거나 지웁니다(지우면 전체 배포).
- Jenkins 업데이트(관리 화면에 새 버전·보안 경고가 뜰 때): 이미지 태그 `lts-jdk21` 은 최신 LTS 를 가리키지만, 이미 받은 이미지는 다시 받지 않으므로 직접 받습니다. 관리 화면의 자동 업그레이드는 컨테이너 안의 war 만 바꿔 컨테이너를 다시 만들면 되돌아가므로 쓰지 않습니다.

  ```bash
  cd /srv/apps/podor   # 볼륨 이름이 이 폴더 이름(compose 프로젝트 이름)으로 시작함
  # (선택) 설정·잡·자격 증명이 든 볼륨 백업. 쓰는 중인 파일이 어긋나지 않게 잠깐 멈춘 뒤 묶는다
  docker compose stop jenkins
  docker run --rm -v "$(basename "$PWD")_jenkins_home":/v -v "$HOME":/b alpine tar czf /b/jenkins_home-$(date +%F).tgz -C /v .
  docker compose pull jenkins && docker compose up -d jenkins
  ```

  설정·플러그인·자격 증명은 `jenkins_home` 볼륨에 남습니다. 다시 만든 뒤 관리 → Plugins → Updates 에서 플러그인도 모두 업데이트하고 재시작합니다.
- 관리 화면의 "Building on the built-in node" 경고는 해제해도 됩니다. 서버가 한 대라 에이전트를 두지 않고, 이 잡은 CI 조회와 SSH 배포 요청만 합니다(실제 권한은 호스트의 강제 명령이 제한).

## 데이터베이스

### 마이그레이션 규칙

- 스키마는 Flyway 가 관리하고, Hibernate 는 `ddl-auto: validate` 로 검증만 합니다.
- 새 변경은 `V{다음 번호}__{설명}.sql` 로 추가합니다. **이미 적용된 마이그레이션 파일은 수정하지 않습니다.**
- 컬럼을 NOT NULL 로 추가할 때는 nullable 로 추가 → 기존 행 채우기 → NOT NULL 지정 순서로 씁니다(V6 참고).
- **이전 버전 코드와도 동작하게 씁니다.** 배포가 실패해 코드만 이전 커밋으로 돌릴 때 DB 는 이미 새 스키마입니다. 추가 위주로 쓰고, 컬럼 삭제·이름 변경은 코드가 더 이상 쓰지 않게 된 다음 배포에서 별도 마이그레이션으로 합니다.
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
