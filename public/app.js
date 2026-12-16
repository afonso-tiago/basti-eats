import { menuDraftKey, migrateBrowserStorage, modificationDraftKey, requestDraftKey } from './browser-storage.js';
import { createCatalog } from './catalog.js';
import { maxNameLength, userFromName } from './identity.js';
import { celebrateRequest } from './ingredient-confetti.js';
import { setupPaymentDialog } from './payment-dialog.js';
import { normalizePaymentLinks, paymentLinkRecipient, paymentUrlForAmount } from './payment-links.js';
import { setupPaymentSettings } from './payment-settings.js';
import { formatEuros, menuPrice, orderPayment, paymentKey, paymentTotals } from './payments.js';
import { createRequestSearch } from './request-search.js';
import { setupRequestSuggestions } from './request-suggestions.js';
import { maxRequestLength, requestTextKey } from './request-text.js';

const byId = (id) => document.getElementById(id);
const nameForm = byId('name-form');
const nameInput = byId('user-name');
const logoutButton = byId('logout-button');
const form = byId('request-form');
const input = byId('request-text');
const selectedDish = byId('selected-dish');
const removeDish = byId('remove-dish');
const modification = byId('modification');
const addButton = byId('add-button');
const ownList = byId('own-request-list');
const groups = byId('request-groups');
const viewTabs = byId('request-tabs');
const tabButtons = [...viewTabs.querySelectorAll('[role="tab"]')];
const panels = [...groups.children];
const paymentSettings = setupPaymentSettings();
const paymentEditor = setupPaymentDialog(byId('payment-dialog'), paymentSettings);
const infoDialog = byId('info-dialog');
const alphabetical = new Intl.Collator('de-DE', { sensitivity: 'base', numeric: true });
const fullDate = new Intl.DateTimeFormat('de-DE', { dateStyle: 'full', timeZone: 'UTC' });
const todayDate = new Intl.DateTimeFormat('de-DE', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
const svgNamespace = 'http://www.w3.org/2000/svg';
const avatarColors = ['peach', 'lilac', 'sage', 'yellow'];
const userStorageKey = 'basti-eats:user-name';

try {
  migrateBrowserStorage(localStorage);
} catch {
  // Storage may be blocked. Retry on the next page load.
}

let currentUser = readStoredUser();
let board;
let clock;
let requestView = 'requests';
let nextDisclosureId = 0;
const expandedGroups = new Set();
const pending = new Set();
let refreshing = false;
let revision = 0;
let selectedMenuItemId;
let menuCatalog;
let menuLoading = false;
let menuLoaded = false;
const noRequests = [];
let restaurantsById = new Map();
let search = createRequestSearch(createCatalog([], []));
const suggestions = setupRequestSuggestions(input, byId('request-suggestions'),
  (query) => search(query, board?.requests ?? noRequests), (item) => {
    setSelectedDish(item?.id);
    if (item) modification.focus();
    saveRequestDraft();
  }, (item) => infoButton(`Details zu ${item.name}`, () => showMenuInfo(item)));

let paymentLinks = {};
async function loadPaymentLinks() {
  try {
    const response = await fetch('/payment-links.json', { cache: 'no-cache', signal: AbortSignal.timeout(8000) });
    if (!response.ok) return;
    paymentLinks = normalizePaymentLinks(await response.json());
    paymentEditor.refreshTransfer();
  } catch {
    // Payments can still be recorded without a transfer link.
  }
}

async function loadMenu() {
  if (menuLoading || menuLoaded) return;
  menuLoading = true;
  try {
    const [menu, restaurants] = await Promise.all(['/menu.json', '/restaurants.json'].map(async (url) => {
      const response = await fetch(url, { signal: AbortSignal.timeout(8000) });
      if (!response.ok) throw new Error('Das Menü konnte nicht geladen werden.');
      return response.json();
    }));
    const catalog = createCatalog(menu, restaurants);
    menuCatalog = catalog;
    reconcileDraft();
    search = createRequestSearch(catalog);
    restaurantsById = catalog.restaurantsById;
    menuLoaded = true;
    if (board && currentUser && requestView === 'requests') renderView();
    suggestions.refresh();
  } catch {
    // The composer and previous requests still work without the catalog.
  } finally {
    menuLoading = false;
  }
}

function readStoredUser() {
  try {
    const user = userFromName(localStorage.getItem(userStorageKey));
    return user && user.name.length <= maxNameLength ? user : null;
  } catch {
    return null;
  }
}

function setSelectedDish(id, extras = '') {
  selectedMenuItemId = id;
  input.hidden = Boolean(id);
  input.required = !id;
  selectedDish.hidden = !id;
  byId('dish-name').textContent = id ? input.value : '';
  removeDish.setAttribute('aria-label', `„${input.value}“ entfernen`);
  modification.value = extras;
}

function reconcileDraft() {
  if (!menuCatalog || !selectedMenuItemId) return;
  const item = menuCatalog.byId.get(menuCatalog.resolveId(selectedMenuItemId));
  if (item?.name === input.value && item.id === selectedMenuItemId) return;
  if (item) {
    input.value = item.name;
    setSelectedDish(item.id, modification.value);
  } else {
    // Preserve the draft as free text if the dish has left the menu.
    input.value = [input.value, modification.value].filter(Boolean).join(', ');
    setSelectedDish();
  }
  saveRequestDraft();
}

function restoreRequestDraft() {
  input.value = '';
  setSelectedDish();
  if (!currentUser) return;
  try {
    input.value = localStorage.getItem(requestDraftKey + currentUser.id) ?? '';
    const id = localStorage.getItem(menuDraftKey + currentUser.id);
    if (id) setSelectedDish(id, localStorage.getItem(modificationDraftKey + currentUser.id) ?? '');
    reconcileDraft();
  } catch {
    // A browser storage error still allows entering a request.
  }
}

function saveRequestDraft() {
  if (!currentUser) return;
  try {
    localStorage.setItem(requestDraftKey + currentUser.id, input.value);
    if (selectedMenuItemId) localStorage.setItem(menuDraftKey + currentUser.id, selectedMenuItemId);
    else localStorage.removeItem(menuDraftKey + currentUser.id);
    if (modification.value) localStorage.setItem(modificationDraftKey + currentUser.id, modification.value);
    else localStorage.removeItem(modificationDraftKey + currentUser.id);
  } catch {
    // A browser storage error still allows submitting the request.
  }
}

function setCurrentUser(user) {
  if (infoDialog.open) infoDialog.close();
  paymentEditor.close();
  paymentSettings.setUser(user?.id);
  announce('');
  currentUser = user;
  requestView = 'requests';
  expandedGroups.clear();
  announce('');
  nameForm.reset();
  restoreRequestDraft();
  suggestions.close();
  renderView();
}

function textElement(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

function icon(name) {
  const svg = document.createElementNS(svgNamespace, 'svg');
  const use = document.createElementNS(svgNamespace, 'use');
  svg.classList.add('icon');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#${name}`);
  svg.append(use);
  return svg;
}

function infoButton(label, onOpen, text) {
  const button = textElement('button', text ? 'info-button restaurant-info-button' : 'info-button', text ?? '');
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', 'info-dialog');
  button.append(icon('info-icon'));
  button.addEventListener('click', onOpen);
  return button;
}

function showInfo(title, fields) {
  byId('info-title').textContent = title;
  const list = byId('info-fields');
  list.replaceChildren();
  for (const [label, value] of fields) {
    const detail = textElement('dd', '', '');
    detail.append(value);
    list.append(textElement('dt', '', label), detail);
  }
  if (!infoDialog.open) infoDialog.showModal();
}

function showMenuInfo(item) {
  const cents = menuPrice({ menuItem: item });
  showInfo(item.name, [
    ...(item.originalName ? [['Name auf der Speisekarte', item.originalName]] : []),
    ['Preis', cents === null ? 'Nicht angegeben' : textElement('span', 'catalog-price', formatEuros(cents))],
    ['Beschreibung', item.description || 'Keine Beschreibung hinterlegt.'],
    ['Restaurant', item.restaurantName],
  ]);
}

function showRestaurantInfo(restaurant) {
  let phone = 'Nicht angegeben';
  if (restaurant.phone) {
    phone = textElement('a', 'info-phone', restaurant.phone);
    phone.href = `tel:${restaurant.phone}`;
  }
  showInfo(restaurant.name, [
    ['Telefon', phone],
    ['Adresse', restaurant.address || 'Nicht angegeben'],
  ]);
}

function historyView() {
  return location.hash === '#history';
}

function formatDay(day, formatter = fullDate) {
  return formatter.format(new Date(`${day}T12:00:00Z`));
}

function countLabel(count) {
  return `${count} ${count === 1 ? 'Bestellung' : 'Bestellungen'}`;
}

function announce(message, visible = false) {
  const notice = byId(currentUser ? 'notice' : 'name-notice');
  notice.classList.toggle('sr-only', !visible);
  notice.textContent = message;
}

async function api(method, body) {
  const unavailable = navigator.onLine
    ? 'Die Bestellübersicht ist gerade nicht erreichbar.'
    : 'Du bist offline. Für Bestellungen brauchst du eine Internetverbindung.';
  let response;
  let data;
  try {
    response = await fetch('/api/board', {
      method,
      credentials: 'omit',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(12_000),
    });
    data = await response.json();
  } catch (error) {
    if (error.name === 'TimeoutError') throw error;
    throw new Error(unavailable);
  }
  if (!response.ok) throw new Error(data?.error || unavailable);
  return data;
}

function renderControls() {
  logoutButton.disabled = pending.size > 0;
  addButton.disabled = !currentUser || pending.has('add');
  for (const button of groups.querySelectorAll('button[data-payment]')) {
    button.setAttribute('aria-disabled', String(pending.has('payment')));
  }
  for (const button of ownList.querySelectorAll('button[data-remove-request]')) {
    button.setAttribute('aria-disabled', String(pending.has('remove')));
  }
}

const paymentLabels = { open: 'Offen', paid: 'Bezahlt', receive: 'Fordert an' };

function paymentTransfer({ day, userId }) {
  if (!board || currentUser?.id !== userId) return null;
  const participants = new Map(board.requests.filter((item) => item.day === day)
    .map((item) => [item.userId, item.userName]));
  const recipients = (board.payments ?? []).filter((entry) => entry.day === day && entry.kind === 'receive'
    && entry.userId !== userId && participants.has(entry.userId))
    .map((entry) => ({ userId: entry.userId, userName: participants.get(entry.userId) }));
  return paymentLinkRecipient(recipients, paymentLinks);
}

function paymentBadge({ order, payment, requests }, recipients, dayRequests) {
  const own = order.userId === currentUser.id;
  const badge = document.createElement(own ? 'button' : 'span');
  badge.className = `payment-badge ${payment.kind}`;
  const entryAction = own && payment.kind === 'open';
  const label = paymentLabels[payment.kind];
  if (entryAction) badge.append(icon('pencil'));
  if (payment.kind === 'paid') badge.append(icon('check'));
  if (payment.kind === 'receive') badge.append(icon('wallet'));
  const copy = textElement('span', 'payment-status-copy', '');
  copy.append(textElement('span', 'payment-status-label', label));
  const amount = payment.amountCents === null ? '' : formatEuros(payment.amountCents);
  if (amount) copy.append(textElement('strong', 'payment-status-amount', amount));
  badge.append(copy);
  if (own) {
    badge.type = 'button';
    badge.dataset.payment = paymentKey(order);
    const action = entryAction ? 'Zahlung eintragen' : 'Zahlung bearbeiten';
    const status = amount ? `${label}, ${amount}` : label;
    badge.title = action;
    badge.setAttribute('aria-label', `${action} für ${order.userName} am ${formatDay(order.day)}. ${status}.`);
    badge.addEventListener('click', () => {
      if (pending.has('payment') || paymentEditor.isOpen() || currentUser?.id !== order.userId) return;
      paymentEditor.open({
        payment,
        ownRequests: requests,
        dayRequests,
        recipients: recipients.filter((recipient) => recipient.userId !== order.userId),
        getTransfer: () => paymentTransfer(order),
        onSave: (kind, amountCents, transfer) => savePayment(order, kind, amountCents, transfer),
        onClose: () => {
          const trigger = groups.querySelector(`button[data-payment="${CSS.escape(badge.dataset.payment)}"]`);
          (trigger ?? byId('payments-tab')).focus({ preventScroll: true });
        },
      });
    });
  }
  return badge;
}

function requesterAvatar(item) {
  const color = avatarColors[item.userId.codePointAt(0) % avatarColors.length] ?? '';
  const initial = (Array.from(item.userName)[0] ?? '').toUpperCase();
  const avatar = textElement('span', `avatar ${color}`, initial);
  avatar.setAttribute('aria-hidden', 'true');
  return avatar;
}

function requestList(items, { removable = false, showMenuPrices = false } = {}) {
  const list = textElement('ul', 'request-list', '');
  list.setAttribute('role', 'list');
  for (const item of [...items].sort((a, b) => alphabetical.compare(a.text, b.text))) {
    const row = textElement('li', 'request-row', '');
    const time = textElement('time', 'request-byline', clock.format(new Date(item.createdAt)));
    time.dateTime = item.createdAt;
    const label = textElement('div', 'request-entry', '');
    const name = textElement('strong', 'request-text', item.text);
    const cents = menuPrice(item);
    if (removable && cents !== null) {
      const line = textElement('div', 'catalog-line', '');
      line.append(textElement('span', 'catalog-price', formatEuros(cents)), name);
      label.classList.add('catalog-order');
      label.append(line);
    } else {
      label.append(name);
    }
    if (item.modification) label.append(textElement('span', 'request-modification', item.modification));
    if (removable && item.menuItem?.description) {
      label.append(textElement('p', 'request-byline catalog-description', item.menuItem.description));
    }
    label.append(time);
    row.append(label);
    if (showMenuPrices && cents !== null) {
      row.classList.add('catalog-line', 'payment-order-detail');
      const price = textElement('span', 'catalog-price', '');
      price.append(textElement('span', 'sr-only', 'Menüpreis: '), formatEuros(cents));
      row.prepend(price);
    }
    if (removable) {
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

function groupBy(items, keyFor) {
  const grouped = new Map();
  for (const item of items) {
    const key = keyFor(item);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(item);
  }
  return grouped;
}

function requestGroup(key, label, content, status) {
  const row = textElement('li', 'request-group', '');
  const summary = textElement('div', 'group-summary', '');
  const toggle = textElement('button', 'group-toggle', '');
  toggle.type = 'button';
  toggle.dataset.group = key;
  const chevron = icon('chevron');
  chevron.classList.add('group-chevron');
  const details = textElement('div', 'group-details', '');
  details.id = `group-details-${nextDisclosureId++}`;
  toggle.setAttribute('aria-controls', details.id);
  if (status) {
    const heading = textElement('div', 'payment-group-label', '');
    heading.id = `${details.id}-label`;
    heading.append(...label);
    toggle.classList.add('group-toggle-icon');
    toggle.setAttribute('aria-labelledby', heading.id);
    toggle.append(chevron);
    heading.addEventListener('click', () => {
      toggle.focus({ preventScroll: true });
      toggle.click();
    });
    summary.append(heading, status, toggle);
  } else {
    toggle.append(...label, chevron);
    summary.append(toggle);
  }
  details.append(content);
  row.append(summary, details);

  function setExpanded(expanded) {
    details.hidden = !expanded;
    toggle.setAttribute('aria-expanded', String(expanded));
    if (expanded) expandedGroups.add(key);
    else expandedGroups.delete(key);
  }
  setExpanded(expandedGroups.has(key));
  toggle.addEventListener('click', () => setExpanded(details.hidden));
  row.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || details.hidden) return;
    event.preventDefault();
    setExpanded(false);
    toggle.focus();
  });
  return row;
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
      const description = variant ? orders[0].modification : 'normal';
      if (customized) title.append(textElement('span', 'variant', `${orders.length}× ${description}`));
      const byPerson = groupBy(orders, (item) => item.userId);
      const sortedPeople = [...byPerson.values()].sort((a, b) => alphabetical.compare(a[0].userName, b[0].userName));
      for (const personOrders of sortedPeople) {
        const person = textElement('li', '', '');
        const who = textElement('span', '', personOrders[0].userName);
        if (customized) who.append(textElement('span', 'request-byline', description));
        person.append(who);
        if (personOrders.length > 1) person.append(textElement('span', 'group-quantity', `×${personOrders.length}`));
        people.append(person);
      }
    }
    label.push(title);
    label.push(textElement('span', 'group-quantity', `×${requests.length}`));
    list.append(requestGroup(`requests:${day}:${key}`, label, people));
  }
  return list;
}

