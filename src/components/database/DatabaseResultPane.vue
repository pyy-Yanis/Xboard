<script setup lang="ts">
import {
  computed,
  h,
  inject,
  nextTick,
  onBeforeUnmount,
  onMounted,
  ref,
  watch,
  type VNode,
} from 'vue'
import { NPagination } from 'naive-ui'
import type { DataTableColumns, DataTableRowKey } from 'naive-ui'
import GridCellEditor from '@/components/GridCellEditor.vue'
import { RESULT_GRID_KEY } from '@/components/database/resultGrid'
import { isNullValue, valuesEqual } from '@/utils/tableEditSql'

const ROW_HEIGHT = 29
const ROW_NUM_WIDTH = 56
const CELL_PAD_X = 8
const FONT_FAMILY = "'Cascadia Code', 'JetBrains Mono', Consolas, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif"

interface GridCol {
  key: string
  width: number
  resizable: boolean
  isRowNum: boolean
  title: unknown
}

const props = defineProps<{
  columns: DataTableColumns<Record<string, unknown>>
  rows: Record<string, unknown>[]
  bulkField?: string
  sourceIndices?: Map<Record<string, unknown>, number>
  rowOffset?: number
  scrollX: number | string
  showTable: boolean
  refreshTick?: number
  emptyText: string
  explainJson?: string | null
  explainView?: 'table' | 'json'
  page: number
  pageSize: number
  itemCount: number
  pageSizes: number[]
  showFooter: boolean
  rowProps?: (row: Record<string, unknown>, index: number) => Record<string, unknown>
}>()

const emit = defineEmits<{
  'update:page': [value: number]
  'update:pageSize': [value: number]
  'column-resize': [resized: number, limited: number, column: { key?: DataTableRowKey }]
  'blank-contextmenu': [event: MouseEvent]
}>()

defineSlots<{
  empty?: () => unknown
  tools?: () => unknown
  header?: () => unknown
  menu?: () => unknown
  footerLeft?: () => unknown
}>()

const grid = inject(RESULT_GRID_KEY, null)

const viewportRef = ref<HTMLElement | null>(null)
const canvasRef = ref<HTMLCanvasElement | null>(null)
const headerTrackRef = ref<HTMLElement | null>(null)

const scrollLeft = ref(0)
const scrollTop = ref(0)
const viewWidth = ref(0)
const viewHeight = ref(0)
const hoverTitle = ref('')
const resizingKey = ref('')
const draggingAxis = ref<'v' | 'h' | ''>('')

// 自定义轻量覆盖滚动条（精确控制滑块最小/最大长度，避免 1000 行时缩成极短小点）
const V_THUMB_MIN = 52
const H_THUMB_MIN = 60
const SCROLL_PAD = 4

const vScrollMetrics = computed(() => {
  const vh = viewHeight.value
  const th = totalHeight.value
  const maxScroll = th - vh
  if (vh <= 0 || maxScroll <= 1) return null
  const track = Math.max(0, vh - SCROLL_PAD * 2 - (hScrollMetrics.value ? 10 : 0))
  if (track <= 0) return null
  const rawLen = (vh / th) * track
  const len = Math.max(V_THUMB_MIN, Math.min(Math.round(track * 0.55), Math.round(rawLen)))
  const travel = Math.max(1, track - len)
  const ratio = Math.min(1, Math.max(0, scrollTop.value / maxScroll))
  return {
    track,
    len,
    offset: Math.round(ratio * travel),
    maxScroll,
    travel,
  }
})

const hScrollMetrics = computed(() => {
  const vw = viewWidth.value
  const tw = totalWidth.value
  const maxScroll = tw - vw
  if (vw <= 0 || maxScroll <= 1) return null
  const track = Math.max(0, vw - SCROLL_PAD * 2 - 10)
  if (track <= 0) return null
  const rawLen = (vw / tw) * track
  const len = Math.max(H_THUMB_MIN, Math.min(Math.round(track * 0.55), Math.round(rawLen)))
  const travel = Math.max(1, track - len)
  const ratio = Math.min(1, Math.max(0, scrollLeft.value / maxScroll))
  return {
    track,
    len,
    offset: Math.round(ratio * travel),
    maxScroll,
    travel,
  }
})

function startThumbDrag(axis: 'v' | 'h', e: MouseEvent) {
  e.preventDefault()
  e.stopPropagation()
  const vp = viewportRef.value
  const m = axis === 'v' ? vScrollMetrics.value : hScrollMetrics.value
  if (!vp || !m) return
  draggingAxis.value = axis
  const startCoord = axis === 'v' ? e.clientY : e.clientX
  const startScroll = axis === 'v' ? vp.scrollTop : vp.scrollLeft
  const scale = m.maxScroll / m.travel
  const onMove = (ev: MouseEvent) => {
    const delta = (axis === 'v' ? ev.clientY : ev.clientX) - startCoord
    const next = Math.max(0, Math.min(m.maxScroll, startScroll + delta * scale))
    if (axis === 'v') vp.scrollTop = next
    else vp.scrollLeft = next
  }
  const onUp = () => {
    draggingAxis.value = ''
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
  }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}

