import type { RequiredField } from '../api/types'

/** A field the organization always wants, while it is being edited. `typed` is set once the key is typed by hand. */
export type Draft = RequiredField & { typed?: boolean }

const KEY = /^[a-z][a-z0-9_]{0,59}$/
export const MAX_FIELDS = 60

/** "Supplier GSTIN" becomes supplier_gstin. */
export function keyFor(label: string) {
  const key = label
    .toLowerCase()
    .normalize('NFKD')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 60)
  return /^[a-z]/.test(key) ? key : key ? `field_${key}`.slice(0, 60) : ''
}

/** What is wrong with each row, by index; empty when all can be saved. */
export function problemsOf(fields: Draft[]) {
  const problems: Record<number, string> = {}
  const seen = new Set<string>()
  fields.forEach(({ key, label }, index) => {
    if (!label.trim()) problems[index] = 'Give it a name.'
    else if (!KEY.test(key)) problems[index] = 'The key uses small letters, digits and _ and starts with a letter.'
    else if (seen.has(key)) problems[index] = 'This key is already in the list.'
    seen.add(key)
  })
  return problems
}

/** What is saved: the rows as the API takes them. */
export const saved = (fields: Draft[]): RequiredField[] => fields.map(({ key, label }) => ({ key, label: label.trim() }))

/** Two lists hold the same fields. */
export const same = (a: RequiredField[], b: RequiredField[]) =>
  a.length === b.length && a.every((field, i) => field.key === b[i].key && field.label.trim() === b[i].label)