function restaurantOrderGroups(items, history) {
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
    heading.id = `restaurant-heading-${nextDisclosureId++}`;
    section.setAttribute('aria-labelledby', heading.id);
    section.append(orderGroups(requests), heading);
    content.append(section);
  }
  return content;
}

function paymentSummary(entries) {
  const summary = textElement('p', 'payment-total', '');
  const { paid, requested, withoutAmount } = paymentTotals(entries.map(({ payment }) => payment));
  const amounts = textElement('strong', 'payment-total-amounts', `${formatEuros(paid)} / ${formatEuros(requested)}`);
  summary.append(textElement('span', '', 'Bezahlt / angefordert'), amounts);
  if (withoutAmount) {
    const note = 'Ältere Zahlungen ohne Betrag sind nicht in der Summe enthalten.';
    amounts.title = note;
    summary.append(textElement('span', 'sr-only', note));
  }
  return summary;
}

function paymentGroups(items, savedPayments) {
  const entries = [...groupBy(items, (item) => item.userId).values()].map((requests) => {
    const order = requests[0];
    return { order, requests, payment: orderPayment(requests, savedPayments.get(paymentKey(order))) };
  }).sort((a, b) => alphabetical.compare(a.order.userName, b.order.userName));
  const recipients = entries.filter(({ payment }) => payment.kind === 'receive')
    .map(({ order, payment }) => ({ userId: order.userId, userName: order.userName, amountCents: payment.amountCents }));
  const section = textElement('div', 'day-payments', '');
  const list = textElement('ul', 'group-list', '');
  list.setAttribute('role', 'list');
  for (const entry of entries) {
    const { order, requests } = entry;
    const title = textElement('strong', 'request-text group-title', order.userName);
    const label = [requesterAvatar(order), title];
    const details = requestList(requests, { showMenuPrices: true });
    const row = requestGroup(`payments:${order.day}:${order.userId}`, label, details, paymentBadge(entry, recipients, items));
    list.append(row);
  }
  section.append(list, paymentSummary(entries));
  return section;
}

