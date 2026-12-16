import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { handleBoard } from '../api/board.js';
import { parseEuros, paymentDrafts, paymentTotals } from '../public/payments.js';
import { boardDay } from '../server/board.js';

test('amount entry parses euro and cent digits without rounding', () => {
  for (const [value, expected] of [['12,05', 1205], ['0.1', 10], [',50', 50], ['.5', 50], ['9999,99', 999999], ['2', 200], ['0', 0]]) {
    assert.equal(parseEuros(value), expected);
  }
  for (const value of ['1e2', '-1', '12,345', '10000', '']) assert.equal(parseEuros(value), null);
});

test('payment defaults use own prices for paid and only other orders for money requests', () => {
  const own = [{ id: 'a', menuItem: { priceCents: 325 } }, { id: 'b', menuItem: { priceCents: 800 } }];
  assert.equal(paymentDrafts({ kind: 'open' }, own, own).receive.amount, '');
  const day = [...own, { id: 'c', menuItem: { priceCents: 1150 } }, { id: 'd', text: 'Custom order' }];
  assert.deepEqual(paymentDrafts({ kind: 'open', amountCents: null }, own, day), {
    paid: { amount: '11,25', hasUnpricedItems: false },
    receive: { amount: '11,50', hasUnpricedItems: true },
  });
  assert.deepEqual(paymentDrafts({ kind: 'open', amountCents: null }, own, day, 1090), {
    paid: { amount: '11,25', hasUnpricedItems: false },
    receive: { amount: '0,60', hasUnpricedItems: true },
  });
  assert.equal(paymentDrafts({ kind: 'open', amountCents: null }, own, day, 4000).receive.amount, '0,00');
  assert.deepEqual(paymentDrafts({ kind: 'paid', amountCents: 950 }, [day.at(-1), ...own], day), {
    paid: { amount: '9,50', hasUnpricedItems: false },
    receive: { amount: '11,50', hasUnpricedItems: false },
  });
  assert.deepEqual(paymentDrafts({ kind: 'receive', amountCents: 2100 }, own, day, 1090), {
    paid: { amount: '11,25', hasUnpricedItems: false },
    receive: { amount: '21,00', hasUnpricedItems: false },
  });
  assert.deepEqual(paymentDrafts({ kind: 'open', amountCents: null }, [day.at(-1)], [day.at(-1)]), {
    paid: { amount: '', hasUnpricedItems: false },
    receive: { amount: '', hasUnpricedItems: false },
  });
});

test('historical payments with unknown amounts stay paid and do not inflate totals', () => {
  assert.deepEqual(paymentTotals([
    { kind: 'paid', amountCents: 1250 },
    { kind: 'paid', amountCents: 75 },
    { kind: 'paid', amountCents: null },
    { kind: 'receive', amountCents: 1800 },
    { kind: 'receive', amountCents: 2200 },
    { kind: 'open', amountCents: null },
  ]), { paid: 1325, requested: 4000, withoutAmount: 1 });
});

