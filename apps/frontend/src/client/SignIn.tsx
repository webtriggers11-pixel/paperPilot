import { SignInSky } from '../portal/SignInSky'

export function SignIn() {
  return (
    <SignInSky title="Sign in" claim="Invoices, processed automatically.">
      <p className="mt-7 text-slate">No account yet, or forgot your password? Ask your PaperPilot contact.</p>
    </SignInSky>
  )
}
