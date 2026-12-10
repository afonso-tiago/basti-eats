export const maxPaymentCents = 999_999;

const euros = new Intl.NumberFormat('de-DE', { style: 'currency', currency: 'EUR' });

export function formatEuros(cents) {
  return euros.format(cents / 100);
}

export function paymentKey({ day, userId }) {
  return JSON.stringify([day, userId]);
}

export function menuPrice(item) {
  const cents = item.menuItem?.priceCents;
  return Number.isSafeInteger(cents) && cents >= 0 ? cents : null;
}

export function paymentDrafts(payment, ownRequests, dayRequests, alreadyRequestedCents = 0) {
  function draft(kind, requests, deduction = 0) {
    const saved = payment.kind === kind ? payment.amountCents : null;
    if (saved != null) return { amount: (saved / 100).toFixed(2).replace('.', ','), hasUnpricedItems: false };

    let total = 0;
    let hasUnpricedItems = false;
    for (const item of requests) {
      const cents = menuPrice(item);
      if (cents === null) hasUnpricedItems = true;
      else total += cents;
    }
    const remaining = Math.max(0, total - deduction);
    if (total <= 0 || remaining > maxPaymentCents) return { amount: '', hasUnpricedItems: false };
    return { amount: (remaining / 100).toFixed(2).replace('.', ','), hasUnpricedItems };
  }

  return { paid: draft('paid', ownRequests), receive: draft('receive', dayRequests, alreadyRequestedCents) };
}

export function orderPayment(requests, saved) {
  if (!saved) {
    return { kind: requests.every((item) => item.paid) ? 'paid' : 'open', amountCents: null };
  }
  const { kind, amountCents } = saved;
  return { kind, amountCents };
}

export function paymentTotals(payments) {
  let paid = 0;
  let requested = 0;
  let withoutAmount = 0;
  for (const { kind, amountCents } of payments) {
    if (kind === 'receive') requested += amountCents;
    if (kind === 'paid') {
      if (amountCents === null) withoutAmount += 1;
      else paid += amountCents;
    }
  }
  return { paid, requested, withoutAmount };
}

export function parseEuros(value) {
  const match = /^(?:(\d{1,4})(?:[,.](\d{0,2}))?|[,.](\d{1,2}))$/.exec(value.trim());
  if (!match) return null;
  return Number(match[1] ?? 0) * 100 + Number((match[2] ?? match[3] ?? '').padEnd(2, '0'));
}
