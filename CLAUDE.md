# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## What this is

An EPFL COM-480 Data Visualization course project: one static web page (`index.html` + `style.css`) with five interactive D3 v7 charts built on the EM-DAT disaster database. This repo is David Friou's fork (`origin` = `AfroDeivid/project-2024-DisasterClass`), a later rework of the course project. GitHub Pages serves it from `master` at https://afrodeivid.github.io/project-2024-DisasterClass/. The course org's site, https://com-480-data-visualization.github.io/project-2024-DisasterClass/, keeps the original 2024 submission. Pushing here does not change it, and the page's team-section note links to it on purpose.

There is no build step, package manager, linter or test suite. Libraries load from CDNs in `index.html`: d3 v7, topojson 3, d3-sankey 0.12.3, Font Awesome 5 and Google Fonts.

## Running locally

The charts fetch CSV/JSON files, so opening `index.html` over `file://` fails. Serve the repo root instead:

```
python -m http.server 8000
```

Then open http://localhost:8000/. To check a change, load the page in a browser and look at the console. Nothing else verifies the code.

## Architecture

Site layout: `src/shared/` (modules every chart uses), `src/charts/` (one script per chart), `assets/` (icons, logos, photos, and `preview.png`, the 1200×630 link-preview image named by the Open Graph tags in `index.html`: remake it if the page's title or look changes), `data/` (every file the page fetches; `data/source/` holds build inputs the page does not load, kept out of git). Site file names are lowercase with hyphens (Python and notebook files keep snake_case), and GitHub Pages serves them case-sensitively. `.nojekyll` at the root makes Pages serve the files as they are, without Jekyll.

The page's code is ES modules with no build step. `index.html` loads the libraries (d3, topojson, d3-sankey) as classic CDN scripts, which define the `d3` and `topojson` globals the modules use, then one module, `src/main.js`. It imports each chart's `init…` function and calls them in turn, each in a `try`, so one chart failing does not stop the others. It also sets up the nav's smooth scrolling. Modules run after the HTML is parsed, so charts need no DOM-ready wait. Each chart module imports what it uses from the shared modules in `src/shared/`. Modules are strict and create no globals, so inline `on…=` handlers in the HTML cannot reach their functions: attach listeners in JS. A new chart exports an `init` function that `main.js` calls. The shared modules:

- `src/shared/data.js`: `DataCache.csv(url)` / `DataCache.json(url)`. Each file is fetched and parsed once and the promise is shared. `data/emdat-site.csv` (~3.8 MB) is read by the spike map, choropleth and bar chart race, and `data/countries-50m.json` by both maps. Rows are shared, so treat them as read-only: copy a row before you change it. Load new data through `DataCache`, not `d3.csv`/`d3.json`.
- `src/shared/palette.js`: `DisasterPalette`, the one colour system for every chart. A disaster subgroup or type keeps the same colour in every chart. Natural subgroups have meaningful hues, technological subgroups are muted greys, and continents use separate hues. The hexes were checked for colour-vision deficiency, so change colours only here and re-check them. It also provides the `ramp(subgroup)` and `neutralRamp` sequential scales.
- `src/shared/tooltip.js`: `ChartTooltip.html({color, title, value, valueLabel, rows})` builds the shared tooltip layout (styled by `.chart-tooltip` in `style.css`) and escapes data text. It also has the number and `'000 US$` money formatters. Use it for any new tooltip.
- `src/shared/status.js`: `ChartStatus.loading(panel)`, `.error(panel, retry)` and `.clear(panel)` show "Loading data…" or an error message with a "Try again" button over a `.chart-panel`. Every chart shows it while its data loads and calls it only for a failed load, not for drawing errors. A retry works because `DataCache` forgets failed requests.

The charts (each one fills a `<div class="viz">` section in `index.html`):

| Chart | Code | Data |
|---|---|---|
| Spike map (disasters over time) | `src/charts/spike-map.js` | `data/emdat-site.csv`, `data/countries-50m.json` |
| Choropleth (appeals, declarations, aid) | `src/charts/choropleth.js` | same as the spike map |
| Bar chart race | `src/charts/bar-chart-race.js` (class), `src/charts/race-controls.js` (controls) | `data/emdat-site.csv` |
| Sankey (disaster type → month, by hemisphere) | `src/charts/sankey.js` | `data/sankey.csv` (built by the script below) |
| 5D bubble chart | `src/charts/bubble.js` | `data/bubble.json` (built by the script below) |

The spike map and choropleth read their data paths from `csv-path` / `map-path` attributes on their `<svg>` elements. The charts are responsive through SVG `viewBox` scaling, not by redrawing on resize. The bar chart race also switches to a compact layout when its container is narrower than 640px.

The spike map and bubble chart sliders use a `.timeline` wrapper that marks the year 2000 (the chart sets `--at`), with a `.timeline-note` that the chart highlights (`is-active`) while the year shown is before 2000. Missing values are empty strings in `emdat-site.csv`: treat them as missing, not as zero. The spike map and race chart drop rows without a value for the chosen measure, so their timeline ends at that measure's last year (inflation-adjusted damage ends in 2022, aid contributions in 2018), and they fill a `.chart-note` (`#spike-measure-note`, `#race-measure-note`) saying so. The spike map also fills the title of its "About the positions" box (`#spike-location-summary`), computed from the data: the shares of events, people affected and deaths that the map holds, and starts the box's first paragraph with the counts. Keep the text under the map short: the year-2000 note, that one-line box title, and the measure note only when it applies. EM-DAT gives exact coordinates for only 11% of events; the 2024 notebook geocoded the free-text `Location` (41% located), which fails when it lists several provinces, as it mostly does since 2000. `scripts/place_events.py` (`uv run --with shapely`) decides every event's position and writes `data/source/event_positions.csv` with a `Placement` code: `E` EM-DAT's own coordinates (from the raw `.xlsx`), `C` the same with a flipped sign or swapped latitude/longitude corrected (only when more than 10° from the country and the fix lands within 3°), `G` the 2024 geocode (dropped if more than 3° outside the country), or a number n: the centre of the event's n GAUL 2015 admin units (`Admin Units` column; each unit from its main landmass, snapped to the nearest affected unit if the weighted centre falls outside them all), read from `data/source/gaul/gaul2014_2015.gpkg`. Positions are checked against `data/countries-50m.json` outlines (former countries via `FORMER_EXTENT`), and the script prints what it dropped and what still lies outside: read that report after a data change. The build copies positions and `Placement` into `emdat-site.csv` (63% located), and the spike tooltip shows a "Position" line from it. The method is explained three times, which must stay in step with `place_events.py`: the README's "How events are placed on the spike map" (full method, counts, limits), the "About the positions" `<details>` under the spike map (short, for readers), and the tooltip wording (`placementLabel` in `spike-map.js`). GAUL's licence requires the FAO credit line in the footer and README. Animations respect `prefers-reduced-motion`: the bubble chart drops its transitions, and the race chart steps one year at a time (`k = 1`) at the same pace.

Each `.chart-panel` ends with a `<p class="chart-source">` line ("Source: EM-DAT data, 2024, www.emdat.be"), so a screenshot of one chart keeps its source; the full citation, in EM-DAT's citation-policy format, is in the footer (`#data-citation`). A new chart gets the same line.

`style.css` begins with design tokens (`:root` custom properties for colours, fonts, widths, radius). Use those tokens instead of hard-coded values.

## Data

- `data/source/emdat_data.csv` is the processed EM-DAT export (all 48 columns). Columns follow EM-DAT names (`Disaster Group`, `Disaster Subgroup`, `Disaster Type`, `Start Year`, `Total Deaths`, `AID Contribution ('000 US$)`, …), plus added `Latitude`/`Longitude` and `Country_json` (the country name as in the TopoJSON map; the choropleth joins on it). A few of its values are not map names: the build renames them with `MAP_NAMES` in `build_site_data.py` (former countries to their main successor, overseas regions to the country the map draws them in), and `place_events.py` uses the same renames. Money columns are in thousands of US$.
- The page does not load it. `uv run python scripts/build_site_data.py` builds `data/emdat-site.csv` (every row, only the columns the charts read: `SITE_COLUMNS`), `data/bubble.json` (1980 to the last year with adjusted damage) and `data/sankey.csv` (natural disasters with a start month, by type, month and hemisphere: the event's latitude, or its country's average latitude from `data/source/countries_codes_and_coordinates.csv`) from it. When a chart starts to read a new column, add it to `SITE_COLUMNS` and rerun the script.
- The export has no inflation-adjusted damage after 2022 (its CPI base year). Nothing hard-codes that year: the build ends the bubble chart at the last year with adjusted damage, and the spike map and race chart end each measure at its last year with data.
- `data/source/` is gitignored and exists only locally: EM-DAT's license forbids redistributing the database, so never commit it. It holds the files the page does not load: the raw export `public_emdat_incl_hist_2024-03-26.xlsx`, `emdat_data.csv` and `countries_codes_and_coordinates.csv`. `data/` itself holds only what the page fetches. The Python notebooks in `notebooks/` (`exploratory_data_analysis.ipynb`, `get_maps_coordinates.ipynb`, using pandas and geopy) did the exploration and geocoding. They are not part of the site. Their Python environment is the uv project at the repo root (`pyproject.toml`, Python 3.11): run `uv sync`, then pick `.venv` as the notebook kernel. Their paths are relative to `notebooks/` (they read `../data/source/…`, and the EDA notebook writes to `eda_figures/`), so run them from that folder, which is VS Code's default.
- EM-DAT marks events before 2000 as `Historic` (lower data quality). The race chart excludes them by default.
- `DisNo.` is unique per row: the spike map keys its spikes on it.

`course/process_book.pdf` (8 pages) states the project's vision: the goal (raise awareness of disasters' global impact), the audience (researchers, geography students, educators), what makes it original (filtering by disaster category in every chart; the choropleth's look at inequality in disaster response and aid), and each chart's design decisions. Read it before changing what a chart shows. `course/` holds the original course deliverables (the milestone write-up as `course/README.md`, sketches in `milestone_2/`, `process_book.pdf`), kept as handed in apart from links. Its write-up embeds the EDA figures from `notebooks/eda_figures/`, and the page's footer links `course/process_book.pdf`. The top-level `README.md` describes the project as it is now.
