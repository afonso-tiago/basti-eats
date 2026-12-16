import { requestTextKey } from './request-text.js';

export function createCatalog(menu, restaurants) {
  const restaurantsById = new Map(restaurants.map((restaurant) => [restaurant.id, restaurant]));
  const items = [];
  const byId = new Map();
  const legacyIds = new Map();
  for (const { id, restaurantId, name, originalName, menuNumber, description, priceCents, searchAliases = [] } of menu) {
    const restaurant = restaurantsById.get(restaurantId);
    if (!restaurant) continue;
    if (typeof id !== 'string' || !/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id) || byId.has(id)) {
      throw new Error(`Invalid or duplicate menu ID for ${name}`);
    }
    if (!Number.isSafeInteger(priceCents) || priceCents < 0) throw new Error(`Invalid priceCents for ${id}`);
    const item = {
      id, restaurantId, name, originalName, menuNumber, description, priceCents,
      restaurantName: restaurant.name, searchAliases: originalName ? [originalName, ...searchAliases] : searchAliases,
    };
    items.push(item);
    byId.set(id, item);
    // Old orders and browser drafts used a serialized tuple. Never guess on a collision.
    const legacy = JSON.stringify([restaurantId, menuNumber, originalName ?? name]);
    legacyIds.set(legacy, legacyIds.has(legacy) ? null : id);
  }
  const resolveId = (id) => legacyIds.get(id) ?? id;
  const byName = new Map();
  for (const item of items) {
    for (const name of [item.name, item.originalName]) {
      if (!name) continue;
      const key = requestTextKey(name);
      // A previous free-text order is not enough to disambiguate identical names.
      byName.set(key, byName.has(key) ? null : item);
    }
  }
  return { items, byId, byName, restaurantsById, resolveId };
}

export function menuSnapshot({ name, searchAliases, ...snapshot }) {
  return snapshot;
}
