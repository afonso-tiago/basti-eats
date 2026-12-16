import { formatEuros } from './payments.js';

function cell(className, text) {
  const span = document.createElement('span');
  span.className = className;
  span.textContent = text;
  return span;
}

export function setupRequestSuggestions(input, list, find, onSelect, createInfoButton) {
  let options = [];
  let active = -1;
  let onInfo = false;
  let isOpen = false;

  function close() {
    isOpen = false;
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
    onInfo = false;
  }

  function select(option) {
    input.value = option.result.text;
    if (!option.result.item) input.focus({ preventScroll: true });
    close();
    onSelect(option.result.item);
  }

  function open(search = '') {
    if (input.readOnly) return;
    isOpen = true;
    const content = document.createDocumentFragment();
    options = [];
    for (const result of find(search)) {
      const { text, item } = result;
      const row = document.createElement('li');
      const id = `request-suggestion-${options.length}`;
      row.setAttribute('role', 'row');
      row.setAttribute('aria-selected', 'false');
      const choice = document.createElement('div');
      choice.id = id;
      choice.className = 'suggestion-choice';
      choice.setAttribute('role', 'gridcell');
      row.append(choice);
      let info;
      let action;
      if (item) {
        choice.classList.add('catalog-line');
        choice.append(cell('catalog-price', formatEuros(item.priceCents)), cell('catalog-name', text));
        info = document.createElement('div');
        info.id = `${id}-info`;
        info.className = 'suggestion-info';
        info.setAttribute('role', 'gridcell');
        action = createInfoButton(item);
        action.id = `${id}-button`;
        action.tabIndex = -1;
        action.addEventListener('click', (event) => event.stopPropagation());
        info.setAttribute('aria-labelledby', action.id);
        info.append(action);
        row.append(info);
      } else {
        choice.append(cell('catalog-name', text));
      }
      const option = { row, choice, info, action, result };
      row.addEventListener('click', () => select(option));
      options.push(option);
      content.append(row);
    }
    active = -1;
    onInfo = false;
    input.removeAttribute('aria-activedescendant');
    list.replaceChildren(content);
    list.scrollTop = 0;
    list.hidden = options.length === 0;
    input.setAttribute('aria-expanded', String(!list.hidden));
  }

  function showAll() {
    if (!isOpen) open(input.value);
  }

  function activate(index, info = false) {
    const previous = options[active]?.row;
    previous?.setAttribute('aria-selected', 'false');
    previous?.removeAttribute('data-info-active');
    active = index;
    onInfo = info;
    const option = options[active];
    option.row.setAttribute('aria-selected', 'true');
    option.row.toggleAttribute('data-info-active', onInfo);
    input.setAttribute('aria-activedescendant', (onInfo ? option.info : option.choice).id);
    option.row.scrollIntoView({ block: 'nearest' });
  }

  input.addEventListener('focus', showAll);
  input.addEventListener('click', showAll);
  input.addEventListener('input', () => open(input.value));
  list.addEventListener('mousedown', (event) => event.preventDefault());
  document.addEventListener('pointerdown', (event) => {
    if (!input.form.contains(event.target) && !event.target.closest('dialog[open]')) close();
  });

  input.addEventListener('keydown', (event) => {
    if (event.isComposing) return;
    if (event.key === 'Escape' || event.key === 'Tab') {
      if (event.key === 'Escape' && !list.hidden) event.preventDefault();
      close();
      return;
    }
    if (event.key === 'Enter' && !list.hidden && active >= 0) {
      event.preventDefault();
      if (onInfo) options[active].action.click();
      else select(options[active]);
      return;
    }
    if (!list.hidden && active >= 0 && ((event.key === 'ArrowRight' && options[active].info)
      || (event.key === 'ArrowLeft' && onInfo))) {
      event.preventDefault();
      activate(active, event.key === 'ArrowRight');
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (list.hidden) open(input.value);
    if (list.hidden) return;
    event.preventDefault();
    const next = event.key === 'ArrowDown' ? (active + 1) % options.length
      : active <= 0 ? options.length - 1 : active - 1;
    activate(next, onInfo && Boolean(options[next].info));
  });

  return { close, refresh: () => { if (isOpen) open(input.value); } };
}
