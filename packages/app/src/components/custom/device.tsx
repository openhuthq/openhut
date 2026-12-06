export { DEVICE_HUE, DEVICE_ICONS } from '@/lib/computers'

export type Device = { kind: 'mac' | 'iphone' | 'server' | 'browser'; name: string; country?: string; city?: string; os?: string; when?: string }
