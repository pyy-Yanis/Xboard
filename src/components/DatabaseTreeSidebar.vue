<script setup lang="ts">
import { useRedisTreeRows } from '@/utils/useRedisTreeRows'
import { computed, h, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch, type VNode } from 'vue'
import {
  AddCircleOutline,
  AddOutline,
  CloseOutline,
  CreateOutline,
  EllipsisHorizontalOutline,
  GridOutline,
  RefreshOutline,
  SearchOutline,
  TrashOutline,
} from '@vicons/ionicons5'
import { lucideIcon, menuIcon, TREE_ICON_COLORS } from '@/components/icons/lucideIcons'
import {
  NButton,
  NIcon,
  NInput,
  NPopconfirm,
  NSpin,
  NTree,
  type TreeOption,
  type DropdownOption,
} from 'naive-ui'
import DbEngineIcon from '@/components/DbEngineIcon.vue'
import type { DbEngine } from '@/utils/connectionKinds'

export type SidebarConn = {
  id: string
  name: string
  host: string
  port: number
  engine: DbEngine
}

const props = defineProps<{
  profiles: SidebarConn[]
  treeData: TreeOption[]
  connectedIds: string[]
  activeProfileId: string | null
  connectingId: string | null
  expandedKeys: string[]
  selectedKeys: string[]
  loadingTreeKey: string | null
  refreshing: boolean
  workspace?: 'sql' | 'redis'
  pinnedKeys?: string[]
  tableGroups?: string[]
}>()

const emit = defineEmits<{
  select: [key: string]
  expand: [keys: string[]]
  tableDblClick: [key: string]
  viewDdl: [key: string]
  createTable: [key: string]
  insertData: [key: string]
  runSqlFile: [key: string]
  dumpSqlFile: [key: string, mode: 'structure' | 'full']
  refreshDb: [key: string]
  deleteDb: [key: string]
  refreshTable: [key: string]
  deleteTable: [key: string]
  truncateTable: [key: string]
  objectDdl: [key: string]
  objectQuery: [key: string]
  objectRun: [key: string]
  objectDelete: [key: string]
  openQuery: [key: string]
  removeQuery: [key: string]
  keyDblClick: [key: string]
  addRedisKey: [key: string]
  deleteRedisKey: [key: string]
  flushRedisDb: [key: string]
  connDblClick: [profileId: string]
  connect: [profileId: string]
  disconnect: [profileId: string]
  cancelConnect: []
  refresh: [profileId: string]
  create: []
  edit: [profileId: string]
  view: [profileId: string]
  remove: [profileId: string]
  createDatabase: [profileId: string]
  connAction: [profileId: string, action: string]
  tableAction: [key: string, action: string]
  dbAction: [key: string, action: string]
  folderAction: [key: string, action: string]
}>()

const search = ref('')
const storedFull = localStorage.getItem('xb-sidebar-menu-full') ?? localStorage.getItem('xb-table-menu-full')
const fullSidebarMenu = ref(storedFull !== '0')
const ctxMenu = ref({
  show: false,
  x: 0,
  y: 0,
  key: '',
  kind: '' as 'table' | 'db' | 'folder' | 'custom' | 'conn',
})
const ctxCustom = shallowRef<{ options: DropdownOption[]; onSelect: (key: string) => void } | null>(null)
const hoverMenuKey = ref('')

function persistFullMenu() {
  localStorage.setItem('xb-sidebar-menu-full', fullSidebarMenu.value ? '1' : '0')
}

function toggleFullMenu() {
  fullSidebarMenu.value = !fullSidebarMenu.value
  persistFullMenu()
}

function menuLabel(text: string, shortcut?: string) {
  if (!shortcut) return text
  return () =>
    h('div', { class: 'xb-menu-row' }, [
      h('span', text),
      h('span', { class: 'xb-menu-kbd' }, shortcut),
    ])
}

function isMongoKey(key: string): boolean {
  const pid = key.split('::')[1] || props.activeProfileId || ''
  return props.profiles.find((p) => p.id === pid)?.engine === 'mongodb'
}

