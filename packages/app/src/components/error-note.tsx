import { Alert, AlertDescription } from '@/components/ui/alert'

export function ErrorNote({ message, className }: { message?: string; className?: string }) {
  if (!message) return null
  return <Alert variant="destructive" data-error className={className}><AlertDescription>{message}</AlertDescription></Alert>
}
