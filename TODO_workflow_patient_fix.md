# Workflow Patient-Identity Fix — TODO

## Goal
Keep patient identity (Patient ID, Name, Age, Gender, Phone) consistent from
New Consultation → Dashboard → Save → History → Patients → Reports.

## Steps
- [ ] 1. app.js: `resetDashboard()` preserves patient demographic fields
      (Name/Age/Gender) — only clears medical + transcript/recording state.
- [ ] 2. app.js: AI fallback path no longer overwrites patient demographics.
- [ ] 3. app.js: `onClickSaveConsultation` always creates a new Consultation ID.
- [ ] 4. app.js: `buildConsultationId()` unique per day (parse max seq).
- [ ] 5. app.js: report payloads include patientId, phone, consultationDate,
      transcript, doctorNotes (= clinical impression + summary).
- [ ] 6. app.js: `loadConsultationIntoDashboard` restores hidden patient-id/phone.
- [ ] 7. app.js: Dashboard Edit Fields keeps patient demographics read-only
      (only AI medical fields editable).
- [ ] 8. report_preview.html: display Patient ID, Phone, Consultation Date,
      Transcript, Doctor Notes.
- [ ] 9. Verify full workflow end-to-end.
