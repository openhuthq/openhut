import { toastFailed } from '@/lib/toast'

export function copyText(text: string): Promise<boolean> {
  return Promise.resolve()
    .then(() => navigator.clipboard.writeText(text))
    .then(() => true, () => {
      toastFailed('Couldn’t copy', 'Select the text and copy it yourself.')
      return false
    })
}
