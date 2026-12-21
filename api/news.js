import Parser from 'rss-parser';

const parser = new Parser({
  timeout: 9000,
  headers: { 'User-Agent': 'Mozilla/5.0 (compatible; DailyPulse/3.0)' },
  customFields: {
    item: [
      ['media:content', 'mediaContent', { keepArray: true }],
      ['media:thumbnail', 'mediaThumbnail', { keepArray: true }],
      ['image', 'rssImage']
    ]
  }
});

const ALLOWED_TOPICS = new Set([
  'WORLD', 'NATION', 'BUSINESS', 'TECHNOLOGY',
  'ENTERTAINMENT', 'SPORTS', 'SCIENCE', 'HEALTH'
]);

const ALLOWED_COUNTRIES = new Set(['IN', 'US', 'GB', 'CA', 'AU']);
const INDIAN_LANGS = new Set(['ta', 'hi', 'te', 'ml', 'kn', 'mr', 'bn', 'gu', 'pa']);

// Direct publisher RSS feeds that include REAL press photos for each story
const PUBLISHER_TOPIC_FEEDS = {
  TECHNOLOGY: [
    { name: 'The Verge', url: 'https://www.theverge.com/rss/index.xml' },
    { name: 'TechCrunch', url: 'https://techcrunch.com/feed/' }
  ],
  BUSINESS: [
    { name: 'BBC Business', url: 'https://feeds.bbci.co.uk/news/business/rss.xml' },
    { name: 'Economic Times', url: 'https://economictimes.indiatimes.com/rssfeedstopstories.cms' }
  ],
  SPORTS: [
    { name: 'ESPNcricinfo', url: 'https://www.espncricinfo.com/rss/content/story/feeds/0.xml' },
    { name: 'BBC Sport', url: 'https://feeds.bbci.co.uk/sport/rss.xml' }
  ],
  WORLD: [
    { name: 'BBC World', url: 'https://feeds.bbci.co.uk/news/world/rss.xml' },
    { name: 'The Hindu', url: 'https://www.thehindu.com/news/international/feeder/default.rss' }
  ],
  NATION: [
    { name: 'The Hindu', url: 'https://www.thehindu.com/news/national/feeder/default.rss' },
    { name: 'NDTV India', url: 'https://feeds.feedburner.com/ndtvnews-india-news' }
  ],
  ENTERTAINMENT: [
    { name: 'BBC Entertainment', url: 'https://feeds.bbci.co.uk/news/entertainment_and_arts/rss.xml' },
    { name: 'The Hindu', url: 'https://www.thehindu.com/entertainment/feeder/default.rss' }
  ],
  SCIENCE: [
    { name: 'BBC Science', url: 'https://feeds.bbci.co.uk/news/science_and_environment/rss.xml' },
    { name: 'The Hindu', url: 'https://www.thehindu.com/sci-tech/science/feeder/default.rss' }
  ],
  HEALTH: [
    { name: 'BBC Health', url: 'https://feeds.bbci.co.uk/news/health/rss.xml' },
    { name: 'The Hindu', url: 'https://www.thehindu.com/sci-tech/health/feeder/default.rss' }
  ]
};

// Regional language feeds with real press photos
const REGIONAL_PHOTO_FEEDS = {
  ta: { name: 'BBC Tamil', url: 'https://feeds.bbci.co.uk/tamil/rss.xml' },
  hi: { name: 'BBC Hindi', url: 'https://feeds.bbci.co.uk/hindi/rss.xml' },
  te: { name: 'BBC Telugu', url: 'https://feeds.bbci.co.uk/telugu/rss.xml' },
  mr: { name: 'BBC Marathi', url: 'https://feeds.bbci.co.uk/marathi/rss.xml' },
  bn: { name: 'BBC Bengali', url: 'https://feeds.bbci.co.uk/bengali/rss.xml' },
  gu: { name: 'BBC Gujarati', url: 'https://feeds.bbci.co.uk/gujarati/rss.xml' },
  pa: { name: 'BBC Punjabi', url: 'https://feeds.bbci.co.uk/punjabi/rss.xml' }
};

const str = v => String(Array.isArray(v) ? v[0] : (v ?? ''));

function buildLocale(country, lang = 'en') {
  const gl = INDIAN_LANGS.has(lang) ? 'IN' : (ALLOWED_COUNTRIES.has(country) ? country : 'IN');
  return `hl=${lang}-${gl}&gl=${gl}&ceid=${gl}:${lang}`;
}