function renderRequests(items, history) {
  const focused = document.activeElement;
  const focusedPayment = focused?.dataset.payment;
  const focusedGroup = focused?.dataset.group;
  const focusedRestaurant = focused?.dataset.restaurantInfo;
  const activePanel = byId(`${requestView}-panel`);
  const savedPayments = new Map((board.payments ?? []).map((payment) => [paymentKey(payment), payment]));
  const renderGroups = requestView === 'payments' ? (requests) => paymentGroups(requests, savedPayments)
    : (requests) => restaurantOrderGroups(requests, history);
  for (const panel of panels) {
    panel.hidden = panel !== activePanel;
    panel.replaceChildren();
  }
  if (!items.length) {
    activePanel.append(textElement('div', 'empty-state', history ? 'Noch keine früheren Bestellungen.' : 'Noch keine Bestellungen für heute.'));
  } else if (history) {
    for (const [day, requests] of groupBy(items, (item) => item.day)) {
      const group = textElement('section', 'day-group', '');
      const heading = textElement('div', 'day-heading', '');
      heading.append(textElement('h3', '', formatDay(day)), textElement('span', 'request-count', countLabel(requests.length)));
      group.append(heading, renderGroups(requests));
      activePanel.append(group);
    }
  } else {
    activePanel.append(renderGroups(items));
  }

  if (focusedPayment) activePanel.querySelector(`button[data-payment="${CSS.escape(focusedPayment)}"]`)?.focus();
  if (focusedGroup) activePanel.querySelector(`button[data-group="${CSS.escape(focusedGroup)}"]`)?.focus();
  if (focusedRestaurant) activePanel.querySelector(`button[data-restaurant-info="${CSS.escape(focusedRestaurant)}"]`)?.focus();
}

