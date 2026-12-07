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

Plain `<script>` tags, no modules. Every file shares the global scope, so **script order in `index.html` matters**. The three shared modules load first and expose globals that the charts use:

- `src/data.js`: `DataCache.csv(url)` / `DataCache.json(url)`. Each file is fetched and parsed once and the promise is shared. `data/emdat_site.csv` (~3.8 MB) is read by the spike map, choropleth and bar chart race, and `data/countries-50m.json` by both maps. Rows are shared, so treat them as read-only: copy a row before you change it. Load new data through `DataCache`, not `d3.csv`/`d3.json`.
- `src/palette.js`: `DisasterPalette`, the one colour system for every chart. A disaster subgroup or type keeps the same colour in every chart. Natural subgroups have meaningful hues, technological subgroups are muted greys, and continents use separate hues. The hexes were checked for colour-vision deficiency, so change colours only here and re-check them. It also provides the `ramp(subgroup)` and `neutralRamp` sequential scales.
- `src/tooltip.js`: `ChartTooltip.html({color, title, value, valueLabel, rows})` builds the shared tooltip layout (styled by `.chart-tooltip` in `style.css`) and escapes data text. It also has the number and `'000 US$` money formatters. Use it for any new tooltip.

The charts (each one fills a `<div class="viz">` section in `index.html`):

| Chart | Code | Data |
|---|---|---|
| Spike map (disasters over time) | `src/spike_map.js` | `data/emdat_site.csv`, `data/countries-50m.json` |
| Choropleth (appeals, declarations, aid) | `src/choropleth.js` | same as the spike map |
| Bar chart race | `src/race/BarChartRace.js` (class), `src/race/main.js` (controls) | `data/emdat_site.csv` |
| Sankey (disaster type → month, by hemisphere) | `src/sankey/sankey.js` | `src/sankey/disasters.csv` (pre-aggregated, origin unknown) |
| 5D bubble chart | `src/bubble/bubble.js` | `src/bubble/disasters.json` (built by the script below, loaded with `d3.json` directly) |

The spike map and choropleth read their data paths from `csv-path` / `map-path` attributes on their `<svg>` elements and start on `DOMContentLoaded`. The charts are responsive through SVG `viewBox` scaling, not by redrawing on resize. The bar chart race also switches to a compact layout when its container is narrower than 640px.

The spike map and bubble chart sliders use a `.timeline` wrapper that marks the year 2000 (the chart sets `--at`), with a `.timeline-note` that the chart highlights (`is-active`) while the year shown is before 2000. Animations respect `prefers-reduced-motion`: the bubble chart drops its transitions, and the race chart steps one year at a time (`k = 1`) at the same pace.

`style.css` begins with design tokens (`:root` custom properties for colours, fonts, widths, radius). Use those tokens instead of hard-coded values.

## Data

- `data/emdat_data.csv` is the processed EM-DAT export (all 48 columns). Columns follow EM-DAT names (`Disaster Group`, `Disaster Subgroup`, `Disaster Type`, `Start Year`, `Total Deaths`, `AID Contribution ('000 US$)`, …), plus added `Latitude`/`Longitude` and `Country_json` (the country name as in the TopoJSON map). Money columns are in thousands of US$.
- The page does not load it. `uv run python scripts/build_site_data.py` builds `data/emdat_site.csv` (every row, only the columns the charts read: `SITE_COLUMNS`) and `src/bubble/disasters.json` from it. When a chart starts to read a new column, add it to `SITE_COLUMNS` and rerun the script.
- The export has no inflation-adjusted damage after 2022 (its CPI base year), so the bubble chart ends in 2022.
- `data/public_emdat_incl_hist_2024-03-26.xlsx` is the raw export. The Python notebooks (`milestone_1/exploratory_data_analysis.ipynb`, `src/get_maps_coordinates.ipynb`, using pandas and geopy) did the exploration and geocoding. They are not part of the site. Their Python environment is the uv project at the repo root (`pyproject.toml`, Python 3.11): run `uv sync`, then pick `.venv` as the notebook kernel. The EDA notebook's paths are relative to `milestone_1/` (it reads `../data/…` and writes to `eda_figures/`), so run it from that folder, which is VS Code's default.
- EM-DAT marks events before 2000 as `Historic` (lower data quality). The race chart excludes them by default.
- `DisNo.` is unique per row: the spike map keys its spikes on it.

`milestone_1/`, `milestone_2/`, `process_book.pdf` and the README are course deliverables (sketches, EDA figures, write-ups), not site code.
