# New Consultation Page — Implementation TODO

## Database (database.py)
- [x] Add `patients` table (patient_id PK, name, age, gender, phone, created_at)
- [x] Add `patient_id` column to `consultations` table (migration)
- [x] Add helper: `create_patient(...)`
- [x] Add helper: `search_patients(query)`
- [x] Add helper: `get_patient_by_id(patient_id)`
- [x] Add helper: `get_patient_by_phone(phone)`
- [x] Update `create_consultation` to accept `patient_id`

## Backend APIs (server.py)
- [x] `GET /api/patients?query=` — search by name or patient ID
- [x] `POST /api/patients` — create patient (dedupe by phone)
- [x] Update POST /api/consultations to accept & store `patient_id`

## Frontend UI (index.html)
- [x] Replace New Consultation placeholder with real form (search + add new + details)
- [x] Expose `showView` globally for navigation
- [x] Add hidden patient_id field to Dashboard (for consultation save)

## Frontend Logic (app.js)
- [x] Patient search (debounced) → results list → select fills form
- [x] "Add New Patient" toggle (show/hide form)
- [x] Continue button: validate → create patient if new (dedupe) → pre-fill dashboard → navigate
- [x] Include `patient_id` in consultation save payload

## Styles (styles.css)
- [x] Add New Consultation page styles (search, results, form, buttons)

## Verification
- [x] Test search existing patient
- [x] Test add new patient + continue
- [x] Test dedupe by phone
- [x] Test consultation save includes patient_id
</content>
