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

### Migrating old menu IDs

The app recognizes earlier IDs encoded as JSON arrays in saved drafts and orders. Run the migration before changing the old menu numbers or restaurant dish names. It matches the old tuple exactly and stops before writing if a tuple is unknown or ambiguous. Only `menuItem.id` changes. It skips free-text orders and leaves payments untouched.

From the repository root, stop the local server and preview the local migration. The default file is `.data/requests.json`. Use `--file PATH` for another copy.

```sh
node scripts/migrate-menu-ids.js
node scripts/migrate-menu-ids.js --apply
```

For Upstash, deploy the updated app first so new orders use permanent IDs. On the first load of this version, each browser clears saved order text, dish selections and modifications for all users on that site. It records `basti-eats:storage-version` as `1` so later drafts survive reloads. Names, themes and payment preferences stay intact. Reload any tabs still running the previous app.

Use the same REST credentials as the app in the ignored `.env` file. Check the hostname and order IDs in the preview before applying.

```sh
node --env-file=.env scripts/migrate-menu-ids.js --upstash
node --env-file=.env scripts/migrate-menu-ids.js --upstash --apply
node --env-file=.env scripts/migrate-menu-ids.js --upstash
```

Without `--apply` the script only previews changes. Each apply that has changes backs up the original orders in `.data/backups/`. Keep these files private. Redis checks all affected records for concurrent edits before writing. Run the preview again to verify zero pending changes.

### Mapping reviewed free-text orders

Add `--mapping .data/order-mapping.json` to the migration commands above to also convert specific free-text orders. Keep this file private. The file is an array of rules like this one.

```json
[
  {
    "text": "Falafel ohne scharf",
    "menuItemId": "pizzeria-memo-falafel-dueruem",
    "priceCents": 800,
    "modification": "nicht scharf",
    "orderIds": ["example-order-id"]
  }
]
```

Each rule lists the exact original text, target dish ID, expected menu price, optional modification and reviewed order IDs. The migration stores the current dish name and snapshot. Orders with the same wording outside the listed IDs stay unchanged. Missing orders, changed text or price mismatches stop the migration before writing. Already converted orders are skipped.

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
    "paid": false,
    "createdAt": "2026-12-16T10:00:00.000Z"
  }
]
```

Each request has a unique ID, a normalized user ID, a display name, order text, a legacy payment flag and an ISO timestamp. A menu order also stores a `menuItem` snapshot with the dish ID, restaurant details, menu number, description, optional original name and integer `priceCents`. Optional `modification` text stores up to 200 characters of changes separately from the dish name.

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

Each payment has a `day` in `YYYY-MM-DD` format, a `userId`, a `kind` of `paid`, `receive` or `open`, and `amountCents` as an integer or `null` for open payments. There is one record per person per day.

Set `BOARD_DATA_FILE` to change the requests path. The default payments file is `payments.json` in the same directory. Set `PAYMENTS_DATA_FILE` to override it. The server seeds a missing requests file with demo orders and a missing payments file with an empty array. Use `[]` to start either file empty.

To migrate an older combined file, keep a backup and save its `requests` and `payments` arrays separately in the files above. Omit the enclosing object. Restart the server after changing file paths.

## Project configuration

| File | JSON structure |
| --- | --- |
| [package.json](../package.json) | Node project object. `engines.node` sets the Node version, `type` selects the module format and `scripts` maps npm commands to shell commands. |
| [vercel.json](../vercel.json) | Deployment object. `outputDirectory` identifies the public files. Each `headers` entry maps a path in `source` to an array of `key` and `value` pairs. |
| [public/manifest.webmanifest](../public/manifest.webmanifest) | Installable app metadata object. Includes names, language, launch URL, display mode, colors and an `icons` array with image paths, sizes, types and purposes. |
