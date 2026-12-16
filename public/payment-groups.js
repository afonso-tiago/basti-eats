import { alphabetical, formatDay, groupBy, icon, requestGroup, textElement } from './board-ui.js';
import { formatEuros, paymentKey, paymentTotals } from './payments.js';
import { requestList } from './request-groups.js';

const avatarColors = ['peach', 'lilac', 'sage', 'yellow'];
const paymentLabels = { open: 'Offen', paid: 'Bezahlt', receive: 'Fordert an' };

function paymentBadge({ order, payment }, userId, onEdit) {
  const own = order.userId === userId;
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
    badge.addEventListener('click', onEdit);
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

export function paymentGroups(items, { savedPayments, clock, userId, editPayment }) {
  const entries = [...groupBy(items, (item) => item.userId).values()].map((requests) => {
    const order = requests[0];
    const payment = savedPayments.get(paymentKey(order)) ?? { kind: 'open', amountCents: null };
    return { order, requests, payment };
  }).sort((a, b) => alphabetical.compare(a.order.userName, b.order.userName));
  const recipients = entries.filter(({ payment }) => payment.kind === 'receive')
    .map(({ order, payment }) => ({ userId: order.userId, userName: order.userName, amountCents: payment.amountCents }));
  const section = textElement('div', 'day-payments', '');
  const collecting = recipients.some(recipient => recipient.userId === userId);
  const list = textElement('ul', 'group-list', '');
  list.setAttribute('role', 'list');
  for (const entry of entries) {
    const { order, requests } = entry;
    const title = textElement('strong', 'request-text group-title', order.userName);
    const label = [requesterAvatar(order), title];
    const details = document.createDocumentFragment();
    details.append(requestList(requests, { clock }));
    const edit = () => editPayment(entry, recipients, items);
    if (collecting && entry.payment.kind === 'open') {
      const confirm = textElement('button', 'receipt-button', 'Zahlung bestätigen');
      confirm.type = 'button';
      confirm.dataset.payment = paymentKey(order);
      confirm.setAttribute('aria-haspopup', 'dialog');
      confirm.setAttribute('aria-label', `Zahlung bestätigen für ${order.userName} am ${formatDay(order.day)}`);
      confirm.addEventListener('click', edit);
      details.append(confirm);
    }
    const badge = paymentBadge(entry, userId, edit);
    list.append(requestGroup(`payments:${order.day}:${order.userId}`, label, details, badge));
  }
  section.append(list, paymentSummary(entries));
  if (collecting && entries.some(entry => entry.payment.kind === 'open')) {
    section.append(textElement('p', 'receipt-hint', 'Geld erhalten? Klappe eine offene Bestellung auf, um die Zahlung zu bestätigen.'));
  }
  return section;
}
