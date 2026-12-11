/** Below 70 a person should look at the value; from 90 it was plain to read. */
export function levelOf(confidence: number): 'clear' | 'likely' | 'check' {
  if (confidence >= 90) return 'clear'
  return confidence >= 70 ? 'likely' : 'check'
}
