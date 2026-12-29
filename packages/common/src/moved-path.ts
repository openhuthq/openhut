export const movedPath = (path: string): string => path
  .replace(/^\/agents(?=[/?#]|$)/, '/bots')
  .replace(/^\/(?:work|tasks)(?=[?#]|$)/, '/apps')
  .replace(/^(\/settings|\/bots\/[^/?#]+(?:\/setup)?)\/apps(?=[/?#]|$)/, '$1/connections')
  .replace(/([?&]open=)(?:(add-)app|apps)(?=%3A|[:&#]|$)/i, (_, open: string, add?: string) => add ? `${open}add-connection` : `${open}connections`)
