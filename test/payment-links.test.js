import assert from 'node:assert/strict';
import { test } from 'node:test';
import directory from '../public/payment-links.json' with { type: 'json' };
import { normalizePaymentLinks, paymentLinkRecipient, paymentUrlForAmount } from '../public/payment-links.js';
import { parseEuros } from '../public/payments.js';

const paypal = 'https://www.paypal.me/ExampleHandle';
const other = 'https://example.test/transfer/{amount}?currency=EUR';

test('payment links normalize names and create euro links only for usable destinations', () => {
  const links = normalizePaymentLinks({
    ' Tim  Test ': paypal, 'ANOTHER': other, Unsafe: 'javascript:alert(1)', MissingTemplate: 'https://example.test/pay',
    LocalHttp: 'http://example.test/pay/{amount}', Fragment: 'https://example.test/pay#{amount}',
    HostTemplate: 'https://{amount}.example.test/pay', Creds: 'https://user:pass@example.test/{amount}',
  });
  assert.deepEqual(links, { 'tim test': paypal, another: other });
  assert.equal(paymentUrlForAmount(paypal, 500), `${paypal}/5EUR`);
  assert.equal(paymentUrlForAmount(paypal, 1250), `${paypal}/12.5EUR`);
  assert.equal(paymentUrlForAmount(paypal, 1), `${paypal}/0.01EUR`);
  assert.equal(paymentUrlForAmount(other, 1234), 'https://example.test/transfer/12.34?currency=EUR');
  assert.equal(paymentUrlForAmount('https://example.test/?amount={amount}', 100), 'https://example.test/?amount=1');
  assert.equal(paymentUrlForAmount(paypal, 0), null);
  assert.equal(paymentUrlForAmount(paypal, 12.5), null);
  assert.equal(paymentUrlForAmount(paypal, 1000000), null);
  const tim = { userId: 'tim test', userName: 'Tim Test' };
  assert.deepEqual(paymentLinkRecipient([tim], links), { ...tim, url: paypal });
  assert.equal(paymentLinkRecipient([tim, { userId: 'missing' }], links), null);
  assert.equal(paymentLinkRecipient([{ userId: 'missing' }], links), null);
  assert.equal(paymentLinkRecipient([], links), null);
  assert.equal(paymentLinkRecipient([{ userId: 'constructor' }], links), null);
});

test('public directory entries resolve to usable payment links with unique names', () => {
  const links = normalizePaymentLinks(directory);
  assert.equal(Object.keys(links).length, Object.keys(directory).length);
  for (const url of Object.values(links)) assert.ok(paymentUrlForAmount(url, 1250));
});

test('the entered amount uses the destination’s payment format', () => {
  const cents = parseEuros('12,34');
  assert.equal(paymentUrlForAmount('https://paypal.me/ExampleHandle/', cents),
    'https://www.paypal.me/ExampleHandle/12.34EUR');
  assert.equal(paymentUrlForAmount('https://example.test/pay?value={amount}', cents),
    'https://example.test/pay?value=12.34');
  assert.equal(paymentUrlForAmount('https://example.test/pay', cents), null);
});
