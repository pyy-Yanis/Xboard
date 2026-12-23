import type { TreeOption } from 'naive-ui'

export function redisTree(keys: string[], scope: string, kind: 'key' | 'rkey' = 'key'): TreeOption[] {
  const roots: TreeOption[] = []
  const folders = new Map<string, { node: TreeOption; count: number }>()
  for (const key of keys) {
    let children = roots
    let start = 0
    // Bound nesting for pathological keys. Leaves always retain the complete key.
    for (let depth = 0; depth < 64; depth++) {
      const end = key.indexOf(':', start)
      if (end < 0) break
      const prefix = key.slice(0, end + 1)
      let folder = folders.get(prefix)
      if (!folder) {
        const node = { key: `redisFolder::${scope}::${prefix}`, children: [], isLeaf: false }
        folder = { node, count: 0 }
        folders.set(prefix, folder)
        children.push(node)
      }
      folder.node.label = `${key.slice(start, end) || '(空)'} (${++folder.count})`
      children = folder.node.children!
      start = end + 1
    }
    children.push({ key: `${kind}::${scope}::${encodeURIComponent(key)}`, label: key, isLeaf: true })
  }
  return roots
}
