# 008: Bank statements as YAML the connector can read

Written: 2026-12-21. Status: Done 2026-12-21
Depends on: none (needs 2.7.1, released 2026-12-21)
Related: plan 004 (statement PDFs: collect, file, check), plan 005 (reconcile), `src/node/statement-rows.ts`

## Goal

Every bank statement PDF filed under `imports/statements/<account>/<YYYY-MM>.pdf` gets a twin
`<YYYY-MM>.yaml` with the statement's figures and every row, written on the owner's computer when the PDF is
filed. The remote connector (Claude, ChatGPT…) and the engine read the YAML; nobody parses a PDF on the Worker.
Owner, 2026-12-21: "statement should be converted in a readable, friendly for AI, as reading pdf directly is not
effective".

What changes for the owner:
- In a chat, "show my VIB statement for December" answers from the bank's own rows and figures.
- A card's bank amount (to pay) comes from the converted statement by itself: no `add_statement_amount` needed
  when the PDF is filed.
- `card_statement` can line up the bank's rows against the ledger's for that period (what's missing on each side).

## Owner decisions (2026-12-21)

| Question | Answer |
|---|---|
| File format | YAML next to the PDF, same name: summary + rows |
| Bank figure | The converted closing/amount due is the bank's amount automatically; an amount in `data/cards/statements.yaml` (typed with `add_statement_amount`) still wins when both exist |
| Existing PDFs | Convert all of them in my-money in this run, commit and push; PDFs that won't parse are listed, never guessed |
| Shipping | Commit on main, push, GitHub release (npm publish), bump my-money, `ownledger deploy` |

## The file

`imports/statements/<account>/<YYYY-MM>.yaml`, written by ownledger only (a header comment says so and says
how to rebuild it: `ownledger statements convert <account> <YYYY-MM>`).

```yaml
# Made by ownledger from 2026-12.pdf (do not edit; rebuild: ownledger statements convert vib-familylink 2026-12)
version: 1
account: vib-familylink
source: 2026-12.pdf
source_sha256: <hex of the unlocked PDF>     # so a changed PDF is noticed
converted: 2026-12-21                        # the day, and the ownledger version that made it:
ownledger: 2.8.0
bank: VIB                                    # from the account
card: "*3584"                                # last digits found in the PDF, else omitted
period: { from: 2026-11-11, close: 2026-12-10 }   # close = the statement date printed in the PDF; from when printed
due: 2027-01-04                              # when printed
figures:                                     # owed is positive, as the bank prints it; any figure not found is omitted
  previous: 0
  debits: 11131167
  credits: 9541000
  fees: 0
  closing: 1590167                           # the bank's closing / amount due figure (closingLabel kept below)
  minimum: 1590167
  limit: 270000000
  available: null
closing_label: "Du no cuoi ky"
rows:                                        # same signs as the ledger: negative = spent on the card
  - { date: 2026-11-20, posted: 2026-11-25, amount: -9541000, description: "Mua Hàng / PY*DMXSTORE 5732-Electronic Sales" }
  - { date: 2026-11-25, posted: 2026-11-26, amount: -1590167, description: "GD GOC TRA GOP KY HAN 1/6 TAI PY*DMXSTORE" }
  - { date: 2026-11-25, amount: 9541000, description: "CHUYEN TRA GOP KY HAN 6 THANG TAI PY*DMXSTORE" }
check:                                       # does the parse add up? the connector trusts rows only when ok
  rows_total: -1590167                       # sum of rows
  expected: -1590167                         # -(closing - previous), when both figures are known
  ok: true
  notes: []                                  # e.g. "2 lines with an amount were not read as rows: …"
```

Rules:
- Built from what `parseStatement` (src/node/statement-rows.ts) already reads, plus a new `statementFigures(lines)`
  that reads the summary figures by label (Vietnamese and English labels of the banks in `imports/statements/README.md`:
  Woori, MSB, VIB, HSBC, KBank, Techcombank, Sacombank) and `posted` dates when a row has two dates.
  `sources.yaml` may add labels per account (`figure_labels:`), like `closing_label` today.
- `check.ok` is true only when `rows_total == expected`. When false, the file is still written (the figures are
  still useful) with notes saying which lines were skipped; nothing is guessed.
- A PDF with no text (a scan) gets a file with `figures: {}`, `rows: []`, `check: {ok: false, notes: ["no text in the PDF"]}`.
- Amounts are whole numbers in the account's currency (VND today); a foreign-currency row keeps its VND amount and
  adds `original: "USD 12.50"` when printed.
- YAML is written with the repo's own YAML writer (stable key order, so a rebuild with the same PDF is byte-identical).

## Steps

### 1. Read the figures (engine, Node side)
- `src/node/statement-figures.ts`: `statementFigures(lines, layout) → { period?, due?, card?, figures, closingLabel }`
  using label lists per figure (`previous`, `debits`, `credits`, `fees`, `closing`, `minimum`, `limit`, `available`,
  statement date, due date). Dates in `dd/mm/yyyy`, `dd-mm-yyyy`, `yyyy.mm.dd`. Vietnamese amounts with `.` or `,`
  thousands.
- Rows: reuse `parseStatement`; add `posted` (second date on the row when there are two).
- Tests (`test/statement-figures.test.ts`) with made-up text fixtures in each bank's layout (copy the layout of the
  real statements, change every name, number and amount: this repo is public; never commit real data).