function paymentBoard(t) {
  const folder = mkdtempSync(join(tmpdir(), 'basti-eats-test-'));
  const file = join(folder, 'requests.json');
  const paymentsFile = join(folder, 'payments.json');
  const localEnv = {
    BOARD_DATA_FILE: file, PAYMENTS_DATA_FILE: '', KV_REST_API_URL: '', KV_REST_API_TOKEN: '',
    UPSTASH_REDIS_REST_URL: '', UPSTASH_REDIS_REST_TOKEN: '', NODE_ENV: 'test', VERCEL: '',
  };
  const previous = Object.fromEntries(Object.keys(localEnv).map((key) => [key, process.env[key]]));
  Object.assign(process.env, localEnv);
  t.after(() => {
    for (const [key, value] of Object.entries(previous)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    rmSync(folder, { recursive: true, force: true });
  });

  const now = new Date();
  const day = boardDay(now);
  const history = '2024-01-01';
  writeFileSync(file, JSON.stringify([
    { id: 'alex', userId: 'alex', userName: 'Alex', createdAt: now.toISOString(), text: 'Pizza' },
    { id: 'kim', userId: 'kim', userName: 'Kim', createdAt: now.toISOString(), text: 'Ramen' },
    { id: 'alex-history', userId: 'alex', userName: 'Alex', createdAt: `${history}T12:00:00Z`, text: 'Ramen' },
  ]));

  async function board(method, body) {
    const response = await handleBoard(new Request('http://localhost/api/board', { method, body: JSON.stringify(body) }));
    return { status: response.status, data: await response.json() };
  }
  const patch = (options = {}) => board('PATCH', { day, name: '  ALEX  ', kind: 'paid', amountCents: 1225, ...options });

  return { file, paymentsFile, day, history, board, patch };
}

test('board saves, edits and resets the current participant’s payment', async (t) => {
  const { file, paymentsFile, day, history, board, patch } = paymentBoard(t);
  assert.deepEqual((await board('GET')).data.payments, []);
  assert.equal((await patch({ userId: 'kim' })).status, 403);
  assert.equal((await patch({ name: 'Sam' })).status, 404);
  assert.equal((await patch({ kind: 'partial' })).status, 400);
  for (const invalid of [-1, 0, '1225', 12.25, 1000000, null]) {
    assert.equal((await patch({ amountCents: invalid })).status, 400);
  }

  const originalOrders = readFileSync(file, 'utf8');
  assert.deepEqual(JSON.parse(readFileSync(paymentsFile, 'utf8')), []);
  const saved = await patch();
  assert.equal(saved.status, 200);
  assert.deepEqual(saved.data.payment, { day, userId: 'alex', kind: 'paid', amountCents: 1225 });
  assert.equal(readFileSync(file, 'utf8'), originalOrders);
  assert.deepEqual(JSON.parse(readFileSync(paymentsFile, 'utf8')), [saved.data.payment]);
  const newOrder = await board('POST', { name: 'Alex', text: 'Wrap' });
  assert.equal(newOrder.status, 201);
  assert.equal(Object.hasOwn(newOrder.data.request, 'paid'), false);
  assert.equal(JSON.parse(readFileSync(file, 'utf8')).length, 4);
  assert.deepEqual(JSON.parse(readFileSync(paymentsFile, 'utf8')), [saved.data.payment]);
  const withAddedOrder = (await board('GET')).data;
  assert.deepEqual(withAddedOrder.payments, [saved.data.payment]);

  assert.equal((await patch({ kind: 'receive', amountCents: 3000 })).status, 200);
  assert.equal((await patch({ name: 'Kim', kind: 'receive', amountCents: 1100 })).status, 200);
  assert.equal((await patch({ day: history })).status, 200);
  const multiple = (await board('GET')).data.payments;
  assert.equal(multiple.filter((item) => item.day === day && item.kind === 'receive').length, 2);

  assert.equal((await patch({ name: 'Kim', paymentLinkRecipientId: 'alex' })).data.confirmedRecipientId, 'alex');
  assert.equal((await patch({ name: 'Kim', paymentLinkRecipientId: 'other' })).data.confirmedRecipientId, null);
  assert.equal((await patch({ name: 'Kim', day: history, paymentLinkRecipientId: 'alex' })).status, 404);
  await board('POST', { name: 'Sam', text: 'Salat' });
  await patch({ name: 'Sam', kind: 'receive' });
  const withoutUniqueRecipient = await patch({ name: 'Kim', paymentLinkRecipientId: 'alex', amountCents: 1100 });
  assert.equal(withoutUniqueRecipient.status, 200);
  assert.equal(withoutUniqueRecipient.data.confirmedRecipientId, null);

  const reset = await patch({ kind: 'open' });
  assert.deepEqual(reset.data.payment, { day, userId: 'alex', kind: 'open', amountCents: null });
  const final = (await board('GET')).data;
  assert.equal(final.payments.find((item) => item.userId === 'kim').amountCents, 1100);
  assert.equal(final.payments.find((item) => item.day === history).kind, 'paid');
  assert.equal(final.payments.find((item) => item.day === day && item.userId === 'alex').kind, 'open');
});

test('requesters can only confirm an open payment for another participant on the same day', async (t) => {
  const { day, history, board, patch } = paymentBoard(t);
  const confirm = (options = {}) => patch({ userId: 'kim', confirmReceipt: true, ...options });
  assert.equal((await confirm()).status, 403);
  await patch({ kind: 'receive' });
  assert.equal((await patch({ userId: 'kim' })).status, 403);
  assert.equal((await confirm({ userId: 'alex' })).status, 400);
  assert.equal((await confirm({ userId: 'sam' })).status, 404);
  assert.equal((await confirm({ paymentLinkRecipientId: 'alex' })).status, 400);
  for (const kind of ['open', 'receive']) assert.equal((await confirm({ kind })).status, 400);
  const saved = await confirm();
  assert.deepEqual(saved.data, { payment: { day, userId: 'kim', kind: 'paid', amountCents: 1225 } });
  assert.equal((await confirm({ amountCents: 300 })).status, 409);
  assert.equal((await board('GET')).data.payments.find(p => p.userId === 'kim').amountCents, 1225);
  await patch({ name: 'Kim', kind: 'receive' });
  assert.equal((await confirm()).status, 409);
  await patch({ name: 'Kim', kind: 'open' });
  assert.equal((await confirm()).status, 200);
  await patch({ kind: 'receive', day: history });
  await patch({ kind: 'paid' });
  await patch({ name: 'Kim', kind: 'open' });
  assert.equal((await confirm()).status, 403);
});
