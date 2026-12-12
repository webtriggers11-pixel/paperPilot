import { Check, FileUp, Play, Shuffle } from 'lucide-react'
import { type ReactNode, useLayoutEffect, useRef, useState } from 'react'
import type { Day, InvoiceStatus, InvoiceSummary } from '../api/types'
import { InvoiceRow, InvoiceRows } from '../client/InvoiceRow'
import { BlankInvoice } from '../ui/BlankInvoice'
import { Button } from '../ui/Button'
import { buttonClass } from '../ui/button-class'
import { DayChart } from '../ui/DayChart'
import { Dialog } from '../ui/Dialog'
import { SelectField, TextField } from '../ui/Field'
import { FilterPills } from '../ui/FilterPills'
import { Flaps } from '../ui/Flaps'
import { Logo } from '../ui/Logo'
import { ModeSwitch } from '../ui/ModeSwitch'
import { Monogram } from '../ui/Monogram'
import { Board, BoardLine, PageHead, Panel } from '../ui/Panel'
import { LoadingRows, Problem } from '../ui/states'
import { Status } from '../ui/Status'
import { Tabs } from '../ui/Tabs'
import { setMode, setTheme, THEMES, type ThemeId, useTheme } from '../ui/theme'
import { useTitle } from '../ui/useTitle'

/** Every colour role: its name in code (bg-*, text-*, border-*) and what it is for. */
const ROLES: { group: string; roles: [string, string][] }[] = [
  {
    group: 'Surfaces',
    roles: [
      ['ground', 'The page behind the panels'],
      ['white', 'Panels, tables, menus, fields'],
      ['rail', 'The menu on the left'],
      ['hero', 'The upload area and sign-in sky, with hero-2 as its gradient end'],
      ['board', 'The dark board of totals'],
    ],
  },
  {
    group: 'Text and lines',
    roles: [
      ['ink', 'Body text'],
      ['slate', 'Quiet text: hints, dates, captions'],
      ['line', 'Borders and dividers'],
      ['navy', 'The strongest ink: header rules, chosen pills'],
      ['hero-ink', 'Text on the hero'],
      ['rail-ink', 'Text in the menu'],
    ],
  },
  {
    group: 'Action',
    roles: [
      ['accent', 'The one main button on a page'],
      ['accent-ink', 'Text on the main button'],
      ['mark', 'The chosen menu item'],
      ['mark-ink', 'Text of the chosen menu item'],
      ['teal', 'Ready in charts, the logo'],
      ['teal-ink', 'Links'],
    ],
  },
  {
    group: 'Meaning (always with a word or an icon)',
    roles: [
      ['green-ink', 'Ready'],
      ['violet', 'Being read'],
      ['blue', 'Checking'],
      ['rose', 'Not read, in charts'],
      ['rose-ink', 'Not read, errors'],
    ],
  },
]

const STATUSES: InvoiceStatus[] = ['queued', 'checking', 'extracting', 'done', 'failed']
const NOW = Date.now()
const SAMPLE: InvoiceSummary[] = [
  { id: 'sample-1', file_name: 'harbour-november.pdf', file_size: 182_000, page_count: 2, status: 'done', failure_reason: null, created_at: new Date(NOW - 6e5).toISOString(), finished_at: null },
  { id: 'sample-2', file_name: 'office-supplies-q4.pdf', file_size: 940_000, page_count: 5, status: 'extracting', failure_reason: null, created_at: new Date(NOW - 6e4).toISOString(), finished_at: null },
  { id: 'sample-3', file_name: 'scan-0042.pdf', file_size: 2_300_000, page_count: 3, status: 'failed', failure_reason: 'Unreadable', created_at: new Date(NOW - 36e5).toISOString(), finished_at: null },
]
const DAYS: Day[] = Array.from({ length: 14 }, (_, i) => ({
  date: new Date(NOW - (13 - i) * 864e5).toISOString().slice(0, 10),
  done: [2, 4, 3, 0, 1, 5, 6, 4, 2, 0, 3, 7, 5, 4][i],
  failed: [0, 1, 0, 0, 0, 1, 0, 2, 0, 0, 1, 0, 1, 0][i],
}))

const MOTION: [string, string, string][] = [
  ['animate-rise', '0.28 s, ease-land', 'A new status, a toast: rises 8 px and fades in'],
  ['animate-pop', '0.16 s, ease-land', 'Menus and popovers grow from where they were opened'],
  ['animate-fade', '0.2 s, ease-out', 'Dialog backdrops'],
  ['animate-grow', '0.6 s, ease-land', 'Chart bars grow from the baseline, once'],
  ['animate-hover', '1.8 s, alternate', 'The plane on the flight path while an invoice is read'],
  ['animate-breathe', '2.2 s, loop', 'Something is still loading'],
]

