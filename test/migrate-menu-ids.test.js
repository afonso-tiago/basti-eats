import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../scripts/migrate-menu-ids.js', import.meta.url));

test('menu migration only changes known snapshot IDs, backs up once and is safe to repeat', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'basti-eats-ids-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const file = join(cwd, 'requests.json');
  const run = (...args) => execFileSync(process.execPath, [script, '--file', file, ...args],
    { cwd, encoding: 'utf8', stdio: 'pipe' });
  const snapshot = {
    id: 'one', text: 'Drehspieß Rolle', modification: 'extra scharf',
    menuItem: { id: '["pizzeria-memo","132","Drehspieß Rolle"]', priceCents: 675, description: 'Old recipe' },
  };
  const free = { id: 'two', text: 'Döner Dürüm' };
  const original = JSON.stringify([snapshot, free]);
  writeFileSync(file, original);
  assert.match(run(), /1 of 2/);
  assert.equal(readFileSync(file, 'utf8'), original);
  run('--apply');
  const expected = { ...snapshot, menuItem: { ...snapshot.menuItem, id: 'pizzeria-memo-doener-dueruem' } };
  assert.deepEqual(JSON.parse(readFileSync(file)), [expected, free]);
  assert.match(run('--apply'), /0 of 2/);
  const backups = join(cwd, '.data/backups');
  assert.equal(readdirSync(backups).length, 1);
  assert.equal(readFileSync(join(backups, readdirSync(backups)[0]), 'utf8'), original);

  const unknown = JSON.stringify([snapshot, { id: 'other', menuItem: { id: '["unknown",null,"Dish"]' } }]);
  writeFileSync(file, unknown);
  assert.throws(() => run('--apply'), /Unmatched legacy ID/);
  assert.equal(readFileSync(file, 'utf8'), unknown);
});

test('reviewed mappings match exact order IDs and preserve unrelated orders', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'basti-eats-reviewed-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const file = join(cwd, 'requests.json');
  const mapping = join(cwd, 'mapping.json');
  const run = () => execFileSync(process.execPath, [script, '--file', file, '--mapping', mapping, '--apply'],
    { cwd, encoding: 'utf8', stdio: 'pipe' });
  const original = { id: 'one', text: 'Falafel ohne scharf', paid: true };
  const later = { ...original, id: 'two' };
  const rule = { orderIds: ['one'], text: original.text, menuItemId: 'pizzeria-memo-falafel-dueruem',
    priceCents: 800, modification: 'nicht scharf' };
  writeFileSync(mapping, JSON.stringify([rule]));
  writeFileSync(file, JSON.stringify([{ ...original, text: 'Changed' }, later]));
  assert.throws(run, /no longer matches/);
  writeFileSync(file, JSON.stringify([original, later]));
  assert.match(run(), /1 of 2/);
  const [first, second] = JSON.parse(readFileSync(file));
  assert.equal(first.text, 'Falafel Dürüm');
  assert.equal(first.modification, rule.modification);
  assert.equal(first.menuItem.priceCents, 800);
  assert.equal(first.menuItem.id, rule.menuItemId);
  assert.equal(first.menuItem.restaurantName, 'Pizzeria Memo');
  assert.equal(first.paid, true);
  assert.deepEqual(second, later);
  assert.match(run(), /0 of 2/);
});
