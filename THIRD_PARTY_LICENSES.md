# Third-party licenses / Drittanbieter-Lizenzen

astralAPNOE itself is released under [The Unlicense](LICENSE). The bundled libraries keep their own licenses.
All runtime libraries live locally in `vendor/`; nothing is loaded from the network at runtime.

## Runtime (shipped in `vendor/`)

| Library | Version | File(s) | License | Purpose | License text |
|---|---|---|---|---|---|
| [uPlot](https://github.com/leeoniya/uPlot) | 1.6.32 | `vendor/uPlot.iife.min.js`, `vendor/uPlot.min.css` | MIT | time-series charts (canvas) | `vendor/licenses/uPlot-LICENSE.txt` |
| [jsPDF](https://github.com/parallax/jsPDF) | 4.2.1 | `vendor/jspdf.umd.min.js` | MIT | PDF report | `vendor/licenses/jsPDF-LICENSE.txt` |

### Dependencies included in the jsPDF UMD bundle

| Package | License | Note |
|---|---|---|
| fflate | MIT | compression of PDF streams |
| fast-png | MIT | PNG decoding for `addImage` |
| @babel/runtime | MIT | runtime helpers |

The optional jsPDF dependencies `html2canvas`, `canvg` and `dompurify` are **not** bundled and not used; the app calls neither `doc.html()` nor the SVG functions.

Origin: both packages come from the npm registry (`npm pack uplot@1.6.32`, `npm pack jspdf@4.2.1`); the built files from `dist/` were copied unchanged.

## Development only (not shipped)

| Package | License | Purpose |
|---|---|---|
| [Playwright](https://github.com/microsoft/playwright) | Apache-2.0 | generating screenshots (`npm run screenshots`); installed via `npm install` as a devDependency |

The project uses no web fonts, no CDN and no other third-party scripts.