export function DesignSystem() {
  useTitle('Design system')
  return (
    <>
      <PageHead title="Design system">
        <p className="max-w-xl text-slate">
          The colours, type, motion and parts PaperPilot is built from. Everything here is the real component, so this page is always up to date.
        </p>
      </PageHead>
      <div className="space-y-5">
        <Schemes />
        <Panel title="Colour roles">
          <p className="mb-4 max-w-3xl text-slate">
            Code uses the role, never a hex value, so a scheme or dark mode changes every page at once. The values below are those in use now.
          </p>
          <div className="grid gap-x-8 gap-y-6 md:grid-cols-2 2xl:grid-cols-4">
            {ROLES.map(({ group, roles }) => (
              <section key={group}>
                <h3 className="mb-2 font-bold">{group}</h3>
                <ul className="divide-y divide-line border-y border-line">
                  {roles.map(([name, use]) => (
                    <Swatch key={name} name={name} use={use} />
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </Panel>
        <div className="grid gap-5 xl:grid-cols-2">
          <Panel title="Type">
            <dl className="divide-y divide-line">
              <Specimen label="Display, Anybody 800 at 118 % width" note="Page titles and the hero only">
                <p className="headline text-4xl">Invoices, read.</p>
              </Specimen>
              <Specimen label="Panel title, B612 bold 18 px">
                <p className="text-lg font-bold">Latest invoices</p>
              </Specimen>
              <Specimen label="Body, B612 16 px, line height 1.5" note="B612 was drawn for Airbus cockpit screens: clear at every size">
                <p>Drop a PDF and PaperPilot reads the supplier, the dates and every line.</p>
              </Specimen>
              <Specimen label="Quiet, B612 14 px in slate">
                <p className="text-sm text-slate">2.3 MB, 3 pages</p>
              </Specimen>
              <Specimen label="Data, JetBrains Mono 14 px">
                <p className="font-mono text-sm">{'{ "total": 1250.00 }'}</p>
              </Specimen>
            </dl>
          </Panel>
          <Panel title="Shape, space and motion">
            <dl className="divide-y divide-line">
              <Specimen label="Corners" note="Square everywhere: paper is cut, not moulded">
                <span className="block size-12 border-2 border-navy" />
              </Specimen>
              <Specimen label="Space" note="4 px steps. Panels sit 16–20 px apart, their contents 16–24 px in">
                <span className="flex items-end gap-1">
                  {[1, 2, 3, 4, 5, 6].map((step) => (
                    <span key={step} className="w-3 bg-teal" style={{ height: step * 8 }} />
                  ))}
                </span>
              </Specimen>
              <Specimen label="Easing" note="cubic-bezier(0.23, 1, 0.32, 1): quick to start, soft to land. Presses and hovers take 150 ms">
                <code className="font-mono text-sm">ease-land</code>
              </Specimen>
            </dl>
            <ul className="mt-2 divide-y divide-line">
              {MOTION.map(([name, timing, use]) => (
                <MotionRow key={name} name={name} timing={timing} use={use} />
              ))}
            </ul>
          </Panel>
        </div>
        <Components />
      </div>
    </>
  )
}

/** Each scheme in light and dark, drawn small. Pressing one uses it. */
function Schemes() {
  const { theme, dark, choice } = useTheme()
  return (
    <Panel title="Colour schemes">
      <ul className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-6">
        {THEMES.flatMap(({ id, name }) =>
          (['light', 'dark'] as const).map((mode) => {
            const current = theme === id && dark === (mode === 'dark') && choice !== 'system'
            return (
              <li key={id + mode}>
                <button
                  type="button"
                  aria-pressed={current}
                  onClick={() => {
                    setTheme(id)
                    setMode(mode)
                  }}
                  className="group w-full text-left"
                >
                  <Miniature theme={id} mode={mode} />
                  <span className="mt-2 flex items-center gap-2 font-bold">
                    {name}, {mode}
                    {current && <Check aria-hidden className="size-4 text-teal-ink" />}
                  </span>
                </button>
              </li>
            )
          }),
        )}
      </ul>
      <p className="mt-4 text-sm text-slate">
        Everyone can switch with the sun and moon button, or under their name at the bottom of the menu, where Device follows the computer's own setting.
      </p>
    </Panel>
  )
}

function Miniature({ theme, mode }: { theme: ThemeId; mode: 'light' | 'dark' }) {
  return (
    <span
      data-theme={theme}
      data-mode={mode}
      className="grid h-36 grid-cols-[2.5rem_1fr] overflow-hidden border border-line bg-ground text-ink transition-transform duration-200 ease-land pointer-fine:group-hover:-translate-y-1"
    >
      <span className="rail flex flex-col gap-1.5 p-1.5">
        <Logo className="size-4" />
        <span className="h-2 bg-mark" />
        <span className="h-2 bg-rail-line" />
      </span>
      <span className="grid grid-cols-[2fr_1fr] grid-rows-2 gap-1.5 p-1.5">
        <span className="hero flex flex-col justify-end gap-1 p-1.5">
          <span className="h-1.5 w-3/4 bg-hero-ink" />
          <span className="h-3 w-10 bg-hero-ink" />
        </span>
        <span className="bg-board p-1.5">
          <span className="block h-1 w-2/3 bg-teal" />
        </span>
        <span className="col-span-2 flex flex-col gap-1 border border-line bg-white p-1.5">
          <span className="h-1.5 w-1/3 bg-ink" />
          <span className="h-1 w-2/3 bg-line" />
          <span className="mt-auto h-3 w-12 bg-accent" />
        </span>
      </span>
    </span>
  )
}

function Swatch({ name, use }: { name: string; use: string }) {
  const chip = useRef<HTMLSpanElement>(null)
  const [value, setValue] = useState('')
  const { key } = useTheme()
  useLayoutEffect(() => {
    if (chip.current) setValue(getComputedStyle(chip.current).getPropertyValue(`--color-${name}`).trim())
  }, [name, key])
  return (
    <li className="flex items-center gap-3 py-2">
      <span ref={chip} className="size-9 shrink-0 border border-line" style={{ background: `var(--color-${name})` }} />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-baseline justify-between gap-x-3">
          <code className="font-mono text-sm font-bold">{name}</code>
          <code className="font-mono text-xs text-slate">{value}</code>
        </span>
        <span className="block text-sm text-slate">{use}</span>
      </span>
    </li>
  )
}

function Specimen({ label, note, children }: { label: string; note?: string; children: ReactNode }) {
  return (
    <div className="grid gap-x-6 gap-y-2 py-4 sm:grid-cols-[13rem_1fr] sm:items-center">
      <dt>
        <span className="block text-sm font-bold">{label}</span>
        {note && <span className="block text-sm text-slate">{note}</span>}
      </dt>
      <dd>{children}</dd>
    </div>
  )
}

function MotionRow({ name, timing, use }: { name: string; timing: string; use: string }) {
  const [run, setRun] = useState(0)
  return (
    <li className="flex items-center gap-4 py-2.5">
      <span className="grid size-10 shrink-0 place-items-center border border-line">
        <span key={run} className={`block size-4 origin-bottom bg-teal ${name}`} />
      </span>
      <span className="min-w-0 flex-1">
        <code className="font-mono text-sm font-bold">{name}</code> <span className="text-sm text-slate">{timing}</span>
        <span className="block text-sm text-slate">{use}</span>
      </span>
      <button type="button" onClick={() => setRun(run + 1)} className="grid size-11 place-items-center border border-line transition-colors hover:bg-ground" aria-label={`Play ${name}`}>
        <Play aria-hidden className="size-4" />
      </button>
    </li>
  )
}

function Components() {
  const [pill, setPill] = useState('all')
  const [tab, setTab] = useState('fields')
  const [total, setTotal] = useState(128)
  const [open, setOpen] = useState(false)
  return (
    <>
      <div className="grid gap-5 xl:grid-cols-2">
        <Panel title="Buttons">
          <dl className="divide-y divide-line">
            <Specimen label="Primary" note="One per page. Its arrow points where it leads">
              <Button>
                <FileUp aria-hidden className="size-5" />
                Choose a PDF
              </Button>
            </Specimen>
            <Specimen label="Quiet" note="Every other action">
              <div className="flex flex-wrap gap-3">
                <Button variant="quiet">Upload another file</Button>
                <Button variant="quiet" busy>
                  Saving
                </Button>
              </div>
            </Specimen>
            <Specimen label="Danger" note="Only for what cannot be undone, and always after a question">
              <Button variant="danger">Delete organization</Button>
            </Specimen>
            <Specimen label="Light or dark">
              <ModeSwitch />
            </Specimen>
            <Specimen label="A link that looks like a button">
              <a href="#top" className={buttonClass('quiet')}>
                Back to the top
              </a>
            </Specimen>
          </dl>
        </Panel>
        <Panel title="Choosing and typing">
          <dl className="divide-y divide-line">
            <Specimen label="Filter" note="A few choices, one at a time. The highlight glides">
              <FilterPills
                label="Show"
                value={pill}
                onChange={setPill}
                options={[
                  { value: 'all', label: 'All' },
                  { value: 'done', label: 'Ready' },
                  { value: 'failed', label: 'Not read' },
                ]}
              />
            </Specimen>
            <Specimen label="Tabs" note="Parts of one thing">
              <Tabs
                label="Example"
                value={tab}
                onChange={setTab}
                tabs={[
                  { value: 'fields', label: 'Fields', content: <p className="pt-3 text-sm text-slate">The values read from the invoice.</p> },
                  { value: 'json', label: 'JSON', content: <p className="pt-3 text-sm text-slate">The same values as data.</p> },
                ]}
              />
            </Specimen>
            <Specimen label="Field" note="The label sits above, the problem below, with an icon">
              <div className="grid gap-3">
                <TextField label="Organization name" placeholder="e.g. Northwind Trading" hint="As printed on its invoices." />
                <TextField label="Email" defaultValue="someone@" error="Enter a whole email address." />
              </div>
            </Specimen>
            <Specimen label="Field states" note="Read-only, disabled, a list; a form being sent locks its fields">
              <div className="grid gap-3">
                <TextField label="Key" readOnly defaultValue="invoice_number" />
                <TextField label="Organization ID" disabled defaultValue="0193f1c2-77d0" />
                <SelectField label="Country" defaultValue="">
                  <option value="" disabled>
                    Choose a country
                  </option>
                  <option value="IN">India</option>
                </SelectField>
              </div>
            </Specimen>
          </dl>
        </Panel>
      </div>
      <div className="mt-5 grid gap-5 xl:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
        <Panel title="Lists and status">
          <InvoiceRows>
            {SAMPLE.map((invoice) => (
              <InvoiceRow key={invoice.id} invoice={invoice} />
            ))}
          </InvoiceRows>
          <div className="mt-5 flex flex-wrap gap-2">
            {STATUSES.map((status) => (
              <Status key={status} status={status} />
            ))}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-4">
            <Monogram id="a" name="Northwind Trading" />
            <Monogram id="b" name="Harbour Freight" />
            <Monogram id="c" name="Atlas Paper" />
            <Monogram id="d" name="Delta Office" />
            <span className="h-14 w-10 overflow-hidden border border-line">
              <BlankInvoice className="h-full" />
            </span>
            <Logo />
          </div>
        </Panel>
        <Board label="Totals" note="Flaps turn over to the new number, digit by digit.">
          <BoardLine>
            <span className="flex flex-1 items-center gap-4 font-bold">
              <Flaps value={total} /> invoices
            </span>
            <button
              type="button"
              onClick={() => setTotal(Math.floor(Math.random() * 999))}
              className="grid size-11 place-items-center border border-line transition-colors hover:bg-white"
              aria-label="Show another number"
            >
              <Shuffle aria-hidden className="size-4" />
            </button>
          </BoardLine>
          <BoardLine>
            <span className="flex items-center gap-4 font-bold text-green-ink">
              <Flaps value={96} /> ready
            </span>
          </BoardLine>
          <BoardLine>
            <span className="flex items-center gap-4 font-bold text-rose-ink">
              <Flaps value={4} /> not read
            </span>
          </BoardLine>
        </Board>
      </div>
      <div className="mt-5 grid gap-5 xl:grid-cols-2">
        <Panel title="Chart">
          <DayChart days={DAYS} />
        </Panel>
        <Panel title="Waiting, problems and dialogs">
          <LoadingRows label="Loading an example" rows={2} />
          <div className="mt-4">
            <Problem>The file is larger than 10 MB. Choose a smaller PDF.</Problem>
          </div>
          <div className="mt-4">
            <Button variant="quiet" onClick={() => setOpen(true)}>
              Open a dialog
            </Button>
          </div>
          <Dialog title="A dialog" open={open} onClose={() => setOpen(false)}>
            <p className="text-slate">Dialogs ask one question and name both answers.</p>
            <div className="mt-6 flex justify-end">
              <Button onClick={() => setOpen(false)}>Close</Button>
            </div>
          </Dialog>
        </Panel>
      </div>
    </>
  )
}
