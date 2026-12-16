import { mkdir, writeFile } from 'node:fs/promises';
import { loadEnvFile } from 'node:process';

try {
  loadEnvFile();
} catch (error) {
  if (error.code !== 'ENOENT') throw error;
}

const env = process.env;
const [url, token] = env.KV_REST_API_URL && env.KV_REST_API_TOKEN
  ? [env.KV_REST_API_URL, env.KV_REST_API_TOKEN]
  : [env.UPSTASH_REDIS_REST_URL, env.UPSTASH_REDIS_REST_TOKEN];
if (!url || !token || new URL(url).protocol !== 'https:') {
  throw new Error('Set UPSTASH_REDIS_REST_URL (HTTPS) and UPSTASH_REDIS_REST_TOKEN in .env.');
}

const response = await fetch(url, {
  method: 'POST',
  headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
  body: JSON.stringify(['HGETALL', 'basti-eats:payment-links:v1']),
  signal: AbortSignal.timeout(15000),
});
if (!response.ok) throw new Error(`Upstash returned HTTP ${response.status}.`);
const { result } = await response.json();
if (!Array.isArray(result) || !result.length || result.length % 2) {
  throw new Error('No directory returned. Check the database and credentials. No backup written.');
}

const links = Object.create(null);
for (let i = 0; i < result.length; i += 2) links[result[i]] = result[i + 1];

const file = '.data/upstash-payment-links-backup.json';
await mkdir('.data', { recursive: true, mode: 0o700 });
await writeFile(file, JSON.stringify(links, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
console.log(`Saved ${result.length / 2} entries to ${file}.`);
