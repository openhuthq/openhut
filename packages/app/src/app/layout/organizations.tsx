import { useState } from 'react'
import { PlusSignIcon, Tick02Icon } from '@hugeicons/core-free-icons'
import { Button } from '@/components/ui/button'
import { DialogTitle } from '@/components/ui/dialog'
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Field } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { DialogCard, I } from '@/components/kit'
import { useCloud, useCreateOrganization, type Organization } from '@/lib/cloud'
import { dollars } from '@/lib/credits'
import { formValues } from '@/lib/form'
import { open, useOpen } from '@/lib/router'
import { BASE, sameHut } from '@/lib/base'

const NEW_ORGANIZATION = 'new-organization'

export function OrganizationsMenu() {
  const cloud = useCloud().data
  if (!cloud) return null
  return <>
    <DropdownMenuLabel>Organizations</DropdownMenuLabel>
    {cloud.organizations.map((organization) => <DropdownMenuItem key={organization.id} onClick={() => { if (!here(organization)) location.assign(organization.url) }}>
      <OrganizationMark organization={organization} />
      <span className="min-w-0 flex-1 truncate">{organization.name}</span>
      {here(organization) && <I icon={Tick02Icon} size={16} className="shrink-0 text-ink" />}
    </DropdownMenuItem>)}
    <DropdownMenuItem onClick={() => open(NEW_ORGANIZATION)}><I icon={PlusSignIcon} size={16} />New organization</DropdownMenuItem>
    <DropdownMenuSeparator />
  </>
}

export function NewOrganization() {
  const opened = useOpen() === NEW_ORGANIZATION
  const cloud = useCloud().data
  const create = useCreateOrganization()
  if (!opened || !cloud) return null
  const full = cloud.owned >= cloud.ownLimit
  return <DialogCard onClose={() => open()}>
    <DialogTitle className="m-0 text-[15px]/[22px] font-medium">New organization</DialogTitle>
    <form className="flex flex-col gap-4" onSubmit={(event) => create.mutate(formValues(event)('name').trim())}>
      <Field label="Name" error={create.error?.message}>{(control) => <Input {...control} name="name" autoFocus required maxLength={60} autoComplete="off" placeholder="e.g. Side project" />}</Field>
      <p className="m-0 text-[12.5px]/[18px] text-mute">{full
        ? `You own ${cloud.owned} of ${cloud.ownLimit} organizations, the most you can own.`
        : `It has its own agents, apps, people and computer, and spends from your balance (${dollars(cloud.balance)} left). You own ${cloud.owned} of ${cloud.ownLimit}.`}</p>
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => open()}>Cancel</Button>
        <Button type="submit" variant="primary" disabled={full || create.isPending}>{create.isPending ? 'Creating…' : 'Create organization'}</Button>
      </div>
    </form>
  </DialogCard>
}

function here(organization: Organization): boolean {
  return sameHut({ url: organization.url, here: location.href, base: BASE })
}

function OrganizationMark({ organization }: { organization: Organization }) {
  const [failed, setFailed] = useState(false)
  if (organization.website && !failed) return <img src={`https://t3.gstatic.com/faviconV2?client=SOCIAL&type=FAVICON&fallback_opts=TYPE,SIZE,URL&size=64&url=${encodeURIComponent(organization.website)}`} alt="" onError={() => setFailed(true)} className="size-4 shrink-0 rounded-[4px] object-contain" />
  return <span aria-hidden className="grid size-4 shrink-0 place-items-center rounded-[4px] bg-ink text-[10px] font-semibold text-canvas">{organization.name.slice(0, 1).toUpperCase()}</span>
}
