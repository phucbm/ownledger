# Changelog

## 2.10.3 (2026-12-28)

- **Cashback pays a card statement too:** cashback credited to the card after the statement date now lowers what is left to
  pay on that statement, as a payment does, so paying the bank's remaining amount shows it as paid. Before, the statement
  stayed short by the cashback until its due date and was then flagged as not fully paid. A shop's refund doesn't count.
  Nothing changes in the data.

## 2.10.2 (2026-12-24)

- **Card purchases booked to a loan count** (#9): something bought on a card for someone who pays it back (card →
  `loan_given`), or bought into an asset, now counts towards cashback, its caps and room, the minimum spend and the fee
  waiver, as the bank sees it. It needs a `merchant` or `mcc`; without either it stays money moved out of the card. A bill
  shared with friends counts whole, also when their part is booked to a loan or, at a named merchant, came back in cash.
  A refund from the shop to a credit card takes it back. Nothing changes in the data.

## 2.10.1 (2026-12-23)

- **One go per write:** when the client itself asks the owner to allow each `apply` and shows the change in plain words
  (a personal hub, for example), that prompt is their go, and the AI no longer asks the same question in the chat first.
  A prompt that shows only a `preview_id` doesn't count, and nothing changes for clients that don't ask.

## 2.10.0 (2026-12-22)

- **A key for a program** (optional): the secret `MACHINE_KEYS`, JSON of a name to `{ "sha256": "<hex of the key>",
  "scopes": ["ledger"] }`, lets a program of your own (a personal hub) call `/mcp` with `Authorization: Bearer <key>`
  instead of signing in. It sees the dashboard and money pool of the first allowed login, and its writes are recorded
  under its own name, never as a person. Without the secret nothing changes; removing the name ends the key.

## 2.9.0 (2026-12-22)

- **Merchant category codes** (#10): a transaction can carry `mcc`, the 4-digit code the bank recorded (`add_transaction`,
  `edit_transaction` and `batch` set it, an empty string clears it; `transactions` shows and filters by it; `check` refuses
  anything but 4 digits). Cashback rules accept `mcc: ["5411", "5499"]`. A merchant rule is looked at first, then the code,
  then the category; with a code, a rule that lists codes pays only on those. Without codes nothing changes.
- **`best_card` learns the code:** at a merchant seen before it uses the code last recorded there (the last one in the same
  category when there is one) and says so with its date, card and any other code seen. You can also give `mcc`. OpenWallet
  gets a code only when you gave one.
- **Codes on statements:** a code printed at the end of a row with its name (`8062-Hospitals`) is kept as the row's `mcc`,
  also for statements converted before. `card_statement` lists the ones to save for matched purchases (`mcc_to_save`), and
  `ownledger statements reconcile` prints them. Two equal amounts in the same week are left out: no telling which is which.
- `card_terms_from_openwallet` puts OpenWallet's codes in the proposed rules (not in a shop's own rule).
- **`cards` and `best_card` agree on which cards can be used** (#9): `cards` shows each card's `status`, with `not_usable`
  saying why a card is left out. `best_card` lists the cards it didn't rank in `left_out`, each with the reason (status
  locked, inactive or cancelled in `data/cards.yaml`, or not enough limit left), and says when a card marked unusable has
  spending this period, so its status may be out of date. Asking about such a card by id gives the reason, not an error.

## 2.8.4 (2026-12-21)

- **Foreign-amount memo lines** (Sacombank prints "EUR 99.00+" on its own dated line under a foreign purchase): an amount
  with cents right after a currency code is the original amount, not a row. Only real currency codes count, so a
  country code after a merchant ("HO CHI MINH VNM 31,000.00") keeps its row.
