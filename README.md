# Daily Pulse — Personalized News Aggregator

A lightweight dynamic news app powered by Google News RSS feeds, personalized by each user's location, topic preferences, and custom keywords, and grouped day by day.

## Files
- `index.html` — Single-file frontend with location/topic settings saved in `localStorage`
- `api/news.js` — Serverless Node.js RSS aggregator with 15-minute CDN edge caching
- `package.json` — Dependencies (`rss-parser`)

## Deploy for Free on Vercel
1. Unzip this folder and push its contents (`index.html`, `package.json`, `api/news.js`) to a GitHub repository.
2. Go to https://vercel.com, click **Add New Project**, and import your repository.
3. Click **Deploy** — Vercel will automatically host `index.html` and run `api/news.js` at `/api/news`.
