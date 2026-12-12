# Tasks FEAT-003 — Client portal and admin portal (frontend)

Dependency-ordered. Check a box only when `bash scripts/verify.sh` ends with
`VERIFY: PASS`. After each checked task: commit (`feat(FEAT-003): ...`) AND
append a LOG.md entry (with `Tags: V1:pass attempts=N`).

T1 to T4 run in a worktree at the same time as FEAT-001 and FEAT-002 (no shared files).

- [x] T1: design tokens, base components, routing, query setup, both sign-ins · files: apps/frontend/** · parallel: yes · covers: AC1, AC9, AC10
- [x] T2: client dashboard, invoice list and upload — depends: T1 · files: apps/frontend/** · parallel: no · covers: AC2, AC3
- [x] T3: scan table, result reveal, fields, line items and JSON — depends: T2 · files: apps/frontend/** · parallel: no · covers: AC4, AC5, AC6, AC7
- [x] T4: admin portal — depends: T1 · files: apps/frontend/** · parallel: no · covers: AC8
- [x] T5: connect to the real API, check in a browser at phone and desktop size — depends: T3, T4, FEAT-002 T3 · files: apps/frontend/** · parallel: no · covers: AC1 to AC10
- [x] T6: richer design after the human's feedback of 2026-12-11: 3D paper scene, dark client dashboard with daily chart, richer admin pages, more motion — depends: T5 · files: apps/frontend/**, apps/backend/app/modules/invoices/router.py · parallel: no · covers: AC2, AC8, AC10
- [x] T7: dashboard structure and own visual language after the human's feedback of 2026-12-12: left menu, panel grid, folding paper plane, split-flap totals, flight-path progress — depends: T6 · files: apps/frontend/** · parallel: no · covers: AC2, AC8, AC10
- [x] T8: dashboards fit the window without page scrolling (long lists scroll inside their panel); three colour schemes (Harbour, Paper, Ember) chosen from the account menu, after the human's feedback of 2026-12-12 — depends: T7 · files: apps/frontend/** · parallel: no · covers: AC2, AC8
- [x] T9: light and dark mode for all three schemes, smoother palettes, a living design system at /admin/design-system and apps/frontend/DESIGN.md, dashboard greeting, every page checked for unwanted scrolling, after the human's feedback of 2026-12-12 — depends: T8 · files: apps/frontend/** · parallel: no · covers: AC2, AC8
- [x] T10: zoom and pan on the PDF preview; the line-item table shows every column the invoice prints, with a full-width view; required fields shown as not on the invoice; admin invoice page for any organization; required invoice fields and line-item columns edited with the prompt, after the human's feedback of 2026-12-12 — depends: T9, FEAT-002 T5, T6, T7 · files: apps/frontend/** · parallel: no · covers: AC5, AC6
- [x] T11: search and date filter on the client and admin invoice lists; lists use the cursor paging, after the human's feedback of 2026-12-12 — depends: T10, FEAT-002 T8 · files: apps/frontend/** · parallel: no
- [x] T12: cost for admins: a cost column in admin invoice lists, cost on the admin invoice page, and a Usage page with tokens, prices, totals and averages per invoice and per page, after the human's feedback of 2026-12-12 — depends: T11, FEAT-002 T9 · files: apps/frontend/** · parallel: no
- [x] T13: a more striking sign-in page for both portals: an orchestrated entrance (the plane flies in right to left once, then settles), stronger button and text contrast in light and dark mode (checked against WCAG AA), and a layout that works on phones, after the human's screenshot of 2026-12-12 — depends: T12 · files: apps/frontend/** · parallel: no
- [x] T14: every input has its states: example placeholders, focus, disabled, read-only, invalid (with an icon, not colour alone), fields locked while a form is sending, email fields without autocorrect, colour roles instead of fixed hex (L-002); shown in the design system — depends: T13 · files: apps/frontend/** · parallel: no
- [x] T15: ask before anything is removed or cannot be undone: removing a filled-in required field, closing a form with typed input; disabling and suspending keep asking; deletes are only ever soft (ADR-0019) — depends: T14 · files: apps/frontend/** · parallel: no
- [x] T16: an Admins page (list, add, disable, enable; your own row cannot be disabled) and, after creating an organization, open it on its Users tab with "Add user" ready (human, 2026-12-12) — depends: FEAT-001 T5 · files: apps/frontend/src/admin/** · parallel: no
