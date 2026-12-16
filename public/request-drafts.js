import { menuDraftKey, modificationDraftKey, requestDraftKey } from './browser-storage.js';

export function setupRequestDraft(form) {
  const input = form.querySelector('#request-text');
  const selectedDish = form.querySelector('#selected-dish');
  const removeDish = form.querySelector('#remove-dish');
  const modification = form.querySelector('#modification');
  const dishName = form.querySelector('#dish-name');
  let userId;
  let selectedMenuItemId;
  let menuById;

  function setSelectedDish(id, extras = '') {
    selectedMenuItemId = id;
    input.hidden = Boolean(id);
    input.required = !id;
    selectedDish.hidden = !id;
    dishName.textContent = id ? input.value : '';
    removeDish.setAttribute('aria-label', `„${input.value}“ entfernen`);
    modification.value = extras;
  }

  function reconcileDraft() {
    if (!menuById || !selectedMenuItemId) return;
    const item = menuById.get(selectedMenuItemId);
    if (item?.name === input.value) return;
    if (item) {
      input.value = item.name;
      setSelectedDish(item.id, modification.value);
    } else {
      // Preserve the draft as free text if the dish has left the menu.
      input.value = [input.value, modification.value].filter(Boolean).join(', ');
      setSelectedDish();
    }
    save();
  }

  function restore(nextUserId) {
    userId = nextUserId;
    input.value = '';
    setSelectedDish();
    if (!userId) return;
    try {
      input.value = localStorage.getItem(requestDraftKey + userId) ?? '';
      const id = localStorage.getItem(menuDraftKey + userId);
      if (id) setSelectedDish(id, localStorage.getItem(modificationDraftKey + userId) ?? '');
      reconcileDraft();
    } catch {
      // A browser storage error still allows entering a request.
    }
  }

  function save() {
    if (!userId) return;
    try {
      localStorage.setItem(requestDraftKey + userId, input.value);
      if (selectedMenuItemId) localStorage.setItem(menuDraftKey + userId, selectedMenuItemId);
      else localStorage.removeItem(menuDraftKey + userId);
      if (modification.value) localStorage.setItem(modificationDraftKey + userId, modification.value);
      else localStorage.removeItem(modificationDraftKey + userId);
    } catch {
      // A browser storage error still allows submitting the request.
    }
  }

  input.addEventListener('input', save);
  modification.addEventListener('input', save);
  removeDish.addEventListener('click', () => {
    input.value = '';
    setSelectedDish();
    save();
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

  return {
    restore,
    save,
    select(item) {
      setSelectedDish(item?.id);
      if (item) modification.focus();
      save();
    },
    setMenu(byId) {
      menuById = byId;
      reconcileDraft();
    },
    selection() {
      if (!selectedMenuItemId) return {};
      return { menuItemId: selectedMenuItemId, modification: modification.value.trim() || undefined };
    },
    setBusy(busy) {
      input.readOnly = modification.readOnly = removeDish.disabled = busy;
    },
    focus() {
      (selectedMenuItemId ? modification : input).focus();
    },
  };
}
