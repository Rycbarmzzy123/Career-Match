"""One-time public-data preparation. No geocoding service or candidate data; stdlib only."""
import csv
import gzip
import hashlib
import io
import json
import math
import sys
from pathlib import Path
import unicodedata
from urllib.request import Request, urlopen
import zipfile
from datetime import datetime, timezone

ROOT = Path(__file__).resolve().parents[1]
EVIDENCE = ROOT.parent / "evidence/engineering/ENG-009_2026-10-18"
DATA = ROOT / "src/data"
LAND_URL = "https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_110m_land.geojson"
LAND_SHA = "9e0729ee253ca7d7a5c4ae9395fb1902264c5377c52e224d13dd85010e2835d9"
GAZETTEER_URL = "https://download.geonames.org/export/dump/cities15000.zip"
DATE = datetime.now(timezone.utc).isoformat().replace("+00:00", "Z")

# Only observed, country-qualified source labels. Bare aliases are deliberately absent.
PLANS = [
    ("Amsterdam", "NL", ["Amsterdam"], None, ["Amsterdam, Netherlands", "Amsterdam, North Holland, Netherlands"]),
    ("Bangalore", "IN", ["Bangalore", "Bengaluru"], None, ["Bangalore, India"]),
    ("Berlin", "DE", ["Berlin"], None, ["Berlin, Berlin, Germany"]),
    ("Chicago", "US", ["Chicago"], "IL", ["Chicago, US, Illinois", "Chicago, Illinois, United States"]),
    ("Copenhagen", "DK", ["Copenhagen", "København"], None, ["Copenhagen, Denmark"]),
    ("Ferrara", "IT", ["Ferrara"], None, ["Ferrara, Ferrara, Italy"]),
    ("Helsinki", "FI", ["Helsinki"], None, ["Helsinki, Uusimaa, Finland"]),
    ("London", "GB", ["London"], "ENG", ["London, United Kingdom", "London, England, United Kingdom"]),
    ("Madrid", "ES", ["Madrid"], None, ["Madrid, Spain"]),
    ("Milan", "IT", ["Milan", "Milano"], None, ["Milano, Milan, Italy", "Milan, Italy"]),
    ("Munich", "DE", ["Munich", "München"], None, ["Munich, Germany"]),
    ("New York", "US", ["New York City", "New York"], "NY", ["New York, US, New York", "New York, New York, United States"]),
    ("Paris", "FR", ["Paris"], None, ["Paris, Paris, France", "Paris, France"]),
    ("Pau", "FR", ["Pau"], None, ["Pau, Pyrénées-Atlantiques, France"]),
    ("Raleigh", "US", ["Raleigh"], "NC", ["Raleigh, US, North Carolina"]),
    ("Redwood City", "US", ["Redwood City"], "CA", ["Redwood City, US, California"]),
    ("São Paulo", "BR", ["São Paulo", "Sao Paulo"], None, ["São Paulo, São Paulo, Brazil"]),
    ("Singapore", "SG", ["Singapore"], None, ["Singapore, Central, Singapore"]),
    ("Stockholm", "SE", ["Stockholm"], None, ["Stockholm, Sweden"]),
    ("Tokyo", "JP", ["Tokyo", "Tōkyō"], None, ["Tokyo, Japan"]),
    ("Verona", "IT", ["Verona"], None, ["Verona, Verona, Italy"]),
    ("Wuppertal", "DE", ["Wuppertal"], None, ["Wuppertal, North Rhine-Westphalia, Germany"]),
    ("Zurich", "CH", ["Zurich", "Zürich"], None, ["Zürich, Switzerland"]),
]


def fetch(url, limit):
    with urlopen(Request(url, headers={"User-Agent": "CareerMatch-public-map-preparation/ENG009"}), timeout=30) as response:
        body = response.read(limit + 1)
        if len(body) > limit:
            raise ValueError("Public asset exceeds preparation bound")
        return body


def norm(value):
    return " ".join(value.strip().split()).casefold()


def fold(value):
    return norm("".join(c for c in unicodedata.normalize("NFKD", value) if not unicodedata.combining(c)))


def make_svg(land):
    paths = []
    for feature in land["features"]:
        geometry = feature["geometry"]
        if geometry["type"] == "Polygon":
            polygons = [geometry["coordinates"]]
        elif geometry["type"] == "MultiPolygon":
            polygons = geometry["coordinates"]
        else:
            raise ValueError("Unsupported land geometry")
        for polygon in polygons:
            path = []
            for ring in polygon:
                for index, pair in enumerate(ring):
                    lon, lat = pair[:2]
                    if not math.isfinite(lon) or not math.isfinite(lat) or not -180 <= lon <= 180 or not -90 <= lat <= 90:
                        raise ValueError("Out-of-range basemap coordinate")
                    x, y = (lon + 180) * 1000 / 360, (90 - lat) * 500 / 180
                    path.append(f"{'M' if index == 0 else 'L'}{x:.2f},{y:.2f}")
                path.append("Z")
            paths.append('<path d="' + "".join(path) + '"/>')
    return ('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="500" viewBox="0 0 1000 500">'
            '<title>Natural Earth 1:110m land; equirectangular projection</title>'
            '<g fill="#dbe5de" stroke="#a5b9ac" stroke-width=".35" fill-rule="evenodd">'
            + "".join(paths) + '</g></svg>\n').encode("utf8")


