/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  eslint: {
    // Lint is a separate step (`npm run lint`); a lint warning should not fail
    // the typecheck build that acceptance criterion 9 turns on.
    ignoreDuringBuilds: true,
  },
  async headers() {
    return [
      {
        // Every page. An invitation link is a credential, so its address never
        // travels to another site; and no other site may frame a page with
        // "End the covenant" on it.
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Content-Security-Policy", value: "frame-ancestors 'none'; base-uri 'self'; object-src 'none'" },
          { key: "Referrer-Policy", value: "same-origin" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
        ],
      },
      {
        source: "/api/v1/sentinel/:path*",
        headers: [
          // Sentinels are native clients and the simulator. No browser origin
          // has any business calling these, and none of them need caching.
          { key: "Cache-Control", value: "no-store" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ];
  },
};

export default nextConfig;
