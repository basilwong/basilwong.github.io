import { XMLParser } from 'fast-xml-parser';
import cachedFeed from '../data/substack-posts.json';

export interface SubstackPost {
  title: string;
  link: string;
  pubDate: string;
  excerpt: string;
}

interface CachedSubstackFeed {
  fetchedAt: string;
  posts: SubstackPost[];
}

const cachedSubstackFeed = cachedFeed as CachedSubstackFeed;
const MAX_FETCH_ATTEMPTS = 3;
const FETCH_TIMEOUT_MS = 10_000;
const RETRYABLE_STATUSES = new Set([408, 429, 500, 502, 503, 504]);

export async function fetchSubstackPosts(feedUrl: string): Promise<SubstackPost[]> {
  try {
    const response = await fetchWithRetry(feedUrl);
    const xml = await response.text();
    const responseInfo = getResponseInfo(response, xml);

    if (!response.ok) {
      console.warn('[substack] feed request returned a non-OK response', responseInfo);
      return useCachedPosts(`HTTP ${response.status}`);
    }

    const parser = new XMLParser({ ignoreAttributes: false });
    const parsed = parser.parse(xml);

    const items = parsed?.rss?.channel?.item;
    if (!items) {
      console.warn('[substack] feed response has no rss.channel.item', {
        ...responseInfo,
        topLevelKeys: parsed && typeof parsed === 'object' ? Object.keys(parsed) : [],
      });
      return useCachedPosts('response did not contain rss.channel.item');
    }

    const posts = Array.isArray(items) ? items : [items];
    if (posts.length === 0) {
      console.warn('[substack] feed parsed zero posts', responseInfo);
      return useCachedPosts('feed parsed zero posts');
    }

    console.info('[substack] feed parsed', { count: posts.length, status: response.status });

    return posts.map((item: any) => ({
      title: item.title ?? '',
      link: item.link ?? '',
      pubDate: item.pubDate ?? '',
      excerpt: stripHtml(item.description ?? '').slice(0, 200),
    }));
  } catch (error) {
    console.warn('[substack] feed fetch or parse failed', {
      feedUrl,
      error: describeError(error),
    });
    return useCachedPosts('feed fetch or parse failed');
  }
}

function useCachedPosts(reason: string): SubstackPost[] {
  console.warn('[substack] using cached feed snapshot', {
    reason,
    fetchedAt: cachedSubstackFeed.fetchedAt,
    count: cachedSubstackFeed.posts.length,
  });
  return cachedSubstackFeed.posts;
}

async function fetchWithRetry(feedUrl: string): Promise<Response> {
  for (let attempt = 1; attempt <= MAX_FETCH_ATTEMPTS; attempt++) {
    try {
      const response = await fetch(feedUrl, {
        headers: {
          Accept: 'application/rss+xml, application/xml, text/xml;q=0.9',
          'User-Agent': 'basilwong.github.io (Astro build; https://basilwong.github.io)',
        },
        signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
      });

      if (!RETRYABLE_STATUSES.has(response.status) || attempt === MAX_FETCH_ATTEMPTS) {
        return response;
      }

      console.warn('[substack] retrying feed request after HTTP response', {
        attempt,
        ...getResponseInfo(response),
      });
      await response.body?.cancel();
    } catch (error) {
      if (attempt === MAX_FETCH_ATTEMPTS) throw error;

      console.warn('[substack] retrying feed request after fetch error', {
        attempt,
        error: describeError(error),
      });
    }

    await delay(500 * 2 ** (attempt - 1));
  }

  throw new Error('Substack feed request exhausted retries without a response');
}

function getResponseInfo(response: Response, body?: string) {
  return {
    finalUrl: response.url,
    status: response.status,
    ok: response.ok,
    contentType: response.headers.get('content-type'),
    cfRay: response.headers.get('cf-ray'),
    cfMitigated: response.headers.get('cf-mitigated'),
    ...(body === undefined
      ? {}
      : {
          bodyLength: body.length,
          bodyPrefix: body.trim().slice(0, 120).replace(/\s+/g, ' '),
        }),
  };
}

function describeError(error: unknown) {
  if (error instanceof Error) {
    return {
      name: error.name,
      message: error.message,
      cause: error.cause ? String(error.cause) : undefined,
    };
  }

  return String(error);
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function stripHtml(html: string): string {
  return html.replace(/<[^>]*>/g, '').trim();
}
