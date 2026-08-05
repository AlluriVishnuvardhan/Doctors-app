# Patients Module — Implementation TODO

## Database (database.py)
- [x] Add `updated_at` column to `patients` table (migration-safe)
- [x] Add helper: `get_all_patients()`
- [x] Add helper: `update_patient()`
- [x] Add helper: `delete_patient()`
- [x] Add helper: `get_patient_consultation_stats(patient_id)` (total + last visit)
- [x] Add helper: `update_patient_timestamp(patient_id)` (used on consultation save)

## Backend APIs (server.py)
- [x] `GET /api/patients` — return ALL patients when no `q` param (with consultation stats)
- [x] `PUT /api/patients/<patient_id>` — update name/age/gender/phone (ID unchanged)
- [x] `DELETE /api/patients/<patient_id>` — delete only when total_consultations == 0
- [x] Modify `POST /api/consultations` to update patient `updated_at` (Last Visit)

## Frontend UI (index.html)
- [x] Replace `patients-view` placeholder with full Patients page
- [x] Header: "Patients" + subtitle + **+ Add Patient** + sticky search bar
- [x] Patient table: ID, Name, Age, Gender, Phone, Total Consultations, Last Visit, Actions
- [x] View drawer/modal: ID, Name, Age, Gender, Phone, Registered Date, Total, Last Visit + action buttons
- [x] Add/Edit modal form with validation
- [x] Loading spinner + empty state "No patients found."
- [x] Pagination (10-15 per page)

## Frontend logic (app.js)
- [x] Patients module init: fetch all, render table, real-time search
- [x] Add/Edit modal with validation (required, age numeric, phone 10 digits)
- [x] Delete with confirmation + consultation-history block
- [x] View drawer populate
- [x] "View Consultation History" → existing history filtered by patient
- [x] "Start New Consultation" → existing New Consultation auto-selected

## Styles (styles_consultation_history_append.css)
- [x] Patients page styles: table, sticky search, modals/drawer, hover, spinner, empty state, responsive, pagination

## Verification
- [x] JS syntax check (node --check) passed
- [x] Python compile check (py_compile) passed for database.py + server.py
- [x] HTML structure verified (patients view, modals, nav all present)
- [ ] Manual runtime test of CRUD, search, view/start-consultation navigation, delete-block, pagination
