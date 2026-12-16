import { formatDay } from './board-ui.js';
import { maxPaymentCents, parseEuros, paymentDrafts } from './payments.js';

const invalidAmount = 'Gib einen Betrag zwischen 0,01 € und 9.999,99 € ein.';
const subtotalNote = ' Der Vorschlag enthält nur Bestellungen mit bekanntem Preis.';

export function setupPaymentDialog(dialog, { shouldOpenLink, setShouldOpenLink }) {
  const find = (selector) => dialog.querySelector(selector);
  const form = find('form');
  const title = find('#payment-title');
  const receipt = find('#payment-receipt');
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
  const transferOption = find('#payment-transfer-option');
  const transferLabel = find('#payment-transfer-label');
  const openLink = find('#open-payment-link');

  const touch = window.matchMedia('(pointer: coarse)');
  const viewport = window.visualViewport;

  function positionDialog() {
    dialog.classList.toggle('compact', viewport.height < 460);
    dialog.style.setProperty('--viewport-top', `${viewport.offsetTop}px`);
    dialog.style.setProperty('--viewport-height', `${viewport.height}px`);
    // On short screens keep the amount and actions together above the keyboard.
    if (document.activeElement === input) {
      dialog.scrollTop = Math.min(form.querySelector('.amount-entry').offsetTop, dialog.scrollHeight - dialog.clientHeight);
    }
  }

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
    title.textContent = session.payer ? `Zahlung von ${session.payer.userName}`
      : kind === 'receive' ? 'Geld anfordern' : 'Zahlung eintragen';
    paidExplanation.setAttribute('aria-hidden', String(kind !== 'paid'));
    receiveExplanation.setAttribute('aria-hidden', String(kind !== 'receive'));
    refreshTransfer();
  }

  function refreshTransfer() {
    if (!session) return;
    session.transfer = !session.payer && session.kind === 'paid' ? session.getTransfer() : null;
    transferOption.hidden = !session.transfer;
    if (session.transfer) {
      transferLabel.textContent = `Zahlungslink für ${session.transfer.userName} öffnen`;
      openLink.checked = shouldOpenLink();
    }
  }

  function setBusy(value) {
    busy = value;
    modes.disabled = value || !!session.payer;
    input.readOnly = value;
    cancel.disabled = save.disabled = value;
    openLink.disabled = value;
    save.textContent = value ? 'Speichert …' : session.payer ? 'Bestätigen' : 'Speichern';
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
      await submitted.onSave(kind, amountCents, openLink.checked ? submitted.transfer : null);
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
  openLink.addEventListener('change', () => setShouldOpenLink(openLink.checked));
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
    viewport?.removeEventListener('resize', positionDialog);
    viewport?.removeEventListener('scroll', positionDialog);
    const previous = session;
    session = null;
    previous?.onClose();
  });

  return {
    open({ payment, ownRequests, dayRequests, recipients, getTransfer, onSave, onClose, payer }) {
      const kind = payment.kind === 'receive' ? 'receive' : 'paid';
      const alreadyRequestedCents = recipients.reduce((total, { amountCents }) => total + (amountCents ?? 0), 0);
      const { paid, receive } = paymentDrafts(payment, ownRequests, dayRequests, alreadyRequestedCents);
      session = { drafts: { paid: paid.amount, receive: receive.amount }, getTransfer, onSave, onClose, payer };
      modes.hidden = paidExplanation.hidden = receiveExplanation.hidden = !!payer;
      receipt.hidden = !payer;
      receipt.textContent = payer
        ? `Wie viel hast du für die Bestellung vom ${formatDay(payer.day)} erhalten?${paid.hasUnpricedItems ? subtotalNote : ''}`
        : '';
      recipientHint.textContent = recipients.length ? ` Vorgestreckt von ${recipients.map(({ userName }) => userName).join(', ')}.` : '';
      paidSubtotalHint.textContent = paid.hasUnpricedItems ? subtotalNote : '';
      receiveSubtotalHint.textContent = receive.hasUnpricedItems ? subtotalNote : '';
      selectKind(kind);
      setBusy(false);
      dialog.showModal();
      dialog.scrollTop = 0;
      if (!touch.matches && !payer) {
        input.select();
      } else if (touch.matches && viewport) {
        positionDialog();
        viewport.addEventListener('resize', positionDialog);
        viewport.addEventListener('scroll', positionDialog);
      }
    },
    refreshTransfer,
    isOpen: () => dialog.open,
    close() {
      if (dialog.open) dialog.close();
    },
  };
}
