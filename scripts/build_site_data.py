"""Build the data files the web page loads, from data/source/emdat_data.csv.

    uv run python scripts/build_site_data.py

Reads (local only, not in the repository: see the README):
- data/source/emdat_data.csv: the processed EM-DAT export.
- data/source/countries_codes_and_coordinates.csv: each country's average latitude,
  for the Sankey's hemisphere when an event has no coordinates.
- data/source/event_positions.csv (from scripts/place_events.py): each event's checked
  position and how it was placed. Optional: without it, the spike map uses the
  coordinates in emdat_data.csv as they are, with no Placement.

Writes:
- data/emdat-site.csv: every row of emdat_data.csv, but only the columns the charts
  read (spike map, choropleth, bar chart race), and whole numbers written without
  a trailing ".0". About a quarter of the size of the full file.
- data/bubble.json: per natural disaster type and start year, the sums of
  economic damage, people affected and deaths, for the bubble chart.
- data/sankey.csv: natural disasters counted by type, start month and hemisphere,
  for the Sankey diagram.

Run it again after changing emdat_data.csv, or after a chart starts to read a new
column (add the column to SITE_COLUMNS first).
"""

import calendar
import csv
import json
import re
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "data" / "source" / "emdat_data.csv"
SITE_CSV = ROOT / "data" / "emdat-site.csv"
BUBBLE_JSON = ROOT / "data" / "bubble.json"
SANKEY_CSV = ROOT / "data" / "sankey.csv"
COUNTRY_TABLE = ROOT / "data" / "source" / "countries_codes_and_coordinates.csv"
POSITIONS = ROOT / "data" / "source" / "event_positions.csv"

DAMAGE = "Total Damage, Adjusted ('000 US$)"

# Columns read by src/charts/spike-map.js, src/charts/choropleth.js and
# src/charts/bar-chart-race.js, including every option of their dropdowns in index.html.
SITE_COLUMNS = [
    "DisNo.",
    "Historic",
    "Disaster Group",
    "Disaster Subgroup",
    "Disaster Type",
    "Disaster Subtype",
    "Event Name",
    "Country",
    "Country_json",
    "Region",
    "OFDA/BHA Response",
    "Appeal",
    "Declaration",
    "AID Contribution ('000 US$)",
    "Latitude",
    "Longitude",
    "Placement",  # added by fill_positions: E, C, G or a number of admin units (see place_events.py)
    "Start Year",
    "Start Month",
    "Start Day",
    "Total Deaths",
    "No. Injured",
    "No. Affected",
    "No. Homeless",
    "Total Affected",
    "Insured Damage, Adjusted ('000 US$)",
    DAMAGE,
]

# Bubble chart: these disaster types, from 1980 to the last year with inflation-adjusted
# damage (2022 in the March 2024 export, its CPI base year): a later year would show no
# damage at all.
BUBBLE_TYPES = ["Earthquake", "Extreme temperature", "Flood", "Storm", "Volcanic activity", "Wildfire"]
BUBBLE_MEASURES = [DAMAGE, "Total Affected", "Total Deaths"]
BUBBLE_FIRST_YEAR = 1980

# Sankey: every natural disaster with a start month. Its hemisphere comes from the
# event's latitude, or, without coordinates, from its country's average latitude.
# Former states and islands missing from the country table, by ISO code (all northern).
HISTORIC_LATITUDES = {
    "SUN": 60.0,   # Soviet Union
    "SCG": 44.0,   # Serbia and Montenegro
    "YUG": 44.0,   # Yugoslavia
    "CSK": 49.5,   # Czechoslovakia
    "DFR": 51.0,   # Federal Republic of Germany
    "YMD": 14.0,   # People's Democratic Republic of Yemen
    "YMN": 15.5,   # Yemen Arab Republic
    "SPI": 28.3,   # Canary Islands
    "AZO": 38.5,   # Azores
}

# Country_json values in emdat_data.csv that are not names on the site's map
# (data/countries-50m.json), so the choropleth left their events out. A former country
# goes to its main successor, as the Soviet Union already goes to Russia; a region EM-DAT
# lists apart goes to the country the map draws it in. Tuvalu and Tokelau are not on
# the map at all.
MAP_NAMES = {
    "Czech Republic": "Czechia",                          # Czechoslovakia
    "People's Democratic Republic of Yemen": "Yemen",
    "Yemen Arab Republic": "Yemen",
    "Taiwan (Province of China)": "Taiwan",
    "Azores Is.": "Portugal",
    "Canary Is.": "Spain",
    "French Guiana": "France",
    "Guadeloupe": "France",
    "Martinique": "France",
    "Mayotte": "France",
    "Réunion": "France",
}

