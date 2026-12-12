/**
 * AI crawlers and chatbot fetchers that robots.txt asks to stay away. A static site
 * cannot refuse them by User-Agent (there is no server), so robots.txt and the
 * "noai" meta tag are the signals; the content behind login is protected by Supabase.
 */
export const AI_BOTS = {
  /** Collect pages to train models. */
  training: [
    "GPTBot", "ClaudeBot", "anthropic-ai", "Google-Extended", "Applebot-Extended",
    "meta-externalagent", "CCBot", "Bytespider", "Amazonbot", "cohere-ai",
    "cohere-training-data-crawler", "MistralAI-Training", "AI2Bot", "Diffbot",
  ],
  /** Index pages for AI search answers. */
  search: [
    "OAI-SearchBot", "Claude-SearchBot", "PerplexityBot", "meta-webindexer",
    "MistralAI-Index", "Amzn-SearchBot", "DuckAssistBot", "YouBot",
  ],
  /** Fetch a page live when a chatbot user asks about it. */
  userFetch: [
    "ChatGPT-User", "Claude-User", "Claude-Web", "Perplexity-User",
    "meta-externalfetcher", "MistralAI-User",
  ],
} as const;

export function aiBotTokens(): string[] {
  return Object.values(AI_BOTS).flatMap((g) => [...g]);
}
