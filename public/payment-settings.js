import { normalizePaymentLinks } from './payment-links.js';

const directoryPrefix = 'basti-eats:payment-links:';
const preferencePrefix = 'basti-eats:open-payment-link:';

export function setupPaymentSettings(view, dialog) {
  const button = view.querySelector('#sync-payment-links');
  const status = view.querySelector('#payment-links-status');
  const form = dialog.querySelector('form');
  const input = dialog.querySelector('input');
  const error = dialog.querySelector('[role="alert"]');
  const cancel = dialog.querySelector('#sync-cancel');
  const submit = dialog.querySelector('button[type="submit"]');
  let userId;
  let directory = null;
  let openLink = true;
  let persisted = true;
  let request;

  function renderStatus() {
    const count = directory ? Object.keys(directory).length : 0;
    status.textContent = directory === null ? 'Noch nicht synchronisiert.'
      : count === 0 ? 'Keine Zahlungslinks hinterlegt.'
        : `${count} ${count === 1 ? 'Zahlungslink' : 'Zahlungslinks'} ${persisted ? 'auf diesem Gerät' : 'für diesen Tab'} gespeichert.`;
  }

  function load() {
    directory = null;
    openLink = true;
    persisted = true;
    try {
      const saved = localStorage.getItem(directoryPrefix + userId);
      if (saved) directory = normalizePaymentLinks(JSON.parse(saved));
      openLink = localStorage.getItem(preferencePrefix + userId) !== 'false';
    } catch {
      // Sync and the preference still work for this tab without browser storage.
    }
    renderStatus();
  }

  function setBusy(busy) {
    input.readOnly = submit.disabled = busy;
    submit.textContent = busy ? 'Synchronisiert …' : 'Synchronisieren';
  }

  function close() {
    request?.abort();
    request = undefined;
    if (dialog.open) dialog.close();
    form.reset();
    error.textContent = '';
    setBusy(false);
  }

  button.addEventListener('click', () => {
    if (!userId || dialog.open) return;
    form.reset();
    error.textContent = '';
    dialog.showModal();
  });
  cancel.addEventListener('click', close);
  dialog.addEventListener('cancel', (event) => {
    event.preventDefault();
    close();
  });
  dialog.addEventListener('close', () => {
    if (!view.hidden) button.focus({ preventScroll: true });
  });
  input.addEventListener('input', () => { error.textContent = ''; });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    if (!userId || request) return;
    if (!input.value) {
      error.textContent = 'Gib das Passwort ein.';
      input.focus();
      return;
    }
    const controller = new AbortController();
    const user = userId;
    request = controller;
    setBusy(true);
    error.textContent = '';
    try {
      const response = await fetch('/api/payment-links', {
        method: 'POST', credentials: 'omit', cache: 'no-store',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password: input.value }),
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(12_000)]),
      });
      const data = await response.json();
      if (request !== controller || userId !== user) return;
      if (!response.ok) {
        error.textContent = data.error || 'Die Zahlungslinks konnten nicht geladen werden.';
        input.select();
        return;
      }
      directory = normalizePaymentLinks(data.links);
      persisted = true;
      try {
        localStorage.setItem(directoryPrefix + user, JSON.stringify(directory));
      } catch {
        persisted = false;
      }
      renderStatus();
      close();
    } catch {
      if (request === controller) error.textContent = 'Die Zahlungslinks konnten nicht geladen werden. Versuche es erneut.';
    } finally {
      if (request === controller) {
        request = undefined;
        setBusy(false);
        input.focus();
      }
    }
  });
  window.addEventListener('storage', (event) => {
    if (userId && (event.key === null || event.key === directoryPrefix + userId || event.key === preferencePrefix + userId)) load();
  });

  return {
    setUser(nextUserId) {
      if (nextUserId === userId) return;
      close();
      if (userId) {
        try {
          localStorage.removeItem(directoryPrefix + userId);
        } catch {
          // The in-memory directory is still replaced below.
        }
      }
      userId = nextUserId;
      load();
    },
    close,
    links: () => directory ?? {},
    shouldOpenLink: () => openLink,
    setShouldOpenLink(value) {
      openLink = value;
      if (!userId) return;
      try {
        localStorage.setItem(preferencePrefix + userId, String(value));
      } catch {
        // Keep the preference for this tab.
      }
    },
  };
}
