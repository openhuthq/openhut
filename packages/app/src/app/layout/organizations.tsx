import { PlusSignIcon, Tick02Icon } from '@hugeicons/core-free-icons'
import { DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { I } from '@/components/kit'
import { orgUrl, useCloud } from '@/lib/cloud'
import { useCloudUrl } from '@/lib/queries/setup'
import { BASE, sameHut } from '@/lib/base'

export function OrganizationsMenu() {
  const cloudUrl = useCloudUrl()
  const cloud = useCloud().data
  if (!cloudUrl || !cloud) return null
  return <>
    <DropdownMenuLabel>Organizations</DropdownMenuLabel>
    {cloud.orgs.map((org) => {
      const url = orgUrl({ cloudUrl, slug: org.slug })
      const here = sameHut({ url, here: location.href, base: BASE })
      return <DropdownMenuItem key={org.slug} onClick={() => { if (!here) location.assign(url) }}>
        <span aria-hidden className="grid size-4 shrink-0 place-items-center rounded-[4px] bg-ink text-[10px] font-semibold text-canvas">{org.name.slice(0, 1).toUpperCase()}</span>
        <span className="min-w-0 flex-1 truncate">{org.name}</span>
        {here && <I icon={Tick02Icon} size={16} className="shrink-0 text-ink" />}
      </DropdownMenuItem>
    })}
    <DropdownMenuItem onClick={() => location.assign(`${cloudUrl}/new`)}><I icon={PlusSignIcon} size={16} />New organization</DropdownMenuItem>
    <DropdownMenuSeparator />
  </>
}
