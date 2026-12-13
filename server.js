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
  tokenExpiresAt = Date.now() + 1000 * 60 * 30; // 30 min cache
  return cachedToken;
}

app.use(express.static(path.join(__dirname, 'public')));

app.get('/api/redgifs/search', async (req, res) => {
  const q = String(req.query.q || 'sensual').trim();
  try {
    const token = await getRedgifsToken();
    const apiUrl = `https://api.redgifs.com/v2/gifs/search?search_text=${encodeURIComponent(q)}&count=9`;
    const r = await fetch(apiUrl, {
      headers: { Authorization: `Bearer ${token}` }
    });
    if (!r.ok) throw new Error(`RedGIFs API status ${r.status}`);
    const data = await r.json();
    const gifs = (data.gifs || []).map(g => ({
      id: g.id,
      thumb: (g.urls && (g.urls.thumbnail || g.urls.poster)) || '',
      mp4: (g.urls && (g.urls.sd || g.urls.hd)) || ''
    }));
    res.json({ gifs });
  } catch (err) {
    res.status(502).json({ error: 'RedGIFs API unavailable', details: err.message });
  }
});

app.get('*', (req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.listen(PORT, () => {
  console.log(`Yuppe server running on http://localhost:${PORT}`);
});
