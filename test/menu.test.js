import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { handleBoard } from '../api/board.js';
import { createCatalog } from '../public/catalog.js';
import menu from '../public/menu.json' with { type: 'json' };
import { createRequestSearch } from '../public/request-search.js';
import restaurants from '../public/restaurants.json' with { type: 'json' };

const catalog = createCatalog(menu, restaurants);
const search = createRequestSearch(catalog);

test('permanent IDs are unique and independent of dish names, numbers and prices', () => {
  assert.equal(catalog.byId.size, menu.length);
  for (const dish of menu) {
    assert.ok(dish.id.startsWith(dish.restaurantId + '-'));
    assert.equal('price' in dish, false);
    assert.equal(catalog.byId.get(dish.id).priceCents, dish.priceCents);
  }
  const dish = menu.find(item => item.id === 'pizzeria-memo-doener-dueruem');
  const changed = { ...dish, name: 'New name', originalName: 'New original', menuNumber: null, priceCents: 950 };
  assert.equal(createCatalog([changed], restaurants).byId.get(dish.id).priceCents, 950);
  assert.throws(() => createCatalog([dish, changed], restaurants), /duplicate/);
  assert.throws(() => createCatalog([{ ...dish, priceCents: 8.5 }], restaurants), /priceCents/);
});

test('menu search ranks names and aliases ahead of ingredients and handles typos', () => {
  for (const [query, expected] of [
    ['pizza magherita', 'Pizza Margherita'],
    ['bolgonese', 'Spaghetti Bolognese'],
    ['dueruem', 'Döner Dürüm'],
    ['dönner', 'Döner Sandwich'],
    ['thunfischpizza', 'Pizza Kansas'],
    ['garnelen curry', 'Tagliatelle della Chef'],
    ['cola light 0,5', 'Coca Cola Light 0,5l'],
    ['pizza 503', 'Pizza Berlin Medium'],
  ]) {
    assert.equal(search(query, [])[0]?.text, expected, query);
  }
  assert.deepEqual(search('01', []).map(({ text }) => text), ['Pizza Burak Medium']);
  assert.deepEqual(search('#225', []).map(({ text }) => text), ['Ketchup', 'Mayonnaise']);
  assert.deepEqual(search('qxyzabc', []), []);
  const [cola] = search('fritz-kola', []);
  assert.equal(cola.item.restaurantName, 'Pizzeria Memo');
  assert.equal(cola.item.priceCents, 325);
});

test('renamed dishes keep their original menu identity and are searchable by either name', () => {
  for (const [name, originalName, number] of [
    ['Döner Dürüm', 'Drehspieß Rolle', '132'],
    ['Döner Sandwich', 'Drehspieß Tasche', '130'],
  ]) {
    const previous = [{ text: originalName, createdAt: '2026-12-10' }];
    for (const query of [name, originalName, number]) {
      const [result] = search(query, previous);
      assert.equal(result.text, name);
      assert.equal(result.item.originalName, originalName);
      assert.equal(result.item.id, catalog.resolveId(JSON.stringify(['pizzeria-memo', number, originalName])));
    }
  }
});

test('earlier custom orders are still searchable without duplicating menu entries', () => {
  const requests = [
    { text: 'Pizza Margherita', createdAt: '2026-12-10' },
    { text: 'Pilzrisotto mit extra Parmesan', createdAt: '2026-12-09' },
    { text: '  pilzrisotto mit extra Parmesan  ', createdAt: '2026-12-08' },
  ];
  assert.deepEqual(search('pilzrisoto', requests), [{ text: 'Pilzrisotto mit extra Parmesan' }]);
  assert.equal(search('pizza margherita', requests).filter(({ text }) => text === 'Pizza Margherita').length, 1);
  assert.equal(search('', requests)[0].text, 'Pilzrisotto mit extra Parmesan');
});

test('API snapshots prices for selected items and leaves custom orders unpriced', async (t) => {
  const folder = mkdtempSync(join(tmpdir(), 'basti-eats-menu-test-'));
  const file = join(folder, 'requests.json');
  const env = {
    BOARD_DATA_FILE: file, PAYMENTS_DATA_FILE: '', KV_REST_API_URL: '', KV_REST_API_TOKEN: '',
    UPSTASH_REDIS_REST_URL: '', UPSTASH_REDIS_REST_TOKEN: '', NODE_ENV: 'test', VERCEL: '',
  };
  const previous = Object.fromEntries(Object.keys(env).map((key) => [key, process.env[key]]));
  Object.assign(process.env, env);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(folder, { recursive: true, force: true });
  });
  writeFileSync(file, '[]');
  const post = (body) => handleBoard(new Request('http://localhost/api/board', {
    method: 'POST', body: JSON.stringify({ name: 'Alex', ...body }),
  }));
  const entry = catalog.items.find(({ name }) => name === 'Pizza Margherita');
  const ketchup = catalog.items.find(({ name }) => name === 'Ketchup');
  const mayo = catalog.items.find(({ name }) => name === 'Mayonnaise');
  assert.notEqual(ketchup.id, mayo.id);

  assert.equal((await post({ text: entry.name, menuItemId: 'missing' })).status, 400);
  assert.equal((await post({ text: 'Pizza Margherita, extra scharf', menuItemId: entry.id })).status, 400);
  const selected = await post({ text: entry.name, menuItemId: entry.id, menuItem: { priceCents: 1 } });
  assert.equal(selected.status, 201);
  const { request } = await selected.json();
  assert.deepEqual(request.menuItem, {
    id: entry.id, restaurantId: 'pizzeria-memo', restaurantName: 'Pizzeria Memo',
    menuNumber: '02', priceCents: 800, description: entry.description,
  });
  const custom = await post({ text: entry.name });
  assert.equal(custom.status, 201);
  assert.equal((await custom.json()).request.menuItem, undefined);
  const dish = { text: entry.name, menuItemId: entry.id };
  for (const modification of [42, 'x'.repeat(201)]) {
    assert.equal((await post({ ...dish, modification })).status, 400);
  }
  assert.equal((await post({ text: 'Custom', modification: 'extra' })).status, 400);
  const modified = await post({ ...dish, modification: '  ohne   Zwiebeln  ' });
  assert.equal(modified.status, 201);
  const standard = await post({ ...dish, modification: '   ' });
  assert.equal((await standard.json()).request.modification, undefined);
  const response = await handleBoard(new Request('http://localhost/api/board'));
  const { requests } = await response.json();
  assert.deepEqual(requests[0].menuItem, request.menuItem);
  assert.equal(requests[1].menuItem, undefined);
  assert.equal(requests[2].text, entry.name);
  assert.equal(requests[2].modification, 'ohne Zwiebeln');
  assert.deepEqual(requests[2].menuItem, request.menuItem);
});
