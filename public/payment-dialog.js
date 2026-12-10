import { maxPaymentCents, parseEuros, paymentDrafts } from './payments.js';

const invalidAmount = 'Gib einen Betrag zwischen 0,01 € und 9.999,99 € ein.';
const subtotalNote = ' Der Vorschlag enthält nur Bestellungen mit bekanntem Preis.';

export function setupPaymentDialog(dialog) {
  const find = (selector) => dialog.querySelector(selector);
  const form = find('form');
  const title = find('#payment-title');
  const paidExplanation = find('#payment-explanation-paid');
  const receiveExplanation = find('#payment-explanation-receive');
  const recipientHint = find('#payment-recipients');
  const paidSubtotalHint = find('#payment-paid-subtotal');
  const receiveSubtotalHint = find('#payment-receive-subtotal');
  const modes = find('.payment-modes');
  const input = find('#payment-amount');
  const cancel = find('#payment-cancel');
  const save = find('#payment-save');
  const error = find('#payment-error');

  let session;
  let busy = false;
  let backdropPress = false;

  function clearError() {
    error.textContent = '';
    input.removeAttribute('aria-invalid');
  }

  function selectKind(kind) {
    if (session.kind) session.drafts[session.kind] = input.value;
    session.kind = kind;
    form.elements['payment-kind'].value = kind;
    input.value = session.drafts[kind] ?? '';
    clearError();
    title.textContent = kind === 'receive' ? 'Geld anfordern' : 'Zahlung eintragen';
    paidExplanation.setAttribute('aria-hidden', String(kind !== 'paid'));
    receiveExplanation.setAttribute('aria-hidden', String(kind !== 'receive'));
  }

  function setBusy(value) {
    busy = value;
    modes.disabled = value;
    input.readOnly = value;
    cancel.disabled = save.disabled = value;
    save.textContent = value ? 'Speichert …' : 'Speichern';
  }

  async function submit(kind, amountCents) {
    if (!session || busy) return;
    if (!amountCents || amountCents > maxPaymentCents) {
      error.textContent = invalidAmount;
      input.setAttribute('aria-invalid', 'true');
      input.focus();
      return;
    }
    const submitted = session;
    setBusy(true);
    clearError();
    try {
      await submitted.onSave(kind, amountCents);
      if (session === submitted) dialog.close();
    } catch (failure) {
      if (session === submitted) error.textContent = failure.name === 'TimeoutError'
        ? 'Die Anfrage hat zu lange gedauert. Versuche es erneut.'
        : failure.message;
    } finally {
      if (session === submitted) {
        setBusy(false);
        if (dialog.open) save.focus();
      }
    }
  }

  modes.addEventListener('change', (event) => selectKind(event.target.value));
  input.addEventListener('input', clearError);
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    submit(session?.kind, parseEuros(input.value));
  });
  cancel.addEventListener('click', () => dialog.close());
  dialog.addEventListener('cancel', (event) => {
    if (busy) event.preventDefault();
  });
  dialog.addEventListener('pointerdown', (event) => {
    backdropPress = event.target === dialog;
  });
  dialog.addEventListener('click', (event) => {
    if (backdropPress && event.target === dialog && !busy) dialog.close();
    backdropPress = false;
  });
  dialog.addEventListener('close', () => {
    if (dialog.open) return;
    const previous = session;
    session = null;
    previous?.onClose();
  });

  return {
    open({ payment, ownRequests, dayRequests, recipients, onSave, onClose }) {
      const kind = payment.kind === 'receive' ? 'receive' : 'paid';
      const alreadyRequestedCents = recipients.reduce((total, { amountCents }) => total + (amountCents ?? 0), 0);
      const { paid, receive } = paymentDrafts(payment, ownRequests, dayRequests, alreadyRequestedCents);
      session = { drafts: { paid: paid.amount, receive: receive.amount }, onSave, onClose };
      recipientHint.textContent = recipients.length ? ` Vorgestreckt von ${recipients.map(({ userName }) => userName).join(', ')}.` : '';
      paidSubtotalHint.textContent = paid.hasUnpricedItems ? subtotalNote : '';
      receiveSubtotalHint.textContent = receive.hasUnpricedItems ? subtotalNote : '';
      selectKind(kind);
      setBusy(false);
      dialog.showModal();
      input.select();
    },
    isOpen: () => dialog.open,
    close() {
      if (dialog.open) dialog.close();
    },
  };
}
