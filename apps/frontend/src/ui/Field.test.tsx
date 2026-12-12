import { render, screen } from '@testing-library/react'
import { expect, test } from 'vitest'
import { SelectField, TextArea, TextField } from './Field'

test('a field shows its example, its hint and its problem, and links them to the box', () => {
  render(
    <>
      <TextField label="Name" placeholder="Northwind Trading" hint="As on the invoice." />
      <TextField label="Email" type="email" error="Enter a whole email address." />
    </>,
  )
  const name = screen.getByLabelText('Name')
  expect(name).toHaveAttribute('placeholder', 'Northwind Trading')
  expect(name).toHaveAccessibleDescription('As on the invoice.')
  expect(name).not.toHaveAttribute('aria-invalid')

  const email = screen.getByLabelText('Email')
  expect(email).toHaveAttribute('aria-invalid', 'true')
  expect(email).toHaveAccessibleDescription('Enter a whole email address.')
  // Email addresses are not corrected as they are typed.
  expect(email).toHaveAttribute('autocapitalize', 'none')
  expect(email).toHaveAttribute('spellcheck', 'false')
  // The problem is marked by an icon too, not by colour alone.
  expect(screen.getByText('Enter a whole email address.').querySelector('svg')).not.toBeNull()
})

test('disabled and read-only fields say so', () => {
  render(
    <>
      <TextField label="Name" disabled defaultValue="Northwind Trading" />
      <TextArea label="Prompt" readOnly defaultValue="Read it." />
      <SelectField label="Country" disabled defaultValue="GB">
        <option value="GB">United Kingdom</option>
      </SelectField>
    </>,
  )
  expect(screen.getByLabelText('Name')).toBeDisabled()
  expect(screen.getByLabelText('Name').className).toContain('disabled:cursor-not-allowed')
  expect(screen.getByText('Name')).toHaveClass('text-slate')
  expect(screen.getByLabelText('Prompt')).toHaveAttribute('readonly')
  expect(screen.getByLabelText('Country')).toBeDisabled()
})