function tableMenuOptions(tableKey: string): DropdownOption[] {
  const pinned = (props.pinnedKeys ?? []).includes(tableKey)
  if (isMongoKey(tableKey)) {
    const compact: DropdownOption[] = [
      { label: menuLabel('查看文档'), key: 'view-data', icon: menuIcon('table', TREE_ICON_COLORS.table) },
      { label: menuLabel('新标签页查看', 'Alt'), key: 'view-data-new', icon: menuIcon('table', TREE_ICON_COLORS.table) },
      { label: menuLabel('新建查询', 'Ctrl T'), key: 'new-query', icon: menuIcon('file-plus-2') },
      { label: menuLabel('刷新', 'F5'), key: 'refresh', icon: menuIcon('refresh-cw') },
      { label: menuLabel(pinned ? '取消置顶' : '置顶'), key: 'pin', icon: menuIcon('pin') },
    ]
    const extra: DropdownOption[] = [
      { type: 'divider', key: 'd-full' },
      {
        label: '复制',
        key: 'copy-menu',
        icon: menuIcon('clipboard'),
        children: [
          { label: '复制集合名', key: 'copy-name' },
          { label: '复制限定名', key: 'copy-qualified' },
        ],
      },
      {
        label: '集合命令',
        key: 'mongo-tools',
        icon: menuIcon('code-2'),
        children: [
          { label: '查询文档 find()', key: 'mongo-find' },
          { label: '插入文档 insertOne()', key: 'mongo-insert' },
          { label: '更新文档 updateOne()', key: 'mongo-update' },
          { label: '删除文档 deleteOne()', key: 'mongo-delete' },
          { label: '统计文档数 countDocuments()', key: 'mongo-count' },
          { label: '集合统计 collStats', key: 'mongo-stats' },
        ],
      },
      {
        label: '危险操作',
        key: 'danger',
        icon: menuIcon('triangle-alert', '#d03050'),
        props: { class: 'xb-danger-menu' },
        children: [
          { label: '清空集合文档', key: 'truncate' },
          { label: '删除集合', key: 'delete' },
        ],
      },
    ]
    return [
      ...compact,
      ...(fullSidebarMenu.value ? extra : []),
      { type: 'divider', key: 'd-toggle' },
      { label: fullSidebarMenu.value ? '✓ 使用完整菜单' : '使用完整菜单', key: 'toggle-full' },
    ]
  }
  const groups = (props.tableGroups ?? []).map((name) => ({
    label: `加入「${name}」`,
    key: `group-add::${name}`,
  }))
  const compact: DropdownOption[] = [
    { label: menuLabel('查看数据'), key: 'view-data', icon: menuIcon('table', TREE_ICON_COLORS.table) },
    { label: menuLabel('新标签页查看', 'Alt'), key: 'view-data-new', icon: menuIcon('table', TREE_ICON_COLORS.table) },
    { label: menuLabel('编辑表结构'), key: 'edit-structure', icon: menuIcon('table-properties') },
    { label: menuLabel('新建查询', 'Ctrl T'), key: 'new-query', icon: menuIcon('file-plus-2') },
    { label: menuLabel('刷新', 'F5'), key: 'refresh', icon: menuIcon('refresh-cw') },
    { label: menuLabel('导出数据库'), key: 'export-db', icon: menuIcon('upload') },
    { label: menuLabel(pinned ? '取消置顶' : '置顶'), key: 'pin', icon: menuIcon('pin') },
  ]
  const extra: DropdownOption[] = [
    { type: 'divider', key: 'd-full' },
    {
      label: '结构工具',
      key: 'struct-tools',
      icon: menuIcon('folder-tree'),
      children: [
        { label: '编辑表结构', key: 'edit-structure' },
        { label: '查看 DDL', key: 'ddl' },
        { label: '复制表结构', key: 'copy-ddl' },
        { label: '复制为新建表 SQL', key: 'copy-create' },
      ],
    },
    {
      label: '复制',
      key: 'copy-menu',
      icon: menuIcon('clipboard'),
      children: [
        { label: '复制表名', key: 'copy-name' },
        { label: '复制限定名', key: 'copy-qualified' },
        { label: '复制 DDL', key: 'copy-ddl' },
      ],
    },
    {
      label: '数据工具',
      key: 'data-tools',
      icon: menuIcon('download'),
      children: [
        { label: '插入数据', key: 'insert' },
        { label: '导出表结构和数据', key: 'export-table-full' },
        { label: '导出仅结构', key: 'export-table-ddl' },
        { label: '导入 SQL 文件', key: 'import-sql' },
      ],
    },
    {
      label: 'SQL 与代码',
      key: 'sql-tools',
      icon: menuIcon('code-2'),
      children: [
        { label: '生成 SELECT', key: 'gen-select' },
        { label: '生成 INSERT', key: 'gen-insert' },
        { label: '生成 UPDATE', key: 'gen-update' },
        { label: '生成 DELETE', key: 'gen-delete' },
        { label: '生成 CREATE TABLE', key: 'gen-create' },
      ],
    },
    {
      label: '表管理',
      key: 'table-admin',
      icon: menuIcon('wrench'),
      children: [
        { label: '重命名', key: 'rename' },
        { label: '复制表', key: 'duplicate' },
        { label: '分析表 ANALYZE', key: 'analyze' },
        { label: '优化表 OPTIMIZE', key: 'optimize' },
        { label: '检查表 CHECK', key: 'check' },
        { label: '修复表 REPAIR', key: 'repair' },
        { label: '表状态 STATUS', key: 'status' },
      ],
    },
    {
      label: '危险操作',
      key: 'danger',
      icon: menuIcon('triangle-alert', '#d03050'),
      props: { class: 'xb-danger-menu' },
      children: [
        { label: '清空表数据', key: 'truncate' },
        { label: '删除表', key: 'delete' },
        { label: '备份并重建（清空数据）', key: 'recreate' },
      ],
    },
    { type: 'divider', key: 'd-group' },
    {
      label: '自定义分组菜单...',
      key: 'custom-group',
      children: [{ label: '新建分组并加入', key: 'group-new' }, ...groups],
    },
  ]
  return [
    ...compact,
    ...(fullSidebarMenu.value ? extra : []),
    { type: 'divider', key: 'd-toggle' },
    { label: fullSidebarMenu.value ? '✓ 使用完整菜单' : '使用完整菜单', key: 'toggle-full' },
  ]
}

function dbMenuOptions(dbKey: string): DropdownOption[] {
  if (isMongoKey(dbKey)) {
    return [
      { label: '关闭数据库', key: 'close-db', icon: menuIcon('unplug') },
      { type: 'divider', key: 'd-db-1' },
      { label: '新建数据库...', key: 'create-database', icon: menuIcon('database', TREE_ICON_COLORS.database) },
      { label: '新建集合...', key: 'create-table', icon: menuIcon('plus') },
      { label: '删除数据库', key: 'delete', icon: menuIcon('trash-2', '#d03050'), props: { class: 'xb-danger-menu' } },
      { type: 'divider', key: 'd-db-2' },
      { label: '新建查询', key: 'new-query', icon: menuIcon('file-plus-2') },
      { label: '查找集合', key: 'find-in-db', icon: menuIcon('search') },
      { type: 'divider', key: 'd-db-3' },
      { label: '复制库名', key: 'copy-name', icon: menuIcon('copy') },
      { label: '刷新', key: 'refresh', icon: menuIcon('refresh-cw') },
    ]
  }
  return [
    { label: '关闭数据库', key: 'close-db', icon: menuIcon('unplug') },
    { type: 'divider', key: 'd-db-1' },
    { label: '新建数据库...', key: 'create-database', icon: menuIcon('database', TREE_ICON_COLORS.database) },
    { label: '删除数据库', key: 'delete', icon: menuIcon('trash-2', '#d03050'), props: { class: 'xb-danger-menu' } },
    { type: 'divider', key: 'd-db-2' },
    { label: '新建查询', key: 'new-query', icon: menuIcon('file-plus-2') },
    { label: '命令行界面...', key: 'cli-query', icon: menuIcon('terminal-square') },
    { label: '运行 SQL 文件...', key: 'import-sql', icon: menuIcon('play') },
    {
      label: '转储 SQL 文件',
      key: 'dump-menu',
      icon: menuIcon('upload'),
      children: [
        { label: '结构和数据...', key: 'dump-full' },
        { label: '仅结构...', key: 'dump-structure' },
      ],
    },
    { label: '数据字典...', key: 'data-dict', icon: menuIcon('scroll-text') },
    { label: '在数据库中查找', key: 'find-in-db', icon: menuIcon('search') },
    { type: 'divider', key: 'd-db-3' },
    { label: '复制库名', key: 'copy-name', icon: menuIcon('copy') },
    { label: '刷新', key: 'refresh', icon: menuIcon('refresh-cw') },
  ]
}

function folderMenuOptions(folderKey: string): DropdownOption[] {
  const isTables = folderKey.endsWith('::tables')
  if (!isTables) {
    return [
      { label: '刷新', key: 'refresh', icon: menuIcon('refresh-cw') },
    ]
  }
  if (isMongoKey(folderKey)) {
    return [
      { label: '新建集合', key: 'create-table', icon: menuIcon('plus') },
      { type: 'divider', key: 'd-f-1' },
      { label: '查找集合', key: 'filter', icon: menuIcon('search') },
      { label: '刷新', key: 'refresh', icon: menuIcon('refresh-cw') },
    ]
  }
  return [
    { label: '新建表', key: 'create-table', icon: menuIcon('plus') },
    { type: 'divider', key: 'd-f-1' },
    { label: '导入向导...', key: 'import-sql', icon: menuIcon('download') },
    { label: '导出向导...', key: 'dump-full', icon: menuIcon('upload') },
    { label: '数据字典...', key: 'data-dict', icon: menuIcon('scroll-text') },
    { type: 'divider', key: 'd-f-2' },
    { label: '运行 SQL 文件...', key: 'run-sql', icon: menuIcon('play') },
    { label: '在数据库中查找', key: 'filter', icon: menuIcon('search') },
    { type: 'divider', key: 'd-f-3' },
    { label: '新建组', key: 'group-new', icon: menuIcon('folder-plus') },
    { type: 'divider', key: 'd-f-4' },
    { label: '刷新', key: 'refresh', icon: menuIcon('refresh-cw') },
  ]
}

