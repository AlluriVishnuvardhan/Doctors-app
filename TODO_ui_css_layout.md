# UI/CSS Layout Updates (Approved Plan Tracker)

## Step 1 — Navigation alignment fix
- Ensure top navigation buttons (Dashboard/New Consultation/Consultation History/Patients/Settings) always occupy identical fixed positions.
- Keep nav height fixed and prevent layout shift when switching to Settings.
- Fix any flex/centering behavior differences between views.

## Step 2 — Settings page redesign
- Redesign Settings view to use modern card layout, matching Dashboard style.
- Organize sections into cards: Hospital Information, Consultation Preferences, Report Settings, Preferences, Data Management.
- Style toggles/checkboxes and buttons with consistent spacing and blue medical theme.

## Step 3 — Settings vertical scrolling
- Fix stuck/blocked scroll: only Settings content area should scroll.
- Keep header + navigation fixed.
- Implement overflow-y: auto on the correct content wrapper.

## Step 4 — Dashboard transcript height
- Increase Live Dialogue Transcript scroll area to ~420–500px.
- Ensure only transcript scrolls (not entire left panel/card).

## Step 5 — Equal height cards
- Make Clinical Audio Recorder and Patient Insights Panel maintain perfect equal height alignment.
- If transcript height increases, patient insights scroll region should expand to match.

## Step 6 — Verification checklist
- Dashboard navigation never moves across view switching.
- Settings page scrolls correctly.
- Transcript area larger and scrollable.
- Right panel card height matches left panel card.
- Only UI/CSS changed (no JS/server/Whisper logic changes).

