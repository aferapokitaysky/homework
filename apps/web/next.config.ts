import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  allowedDevOrigins: ["127.0.0.1"],
  output: "standalone",
  async rewrites() {
    if (process.env.NODE_ENV !== "development") return [];
    const gateway = (process.env.DEV_GATEWAY_URL || "http://localhost:8080").replace(/\/$/, "");
    return [
      { source: "/api/:path*", destination: `${gateway}/api/:path*` },
      { source: "/hubs/:path*", destination: `${gateway}/hubs/:path*` },
    ];
  },
};

export default nextConfig;
