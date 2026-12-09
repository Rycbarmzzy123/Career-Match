# Self-hosted basemaps (Job Map)

The `*.pmtiles` files here are not in version control (see `.gitignore`). They are served only through
`/api/map-tiles/<metro>` (byte ranges); visitors' browsers never contact a third-party map server.

## Files (generated 2026-10-26)

| File | Bounding box (W,S,E,N) | Size |
|---|---|---|
| `manchester.pmtiles` | -2.80,53.20,-1.70,53.75 | 110.1 MB |
| `helsinki.pmtiles` | 24.30,59.95,25.55,60.55 | 89.8 MB |
| `rhein-neckar.pmtiles` | 7.95,49.15,8.95,49.80 | 109.0 MB |
| `london.pmtiles` (added 2026-11-12) | -0.56,51.25,0.38,51.73 | 144.3 MB |

All: vector tiles (MVT), zoom 0–15. Builds used:
- Manchester, Helsinki and Rhine-Neckar: Protomaps daily build `https://build.protomaps.com/20261026.pmtiles`.
- London: `https://build.protomaps.com/20261112.pmtiles`, extracted with go-pmtiles 1.31.2 (zip sha256 verified as below).

London place names come from GeoNames cities1000 (zip sha256 `17c26b51…cea37ec`, downloaded 2026-11-12). The London section is merged into `src/data/metro-places-v1.json` without rebuilding the other metros.

## How to regenerate

1. Download `go-pmtiles_1.31.2_Windows_x86_64.zip` from <https://github.com/protomaps/go-pmtiles/releases/tag/v1.31.2>
   and check its sha256 against the release asset digest
   (`a658baa4d7e55020aef6ca17bd9ff9faa1582671266b36f58c52db0ac8e785a1`).
2. Estimate first, then extract:
   ```
   pmtiles extract https://build.protomaps.com/<YYYYMMDD>.pmtiles maps-data/manchester.pmtiles --bbox=-2.80,53.20,-1.70,53.75 --maxzoom=15 --dry-run
   pmtiles extract https://build.protomaps.com/<YYYYMMDD>.pmtiles maps-data/manchester.pmtiles --bbox=-2.80,53.20,-1.70,53.75 --maxzoom=15
   ```
   Repeat for the other two boxes. Keep the boxes identical to `METROS` in `scripts/build-metro-places.ts`.

## Licences and attribution (must stay visible on the map)

- Map data: © OpenStreetMap contributors, Open Database License (ODbL) — <https://www.openstreetmap.org/copyright>.
- Basemap schema/build and style layers: Protomaps (`@protomaps/basemaps`, BSD-3-Clause).
- Fonts: Noto Sans (SIL Open Font License, `public/maps/fonts/OFL.txt`); glyphs and sprites from
  `protomaps/basemaps-assets` at commit `028c18f713baecad011301ff7a69acc39bcc2ae7` (hashes in `public/maps/SOURCE.json`).
- Place names and coordinates: © GeoNames, CC BY 4.0 (`src/data/metro-places-v1.json`, built by `scripts/build-metro-places.ts`).
- Renderer: MapLibre GL JS 6.14.0 (BSD-3-Clause); PMTiles reader 4.5.0 (BSD-3-Clause).
