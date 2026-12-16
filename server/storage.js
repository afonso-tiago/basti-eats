import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { userFromName } from '../public/identity.js';
import { paymentKey } from '../public/payments.js';
import { boardDay } from './board.js';

const redisKey = 'basti-eats:requests:v1';
const paymentsKey = 'basti-eats:payments:v1';

function redisStore(url, token) {
  async function command(...args) {
    const response = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(args),
      signal: AbortSignal.timeout(8000),
    });
    const { result, error } = await response.json();
    if (!response.ok || error) throw new Error(`Redis command ${args[0]} failed (${response.status})`);
    return result;
  }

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

function localStore(file) {
  function write(data) {
    mkdirSync(dirname(file), { recursive: true });
    const temporaryFile = `${file}.${process.pid}.tmp`;
    writeFileSync(temporaryFile, JSON.stringify(data, null, 2));
    renameSync(temporaryFile, file);
  }

  function read() {
    try {
      const data = JSON.parse(readFileSync(file, 'utf8'));
      return Array.isArray(data) ? { requests: data, payments: [] } : data;
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
      const data = { requests: demoRequests(), payments: [] };
      write(data);
      return data;
    }
  }

  return {
    list() {
      return read().requests;
    },
    listPayments() {
      return read().payments;
    },
    get(id) {
      return read().requests.find((item) => item.id === id);
    },
    add(item) {
      const data = read();
      data.requests.push(item);
      write(data);
    },
    remove(id) {
      const data = read();
      data.requests = data.requests.filter((item) => item.id !== id);
      write(data);
    },
    pay(payment) {
      const data = read();
      const key = paymentKey(payment);
      data.payments = data.payments.filter((item) => paymentKey(item) !== key);
      data.payments.push(payment);
      write(data);
    },
  };
}

export function getStore() {
  const {
    KV_REST_API_URL, KV_REST_API_TOKEN,
    UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN,
    VERCEL, NODE_ENV, BOARD_DATA_FILE,
  } = process.env;

  if (KV_REST_API_URL && KV_REST_API_TOKEN) return redisStore(KV_REST_API_URL, KV_REST_API_TOKEN);
  if (UPSTASH_REDIS_REST_URL && UPSTASH_REDIS_REST_TOKEN) {
    return redisStore(UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN);
  }
  if (KV_REST_API_URL || KV_REST_API_TOKEN || UPSTASH_REDIS_REST_URL || UPSTASH_REDIS_REST_TOKEN || VERCEL || NODE_ENV === 'production') {
    throw new Error('Configure KV_REST_API_URL and KV_REST_API_TOKEN, or UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN.');
  }
  return localStore(resolve(BOARD_DATA_FILE || '.data/requests.json'));
}
