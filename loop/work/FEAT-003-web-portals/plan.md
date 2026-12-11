# Plan FEAT-003 — Client portal and admin portal (frontend)

**Derived from:** spec.md · **Approved by:** Nishant Shedage on 2026-12-11

## Technical approach

Built by a separate agent in its own worktree, against the API contracts in the
FEAT-001 and FEAT-002 plans, then connected to the real API.

- **Libraries (ADR-0011):** TanStack Query for server data, React Router for pages, Motion for animation, Tailwind CSS 4 for styling, Radix for accessible dialogs, menus and tabs, selected Magic UI effects copied in and restyled, react-pdf to draw the real invoice, react-dropzone, Sonner for messages, Lucide icons.
- **Live progress:** TanStack Query asks for the status every second until the invoice is finished.
- **Portals:** `/admin` is loaded as a separate bundle and is not linked anywhere. Hiding it is only tidiness; the API enforces access.
- **nginx:** upload limit raised to fit 10 MB files, and security headers added.

### Design direction

- **Colour, from the PDF:** navy `#0f172a`, teal `#0d9488`, light teal `#99f6e4`, paper `#f6f8fc`, white; violet `#7c3aed`, blue `#2563eb`, green `#16a34a` and rose `#e11d48` only to carry meaning.
- **Type:** one strong grotesque family in the spirit of the PDF's headlines, self-hosted. Monospace only for JSON.
- **The memorable moment, the scan table:** a deep navy stage where the client's own invoice lies under a moving teal light. When the result arrives, each value lifts off the page and lands in the data panel while its confidence fills up. This is where most of the animation budget goes.
- **Everything around it is calm and quick:** a shared highlight that glides between menu items, counting numbers, buttons that turn into their own result, a drop area that reacts to the file, pages that connect list row and detail.
- **Admin portal:** the same language but denser, with the prompt editor and its version history as the centrepiece.

## Data model / contracts

Uses the endpoints listed in the FEAT-001 and FEAT-002 plans. Adds none.

Pages: `/login`, `/`, `/invoices`, `/invoices/:id`, `/admin/login`, `/admin`,
`/admin/organizations`, `/admin/organizations/:id` (users, prompt, invoices), `/admin/activity`.

## New decisions required

- ADR-0011: interface libraries (Medium, judgment call)

## Risks

- Too much animation slows daily work. Movement outside the scan table stays under 300 ms, and the result is never held back once it has arrived.
- The model returns no positions, so values lift from the page as a whole, not from the exact printed spot. Exact highlighting would be a later feature.
- react-pdf is large, so it is loaded only on the invoice page.
