"""Place events without coordinates at the centre of their EM-DAT admin units.

    uv run --with shapely python scripts/place_events.py

EM-DAT gives exact coordinates for few events, and the 2024 geocoding of the free-text
Location fails when it lists several provinces, as it mostly does since 2000. But since
2000 EM-DAT also codes the affected provinces or districts in its "Admin Units" column
(GAUL 2015 codes). This script places each event that has no coordinates at the
area-weighted centre of those units.

Reads (local only, not in the repository):
- data/source/emdat_data.csv: the processed EM-DAT export, with its "Admin Units" column.
- data/source/gaul/: EM-DAT's GAUL 2015 GeoPackage, from
  https://files.emdat.be/data/gaul_gpkg_and_license.zip (unzipped). GAUL licence:
  non-commercial use; credit "Boundaries (c) FAO 2015, GAUL".

Writes data/source/admin_unit_centres.csv: DisNo., Latitude, Longitude, Units (how many
units the centre averages), for build_site_data.py to fill in missing coordinates.
"""

import csv
import json
import sqlite3
import struct
from pathlib import Path

import shapely
from shapely import wkb

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "data" / "source" / "emdat_data.csv"
GAUL_DIR = ROOT / "data" / "source" / "gaul"
OUTPUT = ROOT / "data" / "source" / "admin_unit_centres.csv"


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


def centre_and_area(shape):
    """Centroid (lon, lat) and area. Shapes that cross the 180th meridian (Fiji, Kiribati,
    eastern Russia) span almost 360 degrees of longitude in -180..180: move their western
    longitudes east by 360 first, or the centroid lands on the other side of the world."""
    min_x, _, max_x, _ = shape.bounds
    if max_x - min_x > 180:
        shape = shapely.transform(shape, lambda xy: xy + [[360, 0]] * (xy[:, :1] < 0))
    centre = shape.centroid
    return normalise(centre.x), centre.y, shape.area


def find_layers(gpkg):
    """(table, code column, geometry column) for each feature table in the GeoPackage."""
    con = sqlite3.connect(gpkg)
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
    con.close()
    return layers


def unit_centres(needed):
    """{(level, code): (lon, lat, area)} for the needed units, from every GeoPackage found."""
    centres = {}
    for gpkg in sorted(GAUL_DIR.rglob("*.gpkg")):
        con = sqlite3.connect(gpkg)
        for table, level, geom_col in find_layers(gpkg):
            codes = {code for lvl, code in needed if lvl == level}
            if not codes:
                continue
            for code, blob in con.execute(f'SELECT "{level}", "{geom_col}" FROM "{table}"'):
                if code in codes and blob is not None and (level, code) not in centres:
                    shape = gpkg_geometry(blob)
                    if shape.is_empty:
                        continue
                    centres[level, code] = centre_and_area(shape)
        con.close()
    return centres


def has_coordinates(row):
    try:
        float(row["Latitude"]), float(row["Longitude"])
        return True
    except ValueError:
        return False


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


def main():
    with SOURCE.open(encoding="utf-8", newline="") as f:
        rows = list(csv.DictReader(f))

    todo = [(row["DisNo."], admin_units(row)) for row in rows if not has_coordinates(row)]
    todo = [(disno, units) for disno, units in todo if units]
    needed = {unit for _, units in todo for unit in units}
    centres = unit_centres(needed)
    print(f"{len(todo)} events without coordinates have admin units; "
          f"{len(centres)} of their {len(needed)} units found in GAUL")

    placed = 0
    with OUTPUT.open("w", encoding="utf-8", newline="") as f:
        writer = csv.writer(f, lineterminator="\n")
        writer.writerow(["DisNo.", "Latitude", "Longitude", "Units"])
        for disno, units in todo:
            found = [centres[u] for u in units if u in centres]
            total_area = sum(area for _, _, area in found)
            if not found or total_area == 0:
                continue
            # Units on both sides of the 180th meridian: average in 0..360
            across = max(x for x, _, _ in found) - min(x for x, _, _ in found) > 180
            to_avg = shift_east if across else (lambda x: x)
            lon = normalise(sum(to_avg(x) * area for x, _, area in found) / total_area)
            lat = sum(y * area for _, y, area in found) / total_area
            writer.writerow([disno, round(lat, 4), round(lon, 4), len(found)])
            placed += 1
    print(f"{placed} events placed -> {OUTPUT.relative_to(ROOT)}")


if __name__ == "__main__":
    main()