const isConnected = computed(
  () => !!props.activeProfileId && props.connectedIds.includes(props.activeProfileId),
)

const visibleProfiles = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return props.profiles
  const hit = props.profiles.filter(
    (p) => p.name.toLowerCase().includes(q) || connHost(p).toLowerCase().includes(q),
  )
  return hit.length ? hit : props.profiles
})

const filteredTree = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return props.treeData
  const filterNodes = (nodes: TreeOption[]): TreeOption[] =>
    nodes
      .map((node) => {
        const children = node.children ? filterNodes(node.children as TreeOption[]) : undefined
        const label = `${node.label ?? ''} ${node.tableComment ?? ''}`.toLowerCase()
        if (label.includes(q) || (children && children.length)) {
          return { ...node, children }
        }
        return null
      })
      .filter(Boolean) as TreeOption[]
  // Search returns matching full keys directly under each database.
  const flatten = (nodes: TreeOption[]): TreeOption[] =>
    nodes.flatMap(node => String(node.key).startsWith('redisFolder::') ? flatten(node.children || []) : [node])
  return filterNodes(props.treeData).map(node =>
    node.children ? { ...node, children: flatten(node.children) } : node,
  )
})

function renderLabel({ option }: { option: TreeOption }) {
  const name = String(option.label ?? '')
  const comment = option.tableComment
  if (typeof comment !== 'string' || !comment) return name
  return h('span', { class: 'table-tree-label', title: `${name}\n${comment}` }, [
    h('span', { class: 'table-tree-name' }, name),
    h('span', { class: 'table-tree-comment' }, comment),
  ])
}

const treeRows = useRedisTreeRows(filteredTree, () => props.expandedKeys, 'rdb::')

function renderPrefix({ option }: { option: TreeOption }) {
  if (option.loadMore) return null
  const key = String(option.key)
  if (key.startsWith('redisFolder::')) return lucideIcon('folder-tree', TREE_ICON_COLORS.key)
  if (key.startsWith('rdb::')) return lucideIcon('database', TREE_ICON_COLORS.redis)
  if (key.startsWith('rkey::')) return lucideIcon('key', TREE_ICON_COLORS.key)
  if (key.startsWith('db::')) return lucideIcon('database', TREE_ICON_COLORS.database)
  if (key.startsWith('pgschema::')) return lucideIcon('folder-tree', TREE_ICON_COLORS.table)
  if (key.startsWith('folder::') && key.endsWith('::tables')) return hIon(GridOutline, TREE_ICON_COLORS.table)
  if (key.startsWith('folder::') && key.endsWith('::views')) return lucideIcon('eye', TREE_ICON_COLORS.view)
  if (key.startsWith('folder::') && key.endsWith('::procedures')) return lucideIcon('scroll-text', TREE_ICON_COLORS.procedure)
  if (key.startsWith('folder::') && key.endsWith('::functions')) return hFxIcon(TREE_ICON_COLORS.function)
  if (key.startsWith('folder::') && key.endsWith('::triggers')) return lucideIcon('zap', TREE_ICON_COLORS.trigger)
  if (key.startsWith('folder::') && key.endsWith('::events')) return lucideIcon('clock', TREE_ICON_COLORS.event)
  if (key.startsWith('folder::') && key.endsWith('::queries')) return lucideIcon('file-code', TREE_ICON_COLORS.query)
  if (key.startsWith('table::')) return hIon(GridOutline, TREE_ICON_COLORS.table)
  if (key.startsWith('view::')) return lucideIcon('eye', TREE_ICON_COLORS.view)
  if (key.startsWith('procedure::')) return lucideIcon('scroll-text', TREE_ICON_COLORS.procedure)
  if (key.startsWith('function::')) return hFxIcon(TREE_ICON_COLORS.function)
  if (key.startsWith('trigger::')) return lucideIcon('zap', TREE_ICON_COLORS.trigger)
  if (key.startsWith('event::')) return lucideIcon('clock', TREE_ICON_COLORS.event)
  if (key.startsWith('query::')) return lucideIcon('file-code', TREE_ICON_COLORS.query)
  return lucideIcon('database', TREE_ICON_COLORS.database)
}

function hIon(component: typeof GridOutline, color?: string) {
  return h(NIcon, { size: 16, color }, () => h(component))
}

function hFxIcon(color?: string) {
  return h(NIcon, { size: 16, color }, () =>
    h(
      'svg',
      {
        xmlns: 'http://www.w3.org/2000/svg',
        viewBox: '0 0 24 24',
        fill: color || 'currentColor',
      },
      [
        h(
          'text',
          {
            x: '12',
            y: '17',
            'text-anchor': 'middle',
            'font-size': '13',
            'font-family': "Georgia, 'Times New Roman', serif",
            'font-style': 'italic',
            'font-weight': '700',
          },
          'ƒx',
        ),
      ],
    ),
  )
}

const ctxMenuRef = ref<HTMLElement | null>(null)
const subFlipUp = ref(false)

function closeCtxMenu() {
  ctxMenu.value.show = false
  ctxCustom.value = null
  hoverMenuKey.value = ''
  subFlipUp.value = false
}

function adjustCtxMenuPos(rawX: number, rawY: number) {
  const el = ctxMenuRef.value
  const pad = 8
  const w = el?.offsetWidth || 220
  const h = el?.offsetHeight || 360
  const x = Math.max(pad, Math.min(rawX, window.innerWidth - w - pad))
  const y = Math.max(pad, Math.min(rawY, window.innerHeight - h - pad))
  ctxMenu.value = { ...ctxMenu.value, x, y }
}

function onHoverCtxItem(key: string, e: MouseEvent) {
  hoverMenuKey.value = key
  const target = e.currentTarget as HTMLElement | null
  if (!target) return
  const rect = target.getBoundingClientRect()
  subFlipUp.value = rect.top > window.innerHeight - 240
}

function openNodeContext(
  e: MouseEvent,
  key: string,
  kind: 'table' | 'db' | 'folder' | 'custom' | 'conn',
  custom?: { options: DropdownOption[]; onSelect: (key: string) => void },
) {
  e.preventDefault()
  e.stopPropagation()
  ctxCustom.value = custom ?? null
  hoverMenuKey.value = ''
  subFlipUp.value = false
  const rawX = e.clientX
  const rawY = e.clientY
  ctxMenu.value = {
    show: true,
    x: Math.max(8, Math.min(rawX, window.innerWidth - 220)),
    y: Math.max(8, Math.min(rawY, window.innerHeight - 320)),
    key,
    kind,
  }
  void nextTick(() => adjustCtxMenuPos(rawX, rawY))
}

const viewMenuOptions: DropdownOption[] = [
  { label: '查看 DDL', key: 'ddl' },
  { label: '查询数据', key: 'query' },
  { type: 'divider', key: 'view-divider-1' },
  { label: '删除', key: 'delete' },
]

