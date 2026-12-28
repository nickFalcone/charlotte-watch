import type { Env } from '../_lib/env';

// The body is relayed from the FAA unmodified, so it must never render as a same-origin
// document: browsers run XHTML <script> elements in XML. public/_headers does not apply to
// Pages Functions responses, so the protective headers are set here.
const FEED_HEADERS = {
  'Content-Type': 'text/plain; charset=utf-8',
  'X-Content-Type-Options': 'nosniff',
  'Content-Security-Policy': "default-src 'none'; sandbox",
  'Cache-Control': 'private, max-age=900',
};

export const onRequestGet: PagesFunction<Env> = async context => {
  // Check KV cache (15min TTL shared across all clients)
  const CACHE_KEY = 'alerts:faa';
  try {
    const cached = await context.env.CACHE.get(CACHE_KEY);
    if (cached) {
      return new Response(cached, { status: 200, headers: FEED_HEADERS });
    }
  } catch (e) {
    console.error('KV cache read error:', e);
  }

  try {
    const response = await fetch('https://nasstatus.faa.gov/api/airport-status-information');

    if (!response.ok) {
      return new Response(JSON.stringify({ error: `FAA returned ${response.status}` }), {
        status: response.status,
        headers: { 'Content-Type': 'application/json', 'Cache-Control': 'private, max-age=900' },
      });
    }

    const data = await response.text();

    // Store in KV cache (15min TTL); failures are non-fatal
    try {
      await context.env.CACHE.put(CACHE_KEY, data, { expirationTtl: 900 });
    } catch (e) {
      console.error('KV cache write error:', e);
    }

    return new Response(data, { status: response.status, headers: FEED_HEADERS });
  } catch {
    return new Response(JSON.stringify({ error: 'Failed to fetch FAA status' }), {
      status: 500,
      headers: { 'Content-Type': 'application/json' },
    });
  }
};
