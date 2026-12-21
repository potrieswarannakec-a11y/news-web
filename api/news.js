import Parser from 'rss-parser';

const parser = new Parser({
  timeout: 10000,
  headers: { 'User-Agent': 'DailyNewsAggregator/1.0' }
});

const ALLOWED_TOPICS = new Set([
  'WORLD', 'NATION', 'BUSINESS', 'TECHNOLOGY',
  'ENTERTAINMENT', 'SPORTS', 'SCIENCE', 'HEALTH'
]);
const ALLOWED_COUNTRIES = new Set(['IN', 'US', 'GB', 'CA', 'AU']);

// Query params can arrive as arrays (?city=a&city=b); always reduce to a string
const str = v => String(Array.isArray(v) ? v[0] : (v ?? ''));

function buildLocale(country, lang = 'en') {
  const gl = ALLOWED_COUNTRIES.has(country) ? country : 'IN';
  return `hl=${lang}-${gl}&gl=${gl}&ceid=${gl}:${lang}`;
}

function toArticles(feed, sourceReq) {
  return (feed.items || []).slice(0, 20).flatMap(item => {
    const rawTitle = (item.title || '').trim();
    const dateObj = new Date(item.isoDate || item.pubDate || Date.now());
    // Skip bad items instead of letting one invalid date break the whole feed
    if (!rawTitle || !item.link || isNaN(dateObj)) return [];

    const parts = rawTitle.split(' - ');
    const publisher = parts.length > 1 ? parts.pop().trim() : 'News';
    const title = parts.join(' - ').trim() || rawTitle;

    return [{
      title,
      publisher,
      link: item.link,
      tag: sourceReq.tag,
      type: sourceReq.type,
      publishedAt: dateObj.toISOString(),
      dateKey: dateObj.toISOString().split('T')[0] // UTC; the frontend recomputes in local time
    }];
  });
}

export default async function handler(req, res) {
  try {
    const q = req.query || {};
    const city = str(q.city).trim().slice(0, 60);
    const country = str(q.country || 'IN').toUpperCase();
    const lang = /^[a-z]{2}$/i.test(str(q.lang)) ? str(q.lang).toLowerCase() : 'en';
    const topics = str(q.topics || 'TECHNOLOGY,SPORTS');
    const keywords = str(q.keywords);

    const locale = buildLocale(country, lang);
    const requests = [];

    // 1. Location-based local news (falls back to a search if the geo feed is empty)
    if (city) {
      requests.push({
        tag: `Local: ${city}`,
        type: 'location',
        url: `https://news.google.com/rss/headlines/section/geo/${encodeURIComponent(city)}?${locale}`,
        fallbackUrl: `https://news.google.com/rss/search?q=${encodeURIComponent(`${city} when:7d`)}&${locale}`
      });
    }

    // 2. Topic feeds
    [...new Set(topics.split(',').map(t => t.trim().toUpperCase()))]
      .filter(t => ALLOWED_TOPICS.has(t))
      .forEach(topic => {
        requests.push({
          tag: topic,
          type: 'topic',
          url: `https://news.google.com/rss/headlines/section/topic/${topic}?${locale}`
        });
      });

    // 3. Custom keyword feeds (last 7 days)
    keywords
      .split(',')
      .map(k => k.trim().slice(0, 40))
      .filter(Boolean)
      .slice(0, 5)
      .forEach(keyword => {
        requests.push({
          tag: keyword,
          type: 'keyword',
          url: `https://news.google.com/rss/search?q=${encodeURIComponent(`${keyword} when:7d`)}&${locale}`
        });
      });

    if (requests.length === 0) {
      requests.push({ tag: 'TOP STORIES', type: 'topic', url: `https://news.google.com/rss?${locale}` });
    }

    const settled = await Promise.allSettled(
      requests.map(async sourceReq => {
        let items = [];
        try {
          items = toArticles(await parser.parseURL(sourceReq.url), sourceReq);
        } catch (e) { /* try fallback below */ }
        if (items.length === 0 && sourceReq.fallbackUrl) {
          items = toArticles(await parser.parseURL(sourceReq.fallbackUrl), sourceReq);
        }
        return items;
      })
    );

    // Merge, dedupe by headline, newest first
    const seen = new Set();
    const articles = settled
      .filter(r => r.status === 'fulfilled')
      .flatMap(r => r.value)
      .filter(a => {
        const key = a.title.toLowerCase();
        if (seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .sort((a, b) => new Date(b.publishedAt) - new Date(a.publishedAt));

    res.setHeader('Cache-Control', 's-maxage=900, stale-while-revalidate=300');
    res.status(200).json({ updatedAt: new Date().toISOString(), count: articles.length, articles });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load news', articles: [] });
  }
}