### 2. `statementYaml` + `statements convert`
- `src/node/statement-yaml.ts`: `toStatementYaml(account, month, pdfBytes, text) → string` (the file above).
- CLI: `ownledger statements convert <account> [<YYYY-MM>] | --all [--dir <repo>] [--yes] [--no-commit]`:
  preview (which files would be written or changed, and each `check.ok`) unless `--yes`; with `--yes` writes and
  commits (`Statements as YAML: …`) unless `--no-commit`. Skips a PDF whose YAML has the same `source_sha256` and
  `version` (prints "up to date").
- `statements add` writes the YAML right after filing the PDF (same commit).
- `statements list` shows per month: pdf, yaml, ok / not ok.
- Tests: convert a fixture repo; second run changes nothing; `add` writes both files.

### 3. The engine uses the bank figures
- Load `imports/statements/*/*.yaml` into the ledger's card data (`ext.cards.bankStatements`): account, close,
  closing, minimum, due, rows, check.ok, path.
- `statements()` in `src/modules/cards/statements.ts`: the bank amount for a close is the typed one from
  `data/cards/statements.yaml` when present, else the converted file's `closing` (matched on account + close date;
  a file whose close is within ±3 days of the computed close counts for that statement, for banks that print a
  different day). New field on `Statement`: `bankSource: "typed" | "file" | null`.
- `check` (data validation): a YAML whose account doesn't exist, or whose `source` PDF is missing, is a warning.
- Tests: the file's figure is used; a typed one wins; ±3 days match; a broken YAML is a warning, not a crash.

### 4. Worker + connector
- `src/worker/github.ts`: `isDataFile` also takes `imports/statements/<account>/<YYYY-MM>.yaml` (text, small).
- `card_statement` adds `bank_statement: { source: "file" | "typed", path, figures, check_ok, rows_count }` and,
  when the file's `check.ok`, `bank_rows_not_in_ledger` / `ledger_rows_not_on_bank` (same matching as
  `src/node/reconcile.ts`: amount equal, date within the posting window). Move the matching that's needed into
  `src/modules/cards/` so the Worker can use it (no Node APIs).
- New read tool `bank_statement` (`account`, `month` YYYY-MM or `statement_date`): returns the YAML's content as
  JSON. Description: "The bank's own statement for a card (figures and every row), converted from the PDF on the
  owner's computer. Use it to answer what the bank charged; prefer card_statement for what the ledger says."
- `cards`: `last_statement.bank` keeps working (now also from the file) and gets `bank_source`.
- Server instructions (`src/worker/mcp.ts`) get one line: statements come as `bank_statement`; there are no PDFs
  to read.
- Dashboard: the statement sheet shows "bank's rows" from the YAML when there is one (a toggle next to the PDF link);
  no layout change elsewhere.
- Tests: worker test loads a fixture repo with a statement YAML; `bank_statement` returns it; `card_statement`
  shows the bank source.

