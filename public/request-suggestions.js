import { formatEuros } from './payments.js';

function cell(className, text) {
  const span = document.createElement('span');
  span.className = className;
  span.textContent = text;
  return span;
}

export function setupRequestSuggestions(input, list, find, onSelect) {
  let options = [];
  let active = -1;
  let isOpen = false;

  function close() {
    isOpen = false;
    list.hidden = true;
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    active = -1;
  }

  function select(option) {
    input.value = option.result.text;
    onSelect(option.result.item);
    input.focus({ preventScroll: true });
    close();
  }

  function open(search = '') {
    if (input.readOnly) return;
    isOpen = true;
    const content = document.createDocumentFragment();
    options = [];
    for (const result of find(search)) {
      const { text, item } = result;
      const row = document.createElement('li');
      row.id = `request-suggestion-${options.length}`;
      row.setAttribute('role', 'option');
      row.setAttribute('aria-selected', 'false');
      if (item) {
        row.className = 'catalog-line';
        row.append(cell('catalog-price', formatEuros(item.priceCents)),
          cell('catalog-name', text), cell('catalog-restaurant', item.restaurantName));
      } else {
        row.append(cell('catalog-name', text));
      }
      const option = { row, result };
      row.addEventListener('click', () => select(option));
      options.push(option);
      content.append(row);
    }
    active = -1;
    input.removeAttribute('aria-activedescendant');
    list.replaceChildren(content);
    list.scrollTop = 0;
    list.hidden = options.length === 0;
    input.setAttribute('aria-expanded', String(!list.hidden));
  }

  function showAll() {
    if (!isOpen) open(input.value);
  }

  input.addEventListener('focus', showAll);
  input.addEventListener('click', showAll);
  input.addEventListener('input', () => open(input.value));
  list.addEventListener('mousedown', (event) => event.preventDefault());
  document.addEventListener('pointerdown', (event) => {
    if (!input.form.contains(event.target)) close();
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
      select(options[active]);
      return;
    }
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
    if (list.hidden) open(input.value);
    if (list.hidden) return;
    event.preventDefault();
    options[active]?.row.setAttribute('aria-selected', 'false');
    if (event.key === 'ArrowDown') active = (active + 1) % options.length;
    else active = active <= 0 ? options.length - 1 : active - 1;
    const { row } = options[active];
    row.setAttribute('aria-selected', 'true');
    input.setAttribute('aria-activedescendant', row.id);
    row.scrollIntoView({ block: 'nearest' });
  });

  return { close, refresh: () => { if (isOpen) open(input.value); } };
}
