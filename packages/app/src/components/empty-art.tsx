export type EmptyKind = 'webhooks' | 'routines' | 'memory' | 'skills' | 'vault' | 'activity' | 'connections' | 'usage'

export function SceneLoading() {
  return <div role='status' aria-label='Loading' className='flex flex-1 items-center justify-center pb-10'><span className='size-4 rounded-full border-2 border-mid border-t-ink motion-safe:animate-spin' /></div>
}
