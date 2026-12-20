"""Decide where each event sits on the spike map, record how, and check the result.

    uv run --with shapely python scripts/place_events.py

EM-DAT gives exact coordinates for few events (11%). The 2024 notebook geocoded the
free-text Location for others, which fails when it lists several provinces, as it
mostly does since 2000. But since 2000 EM-DAT also codes the affected provinces or
districts in its "Admin Units" column (GAUL 2015 codes). For each event, in order:

  E  EM-DAT's own coordinates. Some have a flipped sign or swapped latitude and
     longitude (a Pakistani event shown in Chile): far from the event's country, the
     flipped or swapped point is used if it fits (C), or the position is dropped.
  G  coordinates geocoded in 2024 from the place name, kept only if they fall in or near
     the event's country (a wrong match, like a place of the same name in another
     country, is worse than no position)
  n  the centre of the event's n admin units (1, 2, 3, ...), weighted by their area. Each
     unit counts from its main landmass (Cape Town's municipality includes islands
     1,700 km away), and if the centre falls outside all the units (Sardinia and Sicily:
     the sea between them), the spike moves to the affected unit nearest to it.

Positions are checked against the event's country outline on the site's map
(data/countries-50m.json, matched by Country_json). The thresholds are loose because
countries that no longer exist are drawn as today's (the Soviet Union as Russia, Sudan
without South Sudan), earthquake epicentres can be offshore, and small islands are
coarse on a 1:50m map. The script ends with a report of what still falls outside.

Reads (local only, not in the repository):
- data/source/emdat_data.csv: the processed EM-DAT export (coordinates, Admin Units).
- data/source/public_emdat_incl_hist_2024-03-26.xlsx: the raw export, to tell EM-DAT's
  own coordinates from geocoded ones.
- data/source/gaul/gaul2014_2015.gpkg: EM-DAT's GAUL 2015 GeoPackage, from
  https://files.emdat.be/data/gaul_gpkg_and_license.zip (unzipped). GAUL licence:
  non-commercial use, with FAO's credit line (see the README).

Writes data/source/event_positions.csv: DisNo., Latitude, Longitude, Placement (E, G or
the number of admin units), for build_site_data.py.
"""

import csv
import json
import sqlite3
from pathlib import Path

import shapely
from openpyxl import load_workbook
from shapely import wkb
from shapely.geometry import Point, Polygon

from build_site_data import fix_map_names  # same folder: Country_json names the map has

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "data" / "source" / "emdat_data.csv"
RAW_EXPORT = ROOT / "data" / "source" / "public_emdat_incl_hist_2024-03-26.xlsx"
GAUL_DIR = ROOT / "data" / "source" / "gaul"
MAP = ROOT / "data" / "countries-50m.json"
OUTPUT = ROOT / "data" / "source" / "event_positions.csv"

# Distances from the event's country outline, in degrees (1 degree is about 100 km)
GEOCODED_MAX = 3.0     # a geocoded position further out is a wrong match: dropped
EXACT_SUSPECT = 10.0   # EM-DAT coordinates further out are checked for a flipped sign
FIX_MAX = 3.0          # ... and a flipped or swapped point this close is used instead
REPORT_OVER = 1.0      # the final report lists positions further out than this

# Countries that split or merged: an event is checked against everything the country
# covered at the time, by EM-DAT ISO code, as named on the site's map.
FORMER_EXTENT = {
    "SUN": ["Russia", "Ukraine", "Belarus", "Moldova", "Lithuania", "Latvia", "Estonia", "Georgia",
            "Armenia", "Azerbaijan", "Kazakhstan", "Uzbekistan", "Turkmenistan", "Kyrgyzstan",
            "Tajikistan"],
    "YUG": ["Serbia", "Montenegro", "Kosovo", "Bosnia and Herz.", "Croatia", "Slovenia", "Macedonia"],
    "SCG": ["Serbia", "Montenegro", "Kosovo"],
    "CSK": ["Czechia", "Slovakia"],
    "DDR": ["Germany"],
    "DFR": ["Germany"],
    "YMD": ["Yemen"],
    "YMN": ["Yemen"],
    "SDN": ["Sudan", "S. Sudan"],
    "ETH": ["Ethiopia", "Eritrea"],
    "IDN": ["Indonesia", "Timor-Leste"],
    "PAK": ["Pakistan", "Bangladesh"],
    "SOM": ["Somalia", "Somaliland"],
}


# ---------- GAUL admin units ----------

def gpkg_geometry(blob):
    """Shapely geometry from a GeoPackage geometry blob (header, then WKB)."""
    flags = blob[3]
    envelope_size = {0: 0, 1: 32, 2: 48, 3: 48, 4: 64}[(flags >> 1) & 0b111]
    return wkb.loads(bytes(blob[8 + envelope_size:]))


def shift_east(lon):
    """Longitude moved into 0..360, so shapes across the 180th meridian stay in one piece."""
    return lon + 360 if lon < 0 else lon


def normalise(lon):
    return lon - 360 if lon > 180 else lon