const routineMenuOptions: DropdownOption[] = [
  { label: '查看 DDL', key: 'ddl' },
  { label: '运行', key: 'run' },
  { type: 'divider', key: 'routine-divider-1' },
  { label: '删除', key: 'delete' },
]

const objectMenuOptions: DropdownOption[] = [
  { label: '查看 DDL', key: 'ddl' },
  { type: 'divider', key: 'object-divider-1' },
  { label: '删除', key: 'delete' },
]

const queryMenuOptions: DropdownOption[] = [
  { label: '打开', key: 'open' },
  { label: '删除记录', key: 'delete' },
]

const ctxMenuOptions = computed<DropdownOption[]>(() => {
  if (ctxCustom.value) return ctxCustom.value.options
  if (!ctxMenu.value.key) return []
  if (ctxMenu.value.kind === 'db') return dbMenuOptions(ctxMenu.value.key)
  if (ctxMenu.value.kind === 'folder') return folderMenuOptions(ctxMenu.value.key)
  if (ctxMenu.value.kind === 'table') return tableMenuOptions(ctxMenu.value.key)
  if (ctxMenu.value.kind === 'conn') return connMenuOptions(ctxMenu.value.key)
  return []
})

function onCtxSelect(menuKey: string) {
  const custom = ctxCustom.value
  const { key, kind } = ctxMenu.value
  closeCtxMenu()
  if (custom) {
    custom.onSelect(menuKey)
    return
  }
  if (!key) return
  if (kind === 'db') onDbMenuSelect(menuKey, key)
  else if (kind === 'folder') onFolderMenuSelect(menuKey, key)
  else if (kind === 'table') onTableMenuSelect(menuKey, key)
  else if (kind === 'conn') onConnMenuSelect(menuKey, key)
}

function pickCtxItem(opt: DropdownOption) {
  if (opt.disabled || opt.children || opt.type === 'divider') return
  onCtxSelect(String(opt.key))
}

function asMenuNode(fn: unknown) {
  if (typeof fn !== 'function') return null
  return { render: () => (fn as () => VNode)() }
}

const redisDbMenuOptions: DropdownOption[] = [
  { label: '添加 Key', key: 'add-key' },
  { label: '刷新', key: 'refresh' },
  { type: 'divider', key: 'rdb-divider-1' },
  { label: '清空当前库', key: 'flush' },
]

const redisKeyMenuOptions: DropdownOption[] = [
  { label: '查看 / 编辑', key: 'open' },
  { label: '删除', key: 'delete' },
]

function onDbMenuSelect(menuKey: string, dbKey: string) {
  ctxMenu.value.show = false
  if (menuKey === 'toggle-full') {
    toggleFullMenu()
    return
  }
  if (menuKey === 'create-table') emit('createTable', dbKey)
  else if (menuKey === 'run-sql-file' || menuKey === 'import-sql') emit('runSqlFile', dbKey)
  else if (menuKey === 'refresh') emit('refreshDb', dbKey)
  else if (menuKey === 'delete') emit('deleteDb', dbKey)
  else if (menuKey === 'dump-full') emit('dumpSqlFile', dbKey, 'full')
  else if (menuKey === 'dump-structure') emit('dumpSqlFile', dbKey, 'structure')
  else if (menuKey === 'create-database') emit('createDatabase', props.activeProfileId || '')
  else emit('dbAction', dbKey, menuKey)
}

function onTableMenuSelect(menuKey: string, tableKey: string) {
  ctxMenu.value.show = false
  if (menuKey === 'toggle-full') {
    toggleFullMenu()
    return
  }
  if (menuKey === 'ddl') emit('viewDdl', tableKey)
  else if (menuKey === 'insert') emit('insertData', tableKey)
  else if (menuKey === 'truncate') emit('truncateTable', tableKey)
  else if (menuKey === 'refresh') emit('refreshTable', tableKey)
  else if (menuKey === 'delete') emit('deleteTable', tableKey)
  else emit('tableAction', tableKey, menuKey)
}

function onFolderMenuSelect(menuKey: string, folderKey: string) {
  ctxMenu.value.show = false
  if (menuKey === 'refresh') {
    const parts = folderKey.split('::')
    if (parts.length >= 3) emit('refreshDb', `db::${parts[1]}::${parts[2]}`)
    return
  }
  if (menuKey === 'create-table') {
    const parts = folderKey.split('::')
    if (parts.length >= 3) emit('createTable', `db::${parts[1]}::${parts[2]}`)
    return
  }
  emit('folderAction', folderKey, menuKey)
}

function onObjectMenuSelect(menuKey: string, objectKey: string) {
  emit('select', objectKey)
  if (menuKey === 'ddl') emit('objectDdl', objectKey)
  else if (menuKey === 'query') emit('objectQuery', objectKey)
  else if (menuKey === 'run') emit('objectRun', objectKey)
  else if (menuKey === 'delete') emit('objectDelete', objectKey)
}

function onQueryMenuSelect(menuKey: string, queryKey: string) {
  if (menuKey === 'open') emit('openQuery', queryKey)
  else if (menuKey === 'delete') emit('removeQuery', queryKey)
}

function menuButton(key: string, options: DropdownOption[], onSelect: (k: string) => void) {
  return h(
    NButton,
    {
      quaternary: true,
      circle: true,
      size: 'tiny',
      class: 'tree-node-action tree-db-menu',
      title: '更多操作',
      onClick: (e: MouseEvent) => {
        e.preventDefault()
        e.stopPropagation()
        openNodeContext(e, key, 'custom', { options, onSelect })
      },
    },
    { icon: () => h(NIcon, { size: 14 }, () => h(EllipsisHorizontalOutline)) },
  )
}

function renderSuffix({ option }: { option: TreeOption }) {
  const key = String(option.key)
  const selected = props.selectedKeys.includes(key)
  const loading = props.loadingTreeKey === key

  if (key.startsWith('rdb::')) {
    return menuButton(key, redisDbMenuOptions, (menuKey) => {
      emit('select', key)
      if (menuKey === 'add-key') emit('addRedisKey', key)
      else if (menuKey === 'refresh') emit('refresh', props.activeProfileId || '')
      else if (menuKey === 'flush') emit('flushRedisDb', key)
    })
  }
  if (key.startsWith('rkey::')) {
    return menuButton(key, redisKeyMenuOptions, (menuKey) => {
      emit('select', key)
      if (menuKey === 'open') emit('keyDblClick', key)
      else if (menuKey === 'delete') emit('deleteRedisKey', key)
    })
  }
  if (key.startsWith('db::')) {
    return h('span', { class: 'tree-db-suffix' }, [
      h('span', { class: 'tree-db-spin-slot' }, loading ? [h(NSpin, { size: 14 })] : []),
      menuButton(key, dbMenuOptions(key), (menuKey) => onDbMenuSelect(menuKey, key)),
    ])
  }
  if (key.startsWith('folder::')) {
    return menuButton(key, folderMenuOptions(key), (menuKey) => onFolderMenuSelect(menuKey, key))
  }
  if (key.startsWith('table::')) {
    return menuButton(key, tableMenuOptions(key), (menuKey) => onTableMenuSelect(menuKey, key))
  }
  if (key.startsWith('view::') && selected) {
    return menuButton(key, viewMenuOptions, (menuKey) => onObjectMenuSelect(menuKey, key))
  }
  if ((key.startsWith('procedure::') || key.startsWith('function::')) && selected) {
    return menuButton(key, routineMenuOptions, (menuKey) => onObjectMenuSelect(menuKey, key))
  }
  if ((key.startsWith('trigger::') || key.startsWith('event::')) && selected) {
    return menuButton(key, objectMenuOptions, (menuKey) => onObjectMenuSelect(menuKey, key))
  }
  if (key.startsWith('query::') && selected) {
    return menuButton(key, queryMenuOptions, (menuKey) => onQueryMenuSelect(menuKey, key))
  }
  return null
}

