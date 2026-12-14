# UK trip itinerary

An easy-to-read, mobile-friendly web page built from the family trip spreadsheet.
**The spreadsheet stays the place to make changes.** This repo just turns it into a page.

## How it updates

`.github/workflows/update.yml` runs every 15 minutes:

1. Downloads each tab of the Google Sheet as CSV. The sheet itself can stay private:
   the tabs are read from the sheet's **Publish to web** link (`publishedId` in `config.json`,
   the long `2PACX-…` part of that link). Only publish the tabs the page needs, not Budget.
2. Writes `data/trip.json`. If nothing changed, it stops there.
3. If something changed, it commits the new data and rebuilds and publishes the page with GitHub Pages.

To update straight away, open **Actions → Update itinerary from the spreadsheet → Run workflow**.

## What the page shows

- A calendar of the whole trip (travel days, UK holidays, weekends) that jumps to any day
- Day-by-day cards with search and "hide empty days" / "hide past days" filters (past days are hidden by default), and a *Go to today* button
- Flights & transport, accommodation, activities and the to-do list
- *Today* and *Tomorrow* cards at the top, with live countdowns to anything that has a time (8pm, 10:15, 7AM)
- A weather forecast on each upcoming day (up to 16 days ahead, from Open-Meteo). Set the place in `config.json` → `weather`
- A "next flight" panel: countdown, when to be at the airport (`airportHoursBefore` in `config.json`, default 3) and,
  once a flight number is in the Flights & Transport tab, a live flight status link
- An *Edit in sheet* button, an *Edit this day* link on each day, how long ago the sheet last changed,
  and a "the spreadsheet has changed" prompt when a newer version is published while the page is open
- Works offline and can be installed as an app (Android: Chrome menu ⋮ → *Add to home screen* / *Install app*).
  `site/sw.js` saves the page on the phone, always loads the newest version when there is a connection,
  and falls back to the saved copy when there isn't
- Larger/smaller text buttons, dark mode, keyboard and screen-reader friendly, prints cleanly

Booking references, costs and the Budget tab are **left off** the public page on purpose.
Edit `hiddenColumns` in `config.json` to change which columns are hidden.

## Spreadsheet tips

- Keep the column headings in row 1. New columns are picked up automatically.
- Days are recognised by the `Date` column (e.g. `12 Dec 2026`).
- Days are tagged as **travel** if they mention a flight, flying, depart, arrive or airport,
  and as **holiday / key date** if they mention a public/bank holiday, Christmas, Boxing Day or New Year.

## Running locally

```sh
python3 scripts/build.py fetch    # needs internet access to Google Sheets
python3 scripts/build.py render   # writes _site/index.html
```
