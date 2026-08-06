# Statistics Dashboard Implementation TODO

## Steps

- [x] 1. Understand task & explore repo (index.html, server.py, database.py, app.js, styles)
- [x] 2. Create implementation plan & get approval
- [x] 3. Add Chart.js CDN + statistics CSS/JS links to index.html
- [x] 4. Add "📊 Statistics" nav item between Patients and Settings
- [x] 5. Add statistics-view container HTML (KPIs, charts, AI analytics, activity, insights, empty state)
- [x] 6. Register statistics-view in inline navigation views map
- [x] 7. Create styles_statistics.css (responsive, cards, charts, timeline, empty state)
- [x] 8. Create statistics.js (fetch data, compute metrics, render charts, filters, exports, empty state)
- [x] 8a. Fix escapeHtml function (string concatenation to avoid entity decoding)
- [x] 9. Verify JS syntax (node --check on statistics.js, app.js, scenarios.js — no errors)

## Notes
- Use only existing APIs: GET /api/consultations, GET /api/patients
- No new DB tables
- Chart.js via CDN
- Load analytics only when Statistics page opens
- Destroy & recreate charts on filter change
