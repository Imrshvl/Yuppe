const express = require('express');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;

let cachedToken = null;
let tokenExpiresAt = 0;

async function getRedgifsToken() {
  if (cachedToken && Date.now() < tokenExpiresAt) {
    return cachedToken;
  }
  const res = await fetch('https://api.redgifs.com/v2/auth/temporary');
  if (!res.ok) throw new Error('Failed to obtain RedGIFs token');
  const data = await res.json();
  cachedToken = data.token;
  tokenExpiresAt = Date.now() + 1000 * 60 * 30;
  return cachedToken;
}

app.use(express.static(__dirname));

app.get('/api/redgifs/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const order = q ? 'best' : 'trending';
  try {
    const token = await getRedgifsToken();
    const apiUrl = q
      ? `https://api.redgifs.com/v2/gifs/search?search_text=${encodeURIComponent(q)}&order=${order}&count=12`
      : `https://api.redgifs.com/v2/feeds/home?order=trending&count=12`;
    const r = await fetch(apiUrl, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!r.ok) throw new Error(`RedGIFs API status ${r.status}`);
    const data = await r.json();
    const gifs = (data.gifs || []).map(g => {
      const rawThumb = (g.urls && (g.urls.thumbnail || g.urls.poster)) || '';
      return {
        id: g.id,
        thumb: rawThumb ? `/api/redgifs/thumb?url=${encodeURIComponent(rawThumb)}` : '',
        mp4: (g.urls && (g.urls.sd || g.urls.hd)) || ''
      };
    });
    res.json({ gifs });
  } catch (err) {
    res.status(502).json({ error: 'RedGIFs API unavailable', details: err.message });
  }
});

app.get('/api/redgifs/thumb', async (req, res) => {
  const url = String(req.query.url || '');
  if (!/^https:\/\/[a-z0-9.-]*redgifs\.com\//i.test(url)) {
    return res.status(400).send('Invalid URL');
  }
  try {
    const r = await fetch(url, {
      headers: {
        'Referer': 'https://www.redgifs.com/',
        'User-Agent': 'Mozilla/5.0'
      }
    });
    if (!r.ok) return res.status(r.status).end();
    const ct = r.headers.get('content-type') || 'image/jpeg';
    res.setHeader('Content-Type', ct);
    res.setHeader('Cache-Control', 'public, max-age=3600');
    const buf = Buffer.from(await r.arrayBuffer());
    res.send(buf);
  } catch (e) {
    res.status(502).end();
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Yuppe server running on http://localhost:${PORT}`);
});