function onTrackClick(axis: 'v' | 'h', e: MouseEvent) {
  const vp = viewportRef.value
  const m = axis === 'v' ? vScrollMetrics.value : hScrollMetrics.value
  if (!vp || !m) return
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const pos = (axis === 'v' ? e.clientY - rect.top : e.clientX - rect.left) - m.len / 2
  const ratio = Math.max(0, Math.min(1, pos / m.travel))
  if (axis === 'v') vp.scrollTop = ratio * m.maxScroll
  else vp.scrollLeft = ratio * m.maxScroll
}

// 解析列定义，拆分固定行号列与可滚动数据列
const parsedCols = computed<GridCol[]>(() =>
  (props.columns as unknown as Array<Record<string, unknown>>).map((c) => {
    const key = String(c.key ?? '')
    const isRowNum = key === '__rownum'
    const w = typeof c.width === 'number' && c.width > 0 ? c.width : isRowNum ? ROW_NUM_WIDTH : 148
    return {
      key,
      width: w,
      resizable: c.resizable !== false && !isRowNum,
      isRowNum,
      title: c.title,
    }
  }),
)

const hasRowNum = computed(() => parsedCols.value[0]?.isRowNum === true)
const rowNumWidth = computed(() => (hasRowNum.value ? parsedCols.value[0].width : 0))
const dataCols = computed(() => (hasRowNum.value ? parsedCols.value.slice(1) : parsedCols.value))

// 前缀和数组：dataColOffsets[i] 为第 i 个数据列相对数据区左侧的 X 偏移
const dataColOffsets = computed(() => {
  const cols = dataCols.value
  const offsets = new Float64Array(cols.length + 1)
  let x = 0
  for (let i = 0; i < cols.length; i++) {
    offsets[i] = x
    x += cols[i].width
  }
  offsets[cols.length] = x
  return offsets
})

const totalDataWidth = computed(() => dataColOffsets.value[dataCols.value.length] ?? 0)
const totalWidth = computed(() => rowNumWidth.value + totalDataWidth.value)
const totalHeight = computed(() => Math.max(1, props.rows.length * ROW_HEIGHT))
const baseOffset = computed(() => props.rowOffset ?? 0)

function HeaderContent({ col }: { col: GridCol }) {
  return typeof col.title === 'function' ? (col.title as () => VNode)() : h('span', String(col.title ?? col.key))
}

// 主题色缓存（跟随浅色/暗色及主题强调色自动更新）
interface CanvasTheme {
  bg: string
  bgAlt: string
  text: string
  textMuted: string
  border: string
  primary: string
  rowSelBg: string
  rowSelNumBg: string
  cellSelBg: string
  cellSelBorder: string
  dirtyBg: string
  dirtySelBg: string
  isDark: boolean
}

let themeCache: CanvasTheme | null = null

function readTheme(): CanvasTheme {
  const root = document.documentElement
  const isDark = root.classList.contains('dark')
  const style = getComputedStyle(root)
  const v = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback
  const primary = v('--xb-primary', '#10b981')
  return {
    bg: v('--xb-surface', isDark ? '#18181c' : '#ffffff'),
    bgAlt: isDark ? '#1c1c21' : '#fcfcfd',
    text: v('--xb-text', isDark ? '#e5e7eb' : '#111111'),
    textMuted: v('--xb-text-muted', isDark ? '#71717a' : '#9ca3af'),
    border: v('--xb-border', isDark ? 'rgba(255,255,255,0.09)' : 'rgba(0,0,0,0.08)'),
    primary,
    rowSelBg: isDark ? 'rgba(16, 185, 129, 0.16)' : 'rgba(16, 185, 129, 0.09)',
    rowSelNumBg: isDark ? 'rgba(16, 185, 129, 0.24)' : 'rgba(16, 185, 129, 0.14)',
    cellSelBg: v('--xb-grid-selected-bg', isDark ? 'rgba(59, 130, 246, 0.26)' : 'rgb(219, 234, 254)'),
    cellSelBorder: v('--xb-grid-selected-border', '#3b82f6'),
    dirtyBg: v('--xb-grid-dirty', isDark ? 'rgba(245, 158, 11, 0.18)' : 'rgba(254, 243, 199, 0.72)'),
    dirtySelBg: v('--xb-grid-selected-dirty', isDark ? 'rgba(245, 158, 11, 0.30)' : 'rgba(253, 230, 138, 0.9)'),
    isDark,
  }
}

