const nextConfig = {
  transpilePackages: ["@stage/ui", "@stage/api-client"],
  devIndicators: false,
  // The show detail and pamphlet address forms open the one canonical pamphlet address
  // (docs/planning/screens.md, 화면 주소 계획). permanent answers 308 and keeps the query.
  async redirects() {
    return [{
      source: "/clubs/:clubSlug/shows/:showSlug/:form(detail|pamphlet)",
      destination: "/clubs/:clubSlug/shows/:showSlug",
      permanent: true,
    }];
  },
};

export default nextConfig;
