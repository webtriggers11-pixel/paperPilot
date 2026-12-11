import { useTitle } from '../ui/useTitle'

export function Home() {
  useTitle('Upload')
  return <h1 className="headline px-5 py-10 text-5xl text-white lg:px-12">Drop your next invoice here</h1>
}
