# Patients Module — Total Consultations / Last Visit Fix

## Root Cause
- Stats are computed dynamically from `consultations` (backend already correct).
- But consultations saved from the Dashboard often have an **empty `patient_id`**
  (the doctor did not go through the New Consultation page, so `field-patient-id`
  was blank). The stats query matched only by `patient_id`, so those consultations
  never linked to any patient row → columns appeared empty / 0 / "—".

## Plan
- [ ] database.py: make `get_patient_consultation_stats()` robust by matching a
      patient to consultations via `patient_id` AND/OR `patient_name`
      (case-insensitive, trimmed). This connects Dashboard-saved consultations
      (which carry `patient_name`) to the correct patient.
- [ ] app.js: add `formatLastVisit(value)` helper returning `"Never"` when no
      last visit exists, else the formatted date.
- [ ] app.js: use `formatLastVisit()` for the **Last Visit** column in
      `renderPatients()`.
- [ ] app.js: use `formatLastVisit()` for **Last Consultation Date** in
      `openViewModal()`.
- [ ] Verify no Dashboard / AI / consultation-logic changes.

## Requirements Coverage
1. Total Consultations = dynamic COUNT from consultations per patient ✔
2. Last Visit = latest consultation_date per patient ✔
3. No consultations → "Never" (frontend) ✔
4. No duplicate values stored in patients table (computed on load) ✔
5. Auto-updates when a consultation is saved from Dashboard ✔
6. Existing auto-refresh on navigating to Patients page preserved ✔
