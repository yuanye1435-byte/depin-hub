/** @type {import('next').NextConfig} */
const nextConfig = {
  output: 'export',
  images: { unoptimized: true },
  typescript: { ignoreBuildErrors: true },
  
  // 核心：给 Wrangler 代理发放 WebSocket 热更新通行证
  allowedDevOrigins: ['127.0.0.1', 'localhost:8788', 'localhost:3000'],
};

export default nextConfig;