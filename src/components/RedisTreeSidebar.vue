<script setup lang="ts">
import { useRedisTreeRows } from '@/utils/useRedisTreeRows'
import { computed, h, ref } from 'vue'
import {
  AddOutline,
  CreateOutline,
  CubeOutline,
  GridOutline,
  FolderOutline,
  KeyOutline,
  RefreshOutline,
  TrashOutline,
} from '@vicons/ionicons5'
import {
  useMessage,
  NButton,
  NEmpty,
  NForm,
  NFormItem,
  NIcon,
  NInput,
  NInputNumber,
  NModal,
  NPopconfirm,
  NSpin,
  NTree,
  type TreeOption,
} from 'naive-ui'
import type { RedisProfile } from '@/stores/sessions'

const props = defineProps<{
  profiles: RedisProfile[]
  treeData: TreeOption[]
  connectedIds: string[]
  activeProfileId: string | null
  connectingId: string | null
  expandedKeys: string[]
  loadingDbKey: string | null
  loadingKeys: boolean
  refreshing: boolean
}>()

const emit = defineEmits<{
  select: [key: string]
  expand: [keys: string[]]
  connDblClick: [profileId: string]
  connect: [profileId: string]
  refresh: [profileId: string]
  save: [profile: RedisProfile]
  create: []
  remove: [profileId: string]
}>()

const message = useMessage()
const search = ref('')
const showModal = ref(false)
const editingId = ref<string | null>(null)
const form = ref<RedisProfile>({
  id: '',
  name: '',
  host: '127.0.0.1',
  port: 6379,
  password: '',
  db: 0,
})

const isConnected = computed(
  () => !!props.activeProfileId && props.connectedIds.includes(props.activeProfileId),
)