function toggleExpand(key: string) {
  const keys = new Set(props.expandedKeys)
  if (keys.has(key)) keys.delete(key)
  else keys.add(key)
  emit('expand', [...keys])
}

function nodeProps({ option }: { option: TreeOption }) {
  const more = option.loadMore
  if (typeof more === 'function') return { onClick: () => more() }
  const key = String(option.key)
  const mark = { 'data-xb-key': key }
  if (key.startsWith('redisFolder::')) {
    return { ...mark, onClick: () => toggleExpand(key) }
  }
  if (key.startsWith('db::')) {
    return {
      ...mark,
      onClick: () => emit('select', key),
      onDblclick: () => {
        emit('select', key)
        toggleExpand(key)
      },
      onContextmenu: (e: MouseEvent) => openNodeContext(e, key, 'db'),
    }
  }
  if (key.startsWith('rdb::')) return mark
  if (key.startsWith('folder::') || key.startsWith('pgschema::')) {
    return {
      ...mark,
      onClick: () => emit('select', key),
      onDblclick: () => {
        emit('select', key)
        toggleExpand(key)
      },
      onContextmenu: (e: MouseEvent) => {
        if (key.startsWith('folder::') || key.startsWith('pgschema::')) openNodeContext(e, key, 'folder')
      },
    }
  }
  if (key.startsWith('rkey::')) {
    return {
      ...mark,
      onDblclick: () => emit('keyDblClick', key),
    }
  }
  if (key.startsWith('table::')) {
    return {
      ...mark,
      onClick: (e: MouseEvent) => {
        if (e.altKey) {
          emit('tableAction', key, 'view-data-new')
          return
        }
        emit('select', key)
      },
      onDblclick: () => emit('tableDblClick', key),
      onContextmenu: (e: MouseEvent) => openNodeContext(e, key, 'table'),
    }
  }
  if (key.startsWith('view::')) {
    return {
      onDblclick: (e: MouseEvent) => {
        e.stopPropagation()
        emit('objectQuery', key)
      },
    }
  }
  if (
    key.startsWith('procedure::') ||
    key.startsWith('function::') ||
    key.startsWith('trigger::') ||
    key.startsWith('event::')
  ) {
    return {
      onDblclick: (e: MouseEvent) => {
        e.stopPropagation()
        emit('objectDdl', key)
      },
    }
  }
  if (key.startsWith('query::')) {
    return {
      onDblclick: (e: MouseEvent) => {
        e.stopPropagation()
        emit('openQuery', key)
      },
    }
  }
  return {}
}

function onSelect(keys: string[]) {
  const key = keys[0]
  if (key) emit('select', key)
}

function connMenuOptions(profileId: string): DropdownOption[] {
  const profile = props.profiles.find((p) => p.id === profileId)
  const connected = props.connectedIds.includes(profileId)
  const connecting = props.connectingId === profileId
  const mysqlLike = profile && profile.engine !== 'redis' && profile.engine !== 'sqlite'
  return [
    {
      label: '打开连接',
      key: 'open',
      icon: menuIcon('zap'),
      disabled: connected || connecting,
    },
    {
      label: '关闭连接',
      key: 'close',
      icon: menuIcon('unplug'),
      disabled: !connected || connecting,
    },
    { type: 'divider', key: 'd-conn-1' },
    { label: '查看', key: 'view', icon: menuIcon('eye') },
    { label: '编辑', key: 'edit', icon: menuIcon('settings-2') },
    { label: '刷新', key: 'refresh', icon: menuIcon('refresh-cw'), disabled: !connected },
    ...(mysqlLike
      ? [
          { label: '新建查询', key: 'new-query', icon: menuIcon('file-plus-2'), disabled: !connected },
          { label: '新建数据库', key: 'create-database', icon: menuIcon('database', TREE_ICON_COLORS.database), disabled: !connected },
        ]
      : []),
    { type: 'divider', key: 'd-conn-2' },
    { label: '复制连接名', key: 'copy-name', icon: menuIcon('clipboard') },
    { label: '复制地址', key: 'copy-host', icon: menuIcon('copy') },
    { type: 'divider', key: 'd-conn-3' },
    { label: '删除连接', key: 'remove', icon: menuIcon('trash-2', '#d03050') },
  ]
}

function onConnMenuSelect(menuKey: string, profileId: string) {
  if (menuKey === 'open') emit('connect', profileId)
  else if (menuKey === 'close') emit('disconnect', profileId)
  else if (menuKey === 'view') emit('view', profileId)
  else if (menuKey === 'edit') emit('edit', profileId)
  else if (menuKey === 'refresh') emit('refresh', profileId)
  else if (menuKey === 'create-database') emit('createDatabase', profileId)
  else if (menuKey === 'remove') emit('connAction', profileId, 'remove')
  else emit('connAction', profileId, menuKey)
}

function openConnContext(e: MouseEvent, profile: SidebarConn) {
  emit('select', `conn:${profile.id}`)
  openNodeContext(e, profile.id, 'conn')
}

const collapsedConns = ref<Record<string, boolean>>({})

function isConnExpanded(id: string) {
  return props.activeProfileId === id && props.connectedIds.includes(id) && !collapsedConns.value[id]
}

function toggleConnExpand(profile: SidebarConn) {
  if (props.connectingId) return
  if (!props.connectedIds.includes(profile.id)) {
    collapsedConns.value = { ...collapsedConns.value, [profile.id]: false }
    emit('select', `conn:${profile.id}`)
    emit('connect', profile.id)
    return
  }
  if (props.activeProfileId !== profile.id) {
    collapsedConns.value = { ...collapsedConns.value, [profile.id]: false }
    emit('select', `conn:${profile.id}`)
    return
  }
  collapsedConns.value = {
    ...collapsedConns.value,
    [profile.id]: !collapsedConns.value[profile.id],
  }
}

function clickConn(profile: SidebarConn) {
  if (props.connectingId === profile.id) return
  if (props.connectedIds.includes(profile.id) && props.activeProfileId !== profile.id) {
    collapsedConns.value = { ...collapsedConns.value, [profile.id]: false }
  }
  emit('select', `conn:${profile.id}`)
}

