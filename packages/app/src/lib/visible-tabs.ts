// The strip width already excludes the panel close button and padding.
export function visibleTabs<T extends { id: string }>(tabs: T[], active: string, width: number): T[] {
  if (tabs.length <= 1) return tabs
  if (width < 410) return []
  const capacity = width >= 630 ? 4 : width >= 480 ? 3 : 2
  const shown = tabs.slice(0, capacity)
  const selected = tabs.find(tab => tab.id === active)
  if (selected && !shown.includes(selected)) shown[shown.length - 1] = selected
  return shown
}
