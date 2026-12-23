import type { ComputedRef, InjectionKey, Ref } from 'vue'
import type { CellEditorKind } from '@/components/GridCellEditor.vue'
import type { ColumnInfo } from '@/api'

export type TableEditState = {
  queryId: string
  table: string
  database: string
  columns: ColumnInfo[]
  originals: Record<string, unknown>[]
  committed: Record<string, unknown>[]
  deleted: Record<string, unknown>[]
}

export type ResultGridApi = {
  selectedRows: Ref<Set<number>>
  selectedCell: Ref<{ row: number; col: string } | null>
  editingCell: Ref<{ row: number; col: string } | null>
  editDraft: Ref<string>
  tableEdit: Ref<TableEditState | null>
  tableEditActive: ComputedRef<boolean>
  editorInitial: () => string
  cellEditorKind: (col: string) => CellEditorKind
  onDraft: (value: string) => void
  commitCellEdit: (value?: string) => void
  cancelCellEdit: () => void
  startCellEdit: (row: number, col: string, seed?: string) => void
  onTab: (row: number, col: string, shift: boolean) => void
  openResultRowMenu: (e: MouseEvent, row: number, col?: string) => void
}

export const RESULT_GRID_KEY: InjectionKey<ResultGridApi> = Symbol('result-grid')