function renderView() {
  const signedIn = Boolean(currentUser);
  byId('welcome').hidden = signedIn;
  byId('topbar').hidden = !signedIn;
  byId('board-view').hidden = !signedIn;
  const profileName = byId('profile-name');
  profileName.textContent = currentUser?.name ?? '';
  profileName.title = currentUser?.name ?? '';
  if (!signedIn) {
    suggestions.close();
    renderControls();
    return;
  }

  const history = historyView();
  if (history) suggestions.close();
  byId('board-heading').hidden = !history && !board;
  byId('history-title').hidden = !history;
  byId('composer').hidden = history;
  byId('today-heading').hidden = history;
  viewTabs.hidden = !board;
  for (const tab of tabButtons) {
    const selected = tab.dataset.view === requestView;
    tab.setAttribute('aria-selected', String(selected));
    tab.tabIndex = selected ? 0 : -1;
  }
  byId('page-date').hidden = history || !board;
  byId('startup').hidden = Boolean(board);
  byId('requests').hidden = !board;
  byId(history ? 'today-link' : 'history-link').removeAttribute('aria-current');
  byId(history ? 'history-link' : 'today-link').setAttribute('aria-current', 'page');
  if (!board) {
    renderControls();
    return;
  }

  byId('date-label').textContent = formatDay(board.today, todayDate);
  const items = board.requests.filter((item) => history ? item.day < board.today : item.day === board.today)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  const ownRequests = history ? [] : items.filter((item) => item.userId === currentUser.id);
  const focusedRemoval = document.activeElement?.dataset.removeRequest;
  byId('own-requests').hidden = ownRequests.length === 0;
  if (ownRequests.length) ownList.replaceChildren(requestList(ownRequests, { removable: true }));
  else ownList.replaceChildren();
  if (focusedRemoval) ownList.querySelector(`button[data-remove-request="${CSS.escape(focusedRemoval)}"]`)?.focus();
  const count = byId('request-count');
  count.textContent = countLabel(items.length);
  count.hidden = false;
  renderRequests(items, history);
  paymentEditor.refreshTransfer();
  renderControls();
}

