# Bond Cashflow Calculator

A web page for relationship managers (RMs). They enter an ISIN and a yield, and get the price, accrued interest and every cashflow. They can share it with the client. It is a static site: no server, no database, no build step, no packages.

## Run it here
`npm start`, then open http://localhost:8765. Needs Node 22.15 or later.

| Command | What it does |
|---|---|
| `npm test` | All tests, about 40 seconds. They use fixed data, never `site/data` or live sites |
| `npm run refresh` | Fetches today's data, about 20 seconds |
| `npm run check` | Says whether `site/data` is fit to publish |

## Publish on GitHub Pages
1. Create a repository and push this folder to its `main` branch. On a free plan, Pages needs a public repository, and then everything in it is public.
2. Settings > Pages > Source: **GitHub Actions**.
3. Settings > Actions > General > Workflow permissions: **Read and write**.
4. Actions > Refresh and publish > **Run workflow**. The page address appears on the finished run.

The workflow tests, refreshes, checks the data, saves it, marks the scripts with the release (`?v=dev` becomes the commit) and publishes, twice a day. If a test or the check fails, nothing is published and the page keeps its last good data. As far as we know, GitHub emails the person who last changed the schedule in `publish.yml`, and switches a schedule off after 60 days without activity in the repository.

NSE and NSDL both answered GitHub's servers on the first run, 23-Dec-2026. If one of them ever blocks GitHub, run `npm run refresh` and `npm run check` on an office computer each day and push `site/data`. Any internal web server can serve the `site` folder instead.

## Before RMs use it
- Compare the clean price of at least five bonds with the desk's own deal prices.
- Try it on a real iPhone and Android phone, print a quotation, and open a downloaded one in Excel.
- Saturdays: every Saturday counts as a holiday when a payment date is moved. Some issuers treat only the second and fourth that way. The desk will decide. Prices do not depend on it.

## Where the numbers come from
For each term the page uses the first source that has it. When two official sources differ, it shows both and asks the RM.
1. `site/data/desk-terms.json`: checked by the desk against the IM.
2. Terms that the RM saved on that device, for 30 days. What differs from the sources below, or is in none of them, is asked again for every quotation.
3. NSDL India Bond Info, live, for that ISIN (`nsdl.js`).
4. The daily NSE file, then the daily NSDL file (`jobs/refresh.js`).

NSDL also publishes a cashflow schedule, typed in by issuers. It is used only if every line agrees with the bond's other terms. Otherwise the amounts are calculated and the RM is told to check the IM.

## How it calculates
- Interest runs to the due date, also at maturity and on a call date. Only the payment date moves. Some IMs stop interest on the payment date; there is a choice for that, off by default.
- Price and yield use due dates (SEBI rule for RFQ trades). The XIRR on payment dates is shown as a figure of its own.
- Yield is compounded once a year. **Last year:** when a bond that pays yearly has one payment left, due within 365 days, the yield is simple interest. The RM can switch to compounding; both prices are shown. Bonds that pay more often, and zero-coupon bonds, always compound.
- **Call and put options:** the dates come from NSDL's `redemptions` answer. The page shows the price to each option date and to maturity, starts at the first option date when the option is at ₹100 (else at maturity), and the RM has to confirm which date the yield is for. An option without a readable date is shown in NSDL's words. Perpetual bonds are priced to their first call.
- **Bonds repaid in parts:** NSDL's repayment dates are used when they add up to the face value, or, when NSDL has already reduced the face value, when the ones still to come do. The RM confirms them against the IM. Otherwise no price is shown. The clean price is per ₹100 of the principal still outstanding; the price per ₹100 of original face value is shown as well, because some of these bonds trade that way.
- **Rounded tables:** NSDL often rounds interest in its cashflow table (Rs 87 for 8.65% on Rs 1,000). When a table is only a rounding of the bond's own interest, the exact interest is used with the table's dates, so the price is the same whether or not NSDL answers. A table that differs by more than rounding has its own rule and is used as it is. Real NSE deals show both.
- A redemption premium that NSDL mentions in words is never guessed; the RM is asked.
- The settlement date starts at today, or at the next working day on a weekend or holiday. The RM can change it.
- Stamp duty is rounded to the nearest rupee.
- **Where these rules come from:** NSE's public trade files of 18 to 23 December 2026, compared with NSDL's terms. For last trades of ₹5 crore and more, 96% of prices agree within 0.05 (80% before these rules). In the last year simple interest was the better fit in 60 of 75 such deals; under ₹5 lakh compounding was, in 39 of 41. `test/deals.test.js` keeps some of the deals.
- In the Excel file the number of bonds and the yield can be changed and everything follows. All other cells are locked, without a password.