def unit_point(shape):
    """A point for one admin unit: the centre of its main landmass (its largest part), or
    a point inside that part when the centre falls outside it (a crescent-shaped coast).
    Shapes across the 180th meridian (Fiji, Kiribati) span almost 360 degrees in
    -180..180: their western longitudes move east by 360 first."""
    min_x, _, max_x, _ = shape.bounds
    if max_x - min_x > 180:
        shape = shapely.transform(shape, lambda xy: xy + [[360, 0]] * (xy[:, :1] < 0))
    main = max(shape.geoms, key=lambda part: part.area) if hasattr(shape, "geoms") else shape
    point = main.centroid if main.contains(main.centroid) else main.representative_point()
    return normalise(point.x), point.y


def find_layers(con):
    """(table, code column, geometry column) for each feature table with admin codes."""
    layers = []
    for (table,) in con.execute("SELECT table_name FROM gpkg_contents WHERE data_type = 'features'"):
        geom_col = con.execute(
            "SELECT column_name FROM gpkg_geometry_columns WHERE table_name = ?", (table,)
        ).fetchone()[0]
        columns = [row[1].lower() for row in con.execute(f'PRAGMA table_info("{table}")')]
        for level in ("adm2_code", "adm1_code"):
            if level in columns:
                layers.append((table, level, geom_col))
                break
    return layers


def unit_centres(needed):
    """{(level, code): (lon, lat, area, shape)} for the needed units."""
    centres = {}
    for gpkg in sorted(GAUL_DIR.rglob("*.gpkg")):
        con = sqlite3.connect(gpkg)
        for table, level, geom_col in find_layers(con):
            codes = {code for lvl, code in needed if lvl == level}
            for code, blob in con.execute(f'SELECT "{level}", "{geom_col}" FROM "{table}"'):
                if code in codes and blob is not None and (level, code) not in centres:
                    shape = gpkg_geometry(blob)
                    if not shape.is_empty:
                        lon, lat = unit_point(shape)
                        centres[level, code] = (lon, lat, shape.area, shape)
        con.close()
    return centres


def admin_units(row):
    """[(level, code), ...] from the row's "Admin Units" JSON, or []."""
    try:
        units = json.loads(row["Admin Units"])
    except (ValueError, TypeError):
        return []
    result = []
    for unit in units:
        if "adm2_code" in unit:
            result.append(("adm2_code", int(unit["adm2_code"])))
        elif "adm1_code" in unit:
            result.append(("adm1_code", int(unit["adm1_code"])))
    return result


def admin_centre(units, centres):
    """Centre (lat, lon) of the units, and how many were found: their points averaged by
    area, or, if that falls outside every unit, the point of the unit nearest to it."""
    found = [centres[u] for u in dict.fromkeys(units) if u in centres]
    total_area = sum(f[2] for f in found)
    if not found or total_area == 0:
        return None
    # Units on both sides of the 180th meridian: average in 0..360
    across = max(f[0] for f in found) - min(f[0] for f in found) > 180
    to_avg = shift_east if across else (lambda x: x)
    lon = normalise(sum(to_avg(f[0]) * f[2] for f in found) / total_area)
    lat = sum(f[1] * f[2] for f in found) / total_area
    centre = Point(lon, lat)
    if not any(f[3].distance(centre) < 0.05 for f in found):
        nearest = min(found, key=lambda f: f[3].distance(centre))
        lon, lat = nearest[0], nearest[1]
    return lat, lon, len(found)


# ---------- Country outlines of the site's map (TopoJSON) ----------

def country_shapes():
    """{Country_json name: shapely geometry} from data/countries-50m.json."""
    topo = json.loads(MAP.read_text(encoding="utf-8"))
    (sx, sy), (tx, ty) = topo["transform"]["scale"], topo["transform"]["translate"]
    arcs = []
    for arc in topo["arcs"]:
        x = y = 0
        points = []
        for dx, dy in arc:  # delta-encoded, quantized
            x, y = x + dx, y + dy
            points.append((x * sx + tx, y * sy + ty))
        arcs.append(points)

    def ring(indexes):
        points = []
        for i in indexes:
            arc = arcs[i] if i >= 0 else arcs[~i][::-1]
            points.extend(arc[1:] if points else arc)
        return points

    def polygon(rings):
        return Polygon(ring(rings[0]), [ring(r) for r in rings[1:]]).buffer(0)

    shapes = {}
    for geometry in topo["objects"]["countries"]["geometries"]:
        name = geometry.get("properties", {}).get("name")
        if geometry["type"] == "Polygon":
            shapes[name] = polygon(geometry["arcs"])
        elif geometry["type"] == "MultiPolygon":
            shapes[name] = shapely.union_all([polygon(p) for p in geometry["arcs"]])
    return shapes


_outlines = {}


def event_shape(row, shapes):
    """The outline an event's position is checked against: its country on the map, plus
    what a former country also covered. Built once per country and kept."""
    key = (row["Country_json"], row["ISO"])
    if key not in _outlines:
        names = [row["Country_json"]] + FORMER_EXTENT.get(row["ISO"], [])
        parts = [shapes[n] for n in names if n in shapes]
        outline = shapely.union_all(parts) if parts else None
        if outline is not None:
            shapely.prepare(outline)  # faster distance checks
        _outlines[key] = outline
    return _outlines[key]


