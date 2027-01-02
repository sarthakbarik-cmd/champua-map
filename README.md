# Champua tahasil map

A single web page (in `docs/`) that shows and prints outline maps of Champua tahasil and its 7 RI circles, from A4 to flex size.

- **Try it here:** `cd docs && python3 -m http.server 8791`, then open http://127.0.0.1:8791/map.html
- **Correct an office position:** add `"lat": 22.0, "lng": 85.6` to it in `offices.json`, then run `python3 tools/build_data.py` (needs `pip install shapely`).
- **Sources (28 Dec 2026), saved in `source/`:** boundaries, roads, rivers and assembly boundary from Odisha 4K GEO (ORSAC); villages in each RI circle from Bhunaksha; village names from Bhulekh. No owner or tenant data.
- 4K GEO has no Bhimpur circle, so circle outlines are made by joining villages as Bhunaksha groups them.
- Some English village names were corrected by hand to match the Odia name: see `NAME` in `tools/build_data.py`.
- For reference only; not a legal boundary.

## Land Search (Beta)

The map is the second page, `docs/map.html`. Old links still work: `search.html` and map links like `/#area=…` forward to the right page.

`docs/index.html`, the first page of the site, searches land records by khata, plot, owner name or map, for any village in Odisha. The visitor's browser reads Bhulekh and 4K GEO directly; this site stores nothing.

- **Change it:** edit `search/`, then `npm install` (first time) and `npm run build`. This remakes `docs/search.js` and `docs/search.css`; never edit those two by hand. Raise the `?23` numbers in both HTML pages so visitors get the new files.
- **Village names, RI circles and GPs** come from a saved copy (29 Dec 2026) of the Odisha 4K GEO village list, in `docs/villages/`. It is used for "Find a village" and the hints only; the chosen village is checked against Bhulekh's own list, and a hint is left out when the two names differ. To refresh it, replace the two files named at the top of `tools/build_villages.py`, run that script, and raise the `?21` numbers, including the one in `search/find.ts`. Brahmapur tahasil (Ganjam) is not in the list, because its codes there do not follow Bhulekh's.
- **Print to scale** (`search/print.ts`, measuring in `search/shape.ts`): opens from a plot in "On the map" (up to 6 plots of the village can be added), or from a khata with "Print all plots of this khata". Prints at 16 inch (1:3960, first choice) or 32 inch (1:1980) to a mile, on A4 or A3, portrait or landscape. Plots that fit together share a map; others get their own map at the same scale, and a khata print also shows a small guide map (not to scale) and a plot list. Plots touching the chosen ones (within 1 m) are always drawn. Boundary plot details, tenants and side lengths are off until ticked; caste is never printed. The chain bar is 2 inches long: 10 chains at 16 inch, 5 at 32. Letters go from 9.5 down to 7.5 pt to stay on one page, and tenants of a khata are written once ("same as plot N"). Checked against the paper village sheet of Kasira (plots 81 and 302) on 29 Dec 2026.
- `search/lib/` is a copy of the RI portal's search code, so a fix made there must be copied here too.
- **Test without real records:** copy `test/search-stub.js` into `docs/` for a moment and load it from the browser console. It gives made-up owners. Do not publish it.

## Copy of the village maps (docs/plots)

Our own copy of the 4K GEO plot outlines of Champua tahasil, one file per village, because 4K GEO is often slow or down. Plot numbers, outlines, village and GP names only; no owner names. `.github/workflows/plots.yml` refreshes it once a month with `tools/copy_plots.mjs`; a village is replaced only by a complete answer. To refresh by hand: GitHub, Actions, "Refresh the village map copy", Run workflow. Used by the RI workspace (revenue.shopodisha.in).
