import { computed, reactive, watch, type ComputedRef } from 'vue'
import type { TreeOption } from 'naive-ui'

// Keep the normal sidebar scroll container. Hidden branches need no DOM or
// tree indexing, and wide branches grow independently as the user opens them.
export function useRedisTreeRows(source: ComputedRef<TreeOption[]>, expanded: () => string[], prefix: string) {
  const batch = 150
  const limits = reactive(new Map<string, number>())
  watch(source, () => limits.clear(), { flush: 'sync' })
  return computed(() => {
    const roots = source.value
    if (!String(roots[0]?.key).startsWith(prefix)) return roots
    const open = new Set(expanded())
    function branch(node: TreeOption): TreeOption {
      if (!node.children?.length) return node
      const id = String(node.key)
      if (!open.has(id)) return { ...node, children: [] }
      const limit = limits.get(id) ?? batch
      const children = node.children.slice(0, limit).map(branch)
      const remaining = node.children.length - limit
      if (remaining > 0) {
        children.push({
          key: 'redisMore::' + id,
          label: '加载更多（剩余 ' + remaining + '）',
          isLeaf: true,
          selectable: false,
          loadMore: () => limits.set(id, limit + batch),
        })
      }
      return { ...node, children }
    }
    return roots.map(branch)
  })
}