def distance_outside(shape, lat, lon):
    """Degrees between the point and the shape (0 if inside), or None without a shape."""
    if shape is None:
        return None
    return shape.distance(Point(lon, lat))


# ---------- Main ----------

def number(value):
    try:
        return float(value)
    except (TypeError, ValueError):
        return None


def raw_coordinates():
    """DisNo. of the events for which EM-DAT itself gives coordinates."""
    sheet = load_workbook(RAW_EXPORT, read_only=True).active
    rows = sheet.iter_rows(values_only=True)
    header = list(next(rows))
    i, lat, lon = header.index("DisNo."), header.index("Latitude"), header.index("Longitude")
    return {r[i] for r in rows if number(r[lat]) is not None and number(r[lon]) is not None}


def main():
    with SOURCE.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))
    fix_map_names(rows)
    exact = raw_coordinates()
    shapes = country_shapes()
    needed = {u for row in rows for u in admin_units(row)}
    centres = unit_centres(needed)
    print(f"{len(centres)} of {len(needed)} admin units found in GAUL")

    positions, rejected, counts = [], [], {"E": 0, "C": 0, "G": 0, "units": 0}
    for row in rows:
        shape = event_shape(row, shapes)
        lat, lon = number(row["Latitude"]), number(row["Longitude"])
        placement = None
        if lat is not None and lon is not None:
            outside = distance_outside(shape, lat, lon)
            if row["DisNo."] in exact:
                if outside is None or outside <= EXACT_SUSPECT:
                    placement = "E"
                else:
                    fixed = flipped(shape, lat, lon)
                    if fixed:
                        (lat, lon), placement = fixed, "C"
                    else:
                        rejected.append((row, lat, lon, outside, "EM-DAT"))
            elif outside is not None and outside > GEOCODED_MAX:
                rejected.append((row, lat, lon, outside, "geocoded"))  # a wrong match
            else:
                placement = "G"
        if placement is None:
            centre = admin_centre(admin_units(row), centres)
            if centre:
                lat, lon, n = centre
                placement = str(n)
        if placement is None:
            continue
        counts["units" if placement.isdigit() else placement] += 1
        positions.append((row, lat, lon, placement))

    with OUTPUT.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(["DisNo.", "Latitude", "Longitude", "Placement"])
        for row, lat, lon, placement in positions:
            writer.writerow([row["DisNo."], round(lat, 4), round(lon, 4), placement])

    print(f"{len(positions)} of {len(rows)} events placed ({len(positions) / len(rows):.0%}): "
          f"{counts['E']} EM-DAT coordinates, {counts['C']} EM-DAT coordinates corrected, "
          f"{counts['G']} geocoded, {counts['units']} centres of admin units")
    print(f"{len(rejected)} positions dropped as far outside their country "
          f"(the event then uses its admin units if it has any):")
    for row, lat, lon, outside, kind in sorted(rejected, key=lambda r: -r[3]):
        print(f"  {kind:8} {row['DisNo.']} {row['Country']}: {row['Location'][:40]!r} "
              f"at {lat:.2f}, {lon:.2f} ({outside:.1f} degrees outside)")
    report_outliers(positions, shapes)


def flipped(shape, lat, lon):
    """The point with a flipped sign or swapped latitude and longitude that falls within
    FIX_MAX of the shape, nearest first, or None."""
    candidates = [(lat, -lon), (-lat, lon), (-lat, -lon), (lon, lat)]
    candidates = [(a, o) for a, o in candidates if -90 <= a <= 90 and -180 <= o <= 180]
    best = min(candidates, key=lambda c: shape.distance(Point(c[1], c[0])))
    return best if shape.distance(Point(best[1], best[0])) <= FIX_MAX else None


def report_outliers(positions, shapes):
    """Positions of every kind that still fall far outside their country, by placement."""
    outliers, unknown = {}, set()
    for row, lat, lon, placement in positions:
        kind = "units" if placement.isdigit() else placement
        outside = distance_outside(event_shape(row, shapes), lat, lon)
        if outside is None:
            unknown.add(row["Country_json"])
        elif outside > REPORT_OVER:
            outliers.setdefault(kind, []).append((outside, row, lat, lon))
    print(f"Still more than {REPORT_OVER} degree outside their country's outline "
          f"(countries not on the map: {len(unknown)}):")
    for kind in ("E", "C", "G", "units"):
        found = sorted(outliers.get(kind, []), key=lambda r: -r[0])
        by_country = {}
        for _, row, _, _ in found:
            by_country[row["Country"]] = by_country.get(row["Country"], 0) + 1
        top = ", ".join(f"{c} {n}" for c, n in sorted(by_country.items(), key=lambda x: -x[1])[:8])
        print(f"  {kind}: {len(found)}  ({top})")


if __name__ == "__main__":
    main()
