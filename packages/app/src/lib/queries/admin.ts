import { Admin, Update } from '@openhut/common/admin/admin.ts'
import { request } from '@/lib/api-client'

export function startUpdate(): Promise<Update> {
  return request({ schema: Update, path: '/api/updates', method: 'POST' })
}

export function adminOf() {
  return request({ schema: Admin, path: '/api/admin' }).catch(() => undefined)
}
