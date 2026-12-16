export const requestDraftKey = 'basti-eats:request-draft:';
export const modificationDraftKey = 'basti-eats:modification-draft:';
export const menuDraftKey = 'basti-eats:menu-draft:';

const versionKey = 'basti-eats:storage-version';

export function migrateBrowserStorage(storage) {
  if (Number(storage.getItem(versionKey)) >= 1) return;

  // Clear drafts for all users on this device before restoring the active user's order.
  const prefixes = [requestDraftKey, menuDraftKey, modificationDraftKey];
  for (let i = storage.length - 1; i >= 0; i--) {
    const key = storage.key(i);
    if (key && prefixes.some(prefix => key.startsWith(prefix))) storage.removeItem(key);
  }
  storage.setItem(versionKey, '1');
}
