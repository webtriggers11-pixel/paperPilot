# PaperPilot design system

What PaperPilot is built from, so every new screen looks like it belongs.
The living version, with the real components and their current colours, is at **/admin/design-system**.
Colours here are generated from `src/index.css`, which is the only source of truth; `src/ui/theme.test.ts` keeps its light and dark sets complete.

## Idea

An invoice is a sheet of paper; PaperPilot flies it. One signature move, the invoice folding into a paper plane while it uploads, and everything else quiet and square: flat colour, cut-paper corners, a split-flap board for totals. Standard controls everywhere, so it works like a tool, not a costume.

## Colour

Code names a **role**, never a hex value (`bg-white`, `text-slate`, `border-line`, `bg-accent`). Changing the scheme or switching to dark remaps every role at once, following common practice: roles are remapped, not inverted; in the dark, raised surfaces are lighter than the page; documents (the invoice scan) stay white.

Three schemes, each light and dark. People choose under their name in the menu; the sun/moon button switches light and dark; "Device" follows the computer.

| Role | Use | Harbour light | Harbour dark | Paper light | Paper dark | Ember light | Ember dark |
|---|---|---|---|---|---|---|---|
| `ground` | Page behind the panels | `#f3f6f6` | `#0b1114` | `#f6f6fb` | `#0e0f1a` | `#f9f6f3` | `#14100e` |
| `white` | Panels, tables, menus, fields | `#fff` | `#121a1f` | `#fff` | `#161727` | `#fff` | `#1d1815` |
| `rail` | Left menu | `#12303a` | `#0a1012` | `#fff` | `#121322` | `#241d19` | `#100c0a` |
| `rail-ink` | Text in the menu | `#e7f3f1` | `#dcebea` | `#1e1b4b` | `#e2e3f5` | `#f6efe9` | `#efe6de` |
| `rail-quiet` | Quiet text in the menu | `#9dbdbd` | `#8aa3a6` | `#5f6280` | `#9496b8` | `#b9ab9f` | `#a39587` |
| `mark` | Chosen menu item | `#1d4c52` | `#133a3b` | `#ecebfe` | `#27255c` | `#45301f` | `#40261a` |
| `mark-ink` | Text of the chosen menu item | `#a7f3e4` | `#7ee8d6` | `#3f37c9` | `#c7c4ff` | `#fdba74` | `#fdba74` |
| `hero` | Upload area, gradient start | `#cfeee7` | `#0f3236` | `#e3e4fb` | `#23215a` | `#fde3cf` | `#3d2315` |
| `hero-2` | Upload area, gradient end | `#e9f6f2` | `#0d2427` | `#f3f1fd` | `#191838` | `#fbf0e6` | `#261811` |
| `hero-ink` | Text on the upload area | `#0b3b3a` | `#e6faf6` | `#23205a` | `#ecebff` | `#4a1d0c` | `#ffeadb` |
| `board` | Board of totals | `#12303a` | `#0d1a1d` | `#1f1d4a` | `#141530` | `#241d19` | `#19130f` |
| `ink` | Body text | `#0f172a` | `#e4ecee` | `#0f172a` | `#e7e7f6` | `#0f172a` | `#f3ebe4` |
| `navy` | Strongest ink: header rules, chosen pills | `#0f172a` | `#e4ecee` | `#0f172a` | `#e7e7f6` | `#0f172a` | `#f3ebe4` |
| `slate` | Quiet text | `#526077` | `#93a7ab` | `#526077` | `#9da0c2` | `#526077` | `#ad9f92` |
| `line` | Borders and dividers | `#cfd8e6` | `#233238` | `#cfd8e6` | `#272943` | `#cfd8e6` | `#352b25` |
| `accent` | The one main button | `#0f766e` | `#2dd4bf` | `#4f46e5` | `#818cf8` | `#c2410c` | `#fb923c` |
| `accent-ink` | Text on the main button | `#fff` | `#042321` | `#fff` | `#12112e` | `#fff` | `#2a1206` |
| `teal` | Ready in charts, logo | `#0d9488` | `#2dd4bf` | `#6366f1` | `#818cf8` | `#0d9488` | `#2dd4bf` |
| `teal-ink` | Links | `#0f766e` | `#5eead4` | `#4338ca` | `#a5b4fc` | `#0f766e` | `#5eead4` |
| `green-ink` | Ready | `#137a39` | `#86efac` | `#137a39` | `#86efac` | `#137a39` | `#86efac` |
| `violet` | Being read | `#7c3aed` | `#c4b5fd` | `#7c3aed` | `#c4b5fd` | `#7c3aed` | `#c4b5fd` |
| `blue` | Checking | `#1d4ed8` | `#a5c6ff` | `#1d4ed8` | `#a5c6ff` | `#1d4ed8` | `#a5c6ff` |
| `rose` | Not read, in charts | `#e11d48` | `#fb7185` | `#e11d48` | `#fb7185` | `#e11d48` | `#fb7185` |
| `rose-ink` | Not read, errors | `#be123c` | `#fda4af` | `#be123c` | `#fda4af` | `#be123c` | `#fda4af` |

