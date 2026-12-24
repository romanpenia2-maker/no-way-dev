import type { MetadataRoute } from "next";
import { getAllComparisons } from "@/lib/comparisons";
import { getAllModels } from "@/lib/data/models";
import { getAllGuides } from "@/lib/guides";
import { site } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const staticPages = ["", "/pricing", "/models", "/benchmarks", "/compare", "/calculators/cost", "/ai-detector", "/guides", "/grip", "/about", "/methodology"].map((p) => ({
    url: `${site.url}${p}`,
    changeFrequency: "weekly" as const,
    priority: p === "" ? 1 : 0.8,
  }));

  const models = getAllModels().map((m) => ({
    url: `${site.url}/models/${m.slug}`,
    lastModified: m.lastVerifiedAt,
    changeFrequency: "weekly" as const,
    priority: 0.7,
  }));

  const comparisons = getAllComparisons().map((c) => ({
    url: `${site.url}/compare/${c.slug}`,
    lastModified: c.a.lastVerifiedAt > c.b.lastVerifiedAt ? c.a.lastVerifiedAt : c.b.lastVerifiedAt,
    changeFrequency: "weekly" as const,
    priority: 0.7,
  }));

  const guides = getAllGuides().map((g) => ({
    url: `${site.url}/guides/${g.slug}`,
    lastModified: g.frontmatter.publishedAt,
    changeFrequency: "monthly" as const,
    priority: 0.6,
  }));

  return [...staticPages, ...models, ...comparisons, ...guides];
}
