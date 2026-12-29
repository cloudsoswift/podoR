// main 을 폴링해, GitHub Actions CI 를 통과한 커밋을 운영 서버에 배포한다.
//
// - 배포 단위는 "폴링이 관찰한 main 의 최신 SHA" 다. 그 사이 커밋들은 한 번에 합쳐질 수 있으며,
//   deploy.sh 가 마지막 성공 배포부터의 누적 변경을 보므로 빠지는 변경은 없다.
// - 실제 배포는 호스트에서 한다: SSH 강제 명령(ssh-entry.sh)이 "deploy <SHA>" 만 받아 deploy/deploy.sh 를 실행.
//   이 Jenkins 컨테이너에는 docker 권한이 없다.
//
// 필요한 Jenkins 설정(DEPLOYMENT.md "자동 배포 (Jenkins)"):
//   자격 증명  podor-deploy-ssh   SSH Username with private key (배포 전용 키)
//              github-read-token  Secret text (이 저장소 읽기 전용 fine-grained 토큰)
//   플러그인   Pipeline, Git, SSH Agent, Pipeline Utility Steps
//   known_hosts 에 host.docker.internal 호스트 키 등록
//
// 시간 제한은 배포 단계에만 건다. CI 대기는 확인 횟수로 끝이 정해져 있어, 전체에 걸면 CI 가 늦은 만큼 배포 시간이 줄어든다.

pipeline {
    agent any

    options {
        disableConcurrentBuilds()
    }

    triggers {
        pollSCM('H/2 * * * *')
    }

    environment {
        GITHUB_REPO = 'cloudsoswift/podoR'
        CI_WORKFLOW = 'ci.yml'
    }

    stages {
        stage('대상 커밋') {
            steps {
                script {
                    // 이 빌드가 끝날 때까지 이 SHA 만 다룬다. CI 를 기다리는 사이 main 이 앞서가도 바뀌지 않는다.
                    env.TARGET_SHA = sh(returnStdout: true, script: 'git rev-parse HEAD').trim()
                    if (!env.TARGET_SHA.matches('[0-9a-f]{40}')) {
                        error("커밋 해시 형식이 아님: ${env.TARGET_SHA}")
                    }
                    currentBuild.description = env.TARGET_SHA.take(7)
                }
            }
        }

        stage('CI 확인') {
            steps {
                script {
                    env.CI_PASSED = 'false'
                    def maxChecks = 60   // 30초 간격 → 최대 30분
                    def url = "https://api.github.com/repos/${env.GITHUB_REPO}/actions/workflows/${env.CI_WORKFLOW}/runs" +
                              "?head_sha=${env.TARGET_SHA}&event=push&per_page=1"
                    // 반복 조건을 비워 둔 for (;;) 는 실제 Jenkins(CPS 변환)에서 한 번도 돌지 않고 지나갔다.
                    // 그래서 횟수와 종료 여부를 조건에 직접 쓰고, 결론 없이 끝나면 아래에서 빌드를 실패시킨다.
                    def decided = false
                    for (int i = 1; i <= maxChecks && !decided; i++) {
                        def body
                        withCredentials([string(credentialsId: 'github-read-token', variable: 'GH_TOKEN')]) {
                            body = sh(returnStdout: true, script: """
                                curl -fsS --max-time 20 \
                                  -H "Accept: application/vnd.github+json" \
                                  -H "Authorization: Bearer \$GH_TOKEN" \
                                  '${url}'
                            """).trim()
                        }
                        def runs = readJSON(text: body).workflow_runs
                        if (runs && runs[0].status == 'completed') {
                            if (runs[0].conclusion == 'success') {
                                echo "CI 통과: ${runs[0].html_url}"
                                env.CI_PASSED = 'true'
                            } else {
                                echo "CI 가 통과하지 않아 배포하지 않음(${runs[0].conclusion}): ${runs[0].html_url}"
                                currentBuild.result = 'NOT_BUILT'
                            }
                            decided = true
                        } else if (i < maxChecks) {
                            echo(runs ? "CI 진행 중(${runs[0].status}), 30초 후 다시 확인" : 'CI 실행이 아직 없음, 30초 후 다시 확인')
                            sleep(time: 30, unit: 'SECONDS')
                        }
                    }
                    if (!decided) {
                        error("CI 결과를 받지 못함(${maxChecks}회 확인, 약 30분)")
                    }
                }
            }
        }

        stage('배포') {
            when { expression { env.CI_PASSED == 'true' } }
            options { timeout(time: 30, unit: 'MINUTES') }
            environment {
                // 잡 설정의 환경변수 DEPLOY_SSH_TARGET 으로 덮을 수 있다.
                SSH_TARGET = "${env.DEPLOY_SSH_TARGET ?: 'cloudsoswift@host.docker.internal'}"
            }
            steps {
                sshagent(credentials: ['podor-deploy-ssh']) {
                    // 강제 명령이 이 문자열을 SSH_ORIGINAL_COMMAND 로 받아 형식을 검사한다.
                    sh 'ssh -o BatchMode=yes "$SSH_TARGET" "deploy $TARGET_SHA"'
                }
            }
        }
    }
}
