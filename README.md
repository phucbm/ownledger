# ownledger

**Your money, your repo, your server.**

ownledger is a personal finance ledger you use through AI chat (Claude, ChatGPT, any client with custom MCP connectors). Your data lives in your own private GitHub repo, and your own Cloudflare Worker serves your connector and dashboard. Nobody else's server ever sees your data.

- **Every kind of personal finance:** cash, bank accounts, e-wallets, credit cards, instalments, BNPL, term deposits, savings goals, gold, funds, stocks, ETFs, crypto, insurance, loans given and taken. A new kind never breaks old data: unknown account types load as plain accounts.
- **Bring your history from any app:** on the first import, your AI reads the app's export and writes a mapping. Later imports are plain code, safe to re-run, and checked against the app's own balances. MISA Sổ Thu Chi ships as a preset.
- **Every write is previewed, checked and committed:** the AI shows you the change, you say go, it's checked, and it becomes one git commit. Anything can be undone.

## Setup (about 10 minutes)

You need Node 22+, a GitHub account with [`gh`](https://cli.github.com) signed in, and a free Cloudflare account.

```sh
npx ownledger init my-money        # your data repo (private on GitHub), base currency, category language
cd my-money && npm install
npx ownledger import <export.xlsx> # optional: your history (profile → mapping → preview → --yes)
npx ownledger deploy               # your Worker on your Cloudflare; prints your connector URL
```

`deploy` walks you through:

1. Signing in to Cloudflare (browser) and creating a KV namespace.
2. Deploying your Worker to `<name>.<you>.workers.dev`.
3. Creating **your own GitHub App** in one click (permission: *contents* of the repos you choose, nothing else; no webhooks). Install it on **your data repo only**.
4. Storing the app's keys as **Worker secrets** (never in the repo, never printed).

Then add the connector:

- **Claude:** Settings → Connectors → Add custom connector → `https://<name>.<you>.workers.dev/mcp` → Connect → Allow → sign in with GitHub.
- **ChatGPT:** custom MCP connectors with OAuth work on plans that offer them (OpenAI's docs differ on which plans allow write tools; Business/Enterprise/Edu do). Add the same URL under Apps & Connectors.
- **A program of your own** (no sign-in): set the secret `MACHINE_KEYS` to `{"<name>": {"sha256": "<hex of a long random key>", "scopes": ["ledger"]}}` (`wrangler secret put MACHINE_KEYS`); it sends `Authorization: Bearer <key>` to `/mcp` and its writes are recorded under `<name>`. Off unless the secret is set.

The dashboard is at `https://<name>.<you>.workers.dev/` (same GitHub sign-in). It can be installed as an app on your phone.

### Redeploy on every push (optional)

Copy `node_modules/ownledger/templates/repo/.github/workflows/deploy.yml` into your repo and add two repo secrets: `CLOUDFLARE_API_TOKEN` (a token from the "Edit Cloudflare Workers" template) and `CLOUDFLARE_ACCOUNT_ID`. Dependabot (set up by `init`) proposes ownledger updates; the `check` workflow runs them against your data before you merge. Major versions are never proposed automatically.

## Use it

Ask in chat:

- "Hôm nay có gì?" / "What's due this week?" → `today`, `plans_due`, `cards`
- "Lunch 85k on my Visa" → a **preview** → you say go → one commit
- "How much did I spend on food this year vs last year?" → `report`
- "Net worth over the last 12 months" → `net_worth`
- "Move category cafe under drinks" → preview of the remap of every line → go
- "How much on Kingfood this month?" → `report` with `by: merchant` / `merchant`
- "Gold is 9.1m a chỉ today" → a price **preview** (`add_price`); "how is my gold doing?" → `net_worth` / `accounts` (average cost, gain)
- "Quẹt thẻ nào khi đi siêu thị 1 triệu?" → `best_card` (only with the OpenWallet source on, see below)

Tools: `about`, `rules`, `prices`, `accounts`, `transactions`, `report`, `net_worth`, `cards`, `plans_due`, `deposits`, `today`; previews `add_transaction`, `edit_transaction`, `void_transaction`, `add_account`, `edit_account`, `add_plan`, `add_price`, `sell_holding`, `move_holding`, `add_category`, `edit_category`; and `apply(preview_id)`, which commits a preview and is refused if the data changed since. With the OpenWallet source on: `best_card`.

## What talks to what

| Part | Talks to | Never |
|---|---|---|
| Your Worker | GitHub's API (your repo, with a 1-hour token scoped to that one repo); and only if you turn it on, OpenWallet (below) | any other server, analytics, telemetry |
| Your AI client | your Worker's `/mcp` with a token your Worker issued (1 h, refreshable 30 days, revocable in the dashboard) | your GitHub credentials |
| GitHub sign-in | proves who you are; your Worker reads your login, then revokes that GitHub token at once | kept anywhere |
| The CLI | GitHub (`gh`), Cloudflare (`wrangler`), npm | sending your data anywhere |
| Bank statement PDFs (optional) | read only by the CLI on your computer; your Worker only streams a filed PDF to your signed-in dashboard | parsed by the Worker; their passwords leave your computer |

Only the GitHub logins in `ALLOWED_LOGINS` (yours, set by `deploy`) can sign in. Writes are refused unless the whole ledger still passes `ownledger check`; your repo's CI runs the same check on every push.

## Your data repo

```
data/meta.yaml          format version, base currency, locale
data/accounts.yaml      accounts: id, name, type, details (card statement/due day, deposit rate/term…)
data/assets.yaml        currencies, gold, funds, stocks…
data/categories.yaml    income and spending tree
data/plans.yaml         instalments, loans, premiums
data/prices.csv         date,asset,price
data/merchants.yaml     optional: one name per shop, with the spellings that mean it
data/ledger/yyyy/mm.jsonl  one transaction per line; lines sum to 0
imports/                raw exports + one mapping per source app
imports/statements/     optional: your banks' statement PDFs, unlocked, <card>/<YYYY-MM>.pdf
AGENTS.md               the rules any AI follows in this repo
```

Plain text, diffable, yours. See [AGENTS.md](AGENTS.md) for the format.

### OpenWallet (optional, off by default)

[OpenWallet](https://openwallet.vn) is a public catalog of bank cards in Vietnam (fees, cashback rules, caps). With it
on, `best_card` answers "which of my cards pays the most for this purchase", counting what each card already spent
and earned this statement period, next to your available credit, due date and budget.

- **Turn on:** `ownledger deploy --openwallet` (or `--openwallet=<url>`). **Off:** `ownledger deploy --no-openwallet`.
- **What is sent, only when you ask `best_card`:** each card's product name and bank (`details.product`, or the account
  name, and `details.bank`), the purchase (amount, merchant or kind, date), and per card the spend and cashback booked
  this statement period. Never account ids, notes, balances, limits or any other transaction.
- **Merchant codes:** a code you give in the question is sent; one learned from your ledger is not.
- **Nothing is stored:** your data never holds OpenWallet ids or slugs; cards are looked up by name each time.
  Set `details.product` to the bank's own name for the card (e.g. `MSB Visa Online`) so it is found.
- **Copy a card's terms once:** `card_terms_from_openwallet` shows OpenWallet's cashback rules shaped like your own
  terms. You map them to your categories and save them with `set_card_details` (preview, then your go). From then on the
  card's terms are yours, and turning OpenWallet off changes nothing.

### Merchants: where the money goes

A transaction can carry `merchant: Shopee` next to its note: the shop or service, not the bank or card. Through chat
("woori shopee 200k") the AI sets it for you, using a spelling you already used (`rules` lists your top merchants).
Then `report` with `by: merchant` shows where you spend (spending with no merchant is listed as "(no merchant)", so you
see the gap), `merchant: Kingfood` with `by: month` gives one shop by month, and `transactions` takes a `merchant`
filter. The dashboard has a "Where you spend" widget (`by_merchant`, add it with `add_widget`). Card cashback merchant
rules read the same field.

Names are kept as you write them (accents and case are ignored when grouping). To fold spellings into one name, add the
optional `data/merchants.yaml`; `check` warns when an alias is used twice:

```yaml
- { name: Kingfood, aliases: [kingfoodmart, "king food"] }
- { name: Shopee, aliases: [shopee vn] }
```

### Gold and silver

Gold, silver, funds and stocks are accounts that hold a quantity of an asset (`type: gold` / `silver` / `fund`...).
Make one asset per kind (`unit` is whatever you count in: `chỉ`, `gram`, `lượng`; the code never converts units) and one
account per place you keep it, for example **Tikop digital gold** and **physical gold**, both on the same asset.

- **Buy:** from your bank account, with `qty` on the holding line ("bought 2 chỉ for 18.2m"); the amount is what you paid.
- **Today's price:** tell the chat ("gold is 9.1m a chỉ") and it previews `add_price`: the price one unit would sell
  for today. It is kept with its date; `prices` lists the history. A price older than 7 days is flagged stale.
- **Profit and loss:** `accounts` and `net_worth` give each holding's quantity, average cost, latest price (with its
  date), value, gain and gain %. The "Gold & investments" widget (`holdings`) shows the same on the dashboard.
- **Physical gold from Tikop:** `move_holding` moves a quantity between two accounts of the same asset at cost (no cash,
  no gain).
- **Sell:** `sell_holding` takes the quantity out at the account's average cost, puts the proceeds in your bank account
  and books the difference as gain (or loss) in `investment-gain` (or `interest`; created if you have neither).

Prices are typed by you; there is no price source, and nothing outside your repo is asked.

### Loading notes

The dashboard files are cached for a year (their names change with each release), a service worker keeps them on your
phone, and the last Home data is shown at once while the fresh data loads ("updating…"). Nothing about your money is
cached by the service worker; the last Home answer is kept in your browser's local storage and cleared when you sign out.

### Card cashback terms

Set on a credit card account (`details.cashback`, or `set_card_details` from chat). Every field is optional:

```yaml
cashback:
  base: 0.5                      # % on everything no rule covers
  cap: { amount: 1200000, per: statement }   # the most the card pays per statement
  min_spend: { amount: 1000000, per: statement }
  post_margin_days: 3            # spend at least this many days before the statement date (default 3)
  payout: points                 # auto (default) or points
  redeem_min: 300000             # points: cash in from this balance
  expire_months: 12              # points: they expire this long after their statement
  rules:
    - { categories: [food/eating-out], rate: 10, cap: 300000, in_store: true, label: dining }
    - { merchants: [shopee, lazada], rate: 8, cap: 300000 }   # words in the merchant or note
    - { mcc: ["5411", "5499"], categories: [food/groceries], rate: 5 }   # the bank's merchant codes
```

Banks pay by the **merchant category code** (MCC) they record, which can differ from your category (a delivery app's
groceries may post as a taxi). Save it on the transaction as `mcc` when the bank shows it. A merchant rule is looked at
first, then the code, then the category; a purchase with a code is never paid by the category of a rule that lists codes.
`best_card` uses the code last seen at a shop and says when. Some statements print the code: `card_statement` offers those
for the purchases it matched.

Something bought on the card **for someone who pays you back** (booked to a loan, not a category) still counts towards cashback,
the minimum and the fee waiver, as the bank sees it: give it a `merchant` (or `mcc`), which tells it from a cash advance.

`cards` then gives, for the open statement, each rule's earnings against its cap, the **room** (how much more spending
still earns cashback), the **last safe day** (statement date − `post_margin_days`), the statement date and its
official **due date**, and the next statement's dates. A card purchase made after the last safe day **counts on the next
statement** (its total, cashback, budget and due date) until the bank confirms it: set `posted` (the bank's posting date,
from the statement or the app) on the transaction and it counts where the bank put it. Keep the purchase on its real date;
don't move it to fix a statement. `post_margin_days` can also sit on the card's `details` (cards without cashback);
`0` turns the rule off. The dashboard warns when a minimum isn't met by the safe day, when room is left in the last 3 days,
when points can be cashed in, and before points expire.

