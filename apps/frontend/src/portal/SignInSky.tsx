import { type ReactNode, useRef } from 'react'
import { Paper3D } from '../paper/Paper3D'
import { Logo } from '../ui/Logo'
import { ModeSwitch } from '../ui/ModeSwitch'
import { useTitle } from '../ui/useTitle'
import { SignInForm } from './SignInForm'

type Props = { title: string; claim: string; className?: string; children?: ReactNode }

/** An open sky (the scheme's upload colour) with an invoice that folds itself into a plane, and the form beside it. */
export function SignInSky({ title, claim, className = '', children }: Props) {
  useTitle(title)
  const spot = useRef<HTMLDivElement>(null)
  return (
    <div className={className}>
      <div className="hero grid min-h-dvh grid-rows-[auto_1fr] lg:grid-cols-[1fr_minmax(26rem,32rem)] lg:grid-rows-1">
        <div className="relative flex flex-col overflow-hidden px-5 py-5 sm:px-10 lg:px-12 lg:py-9">
          <Paper3D anchor={spot} className="absolute inset-0" />
          <p className="flex items-center gap-3 font-display text-xl font-extrabold">
            <Logo />
            PaperPilot
          </p>
          <div ref={spot} className="h-48 sm:h-64 lg:h-auto lg:flex-1" />
          <p className="headline max-w-[13ch] text-4xl text-balance sm:text-5xl lg:text-[clamp(3rem,5vw,5.5rem)]">{claim}</p>
        </div>
        <main className="sheet relative flex flex-col justify-center px-5 py-10 sm:px-12">
          <div className="absolute top-4 right-4 sm:top-5 sm:right-5">
            <ModeSwitch />
          </div>
          <div className="mx-auto w-full max-w-sm">
            <h1 className="headline mb-8 text-4xl">{title}</h1>
            <SignInForm />
            {children}
          </div>
        </main>
      </div>
    </div>
  )
}
