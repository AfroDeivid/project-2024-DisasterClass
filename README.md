# Disaster Class

An interactive web page about the global impact of natural and technological disasters since 1900, built with D3 on the [EM-DAT](https://www.emdat.be/) international disaster database.

**Live site: https://afrodeivid.github.io/project-2024-DisasterClass/**

The page has five charts:

- **Spike map**: every recorded disaster appears on a world map as the years go by, with spike height showing its deaths, people affected or damage.
- **Bubble chart**: deaths, damage and people affected for each natural disaster type, year by year.
- **Bar chart race**: how deaths, damage or people affected add up over time, by disaster subtype or by country.
- **Sankey diagram**: which disaster types strike in which months, in each hemisphere.
- **Choropleth**: for each country, how often disasters led to a state of emergency, a call for international assistance or a US aid response, or how often each disaster subgroup struck.

## Background

This started as the group project for EPFL's COM-480 Data Visualization course in spring 2024, made with Elias Hörnberg and Wesley Monteith-Finas. That submission is still online at https://com-480-data-visualization.github.io/project-2024-DisasterClass/. This repository is a later rework by David Friou, with a redesigned page, one shared colour scheme and tooltip style, responsive charts, and smaller data files.

The course write-up (milestones, sketches, screencast and process book) is in [course/](course/).

## Running it locally

The page is static (no build step), but the charts fetch their data files, so it has to be served over HTTP rather than opened as a file:

```
python -m http.server 8000
```

Then open http://localhost:8000/.

## Repository layout

| Path | Contents |
|---|---|
| `index.html`, `style.css` | The page |
| `src/shared/` | Modules every chart uses: data loading (`data.js`), colours (`palette.js`) and tooltips (`tooltip.js`) |
| `src/main.js` | Entry point: the one module `index.html` loads; it starts every chart |
| `src/charts/` | One ES module per chart (D3 v7); the bar chart race has a second one for its controls |
| `assets/` | Icons, organisation logos and team photos |
| `data/` | Files the page loads: `emdat-site.csv` (the EM-DAT rows, trimmed to the columns the charts use), `countries-50m.json` (world map), and the pre-aggregated `bubble.json` and `sankey.csv` |
| `data/source/` | Not in the repository (see [Data](#data)): the raw EM-DAT export (`.xlsx`), the processed full export `emdat_data.csv` and a country code table, which the build and the notebooks read |
| `scripts/build_site_data.py` | Builds `data/emdat-site.csv`, `data/bubble.json` and `data/sankey.csv` from `data/source/emdat_data.csv` |
| `notebooks/` | Exploratory data analysis and the geocoding of event locations (pandas, geopy), with the EDA figures |
| `course/` | The original course deliverables |

## Rebuilding the data

The Python side uses [uv](https://docs.astral.sh/uv/) (Python 3.11):

```
uv sync
uv run python scripts/build_site_data.py
```

The script needs `data/source/emdat_data.csv`, which is not in the repository (see below). Run it again after changing `data/source/emdat_data.csv`, or when a chart starts to read a new column (add it to `SITE_COLUMNS` in the script first). For the notebooks, pick the `.venv` that `uv sync` creates as the kernel and run them from the `notebooks/` folder.

## Data

> EM-DAT data: Emergency Events Database, UCLouvain / CRED, Brussels, Belgium, accessed on 2024-03-26, https://www.emdat.be/

This follows EM-DAT's [citation policy](https://doc.emdat.be/docs/legal/citation-policy/); the access date is the date of the export the site uses.

The spike map places natural disasters since 2000 that have no coordinates at the centre of the administrative units EM-DAT lists for them (`scripts/place_events.py`, using EM-DAT's GAUL 2015 boundaries from https://files.emdat.be/data/gaul_gpkg_and_license.zip, unzipped into `data/source/gaul/`). Source of Administrative boundaries: The Global Administrative Unit Layers (GAUL) dataset, implemented by FAO within the CountrySTAT and Agricultural Market Information System (AMIS) projects. EM-DAT's license does not allow redistributing the database, so the raw export and the full processed copy are not in this repository. To rebuild, download the export from https://public.emdat.be/ (free account) into `data/source/`. EM-DAT marks events before 2000 as historic, and their records are less complete, so early counts understate how many disasters happened. The export has no inflation-adjusted damage after 2022, the base year of its price index, so the bubble chart ends in 2022.
