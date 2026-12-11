import { Link } from 'react-router'
import { buttonClass } from './button-class'
import { useTitle } from './useTitle'

export function NotFound({ home }: { home: string }) {
  useTitle('Page not found')
  return (
    <div className="light-table flex min-h-dvh flex-1 flex-col items-center justify-center gap-5 px-5 text-center text-white">
      <h1 className="headline text-5xl">This page does not exist</h1>
      <p className="text-mist">The address may be mistyped, or the page has moved.</p>
      <Link to={home} className={buttonClass('light')}>
        Go to the start page
      </Link>
    </div>
  )
}

/** For errors no page handled, for example code that could not be loaded after an update. */
export function Crashed() {
  useTitle('Something went wrong')
  return (
    <div role="alert" className="light-table flex min-h-dvh flex-col items-center justify-center gap-5 px-5 text-center text-white">
      <h1 className="headline text-5xl">This page could not be shown</h1>
      <p className="text-mist">Reload it. If that does not help, check your connection.</p>
      <button type="button" onClick={() => window.location.reload()} className={buttonClass('light')}>
        Reload
      </button>
    </div>
  )
}
