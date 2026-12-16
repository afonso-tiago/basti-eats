import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { createCatalog, menuSnapshot } from '../public/catalog.js';
import menu from '../public/menu.json' with { type: 'json' };
import restaurants from '../public/restaurants.json' with { type: 'json' };
import { redisCommand, redisKey } from '../server/storage.js';

const { values: { upstash, apply, file, mapping } } = parseArgs({
  options: { upstash: { type: 'boolean' }, apply: { type: 'boolean' }, file: { type: 'string' }, mapping: { type: 'string' } },
});
if (upstash && file) throw new Error('Choose either --upstash or --file.');
const { resolveId, byId } = createCatalog(menu, restaurants);
const path = resolve(file || process.env.BOARD_DATA_FILE || '.data/requests.json');

// Restrict free-text conversions to reviewed order IDs, even if later orders have identical wording.
const reviewed = new Map();
if (mapping) {
  for (const { text, menuItemId, priceCents, modification, orderIds } of JSON.parse(readFileSync(mapping, 'utf8'))) {
    const dish = byId.get(menuItemId);
    if (!dish || dish.priceCents !== priceCents) throw new Error(`Check dish and price for ${menuItemId}`);
    if (modification !== undefined && (typeof modification !== 'string' || !modification.trim() || modification.length > 200)) {
      throw new Error(`Invalid modification for ${text}`);
    }
    if (!Array.isArray(orderIds) || !orderIds.length) throw new Error(`Missing order IDs for ${text}`);
    for (const id of orderIds) {
      if (reviewed.has(id)) throw new Error(`Duplicate mapping for ${id}`);
      reviewed.set(id, { text, dish, modification });
    }
  }
}

function connect() {
  const { KV_REST_API_URL, KV_REST_API_TOKEN, UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN } = process.env;
  const [url, token] = KV_REST_API_URL && KV_REST_API_TOKEN
    ? [KV_REST_API_URL, KV_REST_API_TOKEN] : [UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN];
  if (!url || !token || new URL(url).protocol !== 'https:') throw new Error('Set Upstash REST credentials.');
  console.log('Redis target:', new URL(url).hostname, redisKey);
  return redisCommand(url, token);
}

const command = upstash ? connect() : null;
const source = upstash ? null : readFileSync(path, 'utf8');
const raw = upstash ? await command('HVALS', redisKey) : null;
const orders = upstash ? raw.map(value => JSON.parse(value)) : JSON.parse(source);
if (!Array.isArray(orders)) throw new Error('Expected an array of orders.');
const changes = [];
const seen = new Set();
const updated = orders.map((order, index) => {
  if (!order.id || seen.has(order.id)) throw new Error('Missing or duplicate order ID.');
  seen.add(order.id);
  const match = reviewed.get(order.id);
  if (match) {
    const { text, dish, modification } = match;
    if (order.menuItem?.id === dish.id && order.text === dish.name && order.modification === modification) return order;
    if (order.menuItem || order.text !== text || order.modification !== undefined) {
      throw new Error(`Order ${order.id} no longer matches the review. No changes written.`);
    }
    const next = { ...order, text: dish.name, menuItem: menuSnapshot(dish) };
    if (modification) next.modification = modification;
    changes.push({ index, next });
    console.log(`${order.id}: ${text} -> ${dish.name}${modification ? ' / ' + modification : ''}`);
    return next;
  }
  if (!order.menuItem) return order;
  const { id } = order.menuItem;
  if (typeof id !== 'string' || !id) throw new Error(`Missing menu ID in order ${order.id}`);
  if (!id.startsWith('[')) return order;
  const nextId = resolveId(id);
  if (nextId === id) throw new Error(`Unmatched legacy ID ${id} in order ${order.id}. No changes written.`);
  const next = { ...order, menuItem: { ...order.menuItem, id: nextId } };
  changes.push({ index, next });
  console.log(`${order.id}: ${id} -> ${nextId}`);
  return next;
});
for (const id of reviewed.keys()) {
  if (!seen.has(id)) throw new Error(`Reviewed order ${id} is missing. No changes written.`);
}
console.log(`${apply ? 'Apply' : 'Dry run'}: ${changes.length} of ${orders.length} orders to update.`);

if (apply && changes.length) {
  const backup = `.data/backups/${upstash ? 'upstash' : 'local'}-requests-${Date.now()}.json`;
  mkdirSync('.data/backups', { recursive: true, mode: 0o700 });
  const options = { flag: 'wx', mode: 0o600 };
  writeFileSync(backup, source ?? JSON.stringify(orders, null, 2) + '\n', options);
  console.log('Backup:', backup);
  if (upstash) {
    // Compare every affected record before writing any. Never recreate a deleted order.
    const script = `
      for i = 1, #ARGV, 3 do
        if redis.call('HGET', KEYS[1], ARGV[i]) ~= ARGV[i+1] then return 0 end
      end
      for i = 1, #ARGV, 3 do
        redis.call('HSET', KEYS[1], ARGV[i], ARGV[i+2])
      end
      return #ARGV / 3`;
    const args = changes.flatMap(({ index, next }) => [next.id, raw[index], JSON.stringify(next)]);
    const count = await command('EVAL', script, 1, redisKey, ...args);
    if (count !== changes.length) throw new Error('Orders changed during migration. Run the preview again.');
  } else {
    if (readFileSync(path, 'utf8') !== source) throw new Error('Local orders changed. Run the preview again.');
    const temp = `${path}.${process.pid}.tmp`;
    writeFileSync(temp, JSON.stringify(updated, null, 2) + '\n', options);
    renameSync(temp, path);
  }
  console.log('Migration complete.');
}
