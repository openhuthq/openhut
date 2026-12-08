import { useEffect } from 'react'
import { lookOf, photoOf, slackIcon } from '@/components/agent-face'
import { avatarPng } from '@/components/creature'

type Faced = Parameters<typeof slackIcon>[0]

const SIZE = 64

async function iconOf({ agent, dot }: { agent: Faced; dot: boolean }): Promise<string> {
  const png = `data:image/png;base64,${photoOf(agent.face) ? await slackIcon(agent, SIZE) : await avatarPng(lookOf(agent), SIZE, true, true)}`
  if (!dot) return png
  const image = new Image()
  image.src = png
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = SIZE
  canvas.height = SIZE
  const context = canvas.getContext('2d')
  if (!context) return png
  context.drawImage(image, 0, 0, SIZE, SIZE)
  context.beginPath()
  context.arc(SIZE - 13, 13, 12, 0, Math.PI * 2)
  context.fillStyle = '#e5484d'
  context.fill()
  context.lineWidth = 4
  context.strokeStyle = '#ffffff'
  context.stroke()
  return canvas.toDataURL('image/png')
}

export function AgentFavicon({ agent, dot }: { agent: Faced; dot: boolean }) {
  const { id, face, instructions } = agent
  useEffect(() => {
    const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]')
    if (!link) return
    const before = { href: link.href, type: link.type }
    let current = true
    void iconOf({ agent: { id, face, instructions }, dot }).then((href) => {
      if (!current) return
      link.type = 'image/png'
      link.href = href
    })
    return () => {
      current = false
      link.type = before.type
      link.href = before.href
    }
  }, [id, face, instructions, dot])
  return null
}