async function refresh() {
  if (refreshing || pending.size) return;
  refreshing = true;
  const started = revision;
  try {
    const next = await api('GET');
    if (started !== revision || JSON.stringify(next) === JSON.stringify(board)) return;
    if (!board || board.timeZone !== next.timeZone) {
      clock = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23', timeZone: next.timeZone });
    }
    board = next;
    renderView();
    suggestions.refresh();
  } catch {
    if (board) return;
    const retry = textElement('button', 'retry-button', 'Erneut versuchen');
    retry.type = 'button';
    retry.addEventListener('click', refresh);
    const message = navigator.onLine
      ? 'Die Bestellungen konnten nicht geladen werden.'
      : 'Du bist offline. Die Bestellungen werden geladen, sobald du wieder online bist.';
    byId('startup').replaceChildren(message, ' ', retry);
  } finally {
    refreshing = false;
    byId('requests').setAttribute('aria-busy', 'false');
    if (!board && started !== revision) refresh();
  }
}

async function change(kind, operation, { inlineError = false } = {}) {
  if (pending.has(kind)) return;
  pending.add(kind);
  revision += 1;
  renderControls();
  announce('');
  try {
    await operation();
  } catch (error) {
    if (inlineError) throw error;
    announce(error.name === 'TimeoutError' ? 'Die Anfrage hat zu lange gedauert. Versuche es erneut.' : error.message, true);
  } finally {
    pending.delete(kind);
    renderControls();
    if (!board) refresh();
  }
}

nameForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const user = userFromName(nameInput.value);
  if (!user || user.name.length > maxNameLength) {
    const message = user ? `Der Name darf höchstens ${maxNameLength} Zeichen lang sein.` : 'Gib zuerst deinen Namen ein.';
    announce(message, true);
    nameInput.focus();
    return;
  }
  try {
    localStorage.setItem(userStorageKey, user.name);
  } catch {
    announce('Dein Name konnte in diesem Browser nicht gespeichert werden.', true);
    return;
  }
  if (historyView()) window.history.replaceState(window.history.state, '', '#today');
  setCurrentUser(user);
  byId('profile-name').focus();
});

logoutButton.addEventListener('click', () => {
  try {
    localStorage.removeItem(userStorageKey);
  } catch {
    announce('Dein gespeicherter Name konnte in diesem Browser nicht gelöscht werden.', true);
    return;
  }
  setCurrentUser(null);
  nameInput.focus();
});

input.addEventListener('input', saveRequestDraft);
modification.addEventListener('input', saveRequestDraft);
removeDish.addEventListener('click', () => {
  input.value = '';
  setSelectedDish();
  saveRequestDraft();
  input.focus();
});
function removeEmptyDish(event) {
  if (!event.isComposing && !modification.value) {
    event.preventDefault();
    removeDish.click();
  }
}
modification.addEventListener('keydown', (event) => {
  if (event.key === 'Backspace') removeEmptyDish(event);
});
// Some mobile keyboards report deletion only through beforeinput.
modification.addEventListener('beforeinput', (event) => {
  if (event.inputType === 'deleteContentBackward') removeEmptyDish(event);
});
form.addEventListener('submit', (event) => {
  event.preventDefault();
  if (!currentUser) return;
  const text = input.value.trim();
  if (!text || text.length > maxRequestLength) {
    const message = text ? `Die Bestellung darf höchstens ${maxRequestLength} Zeichen lang sein.` : 'Gib zuerst eine Bestellung ein.';
    announce(message, true);
    input.focus();
    return;
  }
  change('add', async () => {
    saveRequestDraft();
    input.readOnly = modification.readOnly = removeDish.disabled = true;
    suggestions.close();
    try {
      const { request } = await api('POST', {
        text, name: currentUser.name, menuItemId: selectedMenuItemId,
        modification: selectedMenuItemId ? modification.value.trim() || undefined : undefined,
      });
      if (board) {
        board.requests.push(request);
        if (request.day > board.today) board.today = request.day;
      }
      renderView();
      announce('Bestellung hinzugefügt.', !board);
      celebrateRequest(addButton);
      if (!historyView() && document.activeElement === document.body) (selectedMenuItemId ? modification : input).focus();
    } finally {
      input.readOnly = modification.readOnly = removeDish.disabled = false;
    }
  });
});