// 文本截断缓存：避免重复 measureText，且把长文本先按最大可能字符数截断再精确裁剪
const ELLIPSIS = '…'
function drawClippedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  maxWidth: number,
) {
  if (maxWidth <= 4 || !text) return
  // 先粗截到 maxChars，防止 50KB longtext 触发超长字符串测量
  const roughMax = Math.max(8, Math.ceil(maxWidth / 5.2) + 4)
  let s = text.length > roughMax ? text.slice(0, roughMax) : text
  if (s.indexOf('\n') !== -1 || s.indexOf('\r') !== -1 || s.indexOf('\t') !== -1) {
    s = s.replace(/[\r\n\t]+/g, ' ')
  }
  const truncatedRough = text.length > roughMax
  if (!truncatedRough && ctx.measureText(s).width <= maxWidth) {
    ctx.fillText(s, x, y)
    return
  }
  const ellipsisW = ctx.measureText(ELLIPSIS).width
  const targetW = maxWidth - ellipsisW
  if (targetW <= 0) return
  let lo = 0
  let hi = s.length
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (ctx.measureText(s.slice(0, mid)).width <= targetW) lo = mid
    else hi = mid - 1
  }
  ctx.fillText(lo > 0 ? s.slice(0, lo) + ELLIPSIS : ELLIPSIS, x, y)
}

function findDataColAt(dataX: number): number {
  const offsets = dataColOffsets.value
  const n = dataCols.value.length
  if (n === 0 || dataX < 0 || dataX >= offsets[n]) return -1
  let lo = 0
  let hi = n - 1
  while (lo <= hi) {
    const mid = (lo + hi) >> 1
    if (dataX < offsets[mid]) hi = mid - 1
    else if (dataX >= offsets[mid + 1]) lo = mid + 1
    else return mid
  }
  return -1
}

let rafId = 0
function schedulePaint() {
  if (rafId) return
  rafId = requestAnimationFrame(() => {
    rafId = 0
    paint()
  })
}

