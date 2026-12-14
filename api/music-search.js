export default async function handler(req, res) {
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET');
    return res.status(405).json({ error: 'Use GET for song search.' });
  }

  const query = typeof req.query.q === 'string' ? req.query.q.trim() : '';
  if (!query || query.length > 120) return res.status(400).json({ error: 'Enter a song or artist name.' });
  const key = process.env.YOUTUBE_DATA_API_KEY;
  if (!key) return res.status(503).json({ error: 'Song search is not configured on this deployment.' });

  const params = new URLSearchParams({
    part: 'snippet',
    type: 'video',
    videoCategoryId: '10',
    videoEmbeddable: 'true',
    videoSyndicated: 'true',
    safeSearch: 'strict',
    maxResults: '8',
    q: query,
    key,
  });
  try {
    const upstream = await fetch('https://www.googleapis.com/youtube/v3/search?' + params, {
      signal: AbortSignal.timeout(8000),
    });
    if (!upstream.ok) return res.status(502).json({ error: 'YouTube search is unavailable right now. Try again later.' });
    const data = await upstream.json();
    const results = (data.items ?? []).flatMap(({ id, snippet }) =>
      /^[A-Za-z0-9_-]{11}$/.test(id?.videoId ?? '') && snippet?.title
        ? [{ id: id.videoId, title: snippet.title, artist: snippet.channelTitle ?? '' }]
        : []);
    res.setHeader('Cache-Control', 'public, s-maxage=600');
    return res.status(200).json({ results });
  } catch {
    return res.status(502).json({ error: 'Could not reach YouTube search. Try again later.' });
  }
}
