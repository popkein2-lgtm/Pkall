import assert from 'node:assert/strict';
import test from 'node:test';
import {
  extractBestDirectStreamFromHtml,
  extractRedirectFromHtml,
} from './linkResolver.ts';

test('extracts HLS .m3u8 from Dean Edwards packed JS', () => {
  const html = `
    <html><body><script>
      eval(function(p,a,c,k,e,d){return p}('0({1:"2://3.4/5/6.7"});',8,8,'setup|file|https|cdn|moviehost|hls|master|m3u8'.split('|'),0,{}))
    </script></body></html>
  `;
  const found = extractBestDirectStreamFromHtml(html, 'https://moviehost.example/watch/1', false);
  assert.ok(found);
  assert.equal(found.streamType, 'hls');
  assert.equal(found.url, 'https://cdn.moviehost/hls/master.m3u8');
});

test('extracts direct MP4 from JSON-LD contentUrl', () => {
  const html = `
    <html><head>
      <script type="application/ld+json">
        {"@context":"https://schema.org","@type":"VideoObject","name":"Demo","contentUrl":"https://media.example.org/videos/full-movie.mp4"}
      </script>
    </head><body></body></html>
  `;
  const found = extractBestDirectStreamFromHtml(html, 'https://example.org/movie/123', false);
  assert.ok(found);
  assert.equal(found.streamType, 'direct');
  assert.equal(found.url, 'https://media.example.org/videos/full-movie.mp4');
});

test('extracts base64 atob encoded HLS stream URL', () => {
  const encoded = Buffer.from('https://stream.example.net/live/index.m3u8?token=abc', 'utf8').toString('base64');
  const html = `<html><body><script>var src = atob("${encoded}");</script></body></html>`;
  const found = extractBestDirectStreamFromHtml(html, 'https://example.net/watch', false);
  assert.ok(found);
  assert.equal(found.streamType, 'hls');
  assert.equal(found.url, 'https://stream.example.net/live/index.m3u8?token=abc');
});

test('extracts direct MP4 from URL-encoded string and skips YouTube when disallowed', () => {
  const encoded = encodeURIComponent('https://files.example.io/clip/film.mp4');
  const html = `<html><body><script>var x="${encoded}"; var yt="https://youtube.com/watch?v=dQw4w9WgXcQ.mp4";</script></body></html>`;
  const found = extractBestDirectStreamFromHtml(html, 'https://example.io/page', false);
  assert.ok(found);
  assert.equal(found.url, 'https://files.example.io/clip/film.mp4');
});

test('extracts extensionless direct video from typed <source> tag', () => {
  const html = `<html><body><video><source src="https://cdn.example.com/stream?id=99&token=xyz" type="video/mp4" /></video></body></html>`;
  const found = extractBestDirectStreamFromHtml(html, 'https://example.com/watch/99', false);
  assert.ok(found);
  assert.equal(found.streamType, 'direct');
  assert.equal(found.url, 'https://cdn.example.com/stream?id=99&token=xyz');
});

test('extracts HLS stream from typed JS player config using master.txt', () => {
  const html = `<html><body><script>jwplayer("p").setup({ sources: [{ file: "https://edge.example.tv/hls/master.txt?k=1", type: "hls" }] });</script></body></html>`;
  const found = extractBestDirectStreamFromHtml(html, 'https://example.tv/embed/abc', false);
  assert.ok(found);
  assert.equal(found.streamType, 'hls');
  assert.equal(found.url, 'https://edge.example.tv/hls/master.txt?k=1');
});

test('extracts redirect target from meta refresh and JS location assignment', () => {
  const htmlMeta = `<html><head><meta http-equiv="refresh" content="0;url=https://player.example.org/e/77"></head></html>`;
  assert.equal(
    extractRedirectFromHtml(htmlMeta, 'https://outer.example.org/go'),
    'https://player.example.org/e/77'
  );
  const htmlJs = `<html><body><script>window.location.href = "https://cdnplayer.example.org/v/88";</script></body></html>`;
  assert.equal(
    extractRedirectFromHtml(htmlJs, 'https://outer.example.org/go'),
    'https://cdnplayer.example.org/v/88'
  );
});

test('extracts MediaFire direct video URL regardless of attribute order', () => {
  const htmlIdFirst = `<html><body><a id="downloadButton" class="btn" href="https://download123.mediafire.com/abc/video.mp4">Download</a></body></html>`;
  const found1 = extractBestDirectStreamFromHtml(htmlIdFirst, 'https://www.mediafire.com/file/abc/video.mp4/file', false);
  assert.ok(found1);
  assert.equal(found1.url, 'https://download123.mediafire.com/abc/video.mp4');

  const htmlHrefFirst = `<html><body><a href="https://download456.mediafire.com/xyz/film.mp4" id="downloadButton">Download</a></body></html>`;
  const found2 = extractBestDirectStreamFromHtml(htmlHrefFirst, 'https://www.mediafire.com/file/xyz/film.mp4/file', false);
  assert.ok(found2);
  assert.equal(found2.url, 'https://download456.mediafire.com/xyz/film.mp4');
});

