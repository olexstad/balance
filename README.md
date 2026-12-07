# Balance — personal budget

A small personal finance app for the phone: accounts, expenses with tags, debts and loans, monthly limits and reports. It is a Progressive Web App, so it installs to the home screen, works offline and keeps all data on the device. No account, no server, no tracking.

**Open it:** https://olexstad.github.io/balance/

The interface is in Ukrainian (default) and English; switch in **Settings → Language**.

## Features

- **Accounts** — cash, cards, savings and credit cards, in several currencies. Net worth is shown in one main currency using daily [NBU](https://bank.gov.ua/) exchange rates.
- **Transactions** — expenses, income and transfers (including currency exchange) with one category and any number of `#tags`.
- **Quick entry** — type a line the way you think and the form fills itself, in Ukrainian or English:

  | You type | You get |
  | --- | --- |
  | `coffee 85 mono #work yesterday` | expense, Cafes, account “Mono”, tag, yesterday’s date |
  | `+45000 salary` | income in the Salary category |
  | `mono > cash 2000` | transfer between accounts |
  | `mono > dollars 20000 440` | currency exchange: amount sent and amount received |
  | `coffee 5$`, `1.5k`, `230+40` | a currency, thousands, a sum of several amounts |

  Categories are learned from your previous entries; accounts are recognised by any word of their name or by a shortcut.
- **Debts** — money you lent or borrowed, with partial repayments and due dates.
- **Loans and instalments** — an instalment purchase counts as an expense on the day of purchase, payments only reduce the debt, and fees or interest go to expenses. A cash loan is not income.
- **Recurring payments** — subscriptions, rent, salary, loan payments. Upcoming ones appear on the overview and are recorded with one tap.
- **Monthly limits** per category, with a pace marker that warns when spending runs ahead of the month.
- **Reports** — month by month: expenses by category and tag, income, the last six months.
- **Monobank import** — connect a personal [Monobank API](https://api.monobank.ua/) token and load statements from cards and jars. Categories are guessed from your history, the merchant code (MCC) and keywords. Transfers between your own cards, cash withdrawals and loan payments are recognised. Before anything is saved you see a review list, where transactions that look like ones you already entered by hand are unticked.
- **Backup** — share a backup file to Google Drive, Telegram or email in one tap, with a weekly reminder. The app also keeps snapshots on the phone: one a day and one before every risky action, so a mistake can be undone. Transactions can be exported to CSV.

## Privacy

All data is stored in the browser’s IndexedDB on your device. The app talks to the network only to:

- fetch exchange rates from the National Bank of Ukraine, and
- download statements from `api.monobank.ua`, only if you connect Monobank.

The Monobank token stays on the device and is not included in backups. It is read-only: it cannot move money. Because nothing is synced, **save a backup** to Google Drive or elsewhere (Settings → Data). Snapshots on the phone help undo mistakes, but they are lost together with the phone.

## Install on a phone

Open https://olexstad.github.io/balance/ and choose **Add to Home screen** (Chrome on Android) or **Share → Add to Home Screen** (Safari on iOS). On Android, a long press on the icon offers a “New transaction” shortcut.

Updates download in the background and apply the next time the app is opened.

## Development

Plain HTML, CSS and JavaScript modules — no framework, no build step, no dependencies.

```bash
python3 -m http.server 8000
```

Then open http://localhost:8000. Any static server works.

Run the tests (Node.js 22 or newer):

```bash
node --test
```

| File | What it does |
| --- | --- |
| `index.html`, `app.css` | Page shell and styles (light and dark theme) |
| `app.js` | Screens, forms and bottom sheets |
| `store.js` | Data model, IndexedDB storage, migrations, balances, reports, limits, loans, recurring payments |
| `quick.js` | Quick entry parser and category guessing |
| `mono.js` | Monobank API client and statement-to-transactions logic |
| `i18n.js`, `i18n-en.js` | Translation helpers and the English dictionary |
| `sw.js` | Service worker for offline use |
| `tests/` | `node --test` suites, including a check that every UI string has an English translation |

Notes for contributors:

- Amounts are stored as integers in minor units (kopiyky, cents).
- UI strings are written in Ukrainian and wrapped in `T()`. The Ukrainian text is the key in `i18n-en.js`, and the tests fail if a translation is missing.
- On every release, bump `CACHE` in `sw.js` so installed apps pick up the new files.
- Changes are listed in [CHANGELOG.md](CHANGELOG.md).
