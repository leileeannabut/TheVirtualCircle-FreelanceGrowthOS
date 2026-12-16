import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Headshot uploads go through a Server Action (validated + re-checked server-side).
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
  images: {
    remotePatterns: [
      // Supabase Storage public bucket (headshots, portfolio images, testimonial avatars)
      { protocol: "https", hostname: "*.supabase.co", pathname: "/storage/v1/object/public/**" },
    ],
  },
};

export default nextConfig;