test('preserves direct .mp4 URL in deepMode even when upstream returns 403 Forbidden', async () => {
  const { resolvePastedMediaLink } = await import('./linkResolver.ts');
  const origFetch = globalThis.fetch;
  globalThis.fetch = async () =>
    new Response('<html><body>403 Forbidden</body></html>', {
      status: 403,
      headers: { 'content-type': 'text/html' },
    });
  try {
    const result = await resolvePastedMediaLink('https://cdn.example.org/protected/movie.mp4?token=1', {
      deep: true,
    });
    assert.equal(result.streamType, 'direct');
    assert.equal(result.directStreamUrl, 'https://cdn.example.org/protected/movie.mp4?token=1');
    assert.equal(result.embedUrl, null);
    assert.equal(Boolean(result.isWebPageFallback), false);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('fetchWithForbiddenBypass retries without Referer on 403 and succeeds', async () => {
  const { fetchWithForbiddenBypass } = await import('./linkResolver.ts');
  const origFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async (_input, init) => {
    calls += 1;
    const hdrs = new Headers(init?.headers);
    if (hdrs.has('referer')) {
      return new Response('Forbidden hotlink', { status: 403 });
    }
    return new Response(new Uint8Array([0, 0, 0, 24]), {
      status: 200,
      headers: { 'content-type': 'video/mp4' },
    });
  };
  try {
    const res = await fetchWithForbiddenBypass('https://cdn.example.org/video.mp4', {
      mode: 'video',
      referer: 'https://other.example.net/page',
      timeoutMs: 3000,
    });
    assert.ok(res);
    assert.equal(res.status, 200);
    assert.ok(calls >= 2);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('fetchWithForbiddenBypass unlocks subdomain MP4 CDNs using apex domain Referer/Origin', async () => {
  const { deriveParentSiteOrigins, fetchWithForbiddenBypass } = await import('./linkResolver.ts');
  assert.deepEqual(
    deriveParentSiteOrigins(new URL('https://media.agasobanuyenow.com/download/ep1.mp4')),
    ['https://agasobanuyenow.com', 'https://www.agasobanuyenow.com']
  );
  assert.deepEqual(
    deriveParentSiteOrigins(new URL('https://cdn.movies.co.uk/stream/clip.mp4')),
    ['https://movies.co.uk', 'https://www.movies.co.uk']
  );

  const origFetch = globalThis.fetch;
  globalThis.fetch = async (_input, init) => {
    const hdrs = new Headers(init?.headers);
    if (hdrs.get('referer') === 'https://example-movies.test/' && hdrs.get('origin') === 'https://example-movies.test') {
      return new Response(new Uint8Array([0, 0, 0, 32]), {
        status: 206,
        headers: { 'content-type': 'video/mp4', 'content-range': 'bytes 0-3/100' },
      });
    }
    return new Response('Forbidden', { status: 403, headers: { 'content-type': 'text/plain' } });
  };
  try {
    const res = await fetchWithForbiddenBypass('https://media.example-movies.test/download/ep1.mp4', {
      mode: 'video',
      range: 'bytes=0-3',
      timeoutMs: 3000,
    });
    assert.ok(res);
    assert.equal(res.status, 206);
    assert.equal(res.workingHeaders.Origin, 'https://example-movies.test');
    assert.equal(res.workingHeaders.Referer, 'https://example-movies.test/');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('fetchWithForbiddenBypass dynamically retries using Access-Control-Allow-Origin hint from 403', async () => {
  const { fetchWithForbiddenBypass } = await import('./linkResolver.ts');
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (_input, init) => {
    const hdrs = new Headers(init?.headers);
    if (hdrs.get('origin') === 'https://owner-portal.example.org') {
      return new Response(new Uint8Array([0, 0, 0, 24]), {
        status: 200,
        headers: { 'content-type': 'video/mp4' },
      });
    }
    return new Response('Forbidden', {
      status: 403,
      headers: {
        'content-type': 'text/plain',
        'access-control-allow-origin': 'https://owner-portal.example.org',
      },
    });
  };
  try {
    const res = await fetchWithForbiddenBypass('https://bucket-123.example-cdn.net/movie.mp4', {
      mode: 'video',
      timeoutMs: 3000,
    });
    assert.ok(res);
    assert.equal(res.status, 200);
    assert.equal(res.workingHeaders.Origin, 'https://owner-portal.example.org');
  } finally {
    globalThis.fetch = origFetch;
  }
});



