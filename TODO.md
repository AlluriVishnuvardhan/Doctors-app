# TODO - Doctors-app UI Improvements

## Step 1: Navigation stability
- [ ] Update `styles.css` to ensure `.app-nav` and `.nav-menu/.nav-item` sizing/alignment never changes across view switches.
- [ ] Ensure no responsive wrap causes desktop alignment jitter.

## Step 2: Settings layout redesign
- [ ] Adjust `index.html` / `styles.css` so Settings sections use dashboard-like cards (radius 12–16px, consistent padding, soft shadow, equal spacing).

## Step 3: Settings scrolling + fixed header/nav
- [ ] Ensure only Settings content scrolls (header/nav fixed; settings page never gets stuck).

## Step 4: Sticky Save/Reset within Settings
- [ ] Make `Save Settings` + `Reset Settings` sticky within Settings scroll area.

## Step 5: Settings synchronization (immediate)
- [ ] In `app.js`, remove hardcoded default hospital/doctor/department values.
- [ ] Implement `applySettingsToUI()` and call it after Save.
- [ ] Update dashboard, consultation details modal, consultation history details UI areas.
- [ ] Update report preview immediately (best-effort without changing report_preview.html).

## Step 6: Live transcript sizing
- [ ] Update `styles.css` so transcript height is ~450–500px.
- [ ] Ensure only transcript scrolls and shows ~15–20 lines before scrolling.

## Step 7: Dashboard card alignment
- [ ] In `styles.css`, ensure recorder card and insights card remain same overall height and aligned.

## Step 8: Verification
- [ ] Manually verify navigation alignment across all pages.
- [ ] Verify Settings scroll and sticky buttons.
- [ ] Verify immediate updates after saving.
- [ ] Verify transcript scroll behavior.
- [ ] Verify both dashboard cards remain equal height.

