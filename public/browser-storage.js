export const requestDraftKey = 'basti-eats:request-draft:';
export const modificationDraftKey = 'basti-eats:modification-draft:';
export const menuDraftKey = 'basti-eats:menu-draft:';

const versionKey = 'basti-eats:storage-version';

function removeKeys(storage, prefixes) {
  for (let i = storage.length - 1; i >= 0; i--) {
    const key = storage.key(i);
    if (key && prefixes.some(prefix => key.startsWith(prefix))) storage.removeItem(key);
  }
}

export function migrateBrowserStorage(storage) {
  const version = Number(storage.getItem(versionKey)) || 0;
  if (version < 1) {
    // Clear drafts that predate stable dish IDs and modifications.
    removeKeys(storage, [requestDraftKey, menuDraftKey, modificationDraftKey]);
    storage.setItem(versionKey, '1');
  }
  if (version < 2) {
    // Remove private directories saved by the former password sync.
    removeKeys(storage, ['basti-eats:payment-links:']);
    storage.setItem(versionKey, '2');
  }
}
