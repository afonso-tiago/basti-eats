# JSON file formats

Edit the three data files in [public/](../public/) to change what everyone sees. Use UTF-8, double quotes and no trailing commas. Run `npm test` after editing. Reload the page to see local changes and redeploy to publish them. The server also reads the menu and restaurants to validate orders.

## Menu

[public/menu.json](../public/menu.json) contains an array of dishes. Add one object per dish.

```json
[
  {
    "id": "pizzeria-memo-doener-dueruem",
    "restaurantId": "pizzeria-memo",
    "name": "Döner Dürüm",
    "originalName": "Drehspieß Rolle",
    "menuNumber": "132",
    "description": "Gerollt mit Kalbfleisch, Tzatziki und Salat.",
    "priceCents": 800,
    "lastUpdated": "2026-12-10",
    "source": "https://pizzeria-memo.de/",
    "searchAliases": ["dürüm", "dueruem", "dönerrolle", "döner wrap"]
  }
]
```

| Field | Format | How to use it |
| --- | --- | --- |
| `id` | String | Permanent, globally unique identifier. Use lowercase letters, digits and hyphens. Prefix new IDs with the restaurant ID. |
| `restaurantId` | String | Copy the restaurant's exact `id`. Dishes with an unknown restaurant are skipped. |
| `name` | String | Name shown in search and on the board. Keep it within 200 characters. |
| `originalName` | Optional string | Restaurant's name for the dish when different from `name`. It appears in the info popup and is searchable. |
| `menuNumber` | String or `null` | Keep leading zeros, e.g. `"02"`. Numbers may repeat. Use `null` for unnumbered dishes such as Falafel Dürüm. The shared list displays `??`. |
| `description` | String or `null` | Description and ingredients. Use `null` if unknown. |
| `priceCents` | Integer | Base price in euro cents. Use `800` for €8 and `325` for €3.25. |
| `lastUpdated` | String | Date the entry was last updated, in `YYYY-MM-DD` format. |
| `source` | URL string or `null` | Link to the source, or `null` for an off-menu dish without a published source. |
| `searchAliases` | Array of strings | Alternative names and spellings. Use `[]` if none. |

Keep the ID unchanged when editing a dish, including when its name, number or price changes. Give a replacement dish a new ID. Never reuse a retired ID. Orders store the name in `text` and the remaining order details in a `menuItem` snapshot. The board uses the ID for grouping and retains the details and price from the time of ordering.

## Restaurants

[public/restaurants.json](../public/restaurants.json) contains an array of restaurants. Add a restaurant here before referencing it in the menu.

```json
[
  {
    "id": "pizzeria-memo",
    "name": "Pizzeria Memo",
    "phone": "+4922049130958",
    "address": "Kaule 94, 51429 Bergisch Gladbach"
  }
]
```

All four fields are strings. Give each restaurant a unique, stable `id`. The app uses `name` to label the restaurant's orders. Its info popup shows `address` and uses `phone` for a clickable telephone link. Include the country code and leading `+`.

## Payment links

[public/payment-links.json](../public/payment-links.json) is a single object mapping board names to HTTPS URLs. **Only publish a person's name and link with their consent.** Never put credentials or private backups in `public/`.

```json
{
  "Example Person": "https://www.paypal.me/ExampleHandle",
  "Another Person": "https://example.com/pay?amount={amount}&currency=EUR"
}
```

Names match without regard to case or extra spaces. Use only one entry per normalized name.

- For PayPal.Me, use the base profile URL. A payment of €12.34 appends `/12.34EUR`.
- For other providers, put exactly one `{amount}` in the path or query. The app substitutes a decimal euro amount such as `12.34`. Include the currency separately if the provider requires it.

## Local board data

Without Redis, the development server reads two Git-ignored JSON arrays. Keep production exports private. Each array contains plain objects in the same format as the decoded Redis hash values.

### `.data/requests.json`

```json
[
  {
    "id": "d267fdb9-302f-4854-85ca-5db80e246723",
    "userId": "alex",
    "userName": "Alex",
    "text": "Pizza",
    "createdAt": "2026-12-16T10:00:00.000Z"
  }
]
```

Each request has a unique ID, a normalized user ID, a display name, order text and an ISO timestamp. A menu order also stores a `menuItem` snapshot with the dish ID, restaurant details, menu number, description, optional original name and integer `priceCents`. Optional `modification` text stores up to 200 characters of changes separately from the dish name.

### `.data/payments.json`

```json
[
  {
    "day": "2026-12-16",
    "userId": "alex",
    "kind": "paid",
    "amountCents": 800
  }
]
```

Each payment has a `day` in `YYYY-MM-DD` format, a `userId`, a `kind` of `paid`, `receive` or `open`, and `amountCents` as an integer or `null`. Open payments and historical paid entries with unknown amounts use `null`. Those historical entries display as paid and are excluded from monetary totals. Each person has at most one payment record per day. Without a record, the board shows the payment as open.

Set `BOARD_DATA_FILE` to change the requests path. The default payments file is `payments.json` in the same directory. Set `PAYMENTS_DATA_FILE` to override it. The server seeds a missing requests file with demo orders and a missing payments file with an empty array. Use `[]` to start either file empty.

## Project configuration

| File | JSON structure |
| --- | --- |
| [package.json](../package.json) | Node project object. `engines.node` sets the Node version, `type` selects the module format and `scripts` maps npm commands to shell commands. |
| [vercel.json](../vercel.json) | Deployment object. `outputDirectory` identifies the public files. Each `headers` entry maps a path in `source` to an array of `key` and `value` pairs. |
| [public/manifest.webmanifest](../public/manifest.webmanifest) | Installable app metadata object. Includes names, language, launch URL, display mode, colors and an `icons` array with image paths, sizes, types and purposes. |
