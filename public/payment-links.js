import { maxNameLength, userFromName } from './identity.js';
import { maxPaymentCents } from './payments.js';

const amountPlaceholder = '{amount}';
const paypalHosts = new Set(['paypal.me', 'www.paypal.me']);
const testAmount = '12345.67';

function httpsUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password ? url : null;
  } catch {
    return null;
  }
}

function linkType(value) {
  if (typeof value !== 'string' || value.length > 2000) return null;
  const url = httpsUrl(value);
  if (!url) return null;
  if (paypalHosts.has(url.hostname)) {
    return !url.port && /^\/[A-Za-z0-9]+\/?$/.test(url.pathname) ? { paypal: url.pathname.split('/')[1] } : null;
  }
  const start = value.indexOf(amountPlaceholder);
  if (start < 0 || start !== value.lastIndexOf(amountPlaceholder)) return null;
  const sample = httpsUrl(value.replace(amountPlaceholder, testAmount));
  if (sample?.origin === url.origin && (sample.pathname !== url.pathname || sample.search !== url.search)) {
    return { template: value };
  }
  return null;
}

export function normalizePaymentLinks(entries) {
  if (!entries || typeof entries !== 'object' || Array.isArray(entries)) return {};
  const links = new Map();
  for (const [name, rawValue] of Object.entries(entries)) {
    const user = userFromName(name);
    const value = typeof rawValue === 'string' ? rawValue.trim() : null;
    if (user && user.name.length <= maxNameLength && linkType(value)) {
      links.set(user.id, value);
    }
  }
  return Object.fromEntries(links);
}

export function paymentUrlForAmount(value, amountCents) {
  if (!Number.isInteger(amountCents) || amountCents < 1 || amountCents > maxPaymentCents) return null;
  const type = linkType(value);
  if (!type) return null;
  const amount = (amountCents / 100).toFixed(2).replace(/\.?0+$/, '');
  if (type.paypal) return `https://www.paypal.me/${type.paypal}/${amount}EUR`;
  return new URL(type.template.replace(amountPlaceholder, amount)).href;
}

export function paymentLinkRecipient(recipients, links) {
  if (recipients.length !== 1) return null;
  const [recipient] = recipients;
  const { userId } = recipient;
  if (!Object.hasOwn(links, userId)) return null;
  const url = links[userId];
  return linkType(url) ? { ...recipient, url } : null;
}
