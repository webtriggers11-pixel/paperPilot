import { SignInForm } from '../portal/SignInForm'
import { Logo } from '../ui/Logo'
import { useTitle } from '../ui/useTitle'
import { SampleScan } from './SampleScan'

export function SignIn() {
  useTitle('Sign in')
  return (
    <div className="light-table grid min-h-dvh lg:h-dvh lg:min-h-[640px] grid-rows-[auto_1fr] lg:grid-cols-[1fr_minmax(26rem,34rem)] lg:grid-rows-1">
      <div className="flex flex-col gap-8 overflow-hidden px-5 py-6 text-white sm:px-10 lg:gap-10 lg:px-14 lg:py-10">
        <p className="flex items-center gap-2.5 text-xl font-extrabold tracking-tight">
          <Logo />
          PaperPilot
        </p>
        <div className="flex flex-1 flex-col gap-12 lg:pt-4">
          <p className="relative z-10 headline text-[2.5rem] text-balance max-lg:max-w-[13ch] lg:text-[clamp(3rem,4.9vw,5.25rem)]">
            Invoices, processed automatically.
          </p>
          <div className="hidden lg:block">
            <SampleScan />
          </div>
        </div>
      </div>
      <main className="flex flex-col justify-center rounded-t-[28px] bg-paper px-5 py-10 sm:px-12 lg:rounded-none lg:rounded-l-[28px]">
        <div className="mx-auto w-full max-w-sm">
          <h1 className="relative z-10 headline mb-8 text-4xl">Sign in</h1>
          <SignInForm />
          <p className="mt-8 text-slate">No account yet, or forgot your password? Ask your PaperPilot contact.</p>
        </div>
      </main>
    </div>
  )
}
