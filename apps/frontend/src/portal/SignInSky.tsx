import { type ReactNode, useRef } from 'react'
import { Paper3D } from '../paper/Paper3D'
import { Logo } from '../ui/Logo'
import { ModeSwitch } from '../ui/ModeSwitch'
import { useTitle } from '../ui/useTitle'
import { SignInForm } from './SignInForm'

type Props = { title: string; claim: string; className?: string; children?: ReactNode }

/**
 * An open sky over a chart grid, the form beside it. On arrival an invoice folds itself into a plane, leaves to the right,
 * flies back in from the right edge over the form, loops and settles; its route fades behind it. The picture spans the page for that flight.
 */
export function SignInSky({ title, claim, className = '', children }: Props) {
  useTitle(title)
  const spot = useRef<HTMLDivElement>(null)
  const sky = useRef<HTMLDivElement>(null)
  return (
    <div className={`signin relative isolate ${className}`}>
      <div className="grid min-h-dvh grid-rows-[auto_1fr] lg:grid-cols-[1fr_minmax(26rem,32rem)] lg:grid-rows-1">
        <div ref={sky} className="hero chart relative flex flex-col overflow-hidden px-5 pt-5 pb-7 sm:px-10 sm:pb-10 lg:px-12 lg:py-9">
          <p className="flex items-center gap-3 font-display text-xl font-extrabold">
            <Logo />
            PaperPilot
          </p>
          <div ref={spot} className="h-36 sm:h-56 lg:h-auto lg:flex-1" />
          <p className="headline max-w-[13ch] text-[clamp(1.9rem,9.4vw,3.75rem)] text-balance lg:text-[clamp(3.25rem,5.2vw,5.75rem)]">
            {claim.split(' ').map((word, index, words) => (
              <span key={index} className="inline-block animate-rise" style={{ animationDelay: `${0.15 + index * 0.09}s` }}>
                {word}
                {index < words.length - 1 && '\u00a0'}
              </span>
            ))}
          </p>
        </div>
        <main className="sheet relative flex flex-col justify-center px-5 pt-9 pb-12 sm:px-12 lg:py-10">
          <div className="mx-auto w-full max-w-sm">
            <h1 className="headline mb-8 text-4xl sm:text-5xl">{title}</h1>
            <SignInForm />
            {children}
          </div>
        </main>
      </div>
      <Paper3D anchor={spot} sky={sky} arrive className="absolute inset-0 z-10" />
      <div className="absolute top-4 right-4 z-20 sm:top-5 sm:right-5">
        <ModeSwitch className="bg-white" />
      </div>
    </div>
  )
}
