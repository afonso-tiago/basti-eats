import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { userFromName } from '../public/identity.js';
import { paymentKey } from '../public/payments.js';
import { boardDay } from './board.js';

export const redisKey = 'basti-eats:requests:v1';
const paymentsKey = 'basti-eats:payments:v1';

export function redisCommand(url, token) {
  return async function command(...args) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(8000),
    });
    const { result, error } = await response.json();
    if (!response.ok || error) throw new Error(`Redis command ${args[0]} failed (${response.status})`);
    return result;
  };
}

function redisStore(url, token) {
  const command = redisCommand(url, token);
  return {
    async list() {
      return (await command('HVALS', redisKey)).map((item) => JSON.parse(item));
    },
    async listPayments() {
      return (await command('HVALS', paymentsKey)).map((item) => JSON.parse(item));
    },
    async get(id) {
      const item = await command('HGET', redisKey, id);
      return item === null ? null : JSON.parse(item);
    },
    async add(item) {
      await command('HSET', redisKey, item.id, JSON.stringify(item));
    },
    async remove(id) {
      await command('HDEL', redisKey, id);
    },
    async pay(payment) {
      await command('HSET', paymentsKey, paymentKey(payment), JSON.stringify(payment));
    },
  };
}

function demoRequests() {
  const now = Date.now();
  const today = boardDay(new Date(now));
  const minute = 60_000;
  const past = now - 26 * 60 * minute;
  function minutesAgo(minutes) {
    const timestamp = now - minutes * minute;
    return boardDay(new Date(timestamp)) === today ? timestamp : now;
  }
  const sample = [
    ['Basti', 'Scharfe Hähnchen-Bowl mit extra Avocado', false, minutesAgo(18)],
    ['Alex', 'Pizza Margherita mit Beilagensalat', true, minutesAgo(26)],
    ['Sam', 'Falafel-Wrap ohne Zwiebeln', false, minutesAgo(38)],
    ['Kim', 'Miso-Ramen mit extra Pilzen', true, minutesAgo(52)],
    ['Alex', 'Gemüse-Burrito mit Guacamole', true, past],
    ['Basti', 'Katsu-Curry mit Hähnchen', true, past - 15 * minute],
  ];
  return sample.map(([userName, text, paid, date]) => ({
    id: randomUUID(), userId: userFromName(userName).id, userName, text, paid, createdAt: new Date(date).toISOString(),
  }));
}

function localRecords(file, initialRecords) {
  function write(records) {
    mkdirSync(dirname(file), { recursive: true });
    const temporaryFile = `${file}.${process.pid}.tmp`;
    writeFileSync(temporaryFile, JSON.stringify(records, null, 2) + '\n', { mode: 0o600 });
    renameSync(temporaryFile, file);
  }

  function read() {
    try {
      const records = JSON.parse(readFileSync(file, 'utf8'));
      if (!Array.isArray(records)) throw new Error(`Expected an array in ${file}. See docs/data-formats.md.`);
      return records;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const records = initialRecords();
      write(records);
      return records;
    }
  }

  return { read, write };
}

function localStore(requestFile, paymentFile) {
  if (requestFile === paymentFile) throw new Error('Orders and payments require different files.');
  const requests = localRecords(requestFile, demoRequests);
  const payments = localRecords(paymentFile, () => []);

  return {
    list: requests.read,
    listPayments: payments.read,
    get(id) {
      return requests.read().find((item) => item.id === id);
    },
    add(item) {
      requests.write([...requests.read(), item]);
    },
    remove(id) {
      requests.write(requests.read().filter((item) => item.id !== id));
    },
    pay(payment) {
      const key = paymentKey(payment);
      const others = payments.read().filter((item) => paymentKey(item) !== key);
      payments.write([...others, payment]);
    },
  };
}

export function getStore() {
  const {
    KV_REST_API_URL, KV_REST_API_TOKEN,
    UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN,
    VERCEL, NODE_ENV, BOARD_DATA_FILE, PAYMENTS_DATA_FILE,
  } = process.env;

  if (KV_REST_API_URL && KV_REST_API_TOKEN) return redisStore(KV_REST_API_URL, KV_REST_API_TOKEN);
  if (UPSTASH_REDIS_REST_URL && UPSTASH_REDIS_REST_TOKEN) {
    return redisStore(UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN);
  }
  if (KV_REST_API_URL || KV_REST_API_TOKEN || UPSTASH_REDIS_REST_URL || UPSTASH_REDIS_REST_TOKEN || VERCEL || NODE_ENV === 'production') {
    throw new Error('Configure KV_REST_API_URL and KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.');
  }
  const requestFile = resolve(BOARD_DATA_FILE || '.data/requests.json');
  const paymentFile = PAYMENTS_DATA_FILE ? resolve(PAYMENTS_DATA_FILE) : resolve(dirname(requestFile), 'payments.json');
  return localStore(requestFile, paymentFile);
}