const filteredTree = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return props.treeData
  const filterNodes = (nodes: TreeOption[]): TreeOption[] =>
    nodes
      .map((node) => {
        const children = node.children ? filterNodes(node.children as TreeOption[]) : undefined
        const label = String(node.label ?? '').toLowerCase()
        if (label.includes(q) || (children && children.length)) return { ...node, children }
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

const treeRows = useRedisTreeRows(filteredTree, () => props.expandedKeys, 'db::')

function renderPrefix({ option }: { option: TreeOption }) {
  if (option.loadMore) return null
  const key = String(option.key)
  if (key.startsWith('redisFolder::')) return h(NIcon, { size: 16 }, () => h(FolderOutline))
  if (key.startsWith('db::')) return h(NIcon, { size: 16, color: 'var(--xb-primary)' }, () => h(GridOutline))
  if (key.startsWith('key::')) return h(NIcon, { size: 16, color: '#9ca3af' }, () => h(KeyOutline))
  return h(NIcon, { size: 16, color: 'var(--xb-primary)' }, () => h(CubeOutline))
}

function nodeProps({ option }: { option: TreeOption }) {
  const more = option.loadMore
  if (typeof more === 'function') return { onClick: () => more() }
  const key = String(option.key)
  if (key.startsWith('redisFolder::')) {
    return { onClick: () => {
      const keys = new Set(props.expandedKeys)
      if (keys.has(key)) keys.delete(key)
      else keys.add(key)
      emit('expand', [...keys])
    } }
  }
  return {}
}

function onSelect(keys: string[]) {
  const key = keys[0]
  if (key) emit('select', key)
}

function clickConn(profile: RedisProfile) {
  if (props.connectingId === profile.id) return
  emit('select', `conn:${profile.id}`)
  if (!props.connectedIds.includes(profile.id)) emit('connect', profile.id)
}

function dblClickConn(profile: RedisProfile) {
  if (props.connectingId) return
  emit('select', `conn:${profile.id}`)
  if (props.connectedIds.includes(profile.id)) emit('connDblClick', profile.id)
}

function openCreate() {
  emit('create')
}

function openEdit(profile: RedisProfile) {
  editingId.value = profile.id
  form.value = { ...profile }
  showModal.value = true
}

function saveForm() {
  if (!form.value.name.trim() || !form.value.host.trim()) {
    message.warning('\u8BF7\u586B\u5199\u540D\u79F0\u548C\u4E3B\u673A')
    return
  }
  emit('save', { ...form.value, id: form.value.id || crypto.randomUUID() })
  showModal.value = false
}
</script>

<template>
  <div class="db-tree-sidebar">
    <div class="sidebar-head">
      <span class="head-title">Redis</span>
      <div class="head-actions">
        <NButton
          v-if="isConnected"
          quaternary
          circle
          size="tiny"
          :title="'\u5237\u65B0 Keys'"
          :loading="refreshing || loadingKeys"
          @click="emit('refresh', activeProfileId!)"
        >
          <template #icon><NIcon><RefreshOutline /></NIcon></template>
        </NButton>
        <NButton quaternary circle size="tiny" :title="'\u65B0\u5EFA\u8FDE\u63A5'" @click="openCreate">
          <template #icon><NIcon><AddOutline /></NIcon></template>
        </NButton>
      </div>
    </div>

    <div class="conn-section">
      <div v-if="profiles.length" class="conn-list">
        <div
          v-for="p in profiles"
          :key="p.id"
          class="conn-item"
          :class="{
            active: activeProfileId === p.id,
            connected: connectedIds.includes(p.id),
            connecting: connectingId === p.id,
          }"
          @click="clickConn(p)"
          @dblclick.stop="dblClickConn(p)"
        >
          <div class="conn-icon">
            <NIcon size="18" color="var(--xb-primary)"><CubeOutline /></NIcon>
          </div>
          <span class="conn-dot" :class="{ on: connectedIds.includes(p.id), connecting: connectingId === p.id }" />
          <div class="conn-info">
            <span class="conn-name">{{ p.name }}</span>
            <span class="conn-host">{{ p.host }}:{{ p.port }} / DB{{ p.db }}</span>
          </div>
          <NSpin v-if="connectingId === p.id" size="small" class="conn-spin" />
          <div v-else class="conn-btns" @click.stop>
            <NButton quaternary circle size="tiny" @click="openEdit(p)">
              <template #icon><NIcon><CreateOutline /></NIcon></template>
            </NButton>
            <NPopconfirm @positive-click="emit('remove', p.id)">
              <template #trigger>
                <NButton quaternary circle size="tiny">
                  <template #icon><NIcon><TrashOutline /></NIcon></template>
                </NButton>
              </template>
              {{ '\u786E\u5B9A\u5220\u9664\uFF1F' }}
            </NPopconfirm>
          </div>
        </div>
      </div>
      <div v-else class="conn-empty" @click="openCreate">
        <span>{{ '\u70B9\u51FB + \u6DFB\u52A0 Redis \u8FDE\u63A5' }}</span>
      </div>
    </div>

    <div class="search-box">
      <NInput
        v-model:value="search"
        size="small"
        :placeholder="'\u641C\u7D22 DB / Key...'"
        clearable
        :disabled="!isConnected"
      />
    </div>

    <div class="tree-wrap">
      <NTree
        v-if="filteredTree.length"
        block-line
        :cancelable="false"
        :data="treeRows"
        :expanded-keys="expandedKeys"
        :render-prefix="renderPrefix"
        :node-props="nodeProps"
        @update:selected-keys="onSelect"
        @update:expanded-keys="emit('expand', $event)"
      />
      <NEmpty
        v-else-if="isConnected"
        size="small"
        :description="'\u6682\u65E0\u6570\u636E\u5E93'"
        style="margin-top: 48px"
      />
      <NEmpty
        v-else
        size="small"
        :description="'\u70B9\u51FB\u4E0A\u65B9\u8FDE\u63A5\u4EE5\u6D4F\u89C8 DB / Key'"
        style="margin-top: 48px"
      />
      <div v-if="loadingKeys || loadingDbKey" class="tree-loading">
        <NSpin size="small" />
        <span>{{ '\u52A0\u8F7D Keys...' }}</span>
      </div>
    </div>

    <NModal v-model:show="showModal" preset="card" :title="editingId ? '\u7F16\u8F91\u8FDE\u63A5' : '\u65B0\u5EFA\u8FDE\u63A5'" style="width: 420px">
      <NForm label-placement="left" label-width="70">
        <NFormItem :label="'\u540D\u79F0'">
          <NInput v-model:value="form.name" :placeholder="'\u672C\u5730 Redis'" />
        </NFormItem>
        <NFormItem :label="'\u4E3B\u673A'">
          <NInput v-model:value="form.host" placeholder="127.0.0.1" />
        </NFormItem>
        <NFormItem :label="'\u7AEF\u53E3'">
          <NInputNumber v-model:value="form.port" :min="1" :max="65535" style="width: 100%" />
        </NFormItem>
        <NFormItem :label="'\u5BC6\u7801'">
          <NInput v-model:value="form.password" type="password" show-password-on="click" />
        </NFormItem>
        <NFormItem label="DB">
          <NInputNumber v-model:value="form.db" :min="0" :max="255" style="width: 100%" />
        </NFormItem>
      </NForm>
      <template #footer>
        <NButton @click="showModal = false">{{ '\u53D6\u6D88' }}</NButton>
        <NButton type="primary" @click="saveForm">{{ '\u4FDD\u5B58' }}</NButton>
      </template>
    </NModal>
  </div>
</template>

<style scoped>
.db-tree-sidebar {
  flex: 0 0 260px;
  width: 260px;
  height: 100%;
  display: flex;
  flex-direction: column;
  border-right: 1px solid var(--n-border-color, rgba(0, 0, 0, 0.12));
  background: var(--xb-surface);
  overflow: hidden;
}

.sidebar-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 12px 8px;
  border-bottom: 1px solid var(--n-border-color, rgba(0, 0, 0, 0.06));
  flex-shrink: 0;
}

