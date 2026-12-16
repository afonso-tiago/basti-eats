import assert from 'node:assert/strict';
import { test } from 'node:test';
import { migrateBrowserStorage } from '../public/browser-storage.js';

function storageFor(entries) {
  const values = new Map(Object.entries(entries));
  return {
    get length() { return values.size; },
    key: index => [...values.keys()][index],
    getItem: key => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: key => values.delete(key),
  };
}

test('first load runs both migrations across users and keeps subsequent drafts', () => {
  const kept = {
    'basti-eats:user-name': 'Alex',
    'basti-eats:theme': 'dark',
    'basti-eats:open-payment-link:alex': 'false',
    'other:request-draft:alex': 'other',
  };
  const obsolete = {
    'basti-eats:payment-links:alex': 'private',
    'basti-eats:request-draft:alex': 'Falafel',
    'basti-eats:menu-draft:alex': 'old-id',
    'basti-eats:modification-draft:kim': 'extra',
  };
  const storage = storageFor({ ...kept, ...obsolete });
  migrateBrowserStorage(storage);
  for (const [key, value] of Object.entries(kept)) assert.equal(storage.getItem(key), value);
  for (const key of Object.keys(obsolete)) assert.equal(storage.getItem(key), null);
  assert.equal(storage.getItem('basti-eats:storage-version'), '2');

  storage.setItem('basti-eats:request-draft:alex', 'new draft');
  migrateBrowserStorage(storage);
  assert.equal(storage.getItem('basti-eats:request-draft:alex'), 'new draft');
});

test('older clients leave newer storage versions alone', () => {
  const storage = storageFor({ 'basti-eats:storage-version': '3', 'basti-eats:menu-draft:kim': 'dish' });
  migrateBrowserStorage(storage);
  assert.equal(storage.getItem('basti-eats:storage-version'), '3');
  assert.equal(storage.getItem('basti-eats:menu-draft:kim'), 'dish');
});

test('version 2 clears private directories once without resetting version 1 drafts', () => {
  const storage = storageFor({
    'basti-eats:storage-version': '1',
    'basti-eats:payment-links:alex': 'private',
    'basti-eats:payment-links:kim': 'private',
    'basti-eats:open-payment-link:alex': 'false',
    'basti-eats:request-draft:alex': 'Falafel Dürüm',
    'basti-eats:menu-draft:alex': 'dish',
    'basti-eats:modification-draft:alex': 'extra',
  });
  migrateBrowserStorage(storage);
  assert.equal(storage.getItem('basti-eats:storage-version'), '2');
  assert.equal(storage.getItem('basti-eats:payment-links:alex'), null);
  assert.equal(storage.getItem('basti-eats:payment-links:kim'), null);
  assert.equal(storage.getItem('basti-eats:open-payment-link:alex'), 'false');
  assert.equal(storage.getItem('basti-eats:request-draft:alex'), 'Falafel Dürüm');
  assert.equal(storage.getItem('basti-eats:menu-draft:alex'), 'dish');
  assert.equal(storage.getItem('basti-eats:modification-draft:alex'), 'extra');
  storage.key = () => assert.fail('Already migrated storage should not be scanned again');
  migrateBrowserStorage(storage);
});
