# syntax=docker/dockerfile:1
# ── build stage ──────────────────────────────────────────────────────
# 빌드 컨텍스트(./backend)에 podoR-config 서브모듈이 체크아웃돼 있어야 한다.
#   git submodule update --init
FROM eclipse-temurin:17-jdk AS build
WORKDIR /app
COPY . .
# 코드가 바뀌면 위 COPY 부터 레이어 캐시가 깨지므로, Gradle 배포판·의존성(~/.gradle)은 캐시 마운트로 빌드 간에 보존한다.
# 마운트 내용은 이미지에 들어가지 않는다. `docker builder prune` 을 하면 함께 지워져 다음 빌드는 처음부터 받는다.
RUN --mount=type=cache,target=/root/.gradle \
    chmod +x gradlew && ./gradlew clean bootJar -x test --no-daemon

# ── run stage ────────────────────────────────────────────────────────
FROM eclipse-temurin:17-jre
# VOD 변환(HLS 조각 → mp4, 재인코딩 없음)에 ffmpeg 가 필요하다.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=build /app/build/libs/*.jar app.jar
EXPOSE 8080
# 메모리 제약 환경이면 JAVA_TOOL_OPTIONS=-Xmx512m 등을 compose env 로 주입 할 수 있음.
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
