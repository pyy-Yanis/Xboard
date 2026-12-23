<script setup lang="ts">
import { computed, onUnmounted, ref } from 'vue'
import { ftpExec } from '@/api'
import command from './serverSummary.sh?raw'

const props = defineProps<{ sessionId: string }>()
const data = ref<string[][]>([])
const error = ref('')
const updated = ref('')
const loading = ref(false)
const auto = ref(true)
const first = (key: string) => data.value.find(row => row[0] === key)?.slice(1) || []
const host = computed(() => first('Host'))
const chip = computed(() => first('Chip'))
const cpu = computed(() => first('CPU'))
const cpuLabels = ['用户', 'Nice', '系统', '空闲', 'I/O 等待', '硬中断', '软中断', '虚拟化等待']
function bytes(n: string | number) {
  let value = Math.max(0, Number(n))
  if (!Number.isFinite(value)) return '—'
  const units = ['B','KiB','MiB','GiB','TiB','PiB']
  let i = 0
  while (value >= 1024 && i < units.length - 1) { value /= 1024; i++ }
  return value.toFixed(i ? 1 : 0) + ' ' + units[i]
}
const facts = computed(() => {
  const seconds = Number(first('Up')[0])
  return [
    ['主机名', host.value[0]], ['操作系统', first('OS')[0] || host.value[1]],
    ['内核', host.value.slice(1,3).join(' ')], ['架构', host.value[3]],
    ['运行时间', Number.isFinite(seconds) ? Math.floor(seconds/86400)+' 天 '+Math.floor(seconds/3600%24)+' 小时 '+Math.floor(seconds/60%60)+' 分' : first('Uptime')[0]],
    ['负载 · 1 / 5 / 15 分钟', first('Load').join(' / ')],
    ['CPU 型号', chip.value[0]], ['逻辑处理器', chip.value[1]],
    ['采样频率', chip.value[2] && chip.value[2]+' MHz'], ['缓存', chip.value[3]],
  ]
})
const meters = computed(() => {
  const items = []
  if (cpu.value.length) items.push({name:'CPU', percent:Number(cpu.value[0]), detail:'本次采样'})
  for (const key of ['Memory','Swap']) {
    const [total,free] = first(key).map(Number)
    if (!Number.isFinite(total)) continue
    const used = total - free
    items.push({name:key === 'Memory' ? '内存' : '交换空间', percent:total ? used*100/total : 0,
      detail:total ? bytes(used)+' / '+bytes(total)+' · 可用 '+bytes(free) : '未启用'})
  }
  return items
})
const tables = computed(() => {
  const group = (key: string) => data.value.filter(row => row[0] === key)
  return [
    { title:'文件系统', headers:['挂载路径','设备','总量','已用','可用','使用率'],
      rows:group('Disk').map(([,dev,total,used,free,pct,path]) => [path,dev,bytes(total),bytes(used),bytes(free),pct]) },
    { title:'网络接口', headers:['接口','接收速度','发送速度','累计接收','累计发送'],
      rows:group('Net').map(([,name,rx,tx,down,up]) => [name,bytes(down)+'/s',bytes(up)+'/s',bytes(rx),bytes(tx)]) },
    { title:'内存占用前十的进程', headers:['进程','PID','CPU 平均占用','常驻内存'],
      rows:group('Proc').map(([,pid,pct,rss,name]) => [name,pid,pct+'%',bytes(rss)]) },
  ]
})
async function refresh() {
  if (loading.value) return
  loading.value = true
  try {
    const result = await ftpExec(props.sessionId, command, 8)
    const rows = result.split(/\r?\n/).map(line => line.split('\t'))
    if (!rows.some(r => r[0] === 'Host' && r[1])) throw new Error('远程主机未返回系统信息')
    data.value = rows
    updated.value = new Date().toLocaleTimeString()
    error.value = ''
  } catch (e) {
    error.value = String(e)
  } finally {
    loading.value = false
  }
}
void refresh()
const timer = setInterval(() => {
  if (auto.value && !document.hidden && !error.value) void refresh()
}, 15000)
onUnmounted(() => clearInterval(timer))
</script>

<template>
  <section class="summary">
    <header>
      <strong>{{ host[0] || '系统信息' }}</strong>
      <span v-if="updated">上次更新 {{ updated }}</span>
      <label><input v-model="auto" type="checkbox" /> 每 15 秒刷新</label>
      <button :disabled="loading" @click="refresh">{{ loading ? '读取中…' : '刷新' }}</button>
    </header>
    <p v-if="error" role="alert">刷新失败，自动刷新已暂停。{{ error }}</p>
    <template v-if="updated">
      <div class="meters">
        <article v-for="m in meters" :key="m.name">
          <b>{{ m.name }}　{{ m.percent.toFixed(1) }}%</b>
          <progress :value="m.percent" max="100" />
          <span>{{ m.detail }}</span>
        </article>
      </div>
      <dl>
        <div v-for="[label,value] in facts" :key="label"><dt>{{ label }}</dt><dd>{{ value || '—' }}</dd></div>
      </dl>
      <div v-if="cpu.length" class="cpu">
        <div v-for="(label,i) in cpuLabels" :key="label">{{ label }}<b>{{ cpu[i+1] }}%</b></div>
      </div>
      <article v-for="table in tables" :key="table.title">
        <h3>{{ table.title }}</h3>
        <table v-if="table.rows.length">
          <thead><tr><th v-for="label in table.headers" :key="label">{{ label }}</th></tr></thead>
          <tbody><tr v-for="(row,i) in table.rows" :key="i"><td v-for="(cell,j) in row" :key="j">{{ cell }}</td></tr></tbody>
        </table>
        <span v-else>当前系统未提供此项数据</span>
      </article>
    </template>
  </section>
</template>

<style scoped>
.summary { flex:1; min-height:0; min-width:0; overflow:auto; padding:16px; font-size:13px; font-variant-numeric:tabular-nums; }
header,.cpu { display:flex; align-items:center; gap:16px; flex-wrap:wrap; margin-bottom:16px; }
strong { margin-right:auto; font-size:16px; }
button { cursor:pointer; border:1px solid var(--xb-border); color:var(--xb-primary); background:var(--xb-surface); padding:5px 14px; border-radius:6px; }
.meters,dl { display:grid; grid-template-columns:repeat(auto-fit,minmax(210px,1fr)); gap:12px; }
dl { margin:20px 0; grid-template-columns:repeat(auto-fit,minmax(260px,1fr)); }
dd,.cpu b { display:block; margin:4px 0; overflow-wrap:anywhere; }
dt,span { color:var(--xb-text-secondary); font-size:12px; }
article { border:1px solid var(--xb-border); border-radius:8px; padding:14px; margin-bottom:12px; overflow:auto; }
progress { display:block; width:100%; height:8px; margin:10px 0; accent-color:var(--xb-primary); }
h3 { margin:0 0 10px; font-size:14px; }
table { border-collapse:collapse; width:100%; }
th,td { text-align:left; padding:7px; white-space:nowrap; border-bottom:1px solid var(--xb-border); }
th { background:var(--xb-surface-inset); }
</style>
