const express = require('express');
const path = require('path');
const { Readable } = require('stream');

const app = express();
const PORT = process.env.PORT || 3000;

let cachedToken = null;
let tokenExpiresAt = 0;

async function getRedgifsToken(forceRefresh = false) {
  if (!forceRefresh && cachedToken && Date.now() < tokenExpiresAt) {
    return cachedToken;
  }
  const res = await fetch('https://api.redgifs.com/v2/auth/temporary', {
    headers: { 'User-Agent': 'Mozilla/5.0' }
  });
  if (!res.ok) throw new Error(`Token HTTP ${res.status}`);
  const data = await res.json();
  cachedToken = data.token;
  tokenExpiresAt = Date.now() + 1000 * 60 * 25;
  return cachedToken;
}

async function rgFetch(url) {
  let token = await getRedgifsToken();
  let r = await fetch(url, {
    headers: { 'Authorization': `Bearer ${token}`, 'User-Agent': 'Mozilla/5.0' }
  });
  if (r.status === 401) {
    token = await getRedgifsToken(true);
    r = await fetch(url, {
      headers: { 'Authorization': `Bearer ${token}`, 'User-Agent': 'Mozilla/5.0' }
    });
  }
  return r;
}

app.use(express.static(__dirname));

// Search by Niche first, then fallback to tag search
app.get('/api/redgifs/search', async (req, res) => {
  const q = String(req.query.q || '').trim();
  const page = Math.max(1, Number(req.query.page || 1));
  try {
    let rawGifs = [];

    if (!q || q.toLowerCase() === 'trending') {
      const r = await rgFetch(`https://api.redgifs.com/v2/gifs/search?order=trending&count=12&page=${page}`);
      if (r.ok) {
        const data = await r.json();
        rawGifs = data.gifs || [];
      }
    } else {
      // 1. Try finding matching niche
      const nicheRes = await rgFetch(`https://api.redgifs.com/v2/niches/search?query=${encodeURIComponent(q)}&count=3`);
      if (nicheRes.ok) {
        const nicheData = await nicheRes.json();
        const niches = nicheData.niches || [];
        if (niches.length > 0) {
          const slug = niches[0].id;
          const gifsRes = await rgFetch(`https://api.redgifs.com/v2/niches/${encodeURIComponent(slug)}/gifs?order=trending&count=12&page=${page}`);
          if (gifsRes.ok) {
            const gData = await gifsRes.json();
            rawGifs = gData.gifs || [];
          }
        }
      }
      // 2. Fallback to tag search if niche returned empty
      if (rawGifs.length === 0) {
        const tagRes = await rgFetch(`https://api.redgifs.com/v2/gifs/search?tags=${encodeURIComponent(q)}&order=trending&count=12&page=${page}`);
        if (tagRes.ok) {
          const tData = await tagRes.json();
          rawGifs = tData.gifs || [];
        }
      }
    }

    const gifs = rawGifs
      .map(g => {
        const rawThumb = (g.urls && (g.urls.thumbnail || g.urls.poster)) || '';
        const rawMp4 = (g.urls && (g.urls.sd || g.urls.hd)) || '';
        return {
          id: g.id,
          thumb: rawThumb ? `/api/redgifs/thumb?url=${encodeURIComponent(rawThumb)}` : '',
          mp4: rawMp4 ? `/api/redgifs/video?url=${encodeURIComponent(rawMp4)}` : ''
        };
      })
      .filter(g => g.mp4);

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
      headers: { 'Referer': 'https://www.redgifs.com/', 'User-Agent': 'Mozilla/5.0' }
    });
    if (!r.ok) return res.status(r.status).end();
    res.setHeader('Content-Type', r.headers.get('content-type') || 'image/jpeg');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    const buf = Buffer.from(await r.arrayBuffer());
    res.send(buf);
  } catch (e) {
    res.status(502).end();
  }
});

// Stream MP4 with HTTP Range support for iOS Safari <video>
app.get('/api/redgifs/video', async (req, res) => {
  const url = String(req.query.url || '');
  if (!/^https:\/\/[a-z0-9.-]*redgifs\.com\//i.test(url)) {
    return res.status(400).send('Invalid URL');
  }
  try {
    const headers = {
      'Referer': 'https://www.redgifs.com/',
      'User-Agent': 'Mozilla/5.0'
    };
    if (req.headers.range) {
      headers['Range'] = req.headers.range;
    }
    const r = await fetch(url, { headers });
    if (!r.ok && r.status !== 206) return res.status(r.status).end();

    res.status(r.status);
    ['content-type', 'content-length', 'content-range', 'accept-ranges'].forEach(h => {
      const val = r.headers.get(h);
      if (val) res.setHeader(h, val);
    });
    if (!r.headers.get('accept-ranges')) {
      res.setHeader('Accept-Ranges', 'bytes');
    }
    if (r.body) {
      Readable.fromWeb(r.body).pipe(res);
    } else {
      res.end();
    }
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