def main():
    EVIDENCE.mkdir(parents=True, exist_ok=True)
    source = json.loads((EVIDENCE / "source-check.json").read_text(encoding="utf8"))
    if source["status"] == "unavailable":
        raise ValueError("A failed source check cannot validate registry source evidence")
    land_bytes = fetch(LAND_URL, 1_000_000)
    if hashlib.sha256(land_bytes).hexdigest() != LAND_SHA:
        raise ValueError("Natural Earth bytes differ from the reviewed pin; inspect before adoption")
    land = json.loads(land_bytes)
    svg = make_svg(land)
    gazetteer_bytes = fetch(GAZETTEER_URL, 10_000_000)
    with zipfile.ZipFile(io.BytesIO(gazetteer_bytes)) as archive:
        with archive.open("cities15000.txt") as entry:
            rows = list(csv.reader(io.TextIOWrapper(entry, encoding="utf8"), delimiter="\t"))
    candidates = []
    references = []
    for city, country, names, admin1, accepted in PLANS:
        wanted = set(map(fold, names))
        population_rows = [row for row in rows if len(row) >= 19 and row[6] == "P" and row[8] == country and (admin1 is None or row[10] == admin1)]
        primary = [row for row in population_rows if fold(row[1]) in wanted or fold(row[2]) in wanted]
        matches = primary or [row for row in population_rows if wanted.intersection(map(fold, row[3].split(",")))]
        summary = [{"id": r[0], "name": r[1], "country": r[8], "admin1": r[10], "admin2": r[11], "feature": r[7], "latitude": float(r[4]), "longitude": float(r[5]), "modified": r[18]} for r in matches]
        status = "supported" if len(matches) == 1 else "ambiguous" if matches else "missing"
        method = ("primary-name" if primary else "alternate-name") + "+country" + ("+reviewed-admin1-filter" if admin1 else "")
        candidates.append({"city": city, "country": country, "status": status, "method": method, "candidates": summary})
        if status != "supported":
            continue
        row = matches[0]
        evidence = []
        for label in accepted:
            sample = next((job for job in source["records"] if norm(job["location"] or "") == norm(label)), None)
            if sample:
                evidence.append({"location": sample["location"], "board": sample["board_token"], "job_id": sample["job_id"], "url": sample["source_url"]})
        if not evidence:
            continue
        references.append({"id": row[0], "city": city, "country": country, "admin1": row[10], "admin2": row[11], "gazetteer_name": row[1], "latitude": float(row[4]), "longitude": float(row[5]), "status": "supported", "source_url": "https://www.geonames.org/" + row[0] + "/", "evidence": evidence})
    registry = {"version": "eng009.1", "checked_at": DATE, "source_checked_at": source["checked_at"], "rule": "Exact country-qualified location labels only; bare/missing/ambiguous labels and unmatched parts remain unmapped. Gazetteer points are approximate city references, not workplaces or geometric centroids.", "gazetteer": {"url": GAZETTEER_URL, "sha256": hashlib.sha256(gazetteer_bytes).hexdigest(), "license": "CC BY 4.0", "license_url": "https://download.geonames.org/export/dump/readme.txt"}, "cities": references}
    encoded = (json.dumps(registry, ensure_ascii=False, separators=(",", ":")) + "\n").encode("utf8")
    if len(encoded) > 20 * 1024:
        raise ValueError("Registry exceeds 20 KiB raw budget")
    (DATA / "maps").mkdir(parents=True, exist_ok=True)
    (DATA / "maps/ne-land-110m-9e0729ee.svg").write_bytes(svg)
    (DATA / "city-reference-v1.json").write_bytes(encoded)
    (EVIDENCE / "gazetteer-selection.json").write_text(json.dumps(candidates, ensure_ascii=False, indent=2), encoding="utf8")
    provenance = {"prepared_at": DATE, "source_checked_at": source["checked_at"], "land": {"url": LAND_URL, "sha256": LAND_SHA, "license_url": "https://www.naturalearthdata.com/about/terms-of-use/", "license": "public domain", "features": len(land["features"]), "svg_sha256": hashlib.sha256(svg).hexdigest(), "svg_raw": len(svg), "svg_gzip9": len(gzip.compress(svg, compresslevel=9, mtime=0)), "projection": "x=(longitude+180)*1000/360; y=(90-latitude)*500/180; rounded to .01 SVG unit"}, "gazetteer": registry["gazetteer"], "registry": {"raw": len(encoded), "gzip9": len(gzip.compress(encoded, compresslevel=9, mtime=0)), "supported_cities": len(references)}, "limits": "No full gazetteer or source job descriptions persisted. No candidate data, external per-view geocoding, city-country inference from bare labels, or population-based disambiguation."}
    (EVIDENCE / "asset-provenance.json").write_text(json.dumps(provenance, indent=2), encoding="utf8")
    print(json.dumps({"registry": provenance["registry"], "svg": provenance["land"], "candidate_selection": candidates}, ensure_ascii=True, indent=2))


if __name__ == "__main__":
    if "--show" in sys.argv:
        print(json.dumps({"assets": json.loads((EVIDENCE / "asset-provenance.json").read_text(encoding="utf8")), "candidates": json.loads((EVIDENCE / "gazetteer-selection.json").read_text(encoding="utf8"))}, ensure_ascii=True, indent=2))
    else:
        main()
