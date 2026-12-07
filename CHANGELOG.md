# Changelog

All notable changes to this project are listed here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/). Each release matches a `CACHE` version in `sw.js`: 0.6.0 is `budget-v6`.

## [Unreleased]

## [0.8.0] — 2026-12-07

### Added

- “Share a backup” sends the backup file through the phone’s share menu, to Google Drive, Telegram or email. Where Chrome refuses a JSON file, the same content is shared as `.txt`, and restore accepts both.
- Snapshots on this phone: the app keeps the state of the data once a day and before risky actions (restoring a backup, deleting data, a Monobank import, going back to a snapshot). Any of them can be restored from Settings → Data. The 7 latest daily and 5 latest other snapshots are kept.

### Changed

- The backup reminder on the overview now appears weekly instead of monthly, with a button that saves the backup straight away.

## [0.7.0] — 2026-12-07

### Added

- README and this changelog.
- On iPhone and iPad, a dismissible card on the overview explains how to add the app to the Home Screen. Safari never offers this itself, and data in a browser tab may be erased after a week without visits.
- An “Install the app” button in Settings where the browser supports it (Chrome on Android), even after the system prompt was dismissed.

## [0.6.0] — 2026-12-04

### Added

- Monobank statement import with a personal API token, which is kept on the device only and left out of backups.
- Link each Monobank card and jar to an account, or create a new account that starts with the bank balance.
- Review list before saving, where categories can be changed and transactions unticked.
- Categories are guessed from your history, the merchant code (MCC) and keywords.
- Transfers between your own cards and jars, currency exchange and cash withdrawals are imported as transfers.
- Transactions that look like ones entered by hand are unticked and linked, so they are not offered again.
- A transaction that matches a recurring payment moves its reminder to the next period. A loan payment becomes a loan repayment with its fee.
- After an import, the app shows when a budget balance differs from the bank, with a shortcut to reconcile it.

## [0.5.0] — 2026-12-04

### Added

- English interface and a language switch in Settings. Ukrainian stays the default, and the choice is stored per device.
- Standard categories are translated. Renamed and custom ones stay as written.
- Quick entry understands Ukrainian and English at the same time.
- Account names match across alphabets, so “mono” finds “Моно”.
- Dates and numbers are formatted for the chosen language.
- A test that fails when a UI string has no English translation.

### Changed

- Data format version 3: standard categories get a stable key, which is used for translation and category guessing.

## [0.4.0] — 2026-12-04

### Added

- Monthly limits per category in the main currency, with remaining amount, a daily allowance and a pace marker.
- The overview warns when spending runs ahead of the month.
- When setting limits, the average of the last three months is shown as a hint.

## [0.3.0] — 2026-12-04

### Added

- Loans and instalments in three modes:
  - **Purchase in instalments.** The full price is an expense on the purchase day.
  - **Cash loan.** The money arrives in an account and is not counted as income.
  - **Already paying.** Only the remaining debt is recorded.
- Loan payments with a fee or interest. Only the fee is an expense, and the rest reduces the debt.
- Recurring payments: weekly, monthly or yearly, for expenses, income, transfers and loans.
- Upcoming payments on the overview, recorded with one tap, with undo. A payment can also be skipped, and the last loan payment is adjusted to the remaining balance.

### Changed

- Data format version 2: a “Loans and fees” category is added.

## [0.2.0] — 2026-12-03

### Added

- Quick entry: type a line such as `кава 85 моно #робота вчора` and the form fills itself with:
  - amount, account, category, tags and date;
  - transfers and currency exchange;
  - currencies, thousands, and sums such as `230+40`.
- Categories are learned from previous entries.
- Account shortcuts for quick entry.

## [0.1.0] — 2026-12-03

### Added

- First version of the app as an offline-capable PWA, with data stored on the device.
- Accounts: cash, card, savings and credit card, in several currencies, with daily NBU exchange rates.
- Expenses, income and transfers with a category and free-form tags.
- Debts with partial repayments and due dates.
- Balance reconciliation with an automatic adjustment.
- Monthly reports by category and tag, plus the last six months.
- JSON backup and restore with a reminder when the last backup is old, and CSV export of transactions.
- Light and dark theme, and a home screen shortcut for a new transaction.

[Unreleased]: https://github.com/olexstad/balance/compare/360cea3...HEAD
[0.8.0]: https://github.com/olexstad/balance/compare/b05a7da...360cea3
[0.7.0]: https://github.com/olexstad/balance/compare/7372b30...b05a7da
[0.6.0]: https://github.com/olexstad/balance/commit/7372b30
[0.5.0]: https://github.com/olexstad/balance/commit/5b9ceec
[0.4.0]: https://github.com/olexstad/balance/commit/8d72706
[0.3.0]: https://github.com/olexstad/balance/commit/2851987
[0.2.0]: https://github.com/olexstad/balance/commit/24db41a
[0.1.0]: https://github.com/olexstad/balance/commit/f1cafb9