Status colours are never the only signal: every status has a word and an icon. Washes (`green-wash`, `violet-wash`, `blue-wash`, `rose-wash`) are their backgrounds.

All text pairs meet WCAG AA (4.5:1) or better; the chart pair teal/rose passes a colour-blindness check on white.

Adding a colour: add it to `@theme`, to `[data-mode='light']` and `[data-mode='dark']`, and to a scheme block if it differs per scheme. The test fails if light and dark disagree.

## Type

| Use | Face | Class |
|---|---|---|
| Page titles, the hero | Anybody 800, 118 % wide | `headline text-3xl sm:text-4xl` |
| Panel titles | B612 bold 18 px | `text-lg font-bold` |
| Body | B612 16 px, line height 1.5 | default |
| Quiet | B612 14 px | `text-sm text-slate` |
| Data | JetBrains Mono 14 px | `font-mono text-sm` |

No all-caps labels, no eyebrows above headings, sentence case everywhere.

## Shape and space

- Corners are square (all radii are 0).
- 1 px `border-line` around panels; `border-navy` under table headers.
- 4 px steps. Panels sit `gap-4 lg:gap-5` apart, content `px-4 sm:px-6` in.
- Dashboards fit the window on screens at least 1024×640 (`fit:` variant, `fill` utility): the page never scrolls, long lists scroll inside their panel. Smaller screens scroll normally.

## Motion

Easing `ease-land` = `cubic-bezier(0.23, 1, 0.32, 1)`. Press and hover 150 ms; UI motion under 300 ms; only `transform` and `opacity`; hover effects only for a fine pointer; reduced motion means no movement at all.

| Animation | Timing | Use |
|---|---|---|
| `animate-rise` | 0.28 s | New status, toast |
| `animate-pop` | 0.16 s | Menus, popovers, from where they opened |
| `animate-fade` | 0.2 s | Dialog backdrop |
| `animate-grow` | 0.6 s | Chart bars, once |
| `animate-hover` | 1.8 s loop | The plane while an invoice is read |
| `animate-breathe` | 2.2 s loop | Loading |
| view transition | 0.26 s | A row's sheet travels to the invoice page; colour changes cross-fade |

One entrance per container, no staggered lists.

## Components (`src/ui`)

| Component | When |
|---|---|
| `Frame` (portal) | The page: menu on the left, content beside it |
| `PageHead` | Title of the page and its one action |
| `Panel` | Any area with a title; its contents scroll inside it |
| `Board`, `BoardLine`, `Flaps` | Totals on the dark board |
| `Button` (`primary`, `quiet`, `danger`), `buttonClass` | Actions; one primary per page |
| `ModeSwitch` | Light or dark |
| `FilterPills` | One of a few filters |
| `Tabs` | Parts of one thing |
| `TextField`, `TextArea`, `SelectField` | Input with label above and problem below |
| `Status` | Invoice status, word plus icon |
| `InvoiceRows`, `InvoiceRow` | Lists of invoices |
| `DayChart` | Invoices per day, with a hidden table for screen readers |
| `Dialog`, `ConfirmDialog` | One question, both answers named |
| `LoadingRows`, `LoadError`, `Problem` | Waiting and errors that say what to do |
| `Monogram`, `Logo`, `BlankInvoice` | Identity |
| `Paper3D` | The folding plane; only on the upload area and sign-in |

## Writing

Plain words for what people see ("Not read", not "FAILED"). Buttons say what happens ("Choose a PDF"). Errors say what went wrong and what to do next.