function paint() {
  const canvas = canvasRef.value
  const vp = viewportRef.value
  if (!canvas || !vp || !props.showTable) return

  const cssW = vp.clientWidth
  const cssH = vp.clientHeight
  if (cssW <= 0 || cssH <= 0) return

  const dpr = Math.min(3, Math.max(1, window.devicePixelRatio || 1))
  const pixelW = Math.round(cssW * dpr)
  const pixelH = Math.round(cssH * dpr)
  if (canvas.width !== pixelW || canvas.height !== pixelH) {
    canvas.width = pixelW
    canvas.height = pixelH
    canvas.style.width = `${cssW}px`
    canvas.style.height = `${cssH}px`
  }

  const ctx = canvas.getContext('2d')
  if (!ctx) return

  if (!themeCache) themeCache = readTheme()
  const theme = themeCache

  ctx.save()
  ctx.scale(dpr, dpr)

  // 背景
  ctx.fillStyle = theme.bg
  ctx.fillRect(0, 0, cssW, cssH)

  const rows = props.rows
  const rowCount = rows.length
  const sTop = vp.scrollTop
  const sLeft = boundedScrollLeft(vp)
  const rnW = rowNumWidth.value
  const cols = dataCols.value
  const offsets = dataColOffsets.value
  const offsetBase = baseOffset.value

  const startRow = Math.max(0, Math.floor(sTop / ROW_HEIGHT))
  const endRow = Math.min(rowCount - 1, Math.ceil((sTop + cssH) / ROW_HEIGHT))

  // 计算水平可见列范围（二分定位，只画可见的 6~10 列！）
  let startCol = 0
  let endCol = cols.length - 1
  if (cols.length > 0) {
    const visibleRight = sLeft + Math.max(0, cssW - rnW)
    let lo = 0
    let hi = cols.length - 1
    while (lo < hi) {
      const mid = (lo + hi) >> 1
      if (offsets[mid + 1] <= sLeft) lo = mid + 1
      else hi = mid
    }
    startCol = lo
    lo = startCol
    hi = cols.length - 1
    while (lo < hi) {
      const mid = (lo + hi + 1) >> 1
      if (offsets[mid] < visibleRight) lo = mid
      else hi = mid - 1
    }
    endCol = lo
  }

  const sel = grid?.selectedCell.value ?? null
  const edit = grid?.tableEdit.value ?? null
  const editActive = Boolean(grid?.tableEditActive.value && edit)
  const normalFont = `12px ${FONT_FAMILY}`
  const nullFont = `italic 12px ${FONT_FAMILY}`
  const boldNumFont = `600 12px ${FONT_FAMILY}`

  ctx.textBaseline = 'middle'

  // 1) 绘制数据区（裁剪到行号列右侧）
  ctx.save()
  ctx.beginPath()
  ctx.rect(rnW, 0, Math.max(0, cssW - rnW), cssH)
  ctx.clip()

  const contentRight = Math.min(cssW, rnW + totalDataWidth.value - sLeft)
  const contentBottom = Math.min(cssH, rowCount * ROW_HEIGHT - sTop)

  // 行背景 + 脏格/选中格底色 + 文本
  for (let r = startRow; r <= endRow; r++) {
    const y = r * ROW_HEIGHT - sTop
    const globalRow = offsetBase + r
    const row = rows[r]
    const isRowSelected = selectedRows.value.has(globalRow) || sel?.row === globalRow

    if (isRowSelected) {
      ctx.fillStyle = theme.rowSelBg
      ctx.fillRect(rnW, y, Math.max(0, contentRight - rnW), ROW_HEIGHT)
    }

    const sourceIndex = props.sourceIndices?.get(row) ?? globalRow
    const origRow = editActive && edit && sourceIndex < edit.originals.length ? edit.originals[sourceIndex] : null
    const isNewRow = editActive && edit ? sourceIndex >= edit.originals.length : false

    for (let c = startCol; c <= endCol; c++) {
      const col = cols[c]
      const x = rnW + offsets[c] - sLeft
      const w = col.width
      const val = row[col.key]
      const isCellSelected = sel?.row === globalRow && sel?.col === col.key
      const isDirty = editActive && (isNewRow || !valuesEqual(origRow?.[col.key], val))

      if (props.bulkField === col.key && (!selectedRows.value.size || isRowSelected)) {
        ctx.fillStyle = theme.cellSelBg
        ctx.fillRect(x, y, w, ROW_HEIGHT)
      } else if (isCellSelected && isDirty) {
        ctx.fillStyle = theme.dirtySelBg
        ctx.fillRect(x, y, w, ROW_HEIGHT)
      } else if (isCellSelected) {
        ctx.fillStyle = theme.cellSelBg
        ctx.fillRect(x, y, w, ROW_HEIGHT)
      } else if (isDirty) {
        ctx.fillStyle = theme.dirtyBg
        ctx.fillRect(x, y, w, ROW_HEIGHT)
      }

      const nullVal = isNullValue(val)
      if (nullVal) {
        ctx.font = nullFont
        ctx.fillStyle = theme.textMuted
        drawClippedText(ctx, '(Null)', x + CELL_PAD_X, y + ROW_HEIGHT / 2 + 0.5, w - CELL_PAD_X * 2)
      } else {
        ctx.font = normalFont
        ctx.fillStyle = theme.text
        drawClippedText(ctx, String(val ?? ''), x + CELL_PAD_X, y + ROW_HEIGHT / 2 + 0.5, w - CELL_PAD_X * 2)
      }

      if (isCellSelected) {
        ctx.strokeStyle = theme.cellSelBorder
        ctx.lineWidth = 2
        ctx.strokeRect(x + 1, y + 1, Math.max(0, w - 2), ROW_HEIGHT - 2)
      }
    }
  }

  // 数据区网格线（单次 stroke 批处理，极快）
  if (startRow <= endRow && cols.length > 0) {
    ctx.beginPath()
    ctx.strokeStyle = theme.border
    ctx.lineWidth = 1
    for (let r = startRow; r <= endRow; r++) {
      const y = Math.floor((r + 1) * ROW_HEIGHT - sTop) - 0.5
      ctx.moveTo(rnW, y)
      ctx.lineTo(contentRight, y)
    }
    for (let c = startCol; c <= endCol; c++) {
      const x = Math.floor(rnW + offsets[c + 1] - sLeft) - 0.5
      ctx.moveTo(x, 0)
      ctx.lineTo(x, contentBottom)
    }
    ctx.stroke()
  }
  ctx.restore()

  // 2) 绘制固定在左侧的 # 行号列（横向滚动时始终吸顶左侧！）
  if (hasRowNum.value && rnW > 0) {
    ctx.fillStyle = theme.bg
    ctx.fillRect(0, 0, rnW, cssH)

    ctx.textAlign = 'center'
    for (let r = startRow; r <= endRow; r++) {
      const y = r * ROW_HEIGHT - sTop
      const globalRow = offsetBase + r
      const isRowSelected = selectedRows.value.has(globalRow) || sel?.row === globalRow
      if (isRowSelected) {
        ctx.fillStyle = theme.rowSelNumBg
        ctx.fillRect(0, y, rnW, ROW_HEIGHT)
        ctx.font = boldNumFont
        ctx.fillStyle = theme.primary
      } else {
        ctx.font = normalFont
        ctx.fillStyle = theme.textMuted
      }
      ctx.fillText(String(globalRow + 1), rnW / 2, y + ROW_HEIGHT / 2 + 0.5)
    }
    ctx.textAlign = 'left'

    // 行号列底线 + 右边界线
    ctx.beginPath()
    ctx.strokeStyle = theme.border
    ctx.lineWidth = 1
    for (let r = startRow; r <= endRow; r++) {
      const y = Math.floor((r + 1) * ROW_HEIGHT - sTop) - 0.5
      ctx.moveTo(0, y)
      ctx.lineTo(rnW, y)
    }
    const rightX = Math.floor(rnW) - 0.5
    ctx.moveTo(rightX, 0)
    ctx.lineTo(rightX, contentBottom)
    ctx.stroke()
  }

  ctx.restore()
}