### 5. Docs
- `README.md` (statements section), `AGENTS.md` (the "collect statements" routine: after `statements add`, the YAML
  is there; `convert --all` after an upgrade), `CHANGELOG.md` 2.8.0.

### 6. Release (owner decision: main, release, deploy)
- Bump to 2.8.0 (`package.json`, then `node scripts/version.mjs`), CHANGELOG entry, one commit `2.8.0: …`, push main.
- `gh release create v2.8.0 --title 2.8.0 --notes-file <the CHANGELOG section>`; wait for the Publish run
  (`gh run watch`, cap 10 min) and for `npm view ownledger@2.8.0 version --prefer-online` (poll every 10 s, cap
  10 min; npm can lag several minutes after the run says `+ ownledger@2.8.0`).
- my-money: `npm install ownledger@^2.8.0`, commit `package.json`/lock, `npm run deploy` (cap 10 min), push.

### 7. Convert my-money's statements (owner decision: yes)
- In `../my-money`: `npx ownledger statements convert --all --dir .` (preview), then `--yes` (one commit), push.
  Run `git pull --rebase` first; the connector writes to this repo too.
- Then `npx ownledger statements list --dir .` and record in the Run log: files converted, how many `ok`, and every
  not-ok one with its note.
- Check through the connector logic locally: `npx ownledger statements check vib-familylink 2026-12 --dir .`
  shows bank source `file` or `typed`, no difference.

## How to run (end to end, new session)

Say "run plan 008". The run does every step without asking, in order, and ticks the Run log after each commit.

