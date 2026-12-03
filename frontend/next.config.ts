import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactCompiler: true,
  // 실행에 필요한 파일만 .next/standalone 에 모은다(server.js + 쓰는 의존성만). Docker 실행 이미지가 이것만 복사한다.
  output: "standalone",
};

export default nextConfig;
