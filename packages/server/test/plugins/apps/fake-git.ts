export const ARTIFACTS = `export default { async fetch(request, { ARTIFACTS }) {
  const url = new URL(request.url)
  const [, name, action, hash] = url.pathname.split('/repos')[1]?.split('/') ?? []
  const { ref, path = '', recursive } = Object.fromEntries(url.searchParams)
  const list = async (repo, hash, at) => (await Promise.all((await repo.readTree(hash)).map(async (file) => {
    const entry = { ...file, path: at + file.name }
    if (file.type === 'tree' && recursive) return [entry, ...await list(repo, file.hash, entry.path + '/')]
    return [file.type === 'tree' ? entry : { ...entry, size: (await repo.readBlob(file.hash)).size ?? 0 }]
  }))).flat()
  const ok = (result) => Response.json({ success: true, result })
  try {
    if (url.pathname.endsWith('/tokens')) {
      const { repo, scope, ttl } = await request.json()
      return ok(await (await ARTIFACTS.get(repo)).createToken(scope, ttl))
    }
    if (request.method === 'DELETE') return ok(await ARTIFACTS.delete(name))
    if (request.method === 'POST') return ok(await ARTIFACTS.create((await request.json()).name))
    if (!name) return ok((await ARTIFACTS.list({ limit: 200 })).repos.map((repo) => ({ name: repo.name, last_push_at: repo.lastPushAt })))
    const repo = await ARTIFACTS.get(name)
    if (action === 'commit') {
      const commit = await repo.readCommit(hash).catch(() => undefined)
      return commit ? ok(commit) : Response.json({ success: false, errors: [{ code: 10200 }] }, { status: 404 })
    }
    if (action === 'refs') return ok({ refs: (await repo.log({ ref: 'main', limit: 1 })).map(({ hash }) => ({ name: 'refs/heads/main', hash })) })
    if (action === 'tree') {
      const { treeHash } = await repo.readCommit(ref)
      const inside = path && (await repo.readTree(treeHash)).find((file) => file.name === path)
      return ok({ entries: await list(repo, path ? inside.hash : treeHash, '') })
    }
    if (action === 'file') return new Response(await repo.readFile({ ref, path }), { headers: { 'content-type': 'application/octet-stream' } })
    return ok(await repo.info())
  } catch (error) {
    return Response.json({ success: false, errors: [{ code: 10200 }] }, { status: error.code === 'NOT_FOUND' ? 404 : 500 })
  }
} }`
