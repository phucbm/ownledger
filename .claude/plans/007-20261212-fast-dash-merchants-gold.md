# 007: Fast dashboard, spend by merchant, gold and silver holdings

Written: 2026-12-12. Status: Done 2026-12-12
Depends on: none
Related: plan 003 (dashboard), plan 006 (merchant rules in cashback terms)

## Goal

1. The dashboard opens fast and never shows a white screen, also from the phone's home-screen bookmark.
2. Every spend can say **where** (Shopee, Kingfood…), as a field, not guessed from the note, and the owner can ask "how much on Kingfood this month".
3. Gold and silver (Tikop digital gold, physical gold bought at a store) are tracked with quantity, what was paid, today's price (entered by hand through the MCP, kept with history) and profit/loss.

## Owner decisions (2026-12-12)

- Feedback → GitHub issue tool: **skipped** (not in this plan).
- One plan for the three items; run end to end, release and deploy to my-money.
- Gold/silver price: **manual for now**. The owner gives the new price through the MCP; every price is kept with its date (history). No outside price source.
- Merchant backfill of the owner's old transactions: **yes, in a separate local data session** after the release (not in this run).

## What exists (measured 2026-12-12)

- Live site `https://my-money.bmp.workers.dev`: `index.html` is an empty `<div id="root">`, then 11 module/CSS files (~200 KB brotli, `index-*.js` 119 KB). Every `/static/*` file is served `cache-control: public, max-age=0, must-revalidate`, so the phone re-checks all 11 on every open. No service worker. `web/public/_headers` sets only security headers.
- Every API request calls `snapshot()` (`src/worker/store.ts`), which first calls `src.head()` = one GitHub request for the branch head; a cold isolate also re-parses the ledger (~5,100 lines). App boot is `useMe()` → then the Home page's queries.
- Transactions have no `merchant` field in practice (0 in my-money). `src/modules/cards/statements.ts:256` already reads `x.merchant` for cashback merchant rules; nothing writes it. `add_transaction`/`edit_transaction`/`batch` schemas don't take it.
- Holdings: types `gold, fund, stock, etf, crypto` (`src/modules/investments/types.ts`), lines carry `qty` + `asset`, `valuation()` in `src/engine/balances.ts` gives value (qty × latest price), cost, priced. `add_price` MCP tool appends to `data/prices.csv` (`date,asset,price`). No P/L shown anywhere; no way to list price history; no sell flow with realized gain.

## How to run (end to end, new session)

Start phrase: "run plan 007". The run does every step below without asking. It builds, releases and deploys the tooling; it does **not** change the owner's ledger data (no accounts, prices, merchants written to my-money besides the version bump).

## Ground rules

- Work on `main` in `/Users/bmp/PHUC-LOCAL/phucbm/ownledger` (as plans 001–006). One commit per step, files staged by path, never `git add -A` (the untracked `.idea/*` files are not ours). Push to `main` after each step is fine (CI only).
- Verify after every step: `pnpm typecheck && pnpm test` (cap 20 min each with `timeout`), plus `pnpm build` on steps that touch `web/`.
- Keep the Mac awake (perxel-plans caffeinate, pid `caffeinate-plan-007.pid`).
- Every command has a time cap (checks ~10 min, build/test ~20 min); a command that hits its cap is killed and recorded in the Run log.
- New fields are optional: old data reads exactly as before. No outside ids in data (hard rule). Fixtures only, never real data in tests.
- Keep CSP as is (`script-src 'self'`): the loading shell is HTML + inline **style** only (style-src allows inline), no inline script. The service worker is a file under `/` (`/sw.js`), registered from the app bundle.

## Pre-flight (the only stop point)

Stop only if: files this plan edits have uncommitted changes from someone else (`git status` other than `.idea/*`), or `pnpm typecheck`/`pnpm test` fail on a clean `main` before step 1 and the failure isn't trivially ours to record (then record the baseline and go on; stop only if the build itself can't run). Nothing else stops the run.

## Decision rules

