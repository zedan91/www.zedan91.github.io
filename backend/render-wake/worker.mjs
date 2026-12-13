
const ROBOTS_URL = 'https://azobss-backend.onrender.com/robots.txt';
const SLEEPING_ROBOTS = /^user-agent:\s*\*\s*\r?\n\s*disallow:\s*\/\s*$/i;
const ACTIVE_ROBOTS = /^sitemap:\s*https:\/\/www\.azobss\.com\/sitemap\.xml\s*$/im;

async function checkRender() {
  try {
    const response = await fetch(ROBOTS_URL, {
      cf: { cacheTtl: 0 }, redirect: 'manual', signal: AbortSignal.timeout(1800)
    });
    if (!response.ok || !response.headers.get('content-type')?.startsWith('text/plain')) return 'unknown';
    const body = (await response.text()).split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('#')).join('\n');
    // Render's automatic robots.txt denies all paths while the instance is asleep.
    if (SLEEPING_ROBOTS.test(body)) return 'asleep';
    if (ACTIVE_ROBOTS.test(body)) return 'awake';
  } catch (_) {}
  return 'unknown';
}

export default {
  async fetch(request) {
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.pathname !== '/status') return new Response(null, { status: 404 });
    const origin = request.headers.get('origin');
    if (origin && origin !== 'https://www.azobss.com' && origin !== 'https://azobss.com') {
      return new Response(null, { status: 403 });
    }
    return Response.json({ status: await checkRender() }, {
      headers: {
        'access-control-allow-origin': origin || 'https://www.azobss.com',
        'cache-control': 'no-store',
        vary: 'Origin'
      }
    });
  }
};

