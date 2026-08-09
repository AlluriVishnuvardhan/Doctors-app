# TODO — EMR Polish Implementation

## Approved Plan
1. **Reports**: Add Patient ID + Phone Number to report payload and report_preview.html layout.
   - `app.js` `buildDashboardReportPayloadFromConsultation()` → add `patientId`, `patientPhone`.
   - `app.js` `btnExportPdf` payload → add `patientId`, `patientPhone`.
   - `report_preview.html` → add Patient ID / Phone Number fields + populate.
2. **Dashboard edit restore**: `loadConsultationIntoDashboard()` → restore `#field-patient-id` / `#field-patient-phone`.
3. **Consultation History**: Show friendly date/time on history cards (`renderConsultationHistory()`).
4. **UI cleanup**: Replace demo overlay text in `index.html`.

## Do NOT modify
Backend architecture, DB schema, AI workflow, recording logic, existing APIs, consultation workflow.

## Status
- [ ] 1. Reports payload (app.js) — patientId + patientPhone
- [ ] 2. report_preview.html layout + population
- [ ] 3. loadConsultationIntoDashboard restore patient fields
- [ ] 4. renderConsultationHistory friendly date/time
- [ ] 5. index.html demo overlay text
- [ ] 6. Verify all changes