// WebKit 在触控板滑到边缘时可能报告越界偏移，表头和画布共用实际滚动范围。
function boundedScrollLeft(vp: HTMLElement) {
  return Math.max(0, Math.min(vp.scrollLeft, vp.scrollWidth - vp.clientWidth))
}

// 滚动同步（原生滚动条直接驱动，无虚拟滚动条开销）
function onViewportScroll() {
  const vp = viewportRef.value
  if (!vp) return
  scrollLeft.value = boundedScrollLeft(vp)
  scrollTop.value = vp.scrollTop
  if (headerTrackRef.value) {
    headerTrackRef.value.style.transform = `translate3d(${-scrollLeft.value}px, 0, 0)`
  }
  schedulePaint()
}

// 坐标命中测试
function hitTestCell(e: MouseEvent): { localRow: number; globalRow: number; colKey: string } | null {
  const vp = viewportRef.value
  if (!vp) return null
  const rect = vp.getBoundingClientRect()
  const x = e.clientX - rect.left
  const y = e.clientY - rect.top
  // 点击在滚动条上时忽略
  if (x >= vp.clientWidth || y >= vp.clientHeight) return null
  const localRow = Math.floor((y + vp.scrollTop) / ROW_HEIGHT)
  if (localRow < 0 || localRow >= props.rows.length) return null
  const globalRow = baseOffset.value + localRow
  const rnW = rowNumWidth.value
  if (x < rnW) {
    return { localRow, globalRow, colKey: '' }
  }
  const colIdx = findDataColAt(x - rnW + boundedScrollLeft(vp))
  if (colIdx < 0) return null
  return { localRow, globalRow, colKey: dataCols.value[colIdx].key }
}

const selectedRows = grid?.selectedRows ?? ref(new Set<number>())
let anchor: number | null = null

function clearRows() {
  selectedRows.value.clear()
  anchor = null
}

watch(() => [props.rows, props.page, props.rowOffset], () => { anchor = null })
watch(() => grid?.selectedCell.value, cell => {
  if (!cell || cell.col) {
    clearRows()
    anchor = cell?.row ?? null
  }
})

function togglePage() {
  if (!grid) return
  if (grid.editingCell.value) grid.commitCellEdit()
  const all = selectedRows.value.size === props.rows.length
  clearRows()
  if (!all) {
    selectedRows.value = new Set(props.rows.map((_, i) => baseOffset.value + i))
    anchor = baseOffset.value
  }
  grid.selectedCell.value = anchor === null ? null : { row: anchor, col: '' }
}

function onViewportClick(e: MouseEvent) {
  onViewportScroll()
  const hit = hitTestCell(e)
  if (!hit || !grid) return
  if (hit.colKey && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
    clearRows()
    anchor = hit.globalRow
    grid.startCellEdit(hit.globalRow, hit.colKey)
  } else {
    if (grid.editingCell.value) grid.commitCellEdit()
    // 行号只选中整行，不聚焦首列或触发横向滚动。
    const row = hit.globalRow
    const rows = selectedRows.value
    if (e.shiftKey && anchor !== null) {
      if (!e.ctrlKey && !e.metaKey) rows.clear()
      for (let i = Math.min(anchor, row); i <= Math.max(anchor, row); i++) rows.add(i)
    } else {
      if (rows.has(row)) rows.delete(row)
      else rows.add(row)
      anchor = row
    }
    grid.selectedCell.value = rows.size ? { row: rows.has(row) ? row : [...rows][0], col: '' } : null
  }
}

function onViewportContextMenu(e: MouseEvent) {
  const hit = hitTestCell(e)
  if (!hit) {
    emit('blank-contextmenu', e)
    return
  }
  if (grid) {
    grid.openResultRowMenu(e, hit.globalRow, hit.colKey || undefined)
  }
}

let lastHoverKey = ''
function onViewportMouseMove(e: MouseEvent) {
  const hit = hitTestCell(e)
  if (!hit || !hit.colKey) {
    if (lastHoverKey) {
      lastHoverKey = ''
      hoverTitle.value = ''
    }
    return
  }
  const k = `${hit.localRow}:${hit.colKey}`
  if (k === lastHoverKey) return
  lastHoverKey = k
  const val = props.rows[hit.localRow]?.[hit.colKey]
  if (isNullValue(val)) {
    hoverTitle.value = '(Null)'
  } else {
    const s = String(val ?? '')
    hoverTitle.value = s.length > 240 ? `${s.slice(0, 240)}…` : s
  }
}

function onViewportMouseLeave() {
  lastHoverKey = ''
  hoverTitle.value = ''
}

