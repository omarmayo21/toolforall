import type { NextConfig } from "next";
import { unitTools } from "./src/lib/generated/units";

const nextConfig: NextConfig = {
  experimental: {
    optimizePackageImports: ["lucide-react"],
  },
  async redirects() {
    // Old /unit-converters/<slug> URLs (already indexed) move into the existing categories.
    const live = new Map(unitTools.map((t) => [t.slug, t.category]));
    const dev = [...live].filter(([, cat]) => cat !== "math-converters").map(([slug, cat]) => ({
      source: `/unit-converters/${slug}`,
      destination: `/${cat}/${slug}`,
      permanent: true,
    }));
    // Old language-prefixed URLs that Search Console still reports as 404: the localized
    // routes only exist for tools and categories, so these pages never had a home there.
    // Permanent 301 (not Next's 308 default) keeps the old search signal on the target.
    const LANGS = ["ar", "de", "es", "fr", "it", "ja", "ko", "pt", "ru", "tr"];
    const legacyLang = LANGS.flatMap((lang) => [
      { source: `/${lang}/terms`, destination: "/terms", statusCode: 301 },
      { source: `/${lang}/privacy`, destination: "/privacy", statusCode: 301 },
      { source: `/${lang}/search`, destination: "/", statusCode: 301 },
    ]);

    return [
      ...dev,
      { source: "/unit-converters", destination: "/math-converters", permanent: true },
      // Remaining old URLs: kept pairs land on the same slug in math-converters. Removed pairs (no search demand) 404.
      { source: "/unit-converters/:slug", destination: "/math-converters/:slug", permanent: true },
      { source: "/search", destination: "/", statusCode: 301 },
      ...legacyLang,
    ];
  },
};

export default nextConfig;