function dblClickConn(profile: SidebarConn) {
  if (props.connectingId) return
  if (props.connectedIds.includes(profile.id)) {
    if (props.activeProfileId === profile.id) {
      collapsedConns.value = {
        ...collapsedConns.value,
        [profile.id]: !collapsedConns.value[profile.id],
      }
    } else {
      collapsedConns.value = { ...collapsedConns.value, [profile.id]: false }
      emit('select', `conn:${profile.id}`)
    }
    return
  }
  collapsedConns.value = { ...collapsedConns.value, [profile.id]: false }
  emit('select', `conn:${profile.id}`)
  emit('connect', profile.id)
}

function openCreate() {
  emit('create')
}

function openEdit(profile: SidebarConn) {
  emit('edit', profile.id)
}

function connHost(profile: SidebarConn) {
  if (profile.engine === 'sqlite') return profile.host || '本地文件'
  return `${profile.host}:${profile.port}`
}

// 左侧树自定义轻量覆盖滚动条（限制最大/最小长度，避免内容略微溢出时变成一整根长条）
const sidebarScrollRef = ref<HTMLElement | null>(null)
const sbScrollTop = ref(0)
const sbClientH = ref(0)
const sbScrollH = ref(0)
const sbDragging = ref(false)

const sbMetrics = computed(() => {
  const ch = sbClientH.value
  const sh = sbScrollH.value
  const maxScroll = sh - ch
  if (ch <= 0 || maxScroll <= 2) return null
  const track = Math.max(0, ch - 8)
  if (track <= 0) return null
  const rawLen = (ch / sh) * track
  const len = Math.max(36, Math.min(Math.round(track * 0.32), Math.round(rawLen)))
  const travel = Math.max(1, track - len)
  const ratio = Math.min(1, Math.max(0, sbScrollTop.value / maxScroll))
  return {
    track,
    len,
    offset: Math.round(ratio * travel),
    maxScroll,
    travel,
  }
})

function syncSidebarScrollMetrics() {
  const el = sidebarScrollRef.value
  if (!el) return
  sbClientH.value = el.clientHeight
  sbScrollH.value = el.scrollHeight
  sbScrollTop.value = el.scrollTop
}

function onSidebarScroll() {
  const el = sidebarScrollRef.value
  if (!el) return
  sbScrollTop.value = el.scrollTop
  if (sbScrollH.value !== el.scrollHeight) sbScrollH.value = el.scrollHeight
  if (sbClientH.value !== el.clientHeight) sbClientH.value = el.clientHeight
}

function startSidebarThumbDrag(e: MouseEvent) {
  e.preventDefault()
  e.stopPropagation()
  const el = sidebarScrollRef.value
  const m = sbMetrics.value
  if (!el || !m) return
  sbDragging.value = true
  const startY = e.clientY
  const startTop = el.scrollTop
  const scale = m.maxScroll / m.travel
  const onMove = (ev: MouseEvent) => {
    el.scrollTop = Math.max(0, Math.min(m.maxScroll, startTop + (ev.clientY - startY) * scale))
  }
  const onUp = () => {
    sbDragging.value = false
    window.removeEventListener('mousemove', onMove)
    window.removeEventListener('mouseup', onUp)
  }
  window.addEventListener('mousemove', onMove)
  window.addEventListener('mouseup', onUp)
}

function onSidebarTrackClick(e: MouseEvent) {
  const el = sidebarScrollRef.value
  const m = sbMetrics.value
  if (!el || !m) return
  const rect = (e.currentTarget as HTMLElement).getBoundingClientRect()
  const pos = e.clientY - rect.top - m.len / 2
  const ratio = Math.max(0, Math.min(1, pos / m.travel))
  el.scrollTop = ratio * m.maxScroll
}

let sbResizeObs: ResizeObserver | null = null
let sbMutObs: MutationObserver | null = null

onMounted(() => {
  const el = sidebarScrollRef.value
  if (!el) return
  syncSidebarScrollMetrics()
  sbResizeObs = new ResizeObserver(syncSidebarScrollMetrics)
  sbResizeObs.observe(el)
  sbMutObs = new MutationObserver(() => {
    void nextTick(syncSidebarScrollMetrics)
  })
  sbMutObs.observe(el, { childList: true, subtree: true })
})

onBeforeUnmount(() => {
  sbResizeObs?.disconnect()
  sbMutObs?.disconnect()
})

watch(
  () => [props.profiles.length, props.expandedKeys.length, props.treeData.length, search.value],
  () => {
    void nextTick(syncSidebarScrollMetrics)
  },
)
</script>

