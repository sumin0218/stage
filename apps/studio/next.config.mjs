const nextConfig = {
  transpilePackages: ["@stage/ui", "@stage/api-client"],
  devIndicators: false,
  experimental: { serverActions: { bodySizeLimit: "11mb" } },
};

export default nextConfig;
