"""Build the data files the web page loads, from data/source/emdat_data.csv.

    uv run python scripts/build_site_data.py

Writes:
- data/emdat-site.csv: every row of emdat_data.csv, but only the columns the charts
  read (spike map, choropleth, bar chart race), and whole numbers written without
  a trailing ".0". About a quarter of the size of the full file.
- data/bubble.json: per natural disaster type and start year, the sums of
  economic damage, people affected and deaths, for the bubble chart.

Run it again after changing emdat_data.csv, or after a chart starts to read a new
column (add the column to SITE_COLUMNS first).
"""

import csv
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "data" / "source" / "emdat_data.csv"
SITE_CSV = ROOT / "data" / "emdat-site.csv"
BUBBLE_JSON = ROOT / "data" / "bubble.json"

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

# Bubble chart: these disaster types, from 1980 to 2022. The export (March 2024) has no
# inflation-adjusted damage after 2022, its CPI base year: 2023 would show no damage at all.
BUBBLE_TYPES = ["Earthquake", "Extreme temperature", "Flood", "Storm", "Volcanic activity", "Wildfire"]
BUBBLE_MEASURES = [DAMAGE, "Total Affected", "Total Deaths"]
BUBBLE_YEARS = range(1980, 2023)

WHOLE_FLOAT = re.compile(r"^-?\d+\.0$")


def compact(value):
    """'9.0' -> '9': the page parses numbers with +value, so the result is the same."""
    return value[:-2] if WHOLE_FLOAT.match(value) else value


def number(value):
    try:
        return float(value)
    except ValueError:
        return 0.0


def main():
    with SOURCE.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))

    missing = [c for c in SITE_COLUMNS if c not in rows[0]]
    if missing:
        raise SystemExit(f"Columns not in {SOURCE.name}: {missing}")

    with SITE_CSV.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(SITE_COLUMNS)
        for row in rows:
            writer.writerow(compact(row[c]) for c in SITE_COLUMNS)

    sums = {(t, y): dict.fromkeys(BUBBLE_MEASURES, 0.0) for t in BUBBLE_TYPES for y in BUBBLE_YEARS}
    for row in rows:
        key = (row["Disaster Type"], int(number(row["Start Year"])))
        if key in sums:
            for measure in BUBBLE_MEASURES:
                sums[key][measure] += number(row[measure])

    bubble = [
        {"name": t, **{m: [[y, sums[t, y][m]] for y in BUBBLE_YEARS] for m in BUBBLE_MEASURES}}
        for t in BUBBLE_TYPES
    ]
    BUBBLE_JSON.write_text(json.dumps(bubble, separators=(",", ":")) + "\n", encoding="utf-8")

    for path in (SOURCE, SITE_CSV, BUBBLE_JSON):
        print(f"{path.relative_to(ROOT)}: {path.stat().st_size / 1e6:.2f} MB")


if __name__ == "__main__":
    main()
