# Basti Eats

A small shared board for team food requests. Your own requests for today appear below the add field and in the shared list. Today and History both offer Requests and Payments tabs. Requests groups matching items alphabetically and shows their quantities. Today also groups them by restaurant. Click the restaurant name for its phone number and address. Payments sorts participants by name and shows each person's amount. Click a row to see its orders.

In **Zahlungen**, click the button in your row. Choose **Bezahlt** to record how much you paid, or **Geld anfordern** if you fronted the group order and want to show how much others should repay you. The editable suggestion uses your known menu prices for **Bezahlt**. For **Geld anfordern**, it uses the day’s known menu prices minus amounts other people have already requested for that day. A previously saved amount takes precedence in its own mode. Multiple people can front an order. The board shows their names and requested amounts without calculating how to split transfers.

Each day's paid and requested totals appear side by side below the list. Older payments without an amount remain marked paid but don't contribute to the total. Adding an order doesn't change a recorded payment. Expand a participant's row to see listed prices per item, separate from the amount recorded as paid.

The request field remembers your last draft in local storage. Search the restaurant menu by name, menu number, alias or ingredient, or reuse a previous order. Pick a menu result to attach its restaurant and listed price, or open its info button to see the description. You can also submit your own text without picking a result.

The menu and restaurant directory live in `public/menu.json` and `public/restaurants.json`. Menu orders keep the price listed when they were added.

The theme button cycles through Light, Dark, and Auto. Auto follows your device setting. Your choice is remembered in this browser.

Open **Einstellungen** from the gear between Log out and the theme control. **Zahlungslinks synchronisieren** downloads the current directory after you enter the shared password. The app keeps the directory in this browser and clears it when you log out. When there is one other participant requesting money and their payment link is available, **Bezahlt** offers to open that link with the recorded euro amount. This option starts checked and remembers your choice. The app opens the payment provider after saving, but the transfer itself still needs your confirmation there.

Basti Eats can be installed from a supported browser over HTTPS or localhost. After the first visit, the app interface is available offline. Viewing shared requests and submitting changes require a connection.

## Run locally

With Node.js 22, run:

```sh
npm run dev
```

Open <http://127.0.0.1:3000>. The dev server restarts when backend code changes. The first run creates `.data/requests.json` with a few sample entries. New requests and payment changes persist across restarts. Your name is remembered in this browser's local storage. Choose **Log out** to clear it and enter another name.

The default timezone is `Europe/Berlin`. To change it, set `BOARD_TIME_ZONE` in `.env` locally or in the environment on Vercel.

Run `npm test` to check payment storage, validation, and totals.

## Deploy to Vercel

1. Import the repository in Vercel using the **Other** framework preset. The project serves `public/` directly and uses Node.js Functions at `/api/board` and `/api/payment-links`.
2. Connect [Upstash Redis](https://vercel.com/marketplace/upstash) to the project. The app uses the integration's `KV_REST_API_URL` and `KV_REST_API_TOKEN` variables. For a direct Upstash connection, set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` instead. Apply the credentials to the Vercel environments you plan to use.
3. Deploy. The Redis board starts empty. To test against Redis locally, put the same variables in `.env` and run `npm run dev`.

Anyone with the board URL can enter any name. Payment controls match names without regard to capitalization or extra spaces. Use a distinct name if someone on the team shares yours.

### Configure the private payment directory

Set `PAYMENT_LINKS_PASSWORD` as a server-only Vercel environment variable and redeploy. Use a strong shared password. The payment directory is stored in the Redis hash `basti-eats:payment-links:v1` and is not included in the public board response.

#### Add or update a payment link

Open the **CLI** tab of the Upstash Redis database connected to Basti Eats. Run `HSET` with the person's board name and payment link.

```redis
HSET basti-eats:payment-links:v1 "Example Name" "https://www.paypal.me/ExampleHandle"
```

To update a link, run the same command with the new URL and the exact existing Redis field name. Redis treats different capitalization or spacing as separate fields, even though Basti Eats matches them to the same user. If a board name changes, add the new name and remove the old one with `HDEL basti-eats:payment-links:v1 "Old Name"`.

Store base PayPal.Me links without an amount. For other HTTPS payment providers, use a URL template with `{amount}` in its path or query, where the provider expects a decimal EUR amount.

Mapping changes don't require a redeploy. To download the updated directory, open **Einstellungen → Zahlungslinks synchronisieren** and enter the shared password again.

#### Local development without Upstash

Put `PAYMENT_LINKS_PASSWORD` in the ignored `.env` and a JSON object such as `{"Example Name":"https://www.paypal.me/ExampleHandle"}` in `.data/payment-links.json`. Restart the dev server if you changed its environment.
