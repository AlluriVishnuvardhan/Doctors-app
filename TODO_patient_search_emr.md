# TODO: EMR-style Patient Search Logic

## Steps
1. [x] Rewrite `search_patients()` in `database.py` with EMR-style ranking
2. [x] Rewrite `getFilteredPatients()` in `app.js` (Patients module) with same logic
3. [x] Verify behavior (search logic implemented in both files; no UI changes)

## Ranking (final approved)
1. Exact Patient ID
2. Prefix Patient ID
3. Exact Phone Number
4. Last 4/5 digits Phone Number
5. Exact Patient Name
6. Starts-with Patient Name
7. Contains Patient Name

## Phone rules
- 10 digits input -> exact phone match
- 4 or 5 digits input -> match last 4/5 digits
- 1-3 or 6-9 digits input -> no phone matching
