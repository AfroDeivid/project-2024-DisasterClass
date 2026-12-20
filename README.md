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
python -m http.server 8000 --bind 127.0.0.1
```

Then open http://localhost:8000/. `--bind 127.0.0.1` keeps the server to your own machine: without it, anyone on the same network can open it, including the EM-DAT source files in `data/source/` that the licence says not to share.

## Checking the page

There is no test suite. Instead, one script loads the page in a headless browser and checks every chart: that it draws and answers its controls, with no error in the console, plus the error state ("Try again" after a failed load), the race chart in a time zone west of Greenwich, and the phone layout. It serves the repository itself, on 127.0.0.1.

```
uv run --with playwright python -m playwright install chromium   # once
uv run --with playwright python scripts/check_page.py
```

It prints one line per check and exits with an error if any failed. Run it after every change.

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
| `scripts/place_events.py` | Decides where each event sits on the spike map (see [below](#how-events-are-placed-on-the-spike-map)) |
| `scripts/takeaways.py` | Prints the figures behind the hint in each chart's introduction |
| `scripts/check_page.py` | Checks the page in a headless browser (see [Checking the page](#checking-the-page)) |
| `notebooks/` | Exploratory data analysis and the geocoding of event locations (pandas, geopy), with the EDA figures |
| `course/` | The original course deliverables |

## Rebuilding the data

The Python side uses [uv](https://docs.astral.sh/uv/) (Python 3.11):

```
uv sync
uv run --with shapely python scripts/place_events.py
uv run python scripts/build_site_data.py
```

Both scripts read files in `data/source/` that are not in the repository (see [Data](#data)): the EM-DAT export, its processed copy `emdat_data.csv`, a country code table, and EM-DAT's GAUL boundaries. `place_events.py` decides where each event sits on the spike map and prints a report of what it corrected and dropped (see [below](#how-events-are-placed-on-the-spike-map)). `build_site_data.py` writes the files the page loads. Run both again after changing the data, and the build alone when a chart starts to read a new column (add it to `SITE_COLUMNS` in the script first). Each chart's introduction ends with a hint at something to discover in the data: after a data change, run `uv run python scripts/takeaways.py` to check that each pattern still holds. For the notebooks, pick the `.venv` that `uv sync` creates as the kernel and run them from the `notebooks/` folder.

## Data

> EM-DAT data: Emergency Events Database, UCLouvain / CRED, Brussels, Belgium, accessed on 2024-03-26, https://www.emdat.be/

This follows EM-DAT's [citation policy](https://doc.emdat.be/docs/legal/citation-policy/); the access date is the date of the export the site uses.

EM-DAT's license does not allow redistributing the database, so the raw export and the full processed copy are not in this repository. To rebuild, download the export from https://public.emdat.be/ (free account) into `data/source/`.

EM-DAT marks events before 2000 as historic, and their records are less complete, so early counts understate how many disasters happened. The export has no inflation-adjusted damage after 2022, the base year of its price index, so damage figures stop in 2022 in every chart that shows them.

## How events are placed on the spike map

The spike map needs one point per event, but EM-DAT records where a disaster happened mostly as text, and gives exact coordinates for only 11% of events. `scripts/place_events.py` decides each event's position. Each spike's tooltip ends with a "Position" line that says how it was found:

| Tooltip says | Events | How the position was found |
|---|---|---|
| EM-DAT coordinates | 2,715 | EM-DAT's own latitude and longitude. |
| EM-DAT coordinates, corrected | 28 | EM-DAT's coordinates with an obvious entry error fixed (see the checks below). |
| Found from the place name | 7,924 | Geocoded in 2024 from EM-DAT's free-text location with OpenStreetMap's geocoder (`notebooks/get_maps_coordinates.ipynb`). |
| Centre of the affected province or district | 1,684 | The centre of the one administrative unit EM-DAT lists for the event. |
| Approximate: centre of the *n* affected provinces or districts | 4,425 | The centre of the units EM-DAT lists, weighted by their area. |

**Administrative units** are a country's official subdivisions: level 1 for states, provinces or regions, level 2 for counties or districts. For natural disasters since 2000 (except epidemics), EM-DAT lists the affected units in its `Admin Units` column, by their code in FAO's [Global Administrative Unit Layers](https://en.wikipedia.org/wiki/Global_Administrative_Unit_Layers) (GAUL 2015). The script looks up each unit's shape in EM-DAT's copy of GAUL ([download](https://files.emdat.be/data/gaul_gpkg_and_license.zip), unzipped into `data/source/gaul/`) and takes its centre. Two refinements keep the point on land that was hit: a unit counts from its main landmass (Cape Town's municipality includes islands 1,700 km away), and when the weighted centre of several units falls outside all of them (Sardinia and Sicily average to the sea between them), the spike moves to the affected unit nearest to it.

**Checks.** Every position is compared with the outline of the event's country on the site's map:

- EM-DAT coordinates more than about 1,000 km from the country are tested for an entry error: a missing minus sign (Valparaíso entered at 71.4°E instead of 71.4°W), or latitude and longitude swapped (Jeddah). If a flipped or swapped point lands within about 300 km of the country, it is used. Otherwise the coordinates are dropped: some are garbled, and some are a hazard's origin copied to every country it hit (the 2004 tsunami's Sumatra epicentre on the rows for Tanzania, Kenya or the Maldives).
- Geocoded positions more than about 300 km outside the country are dropped. These are names matched in the wrong country ("South" for a French event matched New Caledonia's Province Sud).
- A dropped event is placed at its administrative units if it has any (35 of the 63 dropped), and otherwise left off the map.
- Countries that no longer exist are checked against everything they covered at the time (the Soviet Union against all fifteen former republics, Sudan with South Sudan), and earthquake epicentres may lie offshore, so the limits are loose. About 150 positions remain 100 to 1,000 km outside their country, mostly offshore epicentres and small islands; the script lists them by country.

**Limits.** The map shows 63% of all events, 53% of the people affected and 31% of the deaths: events before 2000, technological disasters and epidemics often have neither coordinates nor administrative units, and they include the deadliest (the 1931 China floods). A spike marks roughly where a disaster struck, not its extent, and its height is the event's whole toll in that country: EM-DAT does not split figures by province. Some correct positions in overseas territories (Christmas Island, Puerto Rico) are dropped, because the map draws those territories apart from their country.

Source of Administrative boundaries: The Global Administrative Unit Layers (GAUL) dataset, implemented by FAO within the CountrySTAT and Agricultural Market Information System (AMIS) projects.