| Situation | Do this |
| --- | --- |
| A design detail below is unclear | Pick the smallest version that meets the Goal, write it in the Run log |
| Merchant name normalising: unknown name | Keep the owner's words trimmed, display as given; aliases only merge names listed in the owner's `data/merchants.yaml` (optional file) |
| Sell with gain: which cost basis | Average cost of the account at the sell date |
| Gold unit (chỉ / gram / lượng) | Whatever the asset's `unit` says; the code never converts units. Price is base currency per 1 unit |
| Service worker breaks sign-in or API calls in tests/build | Cache only `/static/*`, `/index.html`, icons; never cache `/api/*` responses in the SW (last dashboard data is kept by the app in `localStorage`, below). If it still causes trouble, drop the SW, keep the other loading fixes, record it |
| A check fails and can't be fixed cleanly in ~30 min | Revert that step's change, record it, go on |
| Widget/report wording | Short plain words in en + vi, like existing widgets; recorded for the owner to review |
| Release | After all steps pass: bump to **2.5.0**, CHANGELOG entry, `gh release create v2.5.0` (publishes to npm through CI). Then my-money: `npm install ownledger@^2.5.0`, commit `ownledger 2.5.0`, `npm run deploy`, push my-money. Owner approved this release and deploy on 2026-12-12 |
| npm not showing 2.5.0 yet | Wait with `npm view ownledger version --prefer-online` up to 10 min (poll every 30 s), then go on; if still missing, record and stop the deploy part |
| Deploy fails | Record the error; the old version stays live; don't retry more than twice |

## Steps

### 1. Static files cached for good
- `web/public/_headers`: add a `/static/*` block with `Cache-Control: public, max-age=31536000, immutable`. Keep `index.html` revalidated (no change). Check the asset dir layout the build writes (`assets/` in the package) so the rule hits `/static/*`.
- Check after deploy (end): `curl -sD- …/static/<file>.js` shows the immutable header.

### 2. Loading shell in index.html
- In `web/index.html`, put a static shell inside `#root`: background `#f4f4f2` (manifest background), a top bar placeholder and 3–4 grey skeleton blocks shaped like the home grid, inline `style` only. React replaces it on mount.
- Add `<meta name="theme-color">` and `apple-mobile-web-app-capable`/`status-bar-style` so the standalone bookmark opens on the app colour instead of white.

### 3. Last dashboard data shown at once (stale-while-revalidate)
- In the web app's query layer (`web/src/lib/queries.ts` / api), persist `me` and the Home page's query results in `localStorage` (keyed by login + query key, with the commit sha and time) and use them as `initialData`/placeholder so Home renders immediately on reopen, then refreshes. Show a small "updating…" mark while stale. Clear on sign-out / 401.
- Only Home and `me` are persisted (small). Nothing else.

### 4. Service worker for the app files
- `web/public/sw.js`: cache-first for `/static/*` and icons, network-first with cache fallback for `/` (index.html). Never touches `/api/*`, `/mcp*`, `/authorize`, `/oauth/*`, `/auth/*`. Versioned cache name from the build; old caches removed on activate.
- Register from `web/src/main.tsx` in production builds only.
- Add `sw.js` to the worker's static serving (not in `run_worker_first`); `_headers`: `Cache-Control: no-cache` for `/sw.js`.

### 5. Fewer GitHub head lookups, fewer Home round trips
- `store.ts`: cache the branch head sha in isolate memory for ~5 s (and reset it right after a commit the Worker makes), so a burst of API calls costs one GitHub request.
- Measure Home's API calls (count requests from the web code). If Home makes more than 2 calls for its widgets, add one `/api/home` (or extend `/api/dashboard`) returning the data of all widgets on the layout, and use it on Home. Record the before/after count.
- Tests for the head cache (fake source counting `head()` calls).

