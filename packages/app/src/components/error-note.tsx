import { CancelCircleIcon } from '@hugeicons/core-free-icons'
import { Icon } from '@/components/ui/icon'
import { Alert, AlertDescription } from '@/components/ui/alert'

export function ErrorNote({ message, className }: { message?: string; className?: string }) {
  if (!message) return null
  return <Alert variant="destructive" data-error className={className}><Icon icon={CancelCircleIcon} size={16} /><AlertDescription>{message}</AlertDescription></Alert>
}
