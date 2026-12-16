export const alphabetical = new Intl.Collator('de-DE', { sensitivity: 'base', numeric: true });
const svgNamespace = 'http://www.w3.org/2000/svg';
const fullDate = new Intl.DateTimeFormat('de-DE', { dateStyle: 'full', timeZone: 'UTC' });
const expandedGroups = new Set();
let nextDisclosureId = 0;

export function disclosureId(prefix) {
  return `${prefix}-${nextDisclosureId++}`;
}

export function resetGroups() {
  expandedGroups.clear();
}

export function textElement(tag, className, text) {
  const element = document.createElement(tag);
  element.className = className;
  element.textContent = text;
  return element;
}

export function icon(name) {
  const svg = document.createElementNS(svgNamespace, 'svg');
  const use = document.createElementNS(svgNamespace, 'use');
  svg.classList.add('icon');
  svg.setAttribute('aria-hidden', 'true');
  use.setAttribute('href', `#${name}`);
  svg.append(use);
  return svg;
}

export function infoButton(label, onOpen, text) {
  const button = textElement('button', text ? 'info-button restaurant-info-button' : 'info-button', text ?? '');
  button.type = 'button';
  button.setAttribute('aria-label', label);
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', 'info-dialog');
  button.append(icon('info-icon'));
  button.addEventListener('click', onOpen);
  return button;
}

export function formatDay(day, formatter = fullDate) {
  return formatter.format(new Date(`${day}T12:00:00Z`));
}

export function groupBy(items, keyFor) {
  const grouped = new Map();
  for (const item of items) {
    const key = keyFor(item);
    if (!grouped.has(key)) grouped.set(key, []);
    grouped.get(key).push(item);
  }
  return grouped;
}

export function requestGroup(key, label, content, status) {
  const row = textElement('li', 'request-group', '');
  const summary = textElement('div', 'group-summary', '');
  const toggle = textElement('button', 'group-toggle', '');
  toggle.type = 'button';
  toggle.dataset.group = key;
  const chevron = icon('chevron');
  chevron.classList.add('group-chevron');
  const details = textElement('div', 'group-details', '');
  details.id = disclosureId('group-details');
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
  let transition;
  function toggleDetails() {
    const opening = details.hidden;
    const animate = !status && row.animate && matchMedia('(prefers-reduced-motion: no-preference)').matches;
    const start = animate && row.getBoundingClientRect().height;
    transition?.cancel();
    setExpanded(opening);
    if (!animate) return;

    // Measure both layouts because the variation summary disappears when people are shown.
    const end = row.getBoundingClientRect().height;
    transition = row.animate(
      { height: [`${start}px`, `${end}px`], overflow: ['hidden', 'hidden'] },
      { duration: 180, easing: 'ease-out' },
    );
    if (opening) details.animate({ opacity: [0, 1] }, { duration: 180, easing: 'ease-out' });
  }
  toggle.addEventListener('click', toggleDetails);
  row.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || details.hidden) return;
    event.preventDefault();
    toggleDetails();
    toggle.focus();
  });
  return row;
}