function extractImage(item) {
  if (item.enclosure?.url && /^https?:\/\//i.test(item.enclosure.url)) {
    return item.enclosure.url;
  }
  if (Array.isArray(item.mediaContent)) {
    for (const m of item.mediaContent) {
      if (m?.$?.url && /^https?:\/\//i.test(m.$.url)) return m.$.url;
    }
  }
  if (Array.isArray(item.mediaThumbnail)) {
    for (const m of item.mediaThumbnail) {
      if (m?.$?.url && /^https?:\/\//i.test(m.$.url)) return m.$.url;
    }
  }
  if (typeof item.rssImage === 'string' && /^https?:\/\//i.test(item.rssImage)) {
    return item.rssImage;
  }
  const html = item['content:encoded'] || item.content || item.summary || '';
  const match = html.match(/<img[^>]+src=["'](https?:\/\/[^"']+)["']/i);
  if (match && match[1] && !match[1].includes('googleusercontent.com/s2/favicons')) {
    return match[1];
  }
  return '';
}

function toArticles(feed, sourceReq) {
  return (feed.items || []).slice(0, 15).flatMap(item => {
    const rawTitle = (item.title || '').trim();
    const dateObj = new Date(item.isoDate || item.pubDate || Date.now());
    if (!rawTitle || !item.link || isNaN(dateObj)) return [];

    let publisher = sourceReq.publisher || '';
    let title = rawTitle;

    if (!publisher) {
      const parts = rawTitle.split(' - ');
      publisher = parts.length > 1 ? parts.pop().trim() : (feed.title || 'News');
      title = parts.join(' - ').trim() || rawTitle;
    }

    return [{
      title,
      publisher,
      link: item.link,
      image: extractImage(item),
      tag: sourceReq.tag,
      type: sourceReq.type,
      publishedAt: dateObj.toISOString(),
      dateKey: dateObj.toISOString().split('T')[0]
    }];
  });
}

export default async function handler(req, res) {
  try {
    const q = req.query || {};
    const city = str(q.city).trim().slice(0, 60);
    const country = str(q.country || 'IN').toUpperCase();
    const lang = /^[a-z]{2}$/i.test(str(q.lang)) ? str(q.lang).toLowerCase() : 'en';
    const topics = str(q.topics || 'TECHNOLOGY,SPORTS,BUSINESS');
    const keywords = str(q.keywords);

    const locale = buildLocale(country, lang);
    const requests = [];

    // 1. Location-based local news (Google News RSS)
    if (city) {
      requests.push({
        tag: `Local: ${city}`,
        type: 'location',
        url: `https://news.google.com/rss/headlines/section/geo/${encodeURIComponent(city)}?${locale}`,
        fallbackUrl: `https://news.google.com/rss/search?q=${encodeURIComponent(`${city} when:7d`)}&${locale}`
      });
    }

    // 2. Regional language photo-rich feed (when non-English is selected)
    if (lang !== 'en' && REGIONAL_PHOTO_FEEDS[lang]) {
      const rf = REGIONAL_PHOTO_FEEDS[lang];
      requests.push({
        tag: 'REGIONAL',
        type: 'topic',
        publisher: rf.name,
        url: rf.url
      });
    }

    // 3. Topic feeds: use direct publisher RSS (real press photos!) for English, Google News RSS for regional
    [...new Set(topics.split(',').map(t => t.trim().toUpperCase()))]
      .filter(t => ALLOWED_TOPICS.has(t))
      .forEach(topic => {
        if (lang === 'en' && PUBLISHER_TOPIC_FEEDS[topic]) {
          PUBLISHER_TOPIC_FEEDS[topic].forEach(pub => {
            requests.push({
              tag: topic,
              type: 'topic',
              publisher: pub.name,
              url: pub.url
            });
          });
        } else {
          requests.push({
            tag: topic,
            type: 'topic',
            url: `https://news.google.com/rss/headlines/section/topic/${topic}?${locale}`
          });
        }
      });

    // 4. Custom keyword feeds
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
      requests.push({
        tag: 'WORLD',
        type: 'topic',
        publisher: 'BBC World',
        url: 'https://feeds.bbci.co.uk/news/world/rss.xml'
      });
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

    // Merge, deduplicate, and prioritize stories with real press photos slightly within the same day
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
    res.status(200).json({ updatedAt: new Date().toISOString(), lang, count: articles.length, articles });
  } catch (err) {
    console.error(err);
    res.status(500).json({ error: 'Failed to load news', articles: [] });
  }
}
