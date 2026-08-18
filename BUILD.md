# Sales Pipeline Review — source

`Sales_Review_App.html` is the deliverable: one self-contained file, no install,
no server. Everything below is the source it is built from.

## Layout

| File | Role |
|---|---|
| `core.js` | Data engine — reads .xlsx in-browser, normalises, aggregates |
| `slides.js` | Slide specs. One model, rendered twice (screen + PowerPoint) |
| `pptx.js` | Writes real OOXML and the ZIP container by hand |
| `ui.js` | Views, presentation mode, settings |
| `app.css` | Styles, matched to the malomatia deck palette |
| `index.html` | Dev shell that loads the parts separately |

## Build

Concatenate the parts into the single file (PowerShell, run from this folder):

```powershell
$css = [IO.File]::ReadAllText("app.css")
$parts = @('core','slides','pptx','ui') | % { [IO.File]::ReadAllText("$_.js") }
$sb = New-Object Text.StringBuilder
[void]$sb.AppendLine('<!doctype html><html lang="en"><head><meta charset="utf-8">')
[void]$sb.AppendLine('<meta name="viewport" content="width=device-width, initial-scale=1">')
[void]$sb.AppendLine('<title>Sales Pipeline Review — malomatia Digital Services</title>')
[void]$sb.AppendLine('<style>'); [void]$sb.AppendLine($css); [void]$sb.AppendLine('</style>')
[void]$sb.AppendLine('</head><body><div id="app"></div>')
foreach ($j in $parts) { [void]$sb.AppendLine('<script>'); [void]$sb.AppendLine($j); [void]$sb.AppendLine('</script>') }
[void]$sb.AppendLine('<script>QBRApp.boot();</script></body></html>')
[IO.File]::WriteAllText("Sales_Review_App.html", $sb.ToString(), (New-Object Text.UTF8Encoding($false)))
```

## Tests

Two suites, both run in the browser. Open them directly, or headless:

```bash
chrome --headless=new --virtual-time-budget=180000 --allow-file-access-from-files \
       --dump-dom "file:///D:/Claude/qbr/test.html"
```

- `test.html` — 86 assertions on the engine, pinned to the figures in
  `Sales_Review_16_Aug.pdf` (206.62M awarded, 650.25M pipeline, the
  Floor/Forecast/Upside/Open split, per-service committed totals and counts).
- `test-app.html` — 80 checks: every view renders, the deck builds, and the
  generated .pptx is re-opened and validated part by part.

`--virtual-time-budget` must be generous; the suites decompress several
workbooks and a short budget dumps the DOM before they finish.

### test-data.js

Base64 copies of real workbooks, used as fixtures. It contains live pipeline
data — delete it if you would rather not keep a second copy, and regenerate
when needed:

```powershell
$q = "C:\Users\khamzeh\OneDrive - Malomatia\Documents\Sales\Pipeline\QBR"
$files = [ordered]@{
  pipeline     = "$q\Pipeline YTD.xlsx"
  awarded      = "$q\Awarded YTD.xlsx"
  accounts     = "$q\Approved_Accounts_Dashboard_Final_Corrected.xlsx"
  lost         = "$q\Lost Deals.xlsx"
  prevPipeline = "$q\Pipeline 09 Aug.xlsx"
  prevAwarded  = "$q\Awarded Report_2026-08-09.xlsx"
}
$sb = New-Object Text.StringBuilder
[void]$sb.AppendLine('window.TESTDATA = {')
foreach ($k in $files.Keys) {
  $b64 = [Convert]::ToBase64String([IO.File]::ReadAllBytes($files[$k]))
  [void]$sb.AppendLine("  '$k': { name: '$([IO.Path]::GetFileName($files[$k]))', b64: '$b64' },")
}
[void]$sb.AppendLine('};')
[IO.File]::WriteAllText("test-data.js", $sb.ToString(), (New-Object Text.UTF8Encoding($false)))
```

## Rules the numbers depend on

Reverse-engineered from the 16 Aug deck and verified against it:

1. Aggregate the **breakdown** columns, never the `Total` columns — `Total Gross`
   / `Total Net` are populated only on the first row of a multi-DU opportunity.
2. An opportunity is `Account Name` + opportunity name. Opportunities with zero
   net are DU placeholder lines, not deals, and are excluded from counts.
3. Service line comes from the `BU` prefix. `46 Strategic Programs` splits on
   `DU`: `4611…` = Customs, `4621…` = Tawasol — the Awarded sheet drops the
   suffix that the Pipeline sheet carries.
4. Pipeline is limited to `Est. Close Date` on or before the configured FY end.
   This filter alone separates 650.25M from the raw 676.45M.
5. H1 = award quarters Q1 + Q2 (configurable).
6. Where a workbook holds several candidate sheets, pick the one with the most
   complete schema — **not** the largest. `Pipeline 09 Aug.xlsx` has a bigger
   "Pipeline Breakdown" sheet with no Floor/Forecast column; choosing by size
   silently reports committed value as zero.
