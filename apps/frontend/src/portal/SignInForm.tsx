import { Eye, EyeOff } from 'lucide-react'
import { type FormEvent, useState } from 'react'
import { Navigate, useLocation } from 'react-router'
import { ApiError } from '../api/client'
import { fieldErrors, messageFor } from '../api/messages'
import { Button } from '../ui/Button'
import { TextField } from '../ui/Field'
import { Problem } from '../ui/states'
import { useMe, usePortal, useSignIn } from './session'

export function SignInForm() {
  const { home, ended } = usePortal()
  const { state } = useLocation() as { state: { from?: string } | null }
  const me = useMe()
  const signIn = useSignIn()
  const [visible, setVisible] = useState(false)

  if (me.data) return <Navigate to={state?.from ?? home} replace />

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (signIn.isPending) return
    const form = new FormData(event.currentTarget)
    signIn.mutate({ email: String(form.get('email')).trim(), password: String(form.get('password')) })
  }

  const fields = fieldErrors(signIn.error)
  const wrong = signIn.error instanceof ApiError && signIn.error.status === 401
  return (
    <form onSubmit={submit} className="space-y-5">
      {ended === 'expired' && !signIn.error && (
        <p role="status" className="rounded-xl bg-blue-wash px-4 py-3 text-blue">
          Your session has ended. Sign in to continue.
        </p>
      )}
      {signIn.error && !Object.keys(fields).length && (
        <Problem>{wrong ? 'Wrong email or password.' : messageFor(signIn.error)}</Problem>
      )}
      {/* Nothing changes under a form that is being sent. */}
      <fieldset disabled={signIn.isPending} className="space-y-5">
        <TextField
          label="Email"
          name="email"
          type="email"
          autoComplete="username"
          required
          placeholder="name@company.com"
          error={fields.email}
        />
        <div className="relative">
          <TextField
            label="Password"
            name="password"
            type={visible ? 'text' : 'password'}
            autoComplete="current-password"
            required
            placeholder="Your password"
            error={fields.password}
            style={{ paddingRight: '3.25rem' }}
          />
          <button
            type="button"
            aria-label={visible ? 'Hide password' : 'Show password'}
            onClick={() => setVisible(!visible)}
            className="absolute top-[33px] right-1 grid size-10 place-items-center rounded-lg text-slate enabled:hover:text-ink disabled:cursor-not-allowed"
          >
            {visible ? <EyeOff aria-hidden className="size-5" /> : <Eye aria-hidden className="size-5" />}
          </button>
        </div>
      </fieldset>
      <Button type="submit" busy={signIn.isPending} className="min-h-12 w-full text-base">
        {signIn.isPending ? 'Signing in' : 'Sign in'}
      </Button>
    </form>
  )
}
