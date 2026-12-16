# Basti Eats

A small shared board for team food requests. Your own requests for today appear below the add field and in the shared list. Today and History both offer Requests and Payments tabs. Requests groups matching items alphabetically and shows their quantities. Both views group each day’s orders by restaurant. Click the restaurant name for its phone number and address. Payments sorts participants by name and shows each person's amount. Click a row to see its orders.

In **Zahlungen**, click the button in your row. Choose **Bezahlt** to record how much you paid, or **Geld anfordern** if you fronted the group order and want to show how much others should repay you. The editable suggestion uses your known menu prices for **Bezahlt**. For **Geld anfordern**, it adds up the other participants’ known menu prices for the day and subtracts amounts they’ve already requested. A previously saved amount takes precedence in its own mode. Multiple people can front an order. The board shows their names and requested amounts without calculating how to split transfers.

After saving **Geld anfordern**, expand another participant’s open row for that day and choose **Zahlung bestätigen**. Check their name, the order date and the amount you received, then select **Bestätigen**. This records the payment without opening a payment link. Only the participant can edit their recorded amount afterward.

Each day's paid and requested totals appear side by side below the list. Older payments without an amount remain marked paid but don't contribute to the total. Adding an order doesn't change a recorded payment. Expand a participant's row to see listed prices per item, separate from the amount recorded as paid.

The request field remembers your last draft in local storage. Search the restaurant menu by name, menu number, alias or ingredient, or reuse a previous order. Pick a menu result to attach its restaurant and listed price, or open its info button to see the description. After selecting a dish, press **+** immediately or enter optional changes in **Extras**. Use **×** or Backspace in the empty Extras field to choose another dish. You can also submit your own text without picking a result.

The shared list counts each variation separately under the dish. Expand the dish to see who ordered each version. The payment suggestion uses the listed price. Adjust the amount manually if extras cost more.

The theme button cycles through Light, Dark, and Auto. Auto follows your device setting. Your choice is remembered in this browser.

When there is one other participant requesting money and their payment link is available, **Bezahlt** offers to open that link with the recorded euro amount. This option starts checked and remembers your choice. The app opens the payment provider after saving, but the transfer itself still needs your confirmation there.

Basti Eats can be installed from a supported browser over HTTPS or localhost. After the first visit, the app interface is available offline. Viewing shared requests and submitting changes require a connection.

## Editing the data

See [JSON file formats](docs/data-formats.md) for field definitions and examples for the [menu](docs/data-formats.md#menu), [restaurants](docs/data-formats.md#restaurants) and [payment links](docs/data-formats.md#payment-links). All three files are public. Only add payment links with the person's consent. Menu orders keep the price listed when they were added.

## Run locally

With Node.js 22, run:

```sh
npm run dev
```

Open <http://127.0.0.1:3000>. The dev server restarts when backend code changes. Without Redis, the server creates missing [local data files](docs/data-formats.md#local-board-data) on first use. It seeds `.data/requests.json` with sample orders and starts `.data/payments.json` with an empty array. New requests and payment changes persist across restarts. Your name is remembered in this browser's local storage. Choose **Log out** to clear it and enter another name.

The default timezone is `Europe/Berlin`. To change it, set `BOARD_TIME_ZONE` in `.env` locally or in the environment on Vercel.

Run `npm test` to check menu search, order storage, payment links and totals.

## Deploy to Vercel

1. Import the repository in Vercel using the **Other** framework preset. The project serves `public/` directly and uses a Node.js Function at `/api/board`.
2. Connect [Upstash Redis](https://vercel.com/marketplace/upstash) to the project. The app uses the integration's `KV_REST_API_URL` and `KV_REST_API_TOKEN` variables. For a direct Upstash connection, set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` instead. Apply the credentials to the Vercel environments you plan to use.
3. Deploy. The Redis board starts empty. To test against Redis locally, put the same variables in `.env` and run `npm run dev`.

Anyone with the board URL can enter any name. Payment controls match names without regard to capitalization or extra spaces. Use a distinct name if someone on the team shares yours.
