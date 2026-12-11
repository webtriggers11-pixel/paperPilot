import { SignInForm } from '../portal/SignInForm'
import { Logo } from '../ui/Logo'
import { useTitle } from '../ui/useTitle'

export function AdminSignIn() {
  useTitle('Admin sign in')
  return (
    <div className="light-table grid min-h-dvh content-center justify-items-center gap-8 px-4 py-10 [--lamp:rgb(124_58_237/0.34)]">
      <p className="flex items-center gap-2.5 text-xl font-extrabold tracking-tight text-white">
        <Logo />
        PaperPilot
      </p>
      <main className="w-full max-w-md rounded-md bg-paper px-6 py-9 shadow-2xl sm:px-10">
        <h1 className="headline mb-7 text-4xl">Admin sign in</h1>
        <SignInForm />
      </main>
    </div>
  )
}
