"""Print the figures behind the hint that ends each chart's introduction in index.html.

    uv run python scripts/takeaways.py

The hints give no figures: they point the reader at something to discover (one region
carries most of the people affected, the seasons flip with the hemisphere...). This
script shows whether each pattern still holds. Reads only the files the page loads
(data/emdat-site.csv, data/bubble.json, data/sankey.csv), with the filters each chart
applies by default. Rerun it after a data change and reword any hint that no longer holds.
"""

import csv
import json
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"

DAMAGE = "Total Damage, Adjusted ('000 US$)"


def number(value):
    return float(value) if value not in ("", None) else 0.0


def shares(sums, top=5):
    """{key: share of the total}, largest first."""
    total = sum(sums.values())
    ranked = sorted(sums.items(), key=lambda kv: -kv[1])[:top]
    return ", ".join(f"{k} {v / total:.0%}" for k, v in ranked)


def summed(rows, key, measure):
    sums = defaultdict(float)
    for row in rows:
        sums[row[key]] += number(row[measure])
    return sums


def main():
    with (DATA / "emdat-site.csv").open(encoding="utf-8", newline="") as f:
        events = list(csv.DictReader(f))

    print("Spike map: people affected since 2000, on the map (events with a position)")
    placed = [r for r in events if r["Latitude"] and int(r["Start Year"]) >= 2000]
    print("  by region: ", shares(summed(placed, "Region", "Total Affected")))
    by_country = summed(placed, "Country", "Total Affected")
    print("  by country:", shares(by_country, top=3))
    print(f"  China and India together: {(by_country['China'] + by_country['India']) / sum(by_country.values()):.0%}")

    print("Bubble chart: years each type leads, and its share of the whole period")
    bubble = json.loads((DATA / "bubble.json").read_text(encoding="utf-8"))
    for measure in ("Total Affected", DAMAGE, "Total Deaths"):
        years = [y for y, _ in bubble[0][measure]]
        leads = Counter(max(bubble, key=lambda t: t[measure][i][1])["name"] for i in range(len(years)))
        totals = {t["name"]: sum(v for _, v in t[measure]) for t in bubble}
        print(f"  {measure}: {years[0]}-{years[-1]} ({len(years)} years), leads {dict(leads.most_common(3))}; "
              f"shares {shares(totals, top=3)}")
    quakes = sorted(next(t for t in bubble if t["name"] == "Earthquake")["Total Deaths"], key=lambda x: -x[1])
    total = sum(v for _, v in quakes)
    print(f"  Earthquake deaths, two worst years: {quakes[0][0]} and {quakes[1][0]}, "
          f"{(quakes[0][1] + quakes[1][1]) / total:.0%} of all earthquake deaths")

    print("Race chart (defaults: from 2000, natural disasters only)")
    race = [r for r in events if r["Historic"] == "No" and r["Disaster Group"] == "Natural"]
    print("  damage by subtype:", shares(summed(race, "Disaster Subtype", DAMAGE), top=3))
    print("  damage by country:", shares(summed(race, "Country", DAMAGE), top=3))
    print("  deaths by country:", shares(summed(race, "Country", "Total Deaths"), top=3))
    # The note under the race chart: how often damage is recorded at all, by region
    recorded = {region: sum(1 for r in race if r["Region"] == region and r[DAMAGE] != "")
                        / sum(1 for r in race if r["Region"] == region)
                for region in sorted({r["Region"] for r in race})}
    print("  events with a damage figure:", ", ".join(f"{k} {v:.0%}" for k, v in recorded.items()))

    print("Sankey: the three months with the most starts")
    with (DATA / "sankey.csv").open(encoding="utf-8", newline="") as f:
        sankey = list(csv.DictReader(f))
    for hemisphere in ("Northern Hemisphere", "Southern Hemisphere"):
        for kind in ("Flood", "Storm", "Earthquake"):
            months = {r["Start Month"]: int(r["Occurrences"]) for r in sankey
                      if r["Hemisphere"] == hemisphere and r["Disaster Type"] == kind}
            top = sorted(months, key=lambda m: -months[m])[:3]
            print(f"  {hemisphere}, {kind}: {', '.join(top)} "
                  f"({sum(months[m] for m in top) / sum(months.values()):.0%} of the year; 25% if even)")

    print("Choropleth (every year): share of disasters with a declared state of emergency")
    by_region = defaultdict(list)
    for row in events:
        by_region[row["Region"]].append(row["Declaration"] == "Yes")
    print("  ", ", ".join(f"{k} {sum(v) / len(v):.0%}" for k, v in sorted(by_region.items())))
    biological = Counter(r["Region"] for r in events if r["Disaster Subgroup"] == "Biological")
    print("  biological disasters by region (the intro only hints that one region stands out):", shares(biological, top=3))


if __name__ == "__main__":
    main()
