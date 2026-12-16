import { formatDay, groupBy, infoButton, resetGroups, textElement } from './board-ui.js';
import { migrateBrowserStorage } from './browser-storage.js';
import { createCatalog } from './catalog.js';
import { maxNameLength, userFromName } from './identity.js';
import { celebrateRequest } from './ingredient-confetti.js';
import { setupPaymentDialog } from './payment-dialog.js';
import { paymentGroups } from './payment-groups.js';
import { normalizePaymentLinks, paymentLinkRecipient, paymentUrlForAmount } from './payment-links.js';
import { setupPaymentSettings } from './payment-settings.js';
import { formatEuros, menuPrice, paymentKey } from './payments.js';
import { setupRequestDraft } from './request-drafts.js';
import { requestList, restaurantOrderGroups } from './request-groups.js';
import { createRequestSearch } from './request-search.js';
import { setupRequestSuggestions } from './request-suggestions.js';
import { maxRequestLength } from './request-text.js';

const byId = (id) => document.getElementById(id);
const nameForm = byId('name-form');
const nameInput = byId('user-name');
const logoutButton = byId('logout-button');
const form = byId('request-form');
const input = byId('request-text');
const addButton = byId('add-button');
const ownList = byId('own-request-list');
const groups = byId('request-groups');
const viewTabs = byId('request-tabs');
const tabButtons = [...viewTabs.querySelectorAll('[role="tab"]')];
const panels = [...groups.children];
const paymentSettings = setupPaymentSettings();
const paymentEditor = setupPaymentDialog(byId('payment-dialog'), paymentSettings);
const infoDialog = byId('info-dialog');
const todayDate = new Intl.DateTimeFormat('de-DE', { weekday: 'long', month: 'long', day: 'numeric', timeZone: 'UTC' });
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
const pending = new Set();
let refreshing = false;
let revision = 0;
let menuLoading = false;
let menuLoaded = false;
const noRequests = [];
let restaurantsById = new Map();
let search = createRequestSearch(createCatalog([], []));
const draft = setupRequestDraft(form);
const suggestions = setupRequestSuggestions(input, byId('request-suggestions'),
  (query) => search(query, board?.requests ?? noRequests), draft.select,
  (item) => infoButton(`Details zu ${item.name}`, () => showMenuInfo(item)));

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
    draft.setMenu(catalog.byId);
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

function setCurrentUser(user) {
  if (infoDialog.open) infoDialog.close();
  paymentEditor.close();
  paymentSettings.setUser(user?.id);
  announce('');
  currentUser = user;
  requestView = 'requests';
  resetGroups();
  announce('');
  nameForm.reset();
  draft.restore(currentUser?.id);
  suggestions.close();
  renderView();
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

function paymentTransfer({ day, userId }) {
  if (!board || currentUser?.id !== userId) return null;
  const participants = new Map(board.requests.filter((item) => item.day === day)
    .map((item) => [item.userId, item.userName]));
  const recipients = (board.payments ?? []).filter((entry) => entry.day === day && entry.kind === 'receive'
    && entry.userId !== userId && participants.has(entry.userId))
    .map((entry) => ({ userId: entry.userId, userName: participants.get(entry.userId) }));
  return paymentLinkRecipient(recipients, paymentLinks);
}

function editPayment({ order, payment, requests }, recipients, dayRequests) {
  if (pending.has('payment') || paymentEditor.isOpen() || !currentUser) return;
  const confirming = currentUser.id !== order.userId;
  if (confirming && (payment.kind !== 'open' || !recipients.some(r => r.userId === currentUser.id))) return;
  paymentEditor.open({
    payer: confirming ? order : null,
    payment,
    ownRequests: requests,
    dayRequests,
    recipients: recipients.filter((recipient) => recipient.userId !== order.userId),
    getTransfer: () => paymentTransfer(order),
    onSave: (kind, amountCents, transfer) => savePayment(order, kind, amountCents, transfer, confirming),
    onClose: () => {
      const trigger = groups.querySelector(`button[data-payment="${CSS.escape(paymentKey(order))}"]`);
      const toggle = groups.querySelector(`button[data-group="${CSS.escape(`payments:${order.day}:${order.userId}`)}"]`);
      (trigger ?? toggle ?? byId('payments-tab')).focus({ preventScroll: true });
    },
  });
}

function renderRequests(items, history) {
  const focused = document.activeElement;
  const focusedPayment = focused?.dataset.payment;
  const focusedGroup = focused?.dataset.group;
  const focusedRestaurant = focused?.dataset.restaurantInfo;
  const activePanel = byId(`${requestView}-panel`);
  const savedPayments = new Map((board.payments ?? []).map((payment) => [paymentKey(payment), payment]));
  const renderGroups = requestView === 'payments'
    ? (requests) => paymentGroups(requests, { savedPayments, clock, userId: currentUser.id, editPayment })
    : (requests) => restaurantOrderGroups(requests, { history, restaurantsById, showRestaurantInfo });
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
  if (ownRequests.length) ownList.replaceChildren(requestList(ownRequests, { clock, removeRequest }));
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
    draft.save();
    draft.setBusy(true);
    suggestions.close();
    try {
      const { request } = await api('POST', {
        text, name: currentUser.name, ...draft.selection(),
      });
      if (board) {
        board.requests.push(request);
        if (request.day > board.today) board.today = request.day;
      }
      renderView();
      announce('Bestellung hinzugefügt.', !board);
      celebrateRequest(addButton);
      if (!historyView() && document.activeElement === document.body) draft.focus();
    } finally {
      draft.setBusy(false);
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

function savePayment({ day, userId, userName }, kind, amountCents, transfer, confirming) {
  if (confirming ? kind !== 'paid' || transfer : currentUser?.id !== userId) {
    throw new Error('Diese Zahlung kann nicht geändert werden.');
  }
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
        day, userId, kind, amountCents, name: currentUser.name, confirmReceipt: confirming,
        paymentLinkRecipientId: href ? transfer.userId : undefined,
      });
      const key = paymentKey(payment);
      board.payments = (board.payments ?? []).filter((entry) => paymentKey(entry) !== key);
      board.payments.push(payment);
      renderView();
      const saved = confirming ? `Zahlung von ${userName} über ${formatEuros(amountCents)} bestätigt.` : 'Deine Zahlung wurde gespeichert.';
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
draft.restore(currentUser?.id);
paymentSettings.setUser(currentUser?.id);
renderView();
refresh();
loadMenu();
loadPaymentLinks();

if ('serviceWorker' in navigator) {
  navigator.serviceWorker.register('/service-worker.js').catch((error) => console.error('Service worker registration failed:', error));
}