<template>
  <div class="db-tree-sidebar">
    <div class="sidebar-head">
      <NInput v-model:value="search" size="small" clearable placeholder="搜索连接" title="搜索连接、表名或注释" class="head-search">
        <template #prefix>
          <NIcon :size="14"><SearchOutline /></NIcon>
        </template>
      </NInput>
      <div class="head-actions">
        <NButton
          v-if="isConnected"
          quaternary
          circle
          size="tiny"
          :title="'\u5237\u65B0\u8868'"
          :loading="refreshing"
          @click="emit('refresh', activeProfileId!)"
        >
          <template #icon><NIcon><RefreshOutline /></NIcon></template>
        </NButton>
        <NButton secondary type="primary" size="small" title="新建连接" @click="openCreate">
          <template #icon><NIcon><AddOutline /></NIcon></template>
          新建
        </NButton>
      </div>
    </div>

    <div v-if="profiles.length" class="conn-summary">
      <strong>数据库连接 · {{ visibleProfiles.length }}</strong>
      <span>已连接 {{ new Set(connectedIds).size }}</span>
    </div>
    <div class="sidebar-scroll-wrap">
      <div ref="sidebarScrollRef" class="sidebar-scroll" @scroll.passive="onSidebarScroll">
        <div v-if="visibleProfiles.length" class="conn-list">
        <div v-for="p in visibleProfiles" :key="p.id" class="conn-block">
          <div
            class="conn-item"
            :class="{
              active: activeProfileId === p.id,
              connected: connectedIds.includes(p.id),
              connecting: connectingId === p.id,
            }"
            @click="clickConn(p)"
            @dblclick.stop="dblClickConn(p)"
            @contextmenu.prevent.stop="openConnContext($event, p)"
          >
            <span
              class="conn-chevron"
              :class="{
                open: isConnExpanded(p.id),
                visible: activeProfileId === p.id || isConnExpanded(p.id),
              }"
              :title="isConnExpanded(p.id) ? '折叠' : '展开'"
              @click.stop="toggleConnExpand(p)"
            >
              <svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true">
                <path d="M6.2 3.8L11.2 8L6.2 12.2V3.8Z" fill="currentColor" />
              </svg>
            </span>
            <div class="conn-icon">
              <DbEngineIcon :engine="p.engine" :size="24" />
              <span class="conn-dot" :class="{ on: connectedIds.includes(p.id), connecting: connectingId === p.id }" />
            </div>
            <div class="conn-info">
              <span class="conn-name" :title="p.name">{{ p.name }}</span>
              <span class="conn-host" :title="connHost(p)">{{ connHost(p) }}</span>
            </div>
            <div v-if="connectingId === p.id" class="conn-connecting" @click.stop>
              <NSpin :size="14" />
              <NButton quaternary circle size="tiny" title="取消连接" @click="emit('cancelConnect')">
                <template #icon><NIcon><CloseOutline /></NIcon></template>
              </NButton>
            </div>
            <div v-else class="conn-btns" @click.stop>
              <NButton
                v-if="connectedIds.includes(p.id) && p.engine !== 'redis' && p.engine !== 'sqlite'"
                quaternary
                circle
                size="tiny"
                title="新建库"
                @click="emit('createDatabase', p.id)"
              >
                <template #icon><NIcon><AddCircleOutline /></NIcon></template>
              </NButton>
              <NButton quaternary circle size="tiny" :title="'\u7F16\u8F91'" @click="openEdit(p)">
                <template #icon><NIcon><CreateOutline /></NIcon></template>
              </NButton>
              <NPopconfirm @positive-click="emit('remove', p.id)">
                <template #trigger>
                  <NButton quaternary circle size="tiny" :title="'\u5220\u9664'">
                    <template #icon><NIcon><TrashOutline /></NIcon></template>
                  </NButton>
                </template>
                {{ '\u786E\u5B9A\u5220\u9664\uFF1F' }}
              </NPopconfirm>
            </div>
          </div>
          <div v-if="isConnExpanded(p.id) && filteredTree.length" class="conn-children tree-wrap">
            <NTree
              block-line
              :data="treeRows"
              :expanded-keys="expandedKeys"
              :selected-keys="selectedKeys"
              :render-label="renderLabel"
              :render-prefix="renderPrefix"
              :render-suffix="renderSuffix"
              :node-props="nodeProps"
              @update:selected-keys="onSelect"
              @update:expanded-keys="emit('expand', $event)"
            />
          </div>
        </div>
      </div>
      <button v-else-if="search" class="conn-empty" type="button" @click="search = ''">
        未找到匹配项，清空搜索
      </button>
      <div v-else class="conn-empty" @click="openCreate">
        <span>点击新建添加连接</span>
      </div>
      </div>
      <div
        v-if="sbMetrics"
        class="sb-rail"
        :class="{ dragging: sbDragging }"
        :style="{ height: `${sbMetrics.track}px` }"
        @mousedown="onSidebarTrackClick"
      >
        <div
          class="sb-thumb"
          :style="{
            height: `${sbMetrics.len}px`,
            transform: `translate3d(0, ${sbMetrics.offset}px, 0)`,
          }"
          @mousedown="startSidebarThumbDrag"
        />
      </div>
    </div>

    <Teleport to="body">
      <div v-if="ctxMenu.show" class="xb-ctx-layer" @mousedown.self="closeCtxMenu" @contextmenu.self.prevent="closeCtxMenu">
        <div ref="ctxMenuRef" class="xb-ctx-menu" :style="{ left: `${ctxMenu.x}px`, top: `${ctxMenu.y}px` }" @mousedown.stop @contextmenu.prevent>
          <template v-for="(opt, index) in ctxMenuOptions" :key="String(opt.key ?? index)">
            <div v-if="opt.type === 'divider'" class="xb-ctx-sep" />
            <div
              v-else
              class="xb-ctx-item"
              :class="{ disabled: opt.disabled, danger: opt.key === 'danger' || opt.key === 'remove' || opt.key === 'delete' }"
              @mouseenter="onHoverCtxItem(String(opt.key ?? ''), $event)"
              @click="pickCtxItem(opt)"
            >
              <component :is="asMenuNode(opt.icon)" v-if="typeof opt.icon === 'function'" />
              <component :is="asMenuNode(opt.label)" v-if="typeof opt.label === 'function'" />
              <span v-else>{{ opt.label }}</span>
              <span v-if="opt.children" class="xb-ctx-arrow">›</span>
              <div
                v-if="opt.children && hoverMenuKey === String(opt.key)"
                class="xb-ctx-sub"
                :style="subFlipUp ? { top: 'auto', bottom: '-4px' } : undefined"
                @click.stop
              >
                <template v-for="(child, childIndex) in opt.children" :key="String(child.key ?? childIndex)">
                  <div v-if="child.type === 'divider'" class="xb-ctx-sep" />
                  <div
                    v-else
                    class="xb-ctx-item"
                    :class="{ disabled: child.disabled, danger: opt.key === 'danger' }"
                    @click="pickCtxItem(child)"
                  >
                    <component :is="asMenuNode(child.label)" v-if="typeof child.label === 'function'" />
                    <span v-else>{{ child.label }}</span>
                  </div>
                </template>
              </div>
            </div>
          </template>
        </div>
      </div>
    </Teleport>

  </div>
</template>

<style scoped>
.db-tree-sidebar {
  position: relative;
  flex: 0 0 auto;
  width: 260px;
  min-width: 180px;
  height: 100%;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--xb-border);
  background: var(--xb-surface);
  overflow: hidden;
}

.sidebar-head {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 10px 10px 8px;
  border-bottom: 1px solid var(--n-border-color, rgba(0, 0, 0, 0.06));
  flex-shrink: 0;
}

.head-search {
  flex: 1 1 0;
  min-width: 0;
}