// 内联编辑器定位（仅编辑那 1 个单元格时挂载 DOM）
const editingOverlay = computed(() => {
  const editing = grid?.editingCell.value
  if (!editing || !props.showTable) return null
  const localRow = editing.row - baseOffset.value
  if (localRow < 0 || localRow >= props.rows.length) return null
  const colIdx = dataCols.value.findIndex((c) => c.key === editing.col)
  if (colIdx < 0) return null
  const col = dataCols.value[colIdx]
  const left = rowNumWidth.value + dataColOffsets.value[colIdx] - scrollLeft.value
  const top = localRow * ROW_HEIGHT - scrollTop.value
  if (
    top + ROW_HEIGHT < 0 ||
    top > viewHeight.value ||
    left + col.width < rowNumWidth.value ||
    left > viewWidth.value
  ) {
    return null
  }
  return {
    rowIndex: editing.row,
    col: editing.col,
    style: {
      left: `${left}px`,
      top: `${top}px`,
      width: `${col.width}px`,
      height: `${ROW_HEIGHT}px`,
    },
  }
})

// 列宽拖拽调整
function startColResize(col: GridCol, e: MouseEvent) {
  e.preventDefault()
  e.stopPropagation()
  const startX = e.clientX
  const startW = col.width
  resizingKey.value = col.key
  const onMove = (ev: MouseEvent) => {
    const nextW = Math.max(48, Math.round(startW + (ev.clientX - startX)))
    emit('column-resize', nextW, nextW, { key: col.key })
  }
  const onUp = () => {
    resizingKey.value = ''
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
  }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}

// 监听视口尺寸与主题变更
let resizeObs: ResizeObserver | null = null
let themeObs: MutationObserver | null = null

function syncViewportSize() {
  const vp = viewportRef.value
  if (!vp) return
  viewWidth.value = vp.clientWidth
  viewHeight.value = vp.clientHeight
  onViewportScroll()
}

// 切换查询或重新执行时，v-if 会替换滚动容器。画布、表头和编辑框必须读同一个视口。
watch(viewportRef, (vp, previous) => {
  if (previous) resizeObs?.unobserve(previous)
  if (!vp) return
  resizeObs ??= new ResizeObserver(syncViewportSize)
  resizeObs.observe(vp)
  syncViewportSize()
}, { flush: 'post' })

onMounted(() => {
  themeCache = readTheme()
  themeObs = new MutationObserver(() => {
    themeCache = readTheme()
    schedulePaint()
  })
  themeObs.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'style'],
  })
})

onBeforeUnmount(() => {
  if (rafId) {
    cancelAnimationFrame(rafId)
    rafId = 0
  }
  resizeObs?.disconnect()
  themeObs?.disconnect()
})

watch(
  () => [
    selectedRows.value.size,
    props.showTable,
    props.bulkField,
    props.sourceIndices,
    props.rows,
    props.rowOffset,
    parsedCols.value,
    grid?.selectedCell.value,
    grid?.editingCell.value,
    grid?.editDraft.value,
    grid?.tableEdit.value,
    grid?.tableEditActive.value,
  ],
  () => {
    nextTick(syncViewportSize)
  },
)