## CLI

```
ownledger init [name]      create a data repo
ownledger check [dir]      check the data (CI runs it)
ownledger import <file>    import an export (--profile, --preset misa, --yes)
ownledger deploy           deploy or update your Worker (--openwallet / --no-openwallet)
ownledger dev [dir]        run your Worker locally against the local folder (sign-in skipped; --openwallet[=<url>])
ownledger statements add <card> <file.pdf>…   unlock and file bank statement PDFs (preview; --yes files and commits)
ownledger statements convert <card> [<YYYY-MM>] | --all   make each PDF's YAML twin (figures + every row) for the connector (preview; --yes writes and commits)
ownledger statements list [<card>]            which months each card has, which are missing, and which are converted to YAML
ownledger statements check <card> <YYYY-MM>   one statement's rows and text next to the ledger's figures for that period
ownledger statements reconcile <card>         every filed statement against the ledger: gaps per month, missing rows, typos
```

### Bank statements (optional)

Keep your cards' statement PDFs in your data repo and open them from the dashboard. Collecting them from Gmail is done by
your own AI agent on your computer (Claude Code or similar, with a Gmail connector), following
[AGENTS.md](AGENTS.md#collect-statements-from-gmail); ownledger never connects to your email. `ownledger statements add`
removes the bank's password (kept in `.env.statements`, git-ignored, on your computer only) and files each PDF under the
month of its statement's close date. `ownledger statements reconcile <card>` checks every statement of a card against
your ledger in one run (the bank's closing figure per month, rows missing or different), so your agent can propose the
fixes as one `batch`: one preview, one go, one commit.

Each statement PDF also gets a twin `<YYYY-MM>.yaml` next to it (made by `statements add`, or `statements convert --all` for
PDFs filed before): the bank's own figures (previous balance, debits, credits, closing, minimum, limit, due date) and
every row, read on your computer. A `check` block says whether the rows add up to the bank's figures. The connector
reads the YAML, never the PDF: `bank_statement` returns it, `card_statement` shows where the bank's amount comes from
and, when the check is ok, the rows each side has that the other doesn't. The converted closing figure is the bank's
amount to pay unless you typed one (`add_statement_amount`), which wins. The YAML holds statement text from your own
bank, so it lives in your private data repo only.

## Development

```sh
pnpm install
pnpm test                  # engine, import, actions, worker helpers (made-up fixtures only)
pnpm build
node dist/cli/index.js dev fixtures/demo   # Worker + dashboard on localhost:8787
node scripts/smoke-mcp.mjs http://localhost:8787 --write
```

Fixtures are invented. Never put real financial data in this repo.

## License

MIT
