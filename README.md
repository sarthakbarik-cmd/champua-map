# Champua tahasil map

A single web page (in `docs/`) that shows and prints outline maps of Champua tahasil and its 7 RI circles, from A4 to flex size.

- **Try it here:** `cd docs && python3 -m http.server 8791`, then open http://127.0.0.1:8791
- **Correct an office position:** edit `offices.json` (`"confirmed": true, "lat": 22.0, "lng": 85.6`), then run `python3 tools/build_data.py` (needs `pip install shapely`). Confirmed offices are drawn solid.
- **Sources (28 Dec 2026), saved in `source/`:** boundaries from Odisha 4K GEO (ORSAC); villages in each RI circle from Bhunaksha; village names from Bhulekh. No owner or tenant data.
- 4K GEO has no Bhimpur circle, so circle outlines are made by joining villages as Bhunaksha groups them.
- Some English village names were corrected by hand to match the Odia name: see `NAME` in `tools/build_data.py`.
- For reference only; not a legal boundary.
