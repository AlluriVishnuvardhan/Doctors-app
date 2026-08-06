# TODO: Make AI Clinical Assistant Fully Responsive

## Steps
1. [x] Add hamburger button (#menu-toggle) + backdrop (#nav-backdrop) in index.html header
2. [x] Add id="app-nav" to nav element in index.html
3. [x] Add drawer open/close logic in the inline nav script
4. [x] Link styles_responsive.css in index.html <head>
5. [x] Create styles_responsive.css:
   - Desktop (≥1200px): keep layout
   - Laptop (992–1199px): tighten spacing
   - Tablet (768–991px): hamburger drawer, single column dashboard
   - Mobile (<768px): stacked layout, no horizontal scroll, card tables, single-col forms, 44px touch buttons
   - Timeline not fixed on mobile
6. [x] Verify no horizontal scroll + drawer behavior at all breakpoints (CSS review)
7. [x] Confirm recording/upload/AI/consultation flows unaffected (no JS/backend logic touched)
