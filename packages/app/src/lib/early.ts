declare global { var early: Record<string, Promise<Response | undefined>> | undefined }

// index.html asks for what every page needs while this code loads. Each answer is used once.
export async function asked({ path, method = 'GET' }: { path: string; method?: string }): Promise<Response | undefined> {
  const answer = globalThis.early?.[path]
  delete globalThis.early?.[path]
  const response = method === 'GET' ? await answer : undefined
  if (response && !response.ok) globalThis.early = undefined
  return response
}
