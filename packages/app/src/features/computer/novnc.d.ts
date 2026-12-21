declare module '@novnc/novnc' {
  export default class RFB extends EventTarget {
    constructor(target: HTMLElement, url: string | WebSocket, options?: { shared?: boolean })
    viewOnly: boolean
    scaleViewport: boolean
    background: string
    focusOnClick: boolean
    disconnect(): void
    focus(): void
    clipboardPasteFrom(text: string): void
    sendKey(keysym: number, code: string | null, down?: boolean): void
  }
}