.head-actions {
  display: flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

.conn-summary {
  display: flex;
  justify-content: space-between;
  padding: 12px 16px 2px;
  font-size: 12px;
  color: var(--xb-text-secondary);
  font-variant-numeric: tabular-nums;
}

.sidebar-scroll-wrap {
  position: relative;
  flex: 1 1 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  background: var(--xb-surface);
}

.sidebar-scroll {
  flex: 1 1 0;
  min-height: 0;
  overflow: auto;
  overscroll-behavior: none;
  padding: 8px 12px 8px 8px;
  background: var(--xb-surface);
  scrollbar-width: none;
  -ms-overflow-style: none;
}

.sidebar-scroll::-webkit-scrollbar {
  display: none;
  width: 0;
  height: 0;
}

.sb-rail {
  position: absolute;
  top: 4px;
  right: 2px;
  width: 9px;
  z-index: 4;
  user-select: none;
}

.sb-thumb {
  position: absolute;
  right: 1px;
  width: 5px;
  border-radius: 999px;
  background: rgba(0, 0, 0, 0.14);
  transition: background-color 0.14s ease, width 0.14s ease;
  cursor: pointer;
  will-change: transform;
}

.sb-rail:hover .sb-thumb,
.sb-rail.dragging .sb-thumb {
  width: 6px;
  background: rgba(0, 0, 0, 0.28);
}

:global(html.dark) .sb-thumb {
  background: rgba(255, 255, 255, 0.16);
}

:global(html.dark) .sb-rail:hover .sb-thumb,
:global(html.dark) .sb-rail.dragging .sb-thumb {
  background: rgba(255, 255, 255, 0.32);
}

.conn-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.conn-block {
  display: flex;
  flex-direction: column;
}

.conn-chevron {
  flex-shrink: 0;
  width: 18px;
  height: 18px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: rgba(118, 124, 130, 0.85);
  border-radius: 4px;
  opacity: 0;
  pointer-events: none;
  transition: transform 0.15s ease, color 0.15s ease, opacity 0.12s ease;
  user-select: none;
}

.conn-chevron.visible {
  opacity: 1;
  pointer-events: auto;
}

.conn-chevron:hover {
  color: var(--xb-text);
  background: rgba(0, 0, 0, 0.05);
}

.conn-chevron.open {
  transform: rotate(90deg);
}

.conn-children {
  padding-left: 26px;
  margin: 2px 0 6px;
}

.conn-item {
  display: flex;
  align-items: center;
  gap: 6px;
  height: 52px;
  box-sizing: border-box;
  padding: 0 7px;
  border-radius: 8px;
  cursor: pointer;
  font-size: 12px;
  border: 1px solid transparent;
  min-width: 0;
  transition: background 0.15s;
}

.conn-item:hover {
  background: var(--xb-surface-inset);
}

.conn-item.active {
  background: var(--xb-primary-soft);
  border-color: var(--xb-primary-border);
}

.conn-item.connecting {
  opacity: 0.85;
  cursor: progress;
}

.conn-icon {
  flex-shrink: 0;
  position: relative;
  width: 26px;
  height: 26px;
  margin-right: 4px;
  display: flex;
  align-items: center;
  justify-content: center;
}

.conn-dot {
  position: absolute;
  bottom: -1px;
  right: -1px;
  outline: 2px solid var(--xb-surface);
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #d1d5db;
  flex-shrink: 0;
}

.conn-dot.on {
  background: #10b981;
}

.conn-dot.connecting {
  background: #f59e0b;
  animation: pulse 1s ease-in-out infinite;
}

@keyframes pulse {
  0%, 100% { opacity: 1; }
  50% { opacity: 0.4; }
}

.conn-info {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.conn-name {
  font-size: 13px;
  flex: 0 1 auto;
  min-width: 0;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.conn-host {
  font-family: ui-monospace, monospace;
  min-width: 0;
  font-size: 11px;
  color: var(--xb-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.conn-btns {
  display: none;
  gap: 2px;
}

.conn-connecting {
  display: flex;
  align-items: center;
  gap: 4px;
  flex-shrink: 0;
}

.conn-item:hover .conn-btns {
  display: flex;
}

.conn-empty {
  padding: 12px;
  text-align: center;
  font-size: 12px;
  color: var(--xb-text-muted);
  cursor: pointer;
  border-radius: var(--xb-radius-sm);
  border: 1px dashed var(--xb-border);
  background: var(--xb-surface-inset);
}

.conn-empty:hover {
  color: var(--xb-primary);
  border-color: var(--xb-primary-border);
  background: var(--xb-primary-soft);
}

.tree-wrap {
  position: relative;
}

.tree-wrap :deep(.n-tree-node-switcher) {
  position: relative;
  z-index: 2;
  pointer-events: auto;
}

.tree-wrap :deep(.tree-db-suffix) {
  display: inline-flex;
  align-items: center;
  gap: 2px;
}

.tree-wrap :deep(.tree-db-spin-slot) {
  width: 14px;
  height: 14px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.tree-wrap :deep(.xb-mongo-draft-db .n-tree-node-content__text) {
  font-style: italic;
  opacity: 0.72;
}

.tree-wrap :deep(.n-tree-node-content__text) {
  min-width: 0;
}

.tree-wrap :deep(.table-tree-label) {
  display: flex;
  align-items: baseline;
  gap: 12px;
  min-width: 0;
  white-space: nowrap;
}

.tree-wrap :deep(.table-tree-name),
.tree-wrap :deep(.table-tree-comment) {
  overflow: hidden;
  text-overflow: ellipsis;
}

.tree-wrap :deep(.table-tree-name) {
  flex: 0 0 auto;
  max-width: 100%;
}

.tree-wrap :deep(.table-tree-comment) {
  color: var(--xb-text-muted);
  font-size: 12px;
}

.tree-wrap :deep(.n-tree-node-content) {
  min-width: 0;
  padding-right: 4px;
}

.tree-wrap :deep(.n-tree-node:hover) {
  background: rgba(0, 0, 0, 0.025);
}

.tree-wrap :deep(.n-tree-node--selected),
.tree-wrap :deep(.n-tree-node--selected .n-tree-node-content) {
  background: rgba(0, 0, 0, 0.03) !important;
  color: var(--xb-text);
}

.tree-wrap :deep(.n-tree-node-content__prefix) {
  display: inline-flex;
  align-items: center;
}

.tree-wrap :deep(.xb-lucide) {
  flex-shrink: 0;
}

.conn-icon :deep(.n-icon) {
  color: var(--xb-text-secondary);
}

.tree-wrap :deep(.n-tree-node-content__suffix) {
  margin-left: auto;
  flex-shrink: 0;
}

.tree-wrap :deep(.tree-db-menu) {
  opacity: 0;
  transition: opacity 0.15s;
}

.tree-wrap :deep(.n-tree-node-content:hover .tree-db-menu) {
  opacity: 1;
}

.xb-menu-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  min-width: 148px;
  font-size: 12px;
  line-height: 1.2;
}

.xb-menu-kbd {
  font-size: 10px;
  color: var(--n-text-color-3, #a3a3a3);
}

:deep(.xb-danger-menu),
:deep(.xb-danger-menu .n-dropdown-option-body__label) {
  color: #d03050 !important;
}

.tree-wrap :deep(.tree-table-menu) {
  opacity: 1;
}
</style>

<style>
.xb-ctx-layer {
  position: fixed;
  inset: 0;
  z-index: 4000;
}

.xb-ctx-menu {
  position: fixed;
  z-index: 4001;
  min-width: 168px;
  padding: 4px 0;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
}

.xb-ctx-sub {
  position: absolute;
  left: calc(100% - 4px);
  top: -4px;
  z-index: 4002;
  min-width: 160px;
  max-height: 280px;
  overflow: auto;
  padding: 4px 0;
  background: #fff;
  border: 1px solid #e5e7eb;
  border-radius: 8px;
  box-shadow: 0 8px 24px rgba(15, 23, 42, 0.12);
}

.xb-ctx-item {
  position: relative;
  display: flex;
  align-items: center;
  gap: 8px;
  min-height: 24px;
  padding: 2px 10px;
  font-size: 12px;
  line-height: 1.2;
  color: #1f2937;
  cursor: pointer;
  white-space: nowrap;
}

.xb-ctx-item:hover {
  background: #f3f4f6;
}

.xb-ctx-item.disabled {
  color: #9ca3af;
  pointer-events: none;
}

.xb-ctx-item.danger,
.xb-ctx-item.danger span {
  color: #d03050;
}

.xb-ctx-arrow {
  margin-left: auto;
  color: #9ca3af;
}

.xb-ctx-sep {
  height: 1px;
  margin: 3px 0;
  background: #eceff3;
}

html.dark .xb-ctx-menu,
html.dark .xb-ctx-sub {
  background: #1f1f1f;
  border-color: #333;
}

html.dark .xb-ctx-item {
  color: #f3f4f6;
}

html.dark .xb-ctx-item:hover {
  background: #2a2a2a;
}
</style>
