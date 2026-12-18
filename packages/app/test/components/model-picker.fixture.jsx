import { useState } from 'react'
import { createRoot } from 'react-dom/client'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { PROVIDERS } from '@openhut/common/models/provider.ts'
import { ModelPicker } from '@/components/model-picker'
import { Dialog } from '@/components/ui/dialog'
import '@fontsource-variable/inter/wght.css'
import '@/index.css'

const client = new QueryClient({ defaultOptions: { queries: { enabled: false } } })
const models = Array.from({ length: 20 }, (_, i) => ({ id: 'm' + i, name: 'Model ' + i, on: true, inputPrice: null, outputPrice: null }))
const providers = PROVIDERS.filter(({ id }) => ['claude', 'codex', 'openai'].includes(id)).map(info => ({ ...info, connected: true, models }))
window.writes = []

function Fixture() {
  const agent = location.search !== '?default'
  const [value, setValue] = useState('codex:m0')
  const [effort, setEffort] = useState('medium')
  const commit = (key, next) => {
    window.writes.push([key, next ?? null])
    setValue(key)
    if (next) setEffort(next)
  }
  return <Dialog size="full" label="Settings" onClose={() => {}}>
    <form onSubmit={event => { event.preventDefault(); window.writes.push('submit') }}>
      <ModelPicker label={agent ? 'Model' : 'Default model'} providers={providers} value={value} onPick={commit}
        effort={agent ? effort : undefined} onEffort={agent ? next => commit(value, next) : undefined} />
    </form>
  </Dialog>
}

createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}><Fixture /></QueryClientProvider>)
