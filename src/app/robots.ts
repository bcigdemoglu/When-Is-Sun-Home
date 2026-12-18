import type { MetadataRoute } from "next";

/**
 * Everyone may read the app and its agent guide. Training crawlers stay out
 * of the reports (a report names a house's owner of record) and of single
 * places; agents fetching for a person (Claude-User, ChatGPT-User, …) are
 * not crawlers and are not turned away.
 */
const TRAINING_CRAWLERS = [
  "GPTBot",
  "ClaudeBot",
  "anthropic-ai",
  "CCBot",
  "Google-Extended",
  "Applebot-Extended",
  "Bytespider",
  "meta-externalagent",
  "PerplexityBot",
];

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      { userAgent: TRAINING_CRAWLERS, allow: ["/$", "/llms.txt"], disallow: ["/api/", "/*?"] },
      { userAgent: "*", allow: "/", disallow: ["/api/buildings"] },
    ],
  };
}