function removeRequest(item) {
  if (currentUser?.id !== item.userId || item.day !== board?.today) return;
  change('remove', async () => {
    const { id } = await api('DELETE', { id: item.id, name: currentUser.name });
    const restoreFocus = document.activeElement?.dataset.removeRequest === id;
    board.requests = board.requests.filter((request) => request.id !== id);
    renderView();
    suggestions.refresh();
    announce('Bestellung entfernt.');
    if (restoreFocus && currentUser && !historyView()) {
      (ownList.querySelector('button[data-remove-request]') ?? addButton).focus();
    }
  });
}

function savePayment({ day, userId }, kind, amountCents, transfer) {
  if (currentUser?.id !== userId) throw new Error('Du kannst nur deine eigene Zahlung ändern.');
  const href = kind === 'paid' && transfer ? paymentUrlForAmount(transfer.url, amountCents) : null;
  return change('payment', async () => {
    let tab;
    try {
      if (href) {
        // Reserve the tab during the click so the actual navigation can wait for the save.
        try {
          tab = window.open('about:blank', '_blank');
          if (tab) tab.opener = null;
        } catch {
          // Provide a link after saving if the browser blocks the tab.
        }
      }
      const { payment, confirmedRecipientId } = await api('PATCH', {
        day, userId, kind, amountCents, name: currentUser.name, paymentLinkRecipientId: href ? transfer.userId : undefined,
      });
      const key = paymentKey(payment);
      board.payments = (board.payments ?? []).filter((entry) => paymentKey(entry) !== key);
      board.payments.push(payment);
      renderView();
      const saved = 'Deine Zahlung wurde gespeichert.';
      if (!href || currentUser?.id !== userId) {
        announce(saved);
      } else if (confirmedRecipientId !== transfer.userId) {
        announce(`${saved} Der Zahlungsempfänger hat sich geändert. Es wurde kein Zahlungslink geöffnet.`, true);
      } else {
        if (tab && !tab.closed) {
          try {
            tab.location.replace(href);
            tab = null;
            announce(saved);
            return;
          } catch {
            // Fall back to the explicit link.
          }
        }
        announce(`${saved} `, true);
        const link = textElement('a', 'payment-link-fallback', `Zahlungslink für ${transfer.userName} öffnen`);
        link.href = href;
        link.target = '_blank';
        link.rel = 'noopener noreferrer';
        byId('notice').append(link);
      }
    } finally {
      tab?.close();
    }
  }, { inlineError: true });
}