- **Monthly instalment lines the balance already holds** (HSBC's "INSTALMENT AT …" after the first month): the
  statement check leaves them out when that makes the rows add up, and says so in its notes.

## 2.8.3 (2026-12-21)

- **Statement-day history:** when a bank moves a card's statement date, `details.statement_history:
  [{until: yyyy-mm-dd, statement_day, due_day}]` keeps the old dates: statements closing on or before `until` use the old
  statement and due days, later ones the current ones. Statement periods, due dates, cashback periods, late-purchase
  posting and instalments all follow it.
- **Bare-number summaries** (MSB): the amount due is the summary line's last column (it includes the instalment due),
  not the second one.

## 2.8.2 (2026-12-21)

- **Points tables:** a statement that prints its points as a table (UOB: earned, adjusted, redeemed, outstanding
  balance, expiring) gives its outstanding balance as `figures.points`, so the card's points count from the bank's figure.

## 2.8.1 (2026-12-21)

- **Points from the bank:** a converted statement keeps the bank's points balance (`figures.points`, e.g. Woori's
  "Current Points"). A points card's balance now counts from the bank's figure on its latest filed statement, plus what
  the ledger works out for the statements after it; `cards` shows it as `points.bank`. Cards with no bank figure are
  worked out as before.
- **Dates with month names** ("29 NOV 2026", "03 DEC", as UOB prints them) are read in statements: UOB statements now
  convert with their dates, figures and rows. "Total balance" counts as a closing figure.
- `ownledger check` no longer warns about every converted statement (a YAML twin is not a stray file).

## 2.8.0 (2026-12-21)

- **Bank statements as YAML the connector can read:** every statement PDF filed under `imports/statements/<account>/`
  gets a twin `<YYYY-MM>.yaml` with the bank's figures (previous balance, debits, credits, closing, minimum, limit, due
  date, card digits) and every row (with the bank's posting date), read on the owner's computer and checked: `check.ok`
  is true only when the rows add up to the bank's figures. `statements add` writes it with the PDF;
  `statements convert <account> [<YYYY-MM>] | --all` makes it for PDFs filed before (preview, `--yes` writes and
  commits; `--force` rebuilds); `statements list` shows which months are converted and whether they check out.
  `sources.yaml` can add labels per bank (`figure_labels`).
- **The bank's amount comes from the converted statement:** a card statement's bank amount is the converted closing
  figure unless an amount was typed (`add_statement_amount`), which wins; `Statement.bankSource` and the connector's
  `cards` (`bank_source`) say which. A statement whose printed date is within 3 days of the computed close (else the
  file named for that month) counts.
- **Connector:** new read tool `bank_statement` (the bank's figures and every row); `card_statement` adds
  `bank_statement` with the source, the figures and, when the file checks out, `bank_rows_not_in_ledger` and
  `ledger_rows_not_on_bank`. The Worker reads the statement YAML (never the PDF); the dashboard's statement sheet can show
  the bank's rows. `check` warns about a statement YAML with no account or no PDF.

## 2.7.1 (2026-12-21)

- **Card instalments:** a 0% instalment plan may start on its first statement's close or on that statement's due date;
  both now bill the first instalment on that statement (a plan starting on the due date used to defer every
  instalment, so the statement showed 0 to pay against the bank's amount). The amount still deferred comes from the
  plan's principal, so the last instalment takes the rounding (no extra few đồng deferred).

## 2.7.0 (2026-12-21)

- **Late card purchases count on the next statement:** a purchase or refund made after a card's last safe day
  (statement date − `post_margin_days`, default 3) now counts on the next statement: its total and amount to pay, its
  cashback and budget, the statement detail and `statements reconcile`. A new `posted` field on a transaction (the bank's
  posting date; `add_transaction`, `edit_transaction`, `batch`) says where the bank actually put it and wins. `check`
  refuses a `posted` before the date. Each statement has `carried` (what moved to the next one).
- **Due date and safe posting day per card:** `cards` (and `cards_now` after a save) gives the open statement's date,
  its official due date, the safe posting day and the next statement's date and due date; the dashboard's card page,
  the card budgets widget and the statement sheet show them, and mark the purchases counted on another statement.
- `post_margin_days` can sit on a card's `details` too (cards without cashback terms); 0 turns the rule off.

## 2.6.0 (2026-12-14)

- **Card state after every save:** when a write touches a credit card (add, edit, void, batch; an edit that moves a
  transaction off a card counts too), `apply` returns `cards_now`, one short entry per card: owed / limit, the
  statement's amount to pay and due date (or paid), budget left per cashback group ("no terms" when it has none) and
  the last safe day. The connector is told to sum it up in one line per card. The dashboard API's apply answers are unchanged.

## 2.5.1 (2026-12-12)

Security updates, dev tools only (nothing in the Worker changes):

- `cross-spawn` 7.1.2 and `minimatch` 11.0.12 (pnpm overrides; pulled in by the shadcn CLI).
- `wrangler` 4.173.1 (its `ws` is 8.23.1); new data repos made by `ownledger init` get `wrangler ^4.173.1`.

## 2.5.0 (2026-12-12)

Fast dashboard, spend by merchant, gold and silver (plan 007). Data format stays 1; every new field is optional.

- **Faster, never white:** `/static/*` is cached for a year (immutable); `index.html` holds a loading shell and the
  theme colour, so the home-screen bookmark opens on the app colour; a service worker keeps the app files (never
  `/api` or sign-in); the last Home data is shown at once and refreshed behind ("updating…"); Home's data is asked for
  together with `me`; the Worker remembers the branch head for 5 seconds, so a burst of API calls costs one GitHub request.
- **Merchant:** `merchant` on a transaction (`add_transaction`, `edit_transaction`, `batch`), optional
  `data/merchants.yaml` (names and aliases, `check` warns on duplicates), `rules` lists your top merchants and tells the
  AI to set the shop, not the bank. `report` has `by: merchant` and a `merchant` filter, `transactions` a `merchant`
  filter, the search finds merchants. New widget `by_merchant` ("Where you spend").
- **Gold and silver:** holdings show average cost, gain, gain % and the price's date (stale after 7 days) in
  `accounts`, `net_worth` and the API; new tools `prices` (history), `sell_holding` (gain at average cost) and
  `move_holding` (same asset between accounts, at cost); `silver` account type; new widget `holdings` ("Gold &
  investments"). Prices stay manual: `add_price`.
- Test fix: the connector test no longer depends on today's date.

## 2.4.2 (2026-11-27)

- **Card budgets hides cards not in use** (card record `status: inactive` or `locked`, as well as `cancelled`), and
  shows a card's last 4 digits when its name doesn't already have them.

## 2.4.1 (2026-11-27)

- **Card budgets shows every card with a statement day:** the last safe day no longer needs cashback terms (3 days
  before the statement date, or the card's own `post_margin_days`). Cards without terms say so. `cards` gives
  `safe_until` for every card.

## 2.4.0 (2026-11-27)

Card spending room and the last safe day (plan 006). Data format stays 1; every new field is optional.

- **Cashback terms like real cards:** a rule can have its own `cap` (on top of the card's), `merchants` (words looked
  for in the merchant or note, e.g. `[shopee, lazada]`; a merchant rule wins over a category rule), `in_store` (a
  reminder: the bank pays it only in store) and a `label`. The card takes `post_margin_days` (default 3), and
  `payout: points` with `redeem_min` and `expire_months`.
- **Room and the last safe day:** for the open statement, each rule's earnings against its cap and the room left (more
  spending that still earns cashback, trimmed by the card's cap), and the last safe day to spend (statement date −
  `post_margin_days`).
- **Warnings:** the cashback minimum is counted to the safe day (amber, red in the last 2 days). New: room left in the
  last 3 days (`card_spend_room`), points ready to cash in (`card_points_redeem`), points expiring within 30 days
  (`card_points_expiring`). Points cards no longer raise "cashback not received".
- **Connector:** `cards` gives groups, room, safe day and points. `best_card` uses merchant rules and the group's cap
  left, and says "in store only" or "may post on the next statement". `set_card_details` takes the new fields. New
  `card_terms_from_openwallet` (only with OpenWallet on) shows OpenWallet's rules for a card shaped like your terms, to
  check and save with `set_card_details`. It writes nothing itself.
- **Dashboard:** a new home widget **Card budgets** (each card's room per group, the soonest safe day first). The card
  page shows the safe day, a bar per group and the points.

## 2.3.1 (2026-11-23)

- **Fix: editing only the amount of a 0-amount row** booked it as income (the kind came from the sign of 0), so the
  account went up instead of down. The kind now comes from the category's side (income or expense; expense for system
  categories), and a 0 transfer keeps its lines' order.
- **Fix: `statements reconcile` read a statement's period line as a row** ("21/06/2025 - 20/07/2025   100,000", the
  dates and the minimum due on MSB), giving a false "missing" row each month, sometimes matched to another account.
  Lines holding a date range are skipped.

## 2.3.0 (2026-11-23)

- **`batch` saves bank statement amounts too:** op `statement_amount` (`account`, `statement_date`, `amount`; 0
  allowed), the same as `add_statement_amount`, so a whole statement check (the transaction fixes and every month's bank
  figure) is one preview and one commit. For banks whose PDFs print the closing figure without a label.

## 2.2.0 (2026-11-23)

Batch writes, and checking every statement of a card in one run (plan 005). Data format stays 1.

- **Batch writes:** the connector's `batch` tool previews many adds, edits and voids as **one** change: one preview,
  one go from the owner, one commit ("Batch: 28 adds, 4 edits, 4 voids"). Ops run in order on the evolving data, check
  runs once on the result, and if any op fails the whole batch is refused, naming the op. The preview shows every
  transaction (up to 200) and the balance change per account. Each row's trail gets the batch's reason plus the op's
  own. Also `POST /api/batch` + `/api/batch/apply` for the dashboard (no UI yet).
- **`ownledger statements reconcile <card>`** (`--from`/`--to`, `--json`): every filed statement against the ledger.
  Per month the bank's closing figure next to ownledger's (gap, change from the month before, and the part that is
  only timing), then the rows missing on the ledger, ledger rows on no statement, amounts that differ, rows probably on
  another account, and balance adjustments covering a gap. Fee + VAT (or purchase + DCC fee + VAT) booked as one row,
  and purchases refunded in full, are matched and shown apart. `--json` carries a `batch` op hint per item.
  `--save-bank-amounts` saves each month's bank figure in `data/cards/statements.yaml` (preview; `--yes`). Reads the
  PDFs on your computer only, as before.
- **Statement rows by general rules**, no bank-specific code: the PDF's text with its columns kept, a row is a date +
  a description + an amount (with CR/DR, minus, brackets, currency marks; foreign-currency amounts skipped; debit and
  credit columns when the statement has them; a description wrapped onto the lines around the row). What a bank does
  differently is data in `imports/statements/sources.yaml`: `closing_label`, `credit_words`, `skip_words`,
  `amount_column`.
- `ownledger statements check` now shows the rows it read and the text with columns kept.
- Connector instructions: use `batch` for more than ~3 writes.

## 2.1.1 (2026-11-23)

- **Fix: the dashboard failed to load ("Could not load data:" with no reason) once statement PDFs were filed.** The
  Worker read each new commit from the repo's whole tarball, PDFs included, and ran past Cloudflare's CPU limit. It now
  lists the repo's files (one call) and reads only `data/` and `imports/*.mapping.yaml` (one GraphQL call per 100
  files); statement PDFs and raw exports are never downloaded. Same GitHub App permissions.
- **Clear errors:** when the data repo can't be loaded, `/api/*` answers JSON with the reason (502) instead of a bare
  500, and the dashboard shows the HTTP status when an answer isn't JSON (e.g. Cloudflare's own 503 page).

## 2.1.0 (2026-11-23)

Bank statements, optional. Data format stays 1: a repo without statements works as it does now.

- **Convention:** the bank's statement PDFs, unlocked, at `imports/statements/<account-id>/<YYYY-MM>.pdf` (`YYYY-MM` =
  the month of the statement's close date); optional `imports/statements/sources.yaml` (how to find each card's
  statements in email: sender, subject, the name of the password variable and what the password is made of). Passwords
  stay in `.env.statements` on your computer (git-ignored).
- **CLI:** `ownledger statements add <card> <file.pdf>…` unlocks (qpdf compiled to WebAssembly, nothing to install),
  reads the statement period from the PDF's text (or asks for `--month`), skips what's already filed, refuses a
  different file for a filed month, and commits once per run (preview; `--yes`). `ownledger statements list` shows the
  months each card has and the ones missing. `ownledger statements check <card> <YYYY-MM>` prints the statement's text
  next to ownledger's figures and transactions for that period, for your agent to compare. `ownledger check` warns on
  statement files that don't fit (unknown account folder, bad name, still locked).
- **Dashboard:** a filed statement shows a "Statement PDF" link (`GET /api/m/cards/statement-pdf?account=&close=`,
  same sign-in, built from the ledger's own card and close date). Card statements in `/api/m/cards/<id>` and
  `…/statement` carry `pdf: true` when the file exists.
- **Statements are read on your computer only.** The Worker lists the PDFs' paths (their bytes are skipped in the
  tarball) and streams one to your signed-in dashboard; it never parses them. No connector tool reads statements.
- **AGENTS.md:** "Bank statements": collect from Gmail with your own agent, file, check against the ledger.

## 2.0.0 (2026-11-22)

A new dashboard, modules, and credit cards done properly. Data format stays 1: existing data repos work as they are.

- **New dashboard stack.** The dashboard is now a React 19 app (Vite, Tailwind CSS 4, shadcn/ui, Recharts,
  react-grid-layout, TanStack Query, wouter), built when ownledger is published and shipped in `assets/`. Nothing to
  build for users: `ownledger deploy` and `ownledger dev` are unchanged. Same origin only, same CSP, no CDN, no fonts.
  This replaces the plain-JS dashboard of 1.x (and its "no build step" rule). First load stays under 250 KB gzipped
  (checked in CI).
- **Vietnamese by default, English on request** (a VI | EN switch, remembered on the device).
- **Home is a grid of widgets** you can drag, resize, add and remove; the layout is saved per person in the data repo,
  `data/dashboards/<login>.yaml` (one commit per Done). Default: This month (pace against your usual), Needs you,
  What's different, Net worth. Chart widgets are a saved query (`GET /api/series`).
- **Simple first:** the nav, pages and widget catalogue follow what the ledger has (`features` in `/api/me`).
- **Insights:** month pace and month-end estimate, "compared with your usual" (6-month average for a period of the
  same length), "What's different" (categories far from usual, new categories and people, unusually large
  transactions), "Needs you" (dues, cards, deposits, housekeeping). Every number drills into its transactions.
- **"Tiền của tôi" (My money):** everyday accounts (cash, bank, e-wallet) show as one balance by default. A view
  and a per-person setting (`prefs.pool`), never a change to the data; with it on, spending with no account named goes
  to the pool's default account.
- **Modules:** cards, loans and instalments, deposits, investments and insurance each own their account types,
  checks, "Needs you" items and endpoints (`/api/m/<module>/…`); a module that's off adds nothing.
- **Cards module:** statements (periods, payments, paid on time / late / partly, the bank's amount vs computed),
  limits (or "at least" the most ever owed), cashback (rules per category, cap, minimum spend, spend band, when it's
  paid; expected vs received), which card to use, annual fee waivers, 0% instalments counted per statement, card
  lifecycle and cancel plans, net value per card. New optional files `data/cards.yaml` and `data/cards/statements.yaml`,
  new card fields in `details` (see AGENTS.md). Card codes in MISA wallet names (🗓️ 💸 🎉 `1-5tr` `*1234`, category
  emoji) are read on every import; the owner's own values are never overwritten (`from_name`).
- **One `best_card`:** cards with your own cashback terms are ranked locally (nothing sent anywhere); with the
  OpenWallet source on (1.2), cards without terms are looked up there. Each row says its `source` (`yours`,
  `openwallet`, `none`); it takes your `category` and, for OpenWallet, a `merchant` or `kind`.
- **Connector:** `cards` (statements, cashback, fee waiver, this period by category, product), `card_statement`, `best_card`, `set_card_details`,
  `add_statement_amount`, `add_instalment`, `dashboard`, `add_widget`, `edit_widget`, `remove_widget` (writes preview →
  the owner's go → `apply`, as always); `today` adds "needs_you"; `rules` returns the pool.
- **CLI:** `ownledger cards load <tracker.csv>` loads a card tracker into `data/cards.yaml` and the cards' limits
  (preview; `--link`, `--closed`, `--as-debit` for the owner's answers; `--yes` writes).
- **API:** `/api/home`, `/api/series`, `/api/dashboard` (GET, PUT, DELETE), `/api/report?usual=6`,
  `/api/transactions` gains `offset`, `who`/`event`/`tag`/`tx` filters, totals for the filter, day totals and a running
  balance for one account; `/api/accounts` gains `lastActivity`.
- **Fixes:** YAML data files are written in block style and values with `, : { } [ ]` are quoted (a name with a comma
  was cut when the file was read back in flow style); a mapping with a name cut at a comma is now refused with a clear
  message.

## 1.2.1 (2026-11-22)

- `best_card` is sturdier with many cards: at most 4 requests to OpenWallet at a time, one retry after a timeout or
  a 429, and card lookups kept in the Worker's memory for an hour (never written anywhere).

## 1.2.0 (2026-11-22)

- `cards` shows each card's current statement period: what was spent by category, refunds, and cashback credited
  (`period`), plus `bank` and `product` from the card's details. `all: true` lists every open card, also those
  with nothing owed.
- New optional card detail `product`: the bank's own name for the card.
- Optional OpenWallet source (off by default; `ownledger deploy --openwallet`): `best_card` ranks your own cards
  for one purchase (merchant or kind) by cashback, using each card's spend and cashback this statement period, with
  available credit, due date and budget left. Cards are looked up by `details.product` and `details.bank` each time;
  nothing from OpenWallet is stored. README "OpenWallet" lists exactly what is sent.
- Question evals (`evals/questions.md`): the owner's questions, the tool calls that answer them and the facts that
  must come back, plus guards (no invented account, category, date or amount; writes only preview). Run in `pnpm test`.

## 1.1.0 (2026-11-22)

- Transactions record where they came from: `trail` gets one entry per add/edit/void made through the MCP
  connector (`op`, `at`, `via`, `client`, `reason`). Imports keep `src`; rows without a trail are unchanged.
- `add_transaction`, `edit_transaction` and `void_transaction` now require `reason`: one line saying what the
  owner asked for. It is shown in the preview, kept on the trail and added to the commit message
  (`Reason: …` / `Via: mcp (<app>)`).
- The connected app's name is saved at sign-in and recorded on writes. Reconnect an app once to get it.
- `check` refuses a malformed `trail`.

## 1.0.0 (2026-11-22)

First release.

- Data format 1: YAML for accounts, assets, categories, plans, budgets; monthly JSONL ledger; prices CSV.
  Unknown account types and detail keys load with a warning, never an error.
- Engine: check, balances, net worth (with monthly series), reports by category/account/who/event/tag/month
  vs the previous period, search (accents ignored), cards (statement, to pay, due), plans and dues,
  deposits (maturity, interest), budgets, today.
- Write actions with preview → check → commit: add/edit/void transaction, add/edit/close account,
  add plan, add price, add/rename/move category (remaps every line).
- Generic import of xlsx/csv/json through a mapping file: stable keys, transfer pairing, reconcile against
  the source's own figures, rounding and closed-account leftovers booked as `_adjust`, re-import adds only
  new rows. MISA Sổ Thu Chi preset.
- Worker: MCP (Streamable HTTP, stateless), OAuth (DCR, PKCE) with GitHub sign-in and a login allowlist,
  GitHub App access to one repo, atomic commits refused if `main` moved, ledger cached by commit.
- Dashboard: overview, transactions, accounts, plans, reports, import, connected apps.
- CLI: init, check, import, deploy, dev.
