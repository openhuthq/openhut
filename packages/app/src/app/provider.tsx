import type { ReactNode } from 'react'
import { QueryClientProvider } from '@tanstack/react-query'
import { DevPill } from '@/app/dev-pill'
import { ErrorBoundary } from '@/components/error-boundary'
import { Toaster } from '@/components/ui/sonner'
import { client } from '@/db/client'

export function AppProvider({ children }: { children: ReactNode }) {
  return <QueryClientProvider client={client}><ErrorBoundary page>{children}</ErrorBoundary><DevPill /><Toaster /></QueryClientProvider>
}
