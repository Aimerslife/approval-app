import { PRODUCT_FIELDS } from '@/utils/productFields'

/**
 * **部门 → 数据字段显隐**（纯逻辑，不碰 PocketBase）。
 *
 * 数据源是 `field_visibility_rules` 集合（见 pocketbase/pb_migrations/1797000000），
 * 只存**隐藏**的字段 key：没存过 / 没有这一行 = 不限制（默认全部可见），
 * 这样 BI 增删字段时不需要回填配置，新字段也不会被旧配置意外藏起来。
 *
 * ## 谁生效
 * 按登录人的 `users.department_path`（如「总经理 / 财务部 / 财务BP组」）取规则：
 *   · 该部门自己配过 → 用它；
 *   · 没配过 → **继承最近的上级部门**规则（配「财务部」能覆盖其下所有子部门，
 *     子部门再单独配则覆盖上级）—— 否则管理员在树上选一个父部门配完会"看起来没生效"；
 *   · 一路都没有 → 不限制。
 * 匹配一律按**路径**（部门名会重名）；登录人没有 department_path 时才退回按部门名匹配，
 * 且只在同名规则唯一时生效（同名多义宁可不限制，也不能藏错人的字段）。
 *
 * 调用方：stores/fieldVisibility（取数 + 缓存）与 composables/useDataTableLayout（过滤列）。
 */
export interface FieldVisibilityRule {
  /** 飞书部门 open_department_id（仅排错用，匹配不看它） */
  dept_id?: string
  /** 部门名（树节点名，展示用） */
  dept: string
  /** 部门完整路径，唯一键；口径与 users.department_path 一致（名字以「 / 」连接） */
  dept_path: string
  /** 该部门隐藏的 BI 字段 key；空数组 = 不限制 */
  hidden_fields: string[]
}

/** 登录人的部门身份（users 上的两个字段） */
export interface DeptIdentity {
  department?: string
  department_path?: string
}

/** 字段清单里的全部 key（配置里混进未知 key 时忽略，BI 删字段后不会残留脏数据） */
const FIELD_KEYS = new Set(PRODUCT_FIELDS.map(f => f.key))

/** 路径口径统一：去空白、丢空段、用「 / 」连接（"a/b" 与 " a / b " 视为同一条） */
export function normalizeDeptPath (value: unknown): string {
  return String(value ?? '')
    .split('/')
    .map(part => part.trim())
    .filter(Boolean)
    .join(' / ')
}

/** 路径的最后一段（部门名） */
export function deptNameOfPath (value: unknown): string {
  const parts = normalizeDeptPath(value).split(' / ')
  return parts.at(-1) ?? ''
}

/**
 * 清洗隐藏字段清单：只留字段清单里已知的 key、去重、保持字段清单顺序。
 * 非数组输入按"没有隐藏"处理 —— 配置坏掉时宁可多显示，也不能把表格整空。
 */
export function normalizeHiddenFields (value: unknown): string[] {
  if (!Array.isArray(value)) {
    return []
  }
  const picked = new Set<string>()
  for (const raw of value) {
    const key = String(raw ?? '').trim()
    if (key && FIELD_KEYS.has(key)) {
      picked.add(key)
    }
  }
  return PRODUCT_FIELDS.map(f => f.key).filter(key => picked.has(key))
}

/** 把 PB 记录清洗成规则；部门路径为空（脏数据）时返回 null，调用方直接丢弃 */
export function normalizeFieldVisibilityRule (raw: unknown): FieldVisibilityRule | null {
  const record = (raw ?? {}) as Record<string, unknown>
  const deptPath = normalizeDeptPath(record.dept_path)
  if (!deptPath) {
    return null
  }
  return {
    dept_id: String(record.dept_id ?? '').trim(),
    dept: String(record.dept ?? '').trim() || deptNameOfPath(deptPath),
    dept_path: deptPath,
    hidden_fields: normalizeHiddenFields(record.hidden_fields),
  }
}

export interface ResolvedFieldRule {
  rule: FieldVisibilityRule
  /** true = 该部门没有自己的规则，命中的是上级部门（界面据此提示"继承自 …"） */
  inherited: boolean
}

/** 从"最具体"到"最上层"的路径候选：整条 → 去掉末段 → … → 顶层 */
function ancestorPaths (deptPath: string): string[] {
  const parts = deptPath.split(' / ').filter(Boolean)
  const out: string[] = []
  for (let end = parts.length; end > 0; end--) {
    out.push(parts.slice(0, end).join(' / '))
  }
  return out
}

/**
 * 找出该部门生效的规则：先按路径逐级向上找（含继承），
 * 登录人没有路径时再按部门名兜底（同名规则唯一才采用）。
 */
export function resolveFieldVisibility (
  rules: readonly FieldVisibilityRule[],
  identity: DeptIdentity | null | undefined,
): ResolvedFieldRule | null {
  if (rules.length === 0 || !identity) {
    return null
  }

  const byPath = new Map<string, FieldVisibilityRule>()
  for (const rule of rules) {
    const path = normalizeDeptPath(rule.dept_path)
    if (path && !byPath.has(path)) {
      byPath.set(path, rule)
    }
  }

  const ownPath = normalizeDeptPath(identity.department_path)
  if (ownPath) {
    const chain = ancestorPaths(ownPath)
    for (const [i, element] of chain.entries()) {
      const hit = byPath.get(element!)
      if (hit) {
        return { rule: hit, inherited: i > 0 }
      }
    }
    // 有路径但没命中任何一级：不再按名字兜底（同一名字在别的分支下可能是另一个部门）
    return null
  }

  const name = String(identity.department ?? '').trim()
  if (!name) {
    return null
  }
  const named = rules.filter(rule => rule.dept === name || deptNameOfPath(rule.dept_path) === name)
  return named.length === 1 ? { rule: named[0]!, inherited: false } : null
}

/** 该身份应隐藏的字段集合（没有规则 = 空集合 = 全部可见） */
export function hiddenFieldsFor (
  rules: readonly FieldVisibilityRule[],
  identity: DeptIdentity | null | undefined,
): Set<string> {
  const resolved = resolveFieldVisibility(rules, identity)
  // 再清洗一遍：调用方可能直接构造规则（PB 记录走 normalizeFieldVisibilityRule，但这里兜住脏值）
  return resolved ? new Set(normalizeHiddenFields(resolved.rule.hidden_fields)) : new Set<string>()
}

/** 该规则下还剩多少个可见字段（界面上的「x / y」） */
export function visibleFieldCount (hidden: readonly string[]): number {
  return PRODUCT_FIELDS.length - normalizeHiddenFields(hidden).length
}

/**
 * 保存前的校验：至少留一个可见字段。
 * 全隐藏 = 表格没有任何数据列，页面等于空表，属于误操作，直接拦下。
 */
export function findFieldVisibilityProblem (hidden: readonly string[]): string | null {
  if (visibleFieldCount(hidden) < 1) {
    return '至少要保留一个可见字段'
  }
  return null
}
