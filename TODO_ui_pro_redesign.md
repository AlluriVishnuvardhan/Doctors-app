# Pro UI Redesign — Task Tracker (UI REFINEMENT)

Goal: Professional SaaS/EMR desktop UI refinement. UI only. Preserve all functionality & JS IDs.

## Approved Refinements
- [ ] 1. Sidebar: remove "Menu" label; nav icons below collapse toggle (top); equal spacing; push Settings to bottom via flex; no vertical centering.
- [ ] 2. Recorder: reduce black recorder panel (visualizer) height to ~155–165px.
- [ ] 3. Transcript: become primary working area; min-height ~400px; fill remaining vertical space.
- [ ] 4. Patient Information: display as professional READ-ONLY info cards (Patient ID, Patient Name, Age, Gender, Phone). Keep functional IDs for JS.
- [ ] 5. Medical Information: keep all existing sections (Chief Complaint, Symptoms, Duration, Medical History, Clinical Impression, Clinical Summary, Medication). No removals.
- [ ] 6. Action buttons: keep Edit Fields / Export Report / Save Consultation aligned top-right.
- [ ] 7. Dashboard layout: ~65% left / 35% right.
- [ ] 8. Timeline: fixed bottom, height ~56px.
- [ ] 9. Styling: 12px radius, soft shadows, 24px padding, consistent spacing, modern SaaS EMR.
- [ ] 10. JS: ONLY add minimal mirroring for visible Patient ID / Phone display. No backend/DB/API/workflow changes.

## Constraints
- Do NOT modify backend, DB, APIs, AI workflow, recording, transcription, patient workflow, or existing JS IDs/events.
- Preserve: #app-nav, #nav-backdrop, #menu-toggle, nav-item[data-view], __showView, all field IDs.

