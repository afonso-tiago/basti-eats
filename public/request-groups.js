import { alphabetical, disclosureId, groupBy, icon, infoButton, requestGroup, textElement } from './board-ui.js';
import { formatEuros, menuPrice } from './payments.js';
import { requestTextKey } from './request-text.js';

export function requestList(items, { clock, removeRequest }) {
  const list = textElement('ul', 'request-list', '');
  list.setAttribute('role', 'list');
  for (const item of [...items].sort((a, b) => alphabetical.compare(a.text, b.text))) {
    const row = textElement('li', 'request-row', '');
    const time = textElement('time', 'request-byline', clock.format(new Date(item.createdAt)));
    time.dateTime = item.createdAt;
    const label = textElement('div', 'request-entry', '');
    const name = textElement('strong', 'request-text', item.text);
    const cents = menuPrice(item);
    if (removeRequest && cents !== null) {
      const line = textElement('div', 'catalog-line', '');
      line.append(textElement('span', 'catalog-price', formatEuros(cents)), name);
      label.classList.add('catalog-order');
      label.append(line);
    } else {
      label.append(name);
    }
    if (item.modification) label.append(textElement('span', 'request-modification', item.modification));
    if (removeRequest && item.menuItem?.description) {
      label.append(textElement('p', 'request-byline catalog-description', item.menuItem.description));
    }
    label.append(time);
    row.append(label);
    if (!removeRequest && cents !== null) {
      row.classList.add('payment-order-detail');
      const price = textElement('span', 'catalog-price', '');
      price.append(textElement('span', 'sr-only', 'Menüpreis: '), formatEuros(cents));
      row.append(price);
    }
    if (removeRequest) {
      const remove = textElement('button', 'remove-request', '');
      remove.type = 'button';
      remove.dataset.removeRequest = item.id;
      remove.setAttribute('aria-label', `Bestellung „${[item.text, item.modification].filter(Boolean).join(', ')}“ entfernen`);
      remove.title = 'Bestellung entfernen';
      remove.append(icon('trash'));
      remove.addEventListener('click', () => removeRequest(item));
      row.append(remove);
    }
    list.append(row);
  }
  return list;
}

function orderGroups(items) {
  const list = textElement('ul', 'group-list', '');
  list.setAttribute('role', 'list');
  const orders = groupBy(items, (item) => item.menuItem ? `menu:${item.menuItem.id}` : `text:${requestTextKey(item.text)}`);
  for (const [key, requests] of [...orders].sort(([, a], [, b]) => alphabetical.compare(a[0].text, b[0].text))) {
    const variants = groupBy(requests, (item) => requestTextKey(item.modification ?? ''));
    const customized = requests.some((item) => item.modification);
    const people = textElement('ul', 'group-people', '');
    people.setAttribute('role', 'list');
    const { day, text, menuItem } = requests[0];
    const label = [];
    if (menuItem) label.push(textElement('span', 'catalog-number', menuItem.menuNumber || '??'));
    const title = textElement('span', 'group-title', '');
    title.append(textElement('strong', 'request-text', text));
    const sortedVariants = [...variants].sort(([a], [b]) => Number(!a) - Number(!b) || alphabetical.compare(a, b));
    for (const [variant, orders] of sortedVariants) {
      const byPerson = groupBy(orders, (item) => item.userId);
      const sortedPeople = [...byPerson.values()].sort((a, b) => alphabetical.compare(a[0].userName, b[0].userName));
      if (customized) {
        const description = variant ? orders[0].modification : 'normal';
        const summary = `${orders.length}× ${description}`;
        title.append(textElement('span', 'variant', summary));
        const group = textElement('li', 'variant-group', '');
        const names = sortedPeople.map(rows => rows[0].userName + (rows.length > 1 ? ` ×${rows.length}` : ''));
        group.append(textElement('strong', '', summary), textElement('span', '', names.join(', ')));
        people.append(group);
      } else {
        for (const personOrders of sortedPeople) {
          const person = textElement('li', '', personOrders[0].userName);
          if (personOrders.length > 1) person.append(textElement('span', 'group-quantity', `×${personOrders.length}`));
          people.append(person);
        }
      }
    }
    label.push(title);
    label.push(textElement('span', 'group-quantity', `×${requests.length}`));
    list.append(requestGroup(`requests:${day}:${key}`, label, people));
  }
  return list;
}

export function restaurantOrderGroups(items, { history, restaurantsById, showRestaurantInfo }) {
  const content = document.createDocumentFragment();
  const restaurants = [...groupBy(items, (item) => item.menuItem?.restaurantId ?? null)]
    .map(([id, requests]) => ({
      id, requests,
      restaurant: id === null ? null : restaurantsById.get(id) ?? {
        name: requests[0].menuItem?.restaurantName || 'Unbekanntes Restaurant',
      },
    }));
  restaurants.sort((a, b) => Number(a.id === null) - Number(b.id === null)
    || alphabetical.compare(a.restaurant?.name ?? '', b.restaurant?.name ?? ''));
  for (const { id, requests, restaurant } of restaurants) {
    const section = textElement('section', 'restaurant-order-group', '');
    const heading = textElement(history ? 'h4' : 'h3', 'restaurant-order-heading', '');
    if (restaurant) {
      const button = infoButton(`Kontakt zu ${restaurant.name}`, () => showRestaurantInfo(restaurant), restaurant.name);
      button.dataset.restaurantInfo = `${requests[0].day}:${id}`;
      heading.append(button);
    } else {
      heading.textContent = 'Ohne Restaurant';
    }
    heading.id = disclosureId('restaurant-heading');
    section.setAttribute('aria-labelledby', heading.id);
    section.append(orderGroups(requests), heading);
    content.append(section);
  }
  return content;
}