### 6. Merchant field
- `Transaction.merchant?: string` (types doc). Accept `merchant` in `add_transaction`, `edit_transaction`, `batch` (schemas in `src/worker/mcp.ts`, actions in `src/engine/actions.ts`), and the API used by the web add/edit form if one exists (add a Merchant input there).
- Optional `data/merchants.yaml`: `- { name: Kingfood, aliases: [kingfoodmart, "king food"] }`. A `merchantOf(ledger, tx)` helper folds accents/case and maps aliases → display name. `check` warns on a duplicate alias; the file missing is fine.
- MCP `rules` text: when the owner names a shop ("woori shopee 200k"), set `merchant` to the shop (Shopee), not the bank or card. Use the existing merchant name when one matches (list the owner's top merchants in `rules`).
- Cashback merchant rules keep working (they already read `merchant`).
- Tests with fixtures.

### 7. Spend by merchant: report, tool, widget
- `report(..., { by: "merchant" })`: groups expenses by `merchantOf`; transactions without merchant go to "(no merchant)" with its total so the gap is visible.
- MCP `report` gets `by: "merchant"` and a `merchant` filter (e.g. all Kingfood spend this year, by month with `by: month` + `merchant`). `transactions` tool gets a `merchant` filter.
- Home widget `by_merchant` (en "Where you spend" / vi "Chi ở đâu"): top merchants this month with amount and count, "(no merchant)" last. Register in `WIDGET_TYPES` and the web widget registry; addable with `add_widget`. Not added to anyone's layout by the run.

### 8. Gold and silver: prices with history, P/L, sell
- `add_price` description: price = what one unit would sell for today, base currency per asset unit. Add MCP tool `prices` (read-only): an asset's price history (date, price, change from the previous), latest first.
- `accounts`/`net_worth` and API: for holdings, add `avg_cost` (cost / qty), `gain` (value − cost), `gain_pct`, `price_date`, flag `stale_price` when the latest price is older than 7 days.
- Selling: `batch`/`add_transaction` already allow lines with `qty`. Add an engine helper + MCP tool `sell_holding` (PREVIEW): account, qty, proceeds, to_account, date → lines: holding −qty at average cost, cash +proceeds, the difference to category `investment-gain` (income; create if missing via existing category rules — or use an existing gain category if the defaults have one). Moving gold from Tikop to physical = a plain transfer of qty between two holding accounts at cost (document in `rules`; add a `move_holding` PREVIEW tool only if the existing transfer form can't carry qty).
- Silver: add `silver` to `INVESTMENT_TYPES` (label "Silver" / "Bạc", holdings).
- Home widget `holdings` (en "Gold & investments" / vi "Vàng & đầu tư"): per holding account qty + unit, avg cost, latest price with its date, value, gain (green/red), total gain. Not added to anyone's layout by the run.
- Tests with fixtures: P/L, average cost after two buys, sell with gain and loss, transfer of qty.

### 9. Docs, release, deploy
- README: merchants, `data/merchants.yaml`, gold/silver how-to (Tikop digital + physical accounts, entering today's price, getting physical gold = move qty, selling), loading notes. CHANGELOG 2.5.0.
- Release and deploy per the Decision rules. Then check live: `about` version via `curl`-able health if any, `/static/*` immutable header, `index.html` contains the shell, `/sw.js` served.

## Run log

- [x] Pre-flight (baseline: pnpm install needed first; typecheck ok; 1 test already failing on clean main: connector.test.ts add_widget default order "left" vs "unusual", not ours; no `timeout` binary on this Mac, used a perl alarm wrapper)
- [x] 1. Static cache (`/static/*` immutable in `_headers`; build writes assets/static/)
- [x] 2. Loading shell (inline-style skeleton in #root, theme-color + standalone meta)
- [x] 3. Last data at once (web/src/lib/persist.ts: `me` + `home` in localStorage as stale data; "updating…" mark on Home; cleared on 401 and sign-out)
- [x] 4. Service worker (web/public/sw.js, cache name stamped per build by a vite plugin; sw.js `no-cache` in `_headers`; served from assets like any file)
- [x] 5. Head cache + Home calls (withHeadCache in store.ts, 5 s, reset on own commit, `freshHead` before applying a preview; 5 tests. Home calls counted in code: `/api/home` already exists and serves all core widgets, so Home = 2 calls (`me`, `home`), plus 1 per widget of type cards/cashback/chart/account/by_category/deposits/upcoming in the layout. Before: me then home in series; after: both start at boot in parallel (prefetch). No new endpoint, plan condition not met)
- [x] 6. Merchant field (src/engine/merchants.ts; merchant on add/edit/batch + MCP schemas; rules text + rules.merchants; web has no add/edit form so only shown in the tx panel and row; search text includes merchant)
- [x] 7. Spend by merchant (report by=merchant + merchant filter in engine, MCP report/transactions and API; `by_merchant` widget; Transactions page gets a merchant filter chip; widget not added to any layout; MCP report defaults kind=expense for by=merchant)
- [x] 8. Gold/silver (holdings.ts: avg_cost, gain, gain_pct, price_date, stale_price on accounts/net_worth/API `holdings`; MCP `prices`, `sell_holding`, `move_holding` (the plain transfer form cannot carry qty); `silver` type; `holdings` widget; gain category = investment-gain, else interest, else created)
- [x] 9. Docs, release, deploy (v2.5.0 released, CI published, my-money `ownledger 2.5.0` deployed and pushed (rebased over the connector's newer data commits). Live: `/static/*` `cache-control: public, max-age=31536000, immutable` (was max-age=0, must-revalidate); index.html has the shell; `/sw.js` 200, no-cache. Home API calls: 2 (me, home), now started together instead of in series; head lookups: 1 GitHub request per 5 s burst instead of 1 per API call)

Decisions taken by the rules:
- Step 3 stale mark: shown when Home's data came from the saved copy (`dataUpdatedAt === 0`) and a refresh is running; sign-out clears the copy through the form's submit, 401 clears it in the query cache.
- Step 5: no new `/api/home` endpoint: it already exists and carries pace, left, attention, unusual, net worth and pool in one request. Home = 2 calls (me, home) in the default layout; widgets of other types (cards, cashback, chart, account, by_category, by_merchant, holdings, deposits, upcoming) add 1 each. Instead of a new endpoint, `home` is requested at boot beside `me` (they ran in series before).
- Step 5: the head cache wraps the source in `sourceFor` (all API and MCP paths); `applyPending` uses `freshHead` so a write never trusts the 5 s memory (GitHub also refuses a moved branch).
- Step 6: the web app has no add/edit form (edits go through the AI), so no Merchant input; merchant is shown in the transaction panel and row, and works as a filter in the Transactions page.
- Step 6: an unknown merchant keeps the owner's words (trimmed, spaces collapsed), grouped by folded spelling, displayed as first seen; aliases only from `data/merchants.yaml`.
- Step 7: MCP `report` with `by: merchant` or a `merchant` filter defaults to `kind: expense`; `(no merchant)` is a row, last in the widget.
- Step 8: gain category = `investment-gain` if present, else `interest` (a default income category), else `investment-gain` is created in the same change (name by locale); a loss is a positive amount in that income category (negative income). `move_holding` added because the simple transfer form carries no qty and the caller can't know the average cost.
- Step 8: widget `holdings` is available when the ledger has holdings; API `GET /api/holdings` added for it (rows + total gain).
- Pre-existing failing test (`connector.test.ts` add_widget default order) depended on today's date (2+ months of history makes the third default `unusual`, not `left`); made it date-independent, otherwise CI's publish run (`pnpm test`) would fail.
- Mac has no `timeout` binary: used a perl `alarm` wrapper (`/tmp/p7/to.sh`) with the plan's caps; no command hit a cap.

Skipped (with reason):

Data session (local, 2026-12-12, owner's go), all done:
- Merchant backfill: 233 expense transactions tagged from notes that clearly name a shop (fees, refunds and item-only notes left blank). my-money `430fd4b`.
- Gold and silver were already in my-money by cost only (`vang`, `bac`). Added assets `gold` (chỉ) and `silver` (lượng), quantities on the 13 buys, split into `vang` (Vàng Tikop, 4.5 chỉ) + `vang-nha` (3 chỉ, plus the DOJI 1 chỉ given to Mẹ) and `bac` (Bạc Tikop) + `bac-nha` (Ancarat coin, valued at the silver price by the owner's choice). Prices 2026-12-11 from the owner's notes: gold 13,250,000/chỉ, silver 1,641,000/lượng. Widgets `by_merchant` and `holdings` added to the home. my-money `79cc495`.

## End

Set Status to `Done YYYY-MM-DD`, stop caffeinate, report: commits, version live, what was measured before/after (asset caching, Home calls), left for the owner.
