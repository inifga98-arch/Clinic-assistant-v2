import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  experimental: {
    // Importar pacientes posts a file of up to 1 MB, then its rows again on "Importar"; the
    // default 1 MB limit would refuse a file near the cap. Vercel allows up to 4.5 MB.
    serverActions: { bodySizeLimit: "3mb" },
  },
};

export default nextConfig;