**Ground rules**
- Work in `~/PHUC-LOCAL/phucbm/ownledger` on `main` (owner's decision). One commit per step, files staged by path,
  never `git add -A` (the `.idea/` files are not ours). Commit messages end with the attribution lines the session
  gives.
- After every code step: `pnpm typecheck && npx vitest run` (cap 10 min). Both must pass before the commit.
- Push main after steps 5 and 6 only. Release and deploy only in step 6. my-money writes only in steps 6 and 7.
- Keep the Mac awake (perxel-plans: `caffeinate -dimsu -t 43200`, pid file `caffeinate-plan-008.pid`); stop it at
  the end.
- Every command has a cap (10 min for tests, builds, deploy, npm polling).
- Public repo: test fixtures are made up. Never copy a real statement, name, card number or amount into this repo.

**Pre-flight (the only place the run may stop)**
- Stop if `src/`, `test/`, `README.md`, `AGENTS.md`, `CHANGELOG.md` or `package.json` have uncommitted changes
  that aren't this plan's (the `.idea/` files don't count).
- Stop if `pnpm typecheck && npx vitest run` fails before any change (record the failure).
- Stop if `npm view ownledger version` is below 2.7.1.
- Nothing else stops the run.

**Decision rules**

| Situation | Do this |
|---|---|
| A bank's layout isn't covered by the default labels | Add labels for it in the defaults (made-up fixture + test); if a real statement still doesn't parse, leave its `check.ok: false` and list it under "left for the owner" |
| The ledger and the bank's figure disagree after step 7 | Record it in the Run log; never change ledger data (a separate data session fixes data) |
| A step grows well past its description (about 1 hour over) | Ship the smallest working part, record the rest as "left for the owner" |
| A test or the typecheck fails and the fix isn't clear | Revert that step's change, record it, go on with steps that don't need it; skip the release if anything in 1–4 was reverted |
| npm doesn't show 2.8.0 after 10 min | Record it, skip the my-money bump and deploy, still do step 7 with the local build (`node ../ownledger/dist/cli/index.js`) |
| `ownledger deploy` fails | Record the error, leave my-money on the old version, go on with step 7 |
| `git push` is rejected (remote moved) | `git pull --rebase`, rerun the checks, push again; a conflict in a file this plan didn't touch: stop and record |
| Converting a PDF throws | Record the file and the error, go on with the next |

## Run log

- [x] Pre-flight
- [x] 1. Figures reader
- [x] 2. YAML + `statements convert`
- [x] 3. Engine uses bank figures
- [x] 4. Worker + connector
- [x] 5. Docs
- [x] 6. Release 2.8.0 + deploy
- [x] 7. my-money converted and pushed

Decisions taken by the rules:

- Pre-flight: clean tree (only `.idea/`), 205 tests green, npm at 2.7.1.
- Steps 1 and 2 were committed as "figures reader + statement file maker" and "convert/add/list" (the file maker needs the figures reader).
- Parsing against my-money's real PDFs (read-only, nothing copied here) needed general rules, no bank-specific code: rows keep a `posted` date (a second date that differs; a second date after the close is a due date, so the row is skipped); an instalment row keeps its old purchase date only with its own description; header lines (label first) are skipped but a row that starts with a date is not; a row whose only amount is the original of a foreign purchase is skipped; a summary printed as bare numbers is read by its shape; an amount under a column header is taken from that column; debit/credit columns named "Ghi nợ (VND)" count.
- `check.ok` also accepts a difference of 1 (cents printed on the bank's figures), and, when it makes the check exact, an instalment due in the period (not a row) or cashback / "refunded reward" rows the bank does not net into the balance; each is written in `check.notes`. A bank whose statement bills charges less an advance payment (Woori) is checked on charges and refunds only.
- Two extra figures: `advance`, `instalments_due`.
- The bank amount from a file is its closing figure (0 when the card is in credit) whether or not `check.ok`; a typed amount still wins.
- `src/node/reconcile.ts` moved to `src/modules/cards/reconcile.ts` (no Node APIs) so the Worker can use it; `readDataDir` now also reads the statement YAMLs and lists PDFs by path, like the Worker.
- Dashboard: the statement sheet gets a Ledger / Bank's rows toggle (only when a converted statement exists).
- Step 6: commit 2af4cb1 `2.8.0`; GitHub release v2.8.0; Publish run succeeded (44 s); `npm view ownledger@2.8.0` saw it after about 2.5 min. my-money: `ownledger@^2.8.0` committed (00b6912), `npm run deploy` ok (Worker answers, OAuth metadata ok), pushed.
- Step 7 (my-money cd78654, pushed): 132 statements converted (117 when the run began; the owner's other session filed UOB One's 15 meanwhile): 103 check ok, 29 not ok. `statements check vib-familylink 2026-12`: bank's amount 1,590,167 (typed), no difference. No `card_bank_diff` attention item appears. Where the converted figure differs from the ledger by more than 1,000 on older statements (about 70 statements across 9 cards: msb-vs 17, hsbc 14, vib 9, woori 9, kbank 6 …), that is ledger data: not touched, for a data session; `statements reconcile <card>` lists them.
- Found after the release: `ownledger check` warned "name should be <YYYY-MM>.pdf" for every YAML (132 warnings, no error). Fixed on main (00eaa3b, test added) but NOT released: a 2.8.1 release and a my-money bump were not in the approval.
- Not ok, by bank: hsbc-travelone 2025-08 to 2025-12 (the bank's balance leaves out the Shopee instalment line / a payment that isn't printed as a row); msb-vs 2026-01; sacom-cashback 2026-09, 2026-10 (small gaps); tech-spark 2025-03 to 2025-06 and 2026-02 (Techcombank's debit/credit columns and a row whose amount is glued to its description); woori-gold 2026-06 (a Shopee row the bank billed on another statement); uob-one all 15 (dates written "29 NOV 2026" are not read, so no figures). Their YAML is still written with `check.ok: false` and notes; the connector does not line up their rows.

Left for the owner:

- Release 2.8.1 (the `check` warning fix, 00eaa3b) and bump my-money; or do it with the next change.
- UOB One: month-name dates ("29 NOV 2026", "31 DEC 26") in `datesOf` and the row/figure readers, then `statements convert uob-one --force`.
- Techcombank (tech-spark): debit/credit column amounts and amount-glued-to-description rows; HSBC instalment lines.
- Statements where the converted bank figure differs from the ledger (data fixes, separate session).

## End

Set Status to `Done YYYY-MM-DD`, stop the Mac-awake, report: commits (ownledger and my-money), how many statements
converted / ok / not ok (with the not-ok list), anything left for the owner, and what to try in a chat
("show my VIB statement for December").
