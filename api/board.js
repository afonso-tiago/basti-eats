import { randomUUID } from 'node:crypto';
import { createCatalog, menuSnapshot } from '../public/catalog.js';
import { maxNameLength, userFromName } from '../public/identity.js';
import menu from '../public/menu.json' with { type: 'json' };
import { maxPaymentCents } from '../public/payments.js';
import { maxRequestLength } from '../public/request-text.js';
import restaurants from '../public/restaurants.json' with { type: 'json' };
import { boardDay, timeZone } from '../server/board.js';
import { getStore } from '../server/storage.js';

const catalog = createCatalog(menu, restaurants);

function json(data, status = 200, headers) {
  return Response.json(data, { status, headers: { 'Cache-Control': 'no-store', ...headers } });
}

function present(item) {
  const userName = item.userName ?? item.userId.replace(/^./u, (character) => character.toUpperCase());
  return { ...item, userName, day: boardDay(new Date(item.createdAt)) };
}

export async function handleBoard(request) {
  const { method } = request;

  try {
    if (method === 'GET') {
      const store = getStore();
      const [requests, payments] = await Promise.all([store.list(), store.listPayments()]);
      return json({ today: boardDay(), timeZone, requests: requests.map(present), payments });
    }

    if (method !== 'POST' && method !== 'PATCH' && method !== 'DELETE') {
      return json({ error: 'Methode nicht erlaubt.' }, 405, { Allow: 'GET, POST, PATCH, DELETE' });
    }

    let body;
    try {
      body = await request.json();
      if (!body || typeof body !== 'object' || Array.isArray(body)) throw new Error('Expected an object.');
    } catch {
      return json({ error: 'Sende ein gültiges JSON-Objekt.' }, 400);
    }

    const currentUser = userFromName(body.name);
    if (!currentUser) return json({ error: 'Gib zuerst deinen Namen ein.' }, 403);
    if (currentUser.name.length > maxNameLength) {
      return json({ error: `Der Name darf höchstens ${maxNameLength} Zeichen lang sein.` }, 400);
    }

    if (method === 'POST') {
      const text = typeof body.text === 'string' ? body.text.trim() : '';
      if (!text || text.length > maxRequestLength) {
        return json({ error: `Gib eine Bestellung mit 1 bis ${maxRequestLength} Zeichen ein.` }, 400);
      }
      const item = {
        id: randomUUID(), userId: currentUser.id, userName: currentUser.name,
        text, createdAt: new Date().toISOString(),
      };
      if (body.modification !== undefined) {
        if (body.menuItemId === undefined || typeof body.modification !== 'string'
          || body.modification.length > maxRequestLength) {
          return json({ error: 'Gib für Extras einen gültigen Menüeintrag und einen kurzen Text an.' }, 400);
        }
        const modification = body.modification.trim().replace(/\s+/gu, ' ');
        if (modification) item.modification = modification;
      }
      if (body.menuItemId !== undefined) {
        const selected = catalog.byId.get(body.menuItemId);
        if (!selected || selected.name !== text) {
          return json({ error: 'Wähle den Menüeintrag erneut aus oder gib eine eigene Bestellung ein.' }, 400);
        }
        // Keep the order's price and display details even if the menu changes later.
        item.menuItem = menuSnapshot(selected);
      }
      await getStore().add(item);
      return json({ request: present(item) }, 201);
    }

    if (method === 'DELETE') {
      const { id } = body;
      if (typeof id !== 'string' || !id.trim()) return json({ error: 'Wähle eine Bestellung zum Entfernen aus.' }, 400);

      const store = getStore();
      const item = await store.get(id);
      if (item) {
        if (item.userId !== currentUser.id) return json({ error: 'Du kannst nur deine eigenen Bestellungen entfernen.' }, 403);
        if (boardDay(new Date(item.createdAt)) !== boardDay()) {
          return json({ error: 'Du kannst nur Bestellungen von heute entfernen.' }, 403);
        }
        await store.remove(id);
      }
      return json({ id });
    }

    const { day, kind, amountCents, paymentLinkRecipientId } = body;
    const confirming = body.confirmReceipt === true;
    const { userId = currentUser.id } = body;
    if (confirming && (userId === currentUser.id || kind !== 'paid' || paymentLinkRecipientId !== undefined)) {
      return json({ error: 'Du kannst nur eine erhaltene Zahlung bestätigen.' }, 400);
    }
    if (!confirming && userId !== currentUser.id) {
      return json({ error: 'Du kannst nur deine eigene Zahlung ändern.' }, 403);
    }
    if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day) || !['open', 'paid', 'receive'].includes(kind)) {
      return json({ error: 'Wähle ein Datum und einen Zahlungsstatus aus.' }, 400);
    }
    if (kind !== 'open' && (!Number.isInteger(amountCents) || amountCents < 1 || amountCents > maxPaymentCents)) {
      return json({ error: 'Gib einen Betrag zwischen 0,01 € und 9.999,99 € ein.' }, 400);
    }
    const store = getStore();
    const items = await store.list();
    const participants = new Set(items.filter((item) => boardDay(new Date(item.createdAt)) === day).map((item) => item.userId));
    if (!participants.has(currentUser.id)) return json({ error: 'Du hast an diesem Tag keine Bestellungen.' }, 404);
    const payment = { day, userId, kind, amountCents: kind === 'open' ? null : amountCents };
    if (confirming) {
      if (!participants.has(userId)) return json({ error: 'Keine Bestellung für diese Person an diesem Tag.' }, 404);
      const result = await store.confirmReceipt(currentUser.id, payment);
      if (result === 'noRequest') return json({ error: 'Du forderst für diesen Tag kein Geld mehr an.' }, 403);
      if (result !== 'saved') return json({ error: 'Die Zahlung ist nicht mehr offen. Es wurde nichts geändert.' }, 409);
      return json({ payment });
    }
    let confirmedRecipientId;
    if (kind === 'paid' && typeof paymentLinkRecipientId === 'string') {
      const recipients = (await store.listPayments()).filter((entry) => entry.day === day && entry.kind === 'receive'
        && entry.userId !== currentUser.id && participants.has(entry.userId));
      confirmedRecipientId = recipients.length === 1 && recipients[0].userId === paymentLinkRecipientId
        ? paymentLinkRecipientId : null;
    }
    await store.pay(payment);
    return json({ payment, confirmedRecipientId });
  } catch (error) {
    console.error('Board storage error:', error.message);
    return json({ error: 'Die Bestellübersicht ist gerade nicht erreichbar. Versuche es gleich noch einmal.' }, 503);
  }
}

export default { fetch: handleBoard };
