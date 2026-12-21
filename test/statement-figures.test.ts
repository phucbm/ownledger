import { describe, expect, it } from "vitest";
import { statementFigures } from "../src/node/statement-figures.js";
import { linesFromText, parseStatement } from "../src/node/statement-rows.js";
import { statementFromLines } from "../src/node/statement-yaml.js";

// Made-up statements only (names, numbers and amounts invented; the layouts are the kinds banks print).

const LABELLED = `
Made-up Bank credit card statement
Card number  4111 11xx xxxx 9999
Statement date  10/12/2026  Previous balance (VND)  0.00
Payment due date  04/01/2027  Total debit transaction (VND)  1,000,000.00
Total credit transaction (VND)  400,000.00
Closing balance (VND)  600,000.00
Minimum payment due (VND)  60,000.00
Credit limit  20,000,000.00
Transaction date  Post date  Details  Amount
20/11/2026  22/11/2026  Coffee Shop  600,000.00
25/11/2026  25/11/2026  Online store  400,000.00
28/11/2026  28/11/2026  Payment received  -400,000.00
`;

// headers above, numbers right under them (a translation line may sit between)
const COLUMNAR = `
Previous balance      Purchases       Fees         Payments         Closing balance
Opening balance       Purchases       Fees         Payments         Closing balance
1.000.000             2.000.000       0            1.000.000        2.000.000
Statement date  07-10-2026
`;

// the labels are pictures: only the numbers are text
const BARE = `
Made-up card
21/10/2026 - 20/11/2026  100,000
1,000,000  500,000  0  0  1,000,000  500,000
05/12/2026
50,000,000  49,000,000
20/10/2026  22/10/2026  Coffee Shop  -500,000.00  VND  500,000.00
21/10/2026  21/10/2026  Payment received  1,000,000.00  VND  CR 1,000,000.00
`;

// month names, as UOB writes them; and a points balance (made up)
const NAMED = `
STATEMENT DATE                  29 NOV 2026
CREDIT LINE                     50,000,000
PAYMENT DUE DATE                16 DEC 2026
Current Points / So diem hien tai   12,345    Payable amount   300,000
POST DATE   TRANSACTION DATE   DESCRIPTION                 AMOUNT (VND)
            PREVIOUS BALANCE                               100,000
03 NOV      02 NOV     COFFEE SHOP                         300,000
05 NOV      05 NOV     PAYMENT THANK YOU                   100,000 CR
            TOTAL BALANCE                                  300,000
`;

// a points table, headers over several lines (made up)
const POINTS_TABLE = `
REWARDS POINT SUMMARY
Primary Card Number      Points       Points         Points       Outstanding     Expiring    Expiring
                         Regular      Adjustement    Redeemed     Points          Points      Date
                         Earned                                   Balance
4111 11XX XXXX 9999      1,200        0              0            54,321          0           31 DEC 26
`;

// MSB-like bare summary: previous, new charges, fees, paid, …, amount due (the last column)
const BARE_DUE = `
21/04/2026 - 20/05/2026  1,700,000
2,000,000  4,000,000  0  0  2,000,000  5,900,000
05/06/2026
`;

// made up: a foreign purchase, then the bank's memo line with the original amount (Sacombank prints it on its own line)
const MEMO = `
18-08-2026    20-08-2026    1234    WEB SHOP   HK      3.094.241
18-08-2026    0             1234    EUR        99.00+
20-08-2026    20-08-2026    1234    Cross border fee   24.754
21-08-2026    21-08-2026    1234    USD 12.50   ONLINE APP   330.000
22-08-2026    22-08-2026    1234    CIRCLE K   HO CHI MINH   VNM   31.000,00
`;

// made up: a bank whose monthly instalment line is not part of its balance (HSBC), skipped by the card's layout
const INSTAL = `
07/08    07/08    COFFEE SHOP              500,000.00
07/08    07/08    INSTALMENT AT WEB SHOP   594,450.00
`;

describe("month names and points", () => {
  it("skips a memo line with the original foreign amount, keeps the billed rows", () => {
    const p = parseStatement(linesFromText(MEMO), { from: "2026-08-08", close: "2026-09-07" }, {}, "VND");
    expect(p.rows.map((r) => r.amount)).toEqual([-3094241, -24754, -330000, -31000]);
  });

  it("a card's skip words leave its instalment lines out of the rows", () => {
    const all = parseStatement(linesFromText(INSTAL), { from: "2025-07-08", close: "2025-08-07" });
    expect(all.rows).toHaveLength(2);
    const skipped = parseStatement(linesFromText(INSTAL), { from: "2025-07-08", close: "2025-08-07" }, { skip_words: ["instalment at"] });
    expect(skipped.rows.map((r) => r.amount)).toEqual([-500000]);
  });

  it("a bare summary's amount due is its last column", () => {
    expect(statementFigures(linesFromText(BARE_DUE), { month: "2026-05" }).figures).toMatchObject({ previous: 2000000, closing: 5900000, minimum: 1700000 });
  });

  it("reads the outstanding balance from a points table", () => {
    expect(statementFigures(linesFromText(POINTS_TABLE), { month: "2026-11" }).figures.points).toBe(54321);
  });

  it("reads dates written with the month's name, and the points balance", () => {
    const lines = linesFromText(NAMED);
    const f = statementFigures(lines, { month: "2026-11" });
    expect(f.period?.close).toBe("2026-11-29");
    expect(f.due).toBe("2026-12-16");
    expect(f.figures.points).toBe(12345);
    const p = parseStatement(lines, { from: "2026-10-30", close: "2026-11-29" });
    expect(p.rows.map((r) => [r.date, r.amount])).toEqual([["2026-11-03", -300000], ["2026-11-05", 100000]]); // the first date printed (UOB: the posting date)
  });
});