WHOLE_FLOAT = re.compile(r"^-?\d+\.0$")


def fix_map_names(rows):
    """Give every row's Country_json a name the map has (MAP_NAMES). Also used by
    place_events.py, to check positions against the right outline."""
    for row in rows:
        row["Country_json"] = MAP_NAMES.get(row["Country_json"], row["Country_json"])


def compact(value):
    """'9.0' -> '9': the page parses numbers with +value, so the result is the same."""
    return value[:-2] if WHOLE_FLOAT.match(value) else value


def number(value):
    try:
        return float(value)
    except ValueError:
        return 0.0


def optional_number(value):
    """A float, or None for an empty or unreadable value (missing data, not zero)."""
    try:
        return float(value)
    except ValueError:
        return None


def country_latitudes():
    """ISO alpha-3 code -> average latitude, from the country table."""
    latitudes = dict(HISTORIC_LATITUDES)
    with COUNTRY_TABLE.open(encoding="utf-8", newline="") as f:
        reader = csv.reader(f, skipinitialspace=True)
        next(reader)
        for row in reader:
            row = [cell.strip().strip('"') for cell in row]
            latitudes[row[2]] = float(row[4])
    return latitudes


def build_sankey(rows):
    latitudes = country_latitudes()
    counts = Counter()
    unplaced = 0
    for row in rows:
        month = optional_number(row["Start Month"])
        if row["Disaster Group"] != "Natural" or month is None:
            continue
        latitude = optional_number(row["Latitude"])
        if latitude is None:
            latitude = latitudes.get(row["ISO"])
        if latitude is None:
            unplaced += 1
            continue
        hemisphere = "Northern Hemisphere" if latitude >= 0 else "Southern Hemisphere"
        counts[row["Disaster Type"], int(month), hemisphere] += 1
    if unplaced:
        print(f"Sankey: {unplaced} events left out (no coordinates, country not in the table)")

    with SANKEY_CSV.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(["Disaster Type", "Start Month", "Hemisphere", "Occurrences"])
        for (disaster_type, month, hemisphere), n in sorted(counts.items()):
            writer.writerow([disaster_type, calendar.month_name[month], hemisphere, n])


def fill_positions(rows):
    """Positions from place_events.py: every event takes its checked position and its
    Placement, or none (a position found wrong is dropped)."""
    if not POSITIONS.exists():
        print(f"No {POSITIONS.name}: run scripts/place_events.py to check and add positions")
        for row in rows:
            row["Placement"] = ""
        return
    with POSITIONS.open(encoding="utf-8", newline="") as f:
        positions = {r["DisNo."]: r for r in csv.DictReader(f)}
    for row in rows:
        position = positions.get(row["DisNo."])
        if position:
            row["Latitude"], row["Longitude"] = position["Latitude"], position["Longitude"]
            row["Placement"] = position["Placement"]
        else:
            row["Latitude"] = row["Longitude"] = row["Placement"] = ""
    print(f"Positions: {len(positions)} events located ({len(positions) / len(rows):.0%})")


def main():
    with SOURCE.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    fix_map_names(rows)
    fill_positions(rows)

    missing = [c for c in SITE_COLUMNS if c not in rows[0] and c != "Placement"]
    if missing:
        raise SystemExit(f"Columns not in {SOURCE.name}: {missing}")

    with SITE_CSV.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(SITE_COLUMNS)
        for row in rows:
            writer.writerow(compact(row[c]) for c in SITE_COLUMNS)

    last_damage_year = max(int(number(r["Start Year"])) for r in rows if optional_number(r[DAMAGE]) is not None)
    bubble_years = range(BUBBLE_FIRST_YEAR, last_damage_year + 1)
    sums = {(t, y): dict.fromkeys(BUBBLE_MEASURES, 0.0) for t in BUBBLE_TYPES for y in bubble_years}
    for row in rows:
        key = (row["Disaster Type"], int(number(row["Start Year"])))
        if key in sums:
            for measure in BUBBLE_MEASURES:
                sums[key][measure] += number(row[measure])

    bubble = [
        {"name": t, **{m: [[y, sums[t, y][m]] for y in bubble_years] for m in BUBBLE_MEASURES}}
        for t in BUBBLE_TYPES
    ]
    BUBBLE_JSON.write_text(json.dumps(bubble, separators=(",", ":")) + "\n", encoding="utf-8")
    print(f"Bubble chart: {BUBBLE_FIRST_YEAR} to {last_damage_year}")

    build_sankey(rows)

    for path in (SOURCE, SITE_CSV, BUBBLE_JSON, SANKEY_CSV):
        print(f"{path.relative_to(ROOT)}: {path.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
