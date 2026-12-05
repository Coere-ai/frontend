# src/lib/admin/export

The admin metrics report, downloaded as a PDF or spreadsheet.

| Name | What it does |
|---|---|
| `fixtures.ts` | Fixed reader output for the tests. |
| `load.ts` | Reads what an export needs and builds the report. |
| `pdf.ts` | Draws the report as a PDF. |
| `report.ts` | The report model both formats draw. |
| `report.test.ts` | Tests for the report and its formats. |
| `tables.ts` | Every page's figures as report tables. |
| `xlsx.ts` | Writes the report as a spreadsheet. |