## Rules
- Never guess. A blank coupon stays blank. A sign that principal is repaid in parts stops the price until the schedule is known. A source that looks wrong is refused and the old file stays.
- Silence is not an answer. If NSDL does not answer on a bond's cashflows, details, rating or defaults, sharing is off until it does. "No Record Found" is an answer.
- Default, listing, rating, convertible and instalment status come only from `list.js`, which reads the sources, and from the lock list (`locked.json`). Nothing that an RM types, loads or saves can change them.
- Sharing is off for defaulted, D-rated, suspended, convertible and unlisted bonds, and when the NSDL file is over 15 days old, or when it is over 15 days since the default list was last confirmed as NSDL's newest. After 5 days the RM is asked, and always when the default list itself is over 45 days old.
- A bond without a listing record is not called listed. The RM has to check it on the exchange's site, and the client reads "Not confirmed by NSDL".
- The internal figures (`ir.js`) belong to `index.html` only. `quote.html` and the files it loads never contain them; a test checks this.
- No company or person is named as the maker or sender: not in the page, outputs, links, code or commits. Issuer names in the bond data are the only exception.
- After any change to `site/js`, run `npm test`. `test/independent.js` is a second calculator, written from the rules. It must never import from `site/js`.

## Client links
A link opens `quote.html` and carries the terms, the deal and three check numbers, never a name or rating. The client's page compares the terms with the bond files, works the quotation out again and refuses the link if anything differs. It expires after the settlement date. A link can be made only when the bond files or the desk list prove the terms; otherwise send the PDF or Excel. **A static page cannot prove who made a link**, so the page asks the client to confirm the price with the relationship manager before paying.

## Files
| Path | What it does |
|---|---|
| `site/config.js` | The only settings |
| `site/index.html`, `js/app.js`, `js/ir.js` | The RM's calculator |
| `site/quote.html`, `js/quote.js` | The client's page |
| `site/js/view.js`, `js/excel.js` | Everything a client receives: quotation, Excel, copied table, shared text, PDF, link |
| `site/js/engine.js` | Cashflows, day counts, price, yield |
| `site/js/nsdl.js`, `readers.js`, `im.js`, `list.js` | Live lookup, reading NSE and NSDL files, reading IMs, status of a bond and search |
| `jobs/refresh.js`, `jobs/xlsx.js`, `jobs/check.js` | Daily refresh, and the check before publishing |
| `test/` | Tests. `page.js` runs the real page without a browser, `sheet.js` works out Excel formulas, `fake-net.mjs` acts out faults at NSE and NSDL |

## Common jobs
- **Add a desk-checked bond:** copy the entry in `desk-terms.json`, fill it from the IM, run `npm run check` and compare the page with the IM's own table. Set `"listed": true` only after checking the exchange's site.
- **A source is failing:** see `site/data/status.json`. After 3 days the workflow fails, so that GitHub sends an alert.
- **A bond is locked by mistake:** a locked ISIN stays in `locked.json` until it matures, or until NSDL shows it as active with a rating above D. One from the default list stays for good. To release it by hand, remove it from both `defaults.json` and `locked.json`, and run `npm run check`.
- **A reader changes:** if `readers.js` now reads a field differently, raise `READER` in `refresh.js`, or the next refresh may refuse the file because too many values changed.
- **Holidays:** a new year's list is added when NSE publishes it. Until then only weekends and fixed national holidays are used for that year.
