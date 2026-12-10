import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { normalizePaymentLinks } from '../public/payment-links.js';
import { getStore } from '../server/storage.js';

const maxAttempts = 10;
const windowSeconds = 60;
const digest = (value) => createHash('sha256').update(value).digest();

function json(data, status, headers) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'private, no-store', ...headers } });
}

export async function handlePaymentLinks(request) {
  if (request.method !== 'POST') return json({ error: 'Methode nicht erlaubt.' }, 405, { Allow: 'POST' });
  const expected = process.env.PAYMENT_LINKS_PASSWORD;
  if (!expected) return json({ error: 'Die Synchronisierung ist noch nicht eingerichtet.' }, 503);

  if (!/^application\/json(?:\s*;|$)/i.test(request.headers.get('content-type') ?? '')) {
    return json({ error: 'Sende ein gültiges JSON-Objekt.' }, 415);
  }
  let password;
  try {
    ({ password } = await request.json());
    if (typeof password !== 'string' || !password || password.length > 512) throw new Error();
  } catch {
    return json({ error: 'Gib ein gültiges Passwort ein.' }, 400);
  }

  try {
    // Vercel supplies this header. Ignore forwarded client headers on the local server.
    const client = process.env.VERCEL ? request.headers.get('x-vercel-forwarded-for') || 'unknown' : 'local';
    const key = createHmac('sha256', expected).update(client).digest('hex');
    const store = getStore();
    if (await store.countPaymentLinkSync(key, windowSeconds) > maxAttempts) {
      return json({ error: 'Zu viele Versuche. Warte eine Minute und versuche es erneut.' }, 429,
        { 'Retry-After': String(windowSeconds) });
    }
    if (!timingSafeEqual(digest(password), digest(expected))) {
      return json({ error: 'Das Passwort ist falsch.' }, 403);
    }
    return json({ links: normalizePaymentLinks(await store.listPaymentLinks()) }, 200);
  } catch {
    console.error('Payment link directory unavailable.');
    return json({ error: 'Die Zahlungslinks konnten gerade nicht geladen werden.' }, 503);
  }
}

export default { fetch: handlePaymentLinks };