describe("statement figures", () => {
  it("reads labelled figures, the dates and the card's last digits", () => {
    const lines = linesFromText(LABELLED);
    const p = parseStatement(lines, { from: "2026-11-11", close: "2026-12-10" });
    const f = statementFigures(lines, { month: "2026-12", closing: p.closing, closingLabel: p.closingLabel });
    expect(f.figures).toEqual({ previous: 0, debits: 1000000, credits: 400000, closing: 600000, minimum: 60000, limit: 20000000 });
    expect(f.period).toEqual({ close: "2026-12-10" });
    expect(f.due).toBe("2027-01-04");
    expect(f.card).toBe("*9999");
  });

  it("takes the amount under a column header, not the first on the line", () => {
    const f = statementFigures(linesFromText(COLUMNAR), { month: "2026-10" });
    expect(f.figures.closing).toBe(2000000);
    expect(f.figures.previous).toBe(1000000);
    expect(f.period?.close).toBe("2026-10-07");
  });

  it("reads a summary printed as bare numbers by its shape", () => {
    const f = statementFigures(linesFromText(BARE), { month: "2026-11" });
    expect(f.figures).toMatchObject({ previous: 1000000, closing: 500000, minimum: 100000, limit: 50000000, available: 49000000 });
    expect(f.due).toBe("2026-12-05");
    expect(f.period).toEqual({ from: "2026-10-21", close: "2026-11-20" });
  });

  it("leaves a figure out when it isn't there", () => {
    const f = statementFigures(linesFromText("Nothing useful here\n12/11/2026  Coffee  45,000"), { month: "2026-11" });
    expect(f.figures).toEqual({});
    expect(f.due).toBeUndefined();
    expect(f.card).toBeUndefined();
  });
});

describe("statement as a file", () => {
  const opts = { account: "acme-gold", month: "2026-12", bank: "Acme", base: "VND", today: "2026-12-21" } as const;

  it("is ok when the rows add up to the bank's figures; rows keep the posting date", () => {
    const { file, text } = statementFromLines(linesFromText(LABELLED), "abc", opts);
    expect(file.check).toEqual({ rows_total: -600000, expected: -600000, ok: true, notes: [] });
    expect(file.rows).toEqual([
      { date: "2026-11-20", posted: "2026-11-22", amount: -600000, description: "Coffee Shop" },
      { date: "2026-11-25", amount: -400000, description: "Online store" },
      { date: "2026-11-28", amount: 400000, description: "Payment received" },
    ]);
    expect(file).toMatchObject({ version: 1, account: "acme-gold", source: "2026-12.pdf", bank: "Acme", card: "*9999", due: "2027-01-04" });
    expect(text.startsWith("# Made by ownledger from 2026-12.pdf (do not edit; rebuild: ownledger statements convert acme-gold 2026-12)\n")).toBe(true);
    // the same input gives the same bytes
    expect(statementFromLines(linesFromText(LABELLED), "abc", opts).text).toBe(text);
  });

  it("writes the file but says so when the rows don't add up (nothing guessed)", () => {
    const { file } = statementFromLines(linesFromText(LABELLED.replace("Online store  400,000.00", "Online store  300,000.00")), "abc", opts);
    expect(file.check.ok).toBe(false);
    expect(file.check.notes[0]).toMatch(/rows add up to -500000 but the bank's figures say -600000/);
    expect(file.figures.closing).toBe(600000);
  });

  it("a PDF with no text gets empty figures and rows, not ok", () => {
    const { file } = statementFromLines([], "abc", opts);
    expect(file).toMatchObject({ figures: {}, rows: [], check: { ok: false, notes: ["no text in the PDF"] } });
  });

  it("checks a bare-number statement, and skips an instalment schedule's dates", () => {
    const text = BARE + "01/01/26  10/12/26  0  5,000,000.00  0  .00\n";
    const { file } = statementFromLines(linesFromText(text), "abc", { ...opts, month: "2026-11" });
    expect(file.rows.map((r) => r.amount)).toEqual([-500000, 1000000]);
    expect(file.check).toMatchObject({ rows_total: 500000, expected: 500000, ok: true });
  });
});
