import { requestTextKey } from './request-text.js';

export function createCatalog(menu, restaurants) {
  const restaurantsById = new Map(restaurants.map((restaurant) => [restaurant.id, restaurant]));
  const items = menu.flatMap(({ restaurantId, name, menuNumber, description, price, searchAliases }) => {
    const restaurant = restaurantsById.get(restaurantId);
    if (!restaurant) return [];
    // Menu numbers can be missing or shared by multiple dishes.
    const id = JSON.stringify([restaurantId, menuNumber, name]);
    return [{
      id, restaurantId, name, menuNumber, description, priceCents: Math.round(price * 100),
      restaurantName: restaurant.name, searchAliases: searchAliases ?? [],
    }];
  });
  const byId = new Map(items.map((item) => [item.id, item]));
  const byName = new Map();
  for (const item of items) {
    const key = requestTextKey(item.name);
    // A previous free-text order is not enough to disambiguate identical names.
    byName.set(key, byName.has(key) ? null : item);
  }
  return { items, byId, byName, restaurantsById };
}