for (const tab of tabButtons) {
  tab.addEventListener('click', () => {
    if (requestView === tab.dataset.view) return;
    requestView = tab.dataset.view;
    renderView();
  });
}
viewTabs.addEventListener('keydown', (event) => {
  const index = tabButtons.indexOf(event.target);
  if (index < 0) return;
  let next;
  if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') next = tabButtons[1 - index];
  else if (event.key === 'Home') next = tabButtons[0];
  else if (event.key === 'End') next = tabButtons[tabButtons.length - 1];
  else return;
  event.preventDefault();
  next.focus();
  next.click();
});

window.addEventListener('storage', (event) => {
  if (event.storageArea !== localStorage) return;
  if (event.key === null || event.key === userStorageKey) {
    const user = readStoredUser();
    if (user?.name !== currentUser?.name) setCurrentUser(user);
  }
  paymentEditor.refreshTransfer();
});
function renderLocation() {
  announce('');
  renderView();
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', renderLocation);
window.addEventListener('focus', refresh);
window.addEventListener('online', refresh);
window.addEventListener('online', loadPaymentLinks);
window.addEventListener('online', loadMenu);
window.setInterval(refresh, 30_000);
restoreRequestDraft();
paymentSettings.setUser(currentUser?.id);
renderView();
refresh();
loadMenu();
loadPaymentLinks();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/service-worker.js').catch((error) => console.error('Service worker registration failed:', error));
}
