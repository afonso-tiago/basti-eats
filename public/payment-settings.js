const preferencePrefix = 'basti-eats:open-payment-link:';

export function setupPaymentSettings() {
  let userId;
  let openLink = true;

  function loadPreference() {
    openLink = true;
    try {
      openLink = localStorage.getItem(preferencePrefix + userId) !== 'false';
    } catch {
      // Keep the default when browser storage is unavailable.
    }
  }

  window.addEventListener('storage', (event) => {
    if (userId && (event.key === null || event.key === preferencePrefix + userId)) loadPreference();
  });

  return {
    setUser(nextUserId) {
      userId = nextUserId;
      loadPreference();
    },
    shouldOpenLink: () => openLink,
    setShouldOpenLink(value) {
      openLink = value;
      try {
        localStorage.setItem(preferencePrefix + userId, String(value));
      } catch {
        // Keep the preference for this tab.
      }
    },
  };
}
