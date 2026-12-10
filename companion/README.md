# Call companion

Tools for member services calls, built from UniSuper's public PDS documents issued 28 November 2026 (the Flexi Pension PDS is 28 September 2026). For the DBD, UniSuper's public fact sheets, the Defined Benefit Indexed Pension PDS, the Regulations, the Trust Deed and the actuarial summary add what the main PDS leaves out. ATO pages, the UniSuper website and forms are supplementary. Nothing here reads member data or connects to an internal system.

| What | File | How to open |
|---|---|---|
| Search page: rules, forms, timeframes, explainers, calculators | `dist/companion.html` | Double-click. One file, works offline, nothing typed is saved or sent. |
| Drawdown workbook: minimum and maximum, full tables, closing a pension | `dist/Flexi Pension drawdown calculator.xlsx` | Excel. No macros. Sheets are protected (no password) so Tab jumps between the yellow input cells, each with a hint and a check for impossible values. |

Both are generated. `dist/` is git-ignored, so build them first (below).

## Using the page

The page follows a call. It opens on a quiet start screen: one question, a few example searches, the six most common checklists and the calculators. Nothing else until you type.

- **Three columns once you search.** Left: every match as a compact line (type, title and the answer itself), so the fifth result is as easy to read as the first. Filter by type with the chips above the list. Middle: the selected item in full. Right, **Alongside**: the timeframes, forms, checklists, explainers and rules related to it. Timeframes show the actual time ("Usually within 5 business days") without opening them.
- **Keyboard.** `/` jumps to the search box. `↑` `↓` move through the results while you keep typing; `Enter` keeps the selected one in **Earlier in this call**. `Ctrl`+`Enter` copies the open answer (the card's main copy button), from the search box or anywhere. `Shift`+`Enter` moves into the answer, so `Tab` reaches its buttons without passing every result. `Esc` clears. `Alt`+`1`–`7` switch sections.
- **Due dates.** The "When is it due?" calculator lists every timeframe it can count in a scrolling list grouped by topic; the Situation search above it narrows the list (smart matches first, then any whose wording has a word starting with what you typed, so "withdr" works), ↑ ↓ and Enter pick from the search box. A timeframe with a fixed length shows the date it lands on if the clock starts today, on the card and in the results list. Business-day counts that run through late September warn when that year's Grand Final eve holiday isn't in `holidays.json` yet (`check-data` warns too).
- **Calculator from a card.** **Drawdown calculator** on a TTR, BIS or Retirement Phase rule opens the calculator set to that type, with the cursor in the first empty box. **Copy summary** includes the inputs (date of birth or age, type, start date, balance, frequency), so it stands on its own in call notes.
- **The Member box checks what it's given.** Ages 14 to 110 only, and no date of birth in the future or less than 14 years ago; it says why when it rejects one (`114` is outside the range). **New call** also resets the calculator's type and frequency, and the product filter no longer carries over between launches.
- **Year-specific labels come from the data.** The preservation-age rows, the bring-forward "total super balance at 30 June" header, the age bands and the drawdown order are all read from `rates.json`, so updating it each 1 July updates them.
- **An age adds the age-based notes.** An age or date of birth adds the age notes to checklists. Preservation age is 60 for anyone under 60 now, and anyone 60 or over has reached theirs, so an age alone settles it.
- **Nothing is lost when you follow a link.** Opening a related item, an explainer chip or a "Go to" link shows it in the middle column; your search stays on the left. Items you open are listed under **Earlier in this call** (right column and start screen).
- **Timeframes with a date** show the date calculator under them, already set to that timeframe.
- **One line under the search.** The section tabs, **Member**, **Joined DBD** and **Product** sit on one line from 1280 pixels wide (they wrap on narrower screens). Long messages float under their box instead of widening the line: an error always, and what the join date means when you point at or click into Joined DBD.
- **Joined DBD** (next to Member): the date the member joined the DBD. Pointing at it lists which date-based rules apply (the indexed pension and Division A, the extra for service before 2002, NTC grandfathering, the two salaries before and from 2015, the Accumulation 2 window, rejoining). It fills the DBD calculators' blanks: Benefit Service (taken as continuous since joining), years before 2015, 2002 and December 2000, and the NTC and indexed pension categories. A new date refills anything that was filled automatically, and leaves anything typed. Beside it (on screens 1560 pixels or wider), a small **timeline** marks the dates that decide DBD rules (1990, July 1998, 2002, May 2009, 2015, November 2021) with the join date and, while it's open, the 24-month window to switch to Accumulation 2; the dates that apply are green. The DBD cards and explainers that turn on the date (the two salaries, service before 2002, NTCs, the indexed pension and its divisions, switching to Accumulation 2, eligibility, and the defined benefit and indexed pension explainers) show a larger version with a ✓ list and a link to each rule.
- **New call** (top right) clears the search, member, product filter, checklist ticks and the call history.
- **Browsing** (Checklists, Rules, Forms, Timeframes, Explainers) uses the same three columns: the list on the left grouped by topic.
- **Explainers** have their own section. Any phrase they cover (pro-rata, transfer balance cap, preservation age, binding nomination and so on) is underlined wherever it appears in a card: hover over it, or tab to it, for the standard version, with the simple and detailed versions one click away. Each level is a chain of numbered steps (each follows from the one before, or is the next thing to do), broken up where a list would blur together: choices shown side by side (the three drawdown methods, the three nomination types), comparison tables (TTR against Retirement Phase, bring-forward thresholds), examples and "watch for" notes. A "Go to" row links each explainer to the drawdown calculator, checklists, rules, forms, timeframes and related explainers. Acronyms (TBC, NOI, BDBN...) are dotted-underlined and show what they stand for.
- **Calculators** (its own section, `Alt`+`7`): minimum and maximum pension payments, contribution caps, carry-forward year by year (the unused concessional cap from each of the last five years, used oldest first, and what expires on 30 June), bring-forward over three years (counting a period started in the last two years: its total is fixed in its first year, and the rest is nil once the balance reaches the transfer balance cap), co-contribution and LISTO, spouse contribution tax offset, Division 293, Death and TPD cover by age, Income Protection cover by age (units, what's paid at claim, and the premium by age, waiting period, benefit period and sex at birth, from the Insurance PDS pp. 47–52), ten for the Defined Benefit Division (the defined benefit if leaving now, from Benefit Salary × Benefit Service × Lump Sum Factor × Average Service Fraction × Average Contribution Factor, with the inbuilt death, temporary incapacity and disablement benefits and both by leaving age to 65, including the two-part formula for members who joined before 2015 and the extra for service before 2002; transitioned cover on leaving and its cost; a future benefit estimate (salary growth, part time, a salary cut in the last years and its three options, and deferring to a later age, in today's dollars too); the break-even return of the DBD against Accumulation 2; additional service bought; the reduction factor after a disablement lump sum (5 years, with income at 55% instead of 60%) or a family law split, hardship or compassionate payment; notional taxed contributions against the concessional cap, typed or estimated from salary, with grandfathering for accounts opened before 12 May 2009, former WEHI rates and the options when over the cap; the Defined Benefit Indexed Pension from 55 to 75, Divisions A and B, with part as a lump sum; the pensions a spouse and children get after death; and a lifetime pension's special value against the transfer balance cap and the defined benefit income cap), death benefit tax by beneficiary (the tax-free and taxable components, the tax on a lump sum to a non-dependant, and for each kind of beneficiary whether a lump sum is taxed and whether a pension is allowed, from How super works p18 and the Flexi Pension PDS pp. 29–30), and dates and business days. The past years' caps for carry-forward and bring-forward aren't in the PDS: they come from the ATO pages, quoted under each calculator. Every amount has a box and a slider: the slider moves in round steps (e.g. $1,000 of salary, $500 of salary sacrifice) and latches onto the figures that matter when it comes close (the $32,500 cap, the bring-forward thresholds, the co-contribution and LISTO income limits, $250,000 for Division 293); ages and units move one at a time, with their key figures as tick marks. Salary and Division 293 income run to $3 million on a stretched slider: the first 60% covers $0 to $300,000 in $1,000 steps, then $5,000 steps to $1 million and $10,000 steps above. As you slide, the charts follow continuously (each update changes where they're heading rather than restarting) and the headline figures count to their new values; the calculator runs at most once a frame. Instant if the computer is set to reduce motion. Each shows a chart (a line with a hover crosshair, or a bar against the limit), the sources it works from, its assumptions underlined, and a **Copy summary**. The age box and the DBD join date fill what they can. Rule cards and explainers with a matching calculator have a **Calculator →** button, also in the right-hand column. The working is in `src/calcs.js` (tested against the PDS's own examples) and the charts in `src/charts.js`; the cover-by-age table is read from the Insurance PDS (pp. 42–43) into `rates.json`.
- **Interactive figures** explain six rules by pointing at them: the minimum percentage by age (pillars), the first-year pro-rata (months), the drawdown order (stacked options), the transfer balance cap (a box that fills), and for the DBD the contribution factor at each member contribution level and the defined benefit as a multiple of salary by leaving age (pillars, using the DBD calculator's figures when entered). The DBD calculator's leaving and death benefits by age share one chart (solid and dashed). Arrow keys work too. They appear on the matching rule cards, explainers and hover-overs.

- Press `/` and type what the member said, a figure or an acronym: `ttr max`, `6000`, `noi deadline`, `change my bank`, `how long withdrawal`. `Esc` clears.
- Misspellings are fine: `perservation`, `reversonary`, `chnage my bank`, `penshun` and `nio` all work, and the page shows what it corrected. Everyday words the cards don't use (cancer, sick, surgery, mum) are left alone rather than "corrected".
- Type it the way the member says it: `sal sac`, `my husband died`, `get rid of my insurance`, `ex wife wants my super`, `how young super`, `backpacker super`. Member phrasings live in `glossary.json` (`phrases`) and in each rule's `aliases`; add one whenever a search lets you down on a call, plus a case in `test/search-cases.json`.
- **Quick answers.** When a search reads like a question with a figure for an answer, one result (first, marked **Quick answer**) asks the few things the answer turns on, one at a time, then answers. "What's their minimum annual payment?" asks which pension (Retirement Phase, TTR or BIS) and how old they are, then gives the percentage, and the dollar amount once a balance is typed. Anything the search already says ("TTR", "lump sum", "at 67"), or the Member, Joined DBD and Product boxes already know, is used instead of asking, and says where it came from; an age typed into a question fills the Member box, and a join date fills Joined DBD. When the boxes answer everything, the answer shows in the results list itself. The answer links the rule cards it rests on (their PDS sources show underneath) and the matching calculator, with **Copy answer** (`Ctrl`+`Enter`). There are 22, in `src/guides.js`: minimum and maximum pension payments, getting super out, which pension they can start, tax on withdrawals and pensions, death benefit tax, both contribution caps (with carry-forward and bring-forward), the co-contribution, LISTO, the spouse offset, Division 293, default cover, when cover stops, the transfer balance cap, downsizer, contributing by age, preservation age, inactive accounts, and for the DBD the Accumulation 2 switch, the indexed pension and NTC grandfathering. Every figure comes from `rates.json` or `calcs.js`.
- **Results are ranked for the member.** With a product chosen and an age or date of birth in the Member box, cards for that product and age move up and cards for other products or ages move down: "withdrawal" for a TTR member leads with "Can a TTR member take a lump sum?". With nothing chosen, super (accumulation) answers lead gently, unless the question names a product ("ttr turning 65", "my pension"): "withdrawal" leads with the super withdrawal form and checklist. A note above the results says what they're ranked for ("Ranked for TTR · age 62"). Ranking only changes the order, never what's found. A card's product comes from its rule's `products` (when it's one or two) or its title; its ages from `ages: [from, to]` on rules and checklists (26 cards so far, such as the work test at 67–74 and TTR at 60–64).
- How the question is worded picks the kind of answer: "how long…" or "when will I get…" puts timeframes first, "what form…" forms, "difference between…" or "explain…" explainers. Rarer words count for more than common ones ("hardship" more than "super").
- Pick the product (Accumulation, DBD, Flexi Pension, TTR, BIS) from the **Product** menu to hide rules that don't apply. The **Member** box takes an age (`67`) or a date of birth in any common format (`14/5/1959`, `14.05.59`, `14 May 1959`, `14051959`); it highlights the right row in the minimum-percentage and preservation-age tables and fills the calculator.
- In the drawdown calculator, type or paste one line into **Quick entry**, such as `14/5/1959 500k 1/10/2026 TTR fortnightly`, and it fills every field. Each field also accepts loose formats (`500k`, `$500,000`, `1 Oct`, `today`) and shows what it understood underneath. Enter moves to the next field. An age works instead of a date of birth.
- Every rule card shows the PDS, issue date, PDF page and the exact sentence it relies on. The link opens the PDF at that page.
- No matching card? The page searches the full PDS text and shows the best passages.
- Alt+1 to Alt+7 switch tabs. The **date calculator** opens from the start screen ("When is it due?"); timeframe cards have **Work out the date**, which shows it under the card already set to that timeframe (business days skip weekends and Victorian public holidays). The **Drawdown calculator** has its own tab.
- The **Auto / Light / Dark** button in the header switches the theme; Auto follows Windows.

## Building

From the repository root:

```bash
npm run companion:sources   # download the 30 PDFs, extract page text (once, and when a PDS changes)
node companion/tools/fetch-form-pdfs.mjs   # download the 41 PDF forms and extract their text (once, and when forms change)
npm run companion:build     # check all data, build companion.html and the workbook
npm run companion:test      # search, dates and drawdown tests
npm run companion:workbook-check   # recalculates the workbook in Excel and checks 21 scenarios
```

Needs Node 20+, `pdftotext` (Poppler), Python with `openpyxl` (and `pdfplumber` for `tools/pds-sections.py`), and Excel for the workbook check.

## What is checked automatically

- **Every quote is real.** `tools/check-data.mjs` finds each quoted sentence word for word in the PDS text and fails the build if one is missing. The build records the PDF page.
- **Explainer figures.** Any dollar amount in an explainer must appear in `rates.json`, its source quote, or its `allow_numbers` list.
- **Quick answers.** Each guide's example questions must bring it up (and everyday searches like "change my bank" must not), and every path through every guide (over 200) must give an answer without gaps that links only real rule cards. Key figures are checked against the rates: 5% of $500,000 at 67, a $30,000 TTR maximum on $300,000, $260,000 of bring-forward at $1.9 million.
- **Search quality.** `test/search-cases.json` holds 119 real queries and 17 misspelt ones; each must find its card in the top three, and correctly spelt card text must never be "corrected". Add a case whenever a search lets you down.
- **Workbook arithmetic.** The PDS worked examples (Gavin, Stacey, Bryn) are on the workbook's Checks sheet, and `tools/check-workbook.ps1` runs them and 20 more scenarios (including age-only entry and sheet protection) through Excel itself.

## Data files (`data/`)

| File | Contents | Edited by |
|---|---|---|
| `rates.json` | Every threshold and rate, with its PDS sentence | Hand |
| `rules/*.json` | 217 rule cards, one file per topic | Hand |
| `glossary.json` | Acronyms and member phrasing used to expand searches | Hand |
| `timeframes.json` | 58 timeframes, with wording to say | Hand |
| `explainers.json` | 28 concepts, each in three levels (simple, standard, detailed) made of steps, options, tables, examples and notes, with links | Hand |
| `ato-excerpts.json` | ATO wording (27 pages), supplementary to the PDS, with each page's QC number and the heading each excerpt sits under | Hand from browser visits; QC, dates and headings by `tools/apply-ato-check.mjs` |
| `web-excerpts.json` | UniSuper website wording (Retirement Bonus, Flexi Pension withdrawals, DBD funding), supplementary to the PDS, with `where` (the heading, panel or footnote holding each excerpt) | Hand, from a browser visit |
| `pds-sections.json` | The PDS heading each quote sits under, found from the PDF fonts | `tools/pds-sections.py` |
| `forms-extra.json` | Directions, requirements and keywords added to each form | Hand |
| `forms.json` | Generated from the public forms page plus `forms-extra.json` | `tools/fetch-forms.mjs` |
| `form-pages.json` | Text of the 41 PDF forms, one entry per page, with each form's printed issue date. Git-ignored, like `pages.json` | `tools/fetch-form-pdfs.mjs` |
| `holidays.json` | Grand Final eve holiday (set yearly by the Victorian Government) | Hand |
| `sources.json` | The 30 PDFs, issue dates and hashes. `issued_fixed`: the date is set by hand. `quotes_only`: used to check quotes, but not in the page's text search (the Regulations and Trust Deed) | `tools/fetch-sources.mjs` |

Local-only files, never committed: `glossary.local.json` (team shorthand), `timeframes.local.json` (internal processing times) and `internal.local.json` (internal notes, below). Same shape as the main files.

**Two pages from one build.** `site/index.html` is the public page (committed, published): PDS, forms and website only. `dist/companion.html` is your copy: the same page plus the local-only files. Use `dist/companion.html` on your work PC. The build refuses to write `site/` if anything local ever reached it, and a test checks the published page has none.

**Internal notes** (`data/internal.local.json`; start from `data/internal.example.json`):
- `callStart`: the checks to do at the start of every call (ID, who can be spoken to). They show on the start screen and at the top of the right-hand column, with ticks, until hidden, and come back with **New call**.
- `notes`: team notes on a card, shown in an "Internal · team only" box.
- `referrals`: who to refer to, when and how, on the cards they apply to.
- `on` says where each one shows: `rule:<id>`, `procedure:<id>`, `form:<id>`, `timeframe:<id>`, `explainer:<id>`, or `topic:<topic>` for every card in a topic. `check-data` checks every target exists.
- Never put member details in it.

**Missed searches.** When a search doesn't find what the member needed, click **Didn't find it?** above the results and, optionally, say what you were after. It's saved in that browser only (long numbers and email addresses are blanked first) and listed under **missed searches** in the footer, where you can copy or download the list. To turn the list into better search: save the download in `companion/feedback/` (git-ignored), run `node companion/tools/check-missed.mjs companion/feedback/<file>.json` to see what each search finds now, then add the member's wording as an alias on the right card (or a glossary phrase) and a case in `test/search-cases.json`.

## When a new PDS is issued

1. `npm run companion:sources`. It warns if an issue date or file changed.
2. `npm run companion:check`. Any quote that no longer appears word for word is listed: update the card and its figures.
3. Update `rates.json` for changed figures, then rebuild and run the tests.
4. `python companion/tools/pds-sections.py` to refresh the heading shown next to each page number.

## Assumptions

Anything the companion assumes rather than takes straight from the PDS has a **red dotted underline**. Hover over it (or tab to it) to see what's assumed, what the PDS actually says, and how to be sure. The footer link lists all 47 (five were settled by ATO wording on 27 Nov 2026: the spouse offset taper, compassionate grounds examples, adult children as tax dependants, what changes the transfer balance account, and what makes up each tax component). They live in `data/assumptions.json`; in text, mark the words that rely on one as `{{assumption-id:the words}}`. A test fails if a marker names an unknown assumption or an assumption is never shown. In the Excel workbook, labels that rely on an assumption are red, with the details in a cell comment, and listed on the Assumptions sheet.

## Checklists

The **Checklists** tab has step-by-step lists for 14 specific tasks, in the order you'd do them: notice of intent (NOI), starting a Retirement Phase or TTR pension, contribution splitting, binding nominations, pension lump sums, closing a pension, rolling out, downsizer contributions, stopped insurance, changing pension payments, hardship release, and a DBD member leaving their job. Tick steps off during the call (nothing is saved), then **Copy as call note**. Steps that rely on a rule show the PDS wording underneath, and link to the form or rule card. Edit them in `data/procedures.json`.

## Hosting

The built page is committed in `site/` and published by the repository's GitHub Pages workflow at https://brace777.github.io/unisuper-locations-prototype/companion/ (with a no-index tag). After changing anything, run `npm run companion:build`, commit and push to `main`.

## ATO sources (supplementary)

The UniSuper PDS is the primary source for every card. 47 rule cards, 7 explainers, 4 timeframes, the hardship checklist and 38 calculator figures also show an **ATO · supplementary** block with the sentence from the ATO that backs them up (for example the co-contribution age limit of 71, which the PDS doesn't mention). The build refuses a card that cites the ATO as its main source.

**Each link opens at the quoted sentence, highlighted.** ATO links carry a text fragment (`#:~:text=first six words,last four words`, made by `tools/lib/fragment.mjs`), which Chrome, Edge, Safari 16.1+ and Firefox 131+ follow; other browsers just open the page. Under the link, **Under:** names the heading (and sub-heading) the sentence sits in, so it can be found by eye too, and the line shows the page's QC number, the ATO's own fixed reference for the page, which finds it on ato.gov.au even if the address changes. The heading's id is stored too, but isn't used in the link when there's a sentence: the ATO site's own scrolling to a heading cancels the highlight. **Copy answer and source** lists each supplementary page as `ATO: page › heading <link>` (or `UniSuper website:` / `UniSuper form:`).

PDS sources do the same within the PDF: the link opens at the page, and **Under:** gives the heading the quote sits under (from `data/pds-sections.json`), which is also in copied notes. PDF viewers can't jump to a sentence, so the heading is how to find it on the page.

ato.gov.au refuses automated downloads, so the ATO wording was copied from ordinary browser visits into `data/ato-excerpts.json` (27 pages), and is re-checked the same way:

1. `node companion/tools/make-ato-check.mjs` writes `dist/ato-check.js`.
2. Open any page on www.ato.gov.au, open the browser console (F12), paste it in and press Enter. It reads each quoted page as the browser normally would and checks that every excerpt is still there, that every link's words are on the page exactly as written (apostrophes included) and land on the right sentence (not an earlier one with the same opening words), and records each page's QC number and "Last updated" date and the heading above each excerpt.
3. Save what it prints (it's also on the clipboard) as a `.json` file and run `node companion/tools/apply-ato-check.mjs <file>`. It updates the QC numbers, dates and headings, and lists anything that needs fixing by hand.

Last checked 27 Nov 2026: all 27 pages and 92 links passed. The two contributions cap pages were checked again on 3 Dec 2026 with the past years' caps and bring-forward tables (23 links, all passed).

The same applies to UniSuper's public website: `data/web-excerpts.json` holds the Retirement Bonus and Flexi Pension withdrawal wording, shown as "UniSuper website · supplementary" under the PDS source. That site loads its text after the page opens and keeps much of it in collapsed panels, so links can't jump to a sentence; **Look under:** names the heading, FAQ panel or footnote instead (for example "FAQs › How do you count my 12 months and which accounts count?"). To refresh: open each page listed there, compare, and update the excerpt, `where` and `retrieved`.

The 41 PDF forms are a third supplementary source. `tools/fetch-form-pdfs.mjs` downloads them into `sources/forms/` (git-ignored) and extracts their text into `data/form-pages.json`, so a card can quote a form by page, shown as "UniSuper form · supplementary" with the form's issue date. `check-data` finds each quote word for word, like a PDS quote. Timeframes stated only in a form (hardship processing, rollovers in and out, third party authority) have `kind: 'form'`. Form cards list what the form itself says under its requirements, with the form's own words as the source (`form_quotes` in `forms-extra.json`). Where a form and the PDS disagree (rollovers out: four a year on the form, eight in How super works), the card shows both and underlines it. Form text isn't shipped in the page; the "PDS text" search stays PDS-only.

## Credits and licences

- Fonts: Schibsted Grotesk and Azeret Mono, embedded under the SIL Open Font Licence (`src/fonts/OFL-*.txt`).
- The isometric figures in `src/figures.js` adapt the camera maths, spring and animation loop of [hairline](https://github.com/lucasmarkes/hairline) by Lucas Marques (MIT licence, notice kept in the file). The figures themselves are new.

## Known gaps

- **Online account menu labels.** Four account paths are quoted in a PDS and marked verified. The rest are read from link addresses and show "menu labels not yet confirmed" until someone checks them while logged in.
- **Forms page.** The site sometimes serves a bot-check page to scripts. If `fetch-forms.mjs` stops, save the forms page from a browser and run it with `--file saved.html`. Don't try to get around the check.
- **Leap years.** The PDS example divides by 365. The workbook and page use the real number of days (366 in 2027-28) and flag it; confirm against the admin system.
- **Fortnightly pay cycle.** The PDS says "every second Friday" without an anchor date, so the calculators ask for one known pay Friday.
- **Closing a pension.** The pro-rata minimum on closure counts both the start and closure days. The PDS doesn't spell out the count; confirm before quoting.
- **Holidays.** Anzac Day is assumed to have no weekend substitute, and the Grand Final eve holiday is only counted once added to `holidays.json`.
- **Employer forms** on the public forms page aren't included.
