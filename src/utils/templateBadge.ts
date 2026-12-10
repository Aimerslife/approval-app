/**
 * 审批模板的「标志」：模板管理页表格上的彩色 chip（预设三选 / 自定义文本）。
 *
 * 只是**分类标签**（2026-12-10 与需求对齐）：单据时间线的弃置段渲染**不读它** ——
 * 走到弃置环节的那几环由流程结构自动标出段首「进入弃置流程」与背景色
 * （见 utils/approvalRuntime 的 discardMarksOf），与整张单打什么标志无关。
 *
 * 为什么是自由文本而不是枚举：业务上会冒出新的分类叫法（「模板流程」就是后来加的），
 * 自定义直接存原文，渲染侧查不到预设就按「自定义」样式显示 —— 不需要字典表。
 *
 * 存储口径（app_chain.badge / 单据快照 chain.badge，见 pb_migrations/1796809000）：
 * 存**码**（预设）或**原文**（自定义），空串 / 缺字段 = 未设置。
 */

/** 一个标志的展示信息（表格 chip 与编辑下拉共用） */
export interface TemplateBadgeMeta {
  /** chip 上显示的文案 */
  label: string
  /** chip 颜色（Vuetify 色名） */
  color: string
  /** 是否预设（false = 用户自定义文本） */
  preset: boolean
}

/** 预设标志：码 → 展示信息（顺序即编辑下拉的候选顺序） */
export const TEMPLATE_BADGES: Record<string, TemplateBadgeMeta> = {
  normal: { label: '正常审批流', color: 'success', preset: true },
  discard: { label: '弃置环节', color: 'warning', preset: true },
  ref: { label: '模板流程', color: 'info', preset: true },
}

/** 编辑下拉的候选文案（预设的 label） */
export const TEMPLATE_BADGE_LABELS = Object.values(TEMPLATE_BADGES).map(m => m.label)

/** badge 字段值 → chip 展示信息：预设查表，其它一律按自定义原文（查不到不猜）；未设置 → undefined */
export function badgeMetaOf (badge?: string | null): TemplateBadgeMeta | undefined {
  const key = String(badge ?? '').trim()
  if (!key) {
    return undefined
  }
  return TEMPLATE_BADGES[key] ?? { label: key, color: 'secondary', preset: false }
}

/** 文案 → 存储码：预设按 label 反查；其它文本原样存（= 自定义标志）；空 = 清除标志 */
export function badgeValueOfText (text?: string | null): string {
  const t = String(text ?? '').trim()
  if (!t) {
    return ''
  }
  const hit = Object.entries(TEMPLATE_BADGES).find(([, m]) => m.label === t)
  return hit ? hit[0] : t
}

/** 存储码 → 编辑下拉回显文案：预设取 label，自定义取原文 */
export function badgeTextOfValue (badge?: string | null): string {
  const key = String(badge ?? '').trim()
  if (!key) {
    return ''
  }
  return TEMPLATE_BADGES[key]?.label ?? key
}

/** 这张模板/单据的标志是「正常审批流」吗（分类比对用；不参与弃置段渲染判定） */
export function isNormalBadge (badge?: string | null): boolean {
  return String(badge ?? '').trim() === 'normal'
}

/** 这张模板/单据的标志是「弃置环节」吗（分类比对用；不参与弃置段渲染判定） */
export function isDiscardBadge (badge?: string | null): boolean {
  return String(badge ?? '').trim() === 'discard'
}