// 在刷新完成后播放，即使请求在一帧内结束也有反馈。
watch(() => props.refreshTick, (_, __, onCleanup) => {
  const canvas = canvasRef.value
  if (!canvas || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return
  const fade = canvas.animate([{ opacity: 0.48 }, { opacity: 1 }], {
    duration: 320,
    easing: 'ease-out',
  })
  onCleanup(() => fade.cancel())
}, { flush: 'post' })

// 切换页码时自动滚回顶部
watch(
  () => props.page,
  () => {
    if (viewportRef.value) {
      viewportRef.value.scrollTop = 0
      scrollTop.value = 0
    }
    schedulePaint()
  },
)

// 键盘切换选中单元格时自动滚动至可视区域
watch(
  () => grid?.selectedCell.value,
  (sel) => {
    const vp = viewportRef.value
    if (!sel || !vp || !props.showTable) return
    const localRow = sel.row - baseOffset.value
    if (localRow >= 0 && localRow < props.rows.length) {
      const top = localRow * ROW_HEIGHT
      const bottom = top + ROW_HEIGHT
      if (top < vp.scrollTop) vp.scrollTop = top
      else if (bottom > vp.scrollTop + vp.clientHeight) vp.scrollTop = bottom - vp.clientHeight
    }
    const colIdx = dataCols.value.findIndex((c) => c.key === sel.col)
    if (colIdx >= 0) {
      const left = dataColOffsets.value[colIdx]
      const right = dataColOffsets.value[colIdx + 1]
      const dataViewW = Math.max(0, vp.clientWidth - rowNumWidth.value)
      if (left < vp.scrollLeft) vp.scrollLeft = left
      else if (right > vp.scrollLeft + dataViewW) vp.scrollLeft = right - dataViewW
    }
    onViewportScroll()
  },
)
</script>

<template>
  <div class="result-pane">
    <slot name="header" />
    <slot name="tools" />
    <div class="result-body" @contextmenu="emit('blank-contextmenu', $event)">
      <pre v-if="explainView === 'json' && explainJson" class="explain-json">{{ explainJson }}</pre>

      <div v-else-if="showTable" class="cg-root">
        <!-- 吸顶表头：固定左侧 # 列 + 随 scrollLeft 平移的数据列头 -->
        <div class="cg-header-bar">
          <div
            v-if="hasRowNum"
            class="cg-th cg-th-rownum"
            :style="{ width: `${rowNumWidth}px` }"
          >
            <input type="checkbox" title="全选本页 · 点击行号多选 · Shift 连选"
              :checked="rows.length > 0 && selectedRows.size === rows.length"
              :indeterminate="selectedRows.size > 0 && selectedRows.size < rows.length"
              @change="togglePage" />
            {{ selectedRows.size || '#' }}
          </div>
          <div class="cg-header-clip">
            <div
              ref="headerTrackRef"
              class="cg-header-track"
              :style="{ width: `${totalDataWidth}px` }"
            >
              <div
                v-for="col in dataCols"
                :key="col.key"
                class="cg-th"
                :class="{ 'bulk-selected': bulkField === col.key }"
                :style="{ width: `${col.width}px` }"
              >
                <div class="cg-th-inner">
                  <HeaderContent :col="col" />
                </div>
                <div
                  v-if="col.resizable"
                  class="cg-col-resizer"
                  :class="{ active: resizingKey === col.key }"
                  @mousedown="startColResize(col, $event)"
                />
              </div>
            </div>
          </div>
        </div>

        <!-- Canvas 主体 + 原生滚动视口 + 浮动编辑器 -->
        <div class="cg-body-stage">
          <canvas ref="canvasRef" class="cg-canvas" />
          <div
            ref="viewportRef"
            class="cg-viewport"
            :title="hoverTitle"
            @scroll.passive="onViewportScroll"
            @click="onViewportClick"
            @contextmenu.stop="onViewportContextMenu"
            @mousemove="onViewportMouseMove"
            @mouseleave="onViewportMouseLeave"
          >
            <div
              class="cg-spacer"
              :style="{ width: `${totalWidth}px`, height: `${totalHeight}px` }"
            />
          </div>
          <div
            v-if="editingOverlay && grid"
            class="cg-editor-overlay"
            :style="editingOverlay.style"
            @click.stop
          >
            <GridCellEditor
              :key="editingOverlay.rowIndex + ':' + editingOverlay.col"
              :initial="grid.editDraft.value"
              :kind="grid.cellEditorKind(editingOverlay.col)"
              @change="grid.onDraft"
              @commit="grid.commitCellEdit"
              @cancel="grid.cancelCellEdit"
              @tab="(shift) => grid?.onTab(editingOverlay!.rowIndex, editingOverlay!.col, shift)"
            />
          </div>

          <!-- 自定义纤细浅灰纵向/横向滚动条（长度受控，拖动顺滑） -->
          <div
            v-if="vScrollMetrics"
            class="cg-rail cg-rail-v"
            :class="{ dragging: draggingAxis === 'v' }"
            :style="{ height: `${vScrollMetrics.track}px` }"
            @mousedown="onTrackClick('v', $event)"
          >
            <div
              class="cg-thumb cg-thumb-v"
              :style="{
                height: `${vScrollMetrics.len}px`,
                transform: `translate3d(0, ${vScrollMetrics.offset}px, 0)`,
              }"
              @mousedown="startThumbDrag('v', $event)"
            />
          </div>
          <div
            v-if="hScrollMetrics"
            class="cg-rail cg-rail-h"
            :class="{ dragging: draggingAxis === 'h' }"
            :style="{ width: `${hScrollMetrics.track}px` }"
            @mousedown="onTrackClick('h', $event)"
          >
            <div
              class="cg-thumb cg-thumb-h"
              :style="{
                width: `${hScrollMetrics.len}px`,
                transform: `translate3d(${hScrollMetrics.offset}px, 0, 0)`,
              }"
              @mousedown="startThumbDrag('h', $event)"
            />
          </div>
        </div>
      </div>

      <slot v-else name="empty">
        <div class="result-empty">{{ emptyText }}</div>
      </slot>
      <slot name="menu" />
    </div>
    <div v-if="showFooter" class="result-footer">
      <div class="result-footer-left">
        <slot name="footerLeft" />
      </div>
      <NPagination
        :page="page"
        :page-size="pageSize"
        :item-count="itemCount"
        :page-sizes="pageSizes"
        :page-slot="5"
        size="small"
        show-size-picker
        show-quick-jumper
        @update:page="emit('update:page', $event)"
        @update:page-size="emit('update:pageSize', $event)"
      />
    </div>
  </div>
</template>

<style scoped>
.result-pane {
  flex: 1 1 0;
  min-height: 140px;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--xb-surface);
}

