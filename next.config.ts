import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Every page is behind a login and shows live financial data, so nothing is prerendered or cached.
  cacheComponents: false,
  partialPrefetching: false,
  poweredByHeader: false,
  // PDF rendering runs as plain Node code on the server.
  serverExternalPackages: ["@react-pdf/renderer", "exceljs"],
  // Invoice PDFs read their fonts from disk; make sure hosting copies them with the server code.
  outputFileTracingIncludes: { "/invoices/[id]/pdf": ["./assets/fonts/**"] },
  turbopack: {
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
    ];
  },
};

export default nextConfig;