.head-title {
  font-size: 13px;
  font-weight: 700;
}

.head-actions {
  display: flex;
  gap: 2px;
}

.conn-section {
  flex-shrink: 0;
  padding: 8px 8px 4px;
  border-bottom: 1px solid var(--xb-border-soft);
  background: var(--xb-surface);
}

.conn-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
  max-height: 160px;
  overflow-y: auto;
}

.conn-item {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 6px 8px;
  border-radius: 8px;
  cursor: pointer;
  font-size: 12px;
  border: 1px solid transparent;
  min-width: 0;
}

.conn-item:hover {
  background: rgba(0, 0, 0, 0.025);
}

.conn-item.active {
  background: rgba(0, 0, 0, 0.03);
  border-color: rgba(0, 0, 0, 0.06);
}

.conn-item.connecting {
  opacity: 0.85;
  pointer-events: none;
}

.conn-icon {
  flex-shrink: 0;
  width: 28px;
  height: 28px;
  display: flex;
  align-items: center;
  justify-content: center;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.1);
}

.conn-dot {
  width: 7px;
  height: 7px;
  border-radius: 50%;
  background: #d1d5db;
  flex-shrink: 0;
}

.conn-dot.on {
  background: #10b981;
  box-shadow: 0 0 0 2px rgba(16, 185, 129, 0.3);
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
  gap: 1px;
}

.conn-name {
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.conn-host {
  font-size: 11px;
  color: #9ca3af;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.conn-btns {
  display: none;
  gap: 2px;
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

.search-box {
  padding: 8px 10px;
  flex-shrink: 0;
}

.tree-wrap {
  flex: 1 1 0;
  overflow-y: auto;
  padding: 0 4px 8px;
  min-height: 0;
  position: relative;
}

.tree-loading {
  position: absolute;
  bottom: 8px;
  left: 50%;
  transform: translateX(-50%);
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 4px 10px;
  background: var(--xb-surface);
  border: 1px solid var(--n-border-color);
  border-radius: 12px;
  font-size: 11px;
  color: #9ca3af;
}
</style>