.result-body {
  flex: 1 1 0;
  min-height: 0;
  overflow: hidden;
  padding: 0;
  display: flex;
  flex-direction: column;
}

.cg-root {
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--xb-surface);
}

.cg-header-bar {
  flex-shrink: 0;
  display: flex;
  align-items: stretch;
  border-bottom: 1px solid var(--xb-border);
  background: var(--xb-surface);
  user-select: none;
}

.cg-header-clip {
  flex: 1 1 0;
  min-width: 0;
  overflow: hidden;
}

.cg-header-track {
  display: flex;
  align-items: stretch;
  will-change: transform;
}

.cg-th {
  position: relative;
  flex-shrink: 0;
  box-sizing: border-box;
  padding: 6px 8px;
  font-size: 12px;
  font-weight: 600;
  color: var(--xb-text);
  border-right: 1px solid var(--xb-border);
  background: var(--xb-surface);
  display: flex;
  align-items: center;
  min-height: 36px;
}

.cg-th.bulk-selected { background: var(--xb-grid-selected-bg); }

.cg-th-rownum {
  justify-content: center;
  color: var(--xb-text-muted);
  font-variant-numeric: tabular-nums;
  z-index: 2;
}

.cg-th-inner {
  flex: 1 1 0;
  min-width: 0;
}

.cg-col-resizer {
  position: absolute;
  top: 0;
  right: -4px;
  width: 8px;
  height: 100%;
  cursor: col-resize;
  z-index: 4;
}

.cg-col-resizer::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 3px;
  width: 2px;
  background: transparent;
  transition: background-color 0.12s ease;
}

.cg-col-resizer:hover::after,
.cg-col-resizer.active::after {
  background: var(--xb-primary, #10b981);
}

.cg-body-stage {
  position: relative;
  flex: 1 1 0;
  min-height: 0;
  overflow: hidden;
  background: var(--xb-surface);
}

.cg-canvas {
  position: absolute;
  top: 0;
  left: 0;
  pointer-events: none;
  display: block;
}

.cg-viewport {
  position: absolute;
  inset: 0;
  overflow: auto;
  overscroll-behavior: none;
  cursor: cell;
  scrollbar-width: none;
  -ms-overflow-style: none;
}

.cg-viewport::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}

.cg-rail {
  position: absolute;
  z-index: 5;
  user-select: none;
}

.cg-rail-v {
  top: 4px;
  right: 2px;
  width: 10px;
}

.cg-rail-h {
  left: 4px;
  bottom: 2px;
  height: 10px;
}

.cg-thumb {
  position: absolute;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.14);
  transition: background-color 0.14s ease;
  cursor: pointer;
  will-change: transform;
}

.cg-thumb-v {
  right: 1px;
  width: 5px;
}

.cg-rail-v:hover .cg-thumb-v,
.cg-rail-v.dragging .cg-thumb-v {
  width: 6px;
  background: rgba(0, 0, 0, 0.28);
}

.cg-thumb-h {
  bottom: 1px;
  height: 5px;
}

.cg-rail-h:hover .cg-thumb-h,
.cg-rail-h.dragging .cg-thumb-h {
  height: 6px;
  background: rgba(0, 0, 0, 0.28);
}

:global(html.dark) .cg-thumb {
  background: rgba(255, 255, 255, 0.16);
}

:global(html.dark) .cg-rail:hover .cg-thumb,
:global(html.dark) .cg-rail.dragging .cg-thumb {
  background: rgba(255, 255, 255, 0.32);
}

.cg-spacer {
  pointer-events: none;
}

.cg-editor-overlay {
  position: absolute;
  z-index: 6;
  box-sizing: border-box;
  background: var(--xb-surface);
}

.result-footer {
  flex-shrink: 0;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  min-height: 36px;
  padding: 4px 12px;
  border-top: 1px solid var(--n-border-color);
  background: var(--xb-surface);
}

.result-footer-left {
  display: flex;
  align-items: center;
  gap: 12px;
  font-size: 12px;
  color: var(--xb-text-muted);
  white-space: nowrap;
  min-width: 0;
}

.result-footer :deep(.n-pagination) {
  flex-wrap: wrap;
  justify-content: flex-end;
}

.explain-json {
  margin: 0;
  padding: 12px 14px;
  height: 100%;
  overflow: auto;
  font-size: 12px;
  line-height: 1.55;
  font-family: 'Cascadia Code', 'JetBrains Mono', Consolas, monospace;
  white-space: pre-wrap;
  word-break: break-word;
  color: var(--xb-text);
  background: var(--xb-surface);
}

.result-empty {
  height: 100%;
  min-height: 80px;
  display: flex;
  align-items: center;
  justify-content: center;
  color: #9ca3af;
  font-size: 13px;
  background: var(--xb-surface);
  border: 1px dashed var(--n-border-color);
  border-radius: 8px;
}
</style>
