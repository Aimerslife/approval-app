/**
 * 「淘汰团队」：审批流程维护的团队名清单（记录谁对这行数据「不接收 / 弃置」过）。
 *
 * 为什么单独一个模块（口径同 utils/handleStatus）：
 *   · 值只存在 bi_rows.eliminate_teams 真列里 —— 不在 data 快照、不在 BI 字段映射表，
 *     所以 BI 同步 / Excel 上传不会把它刷掉；
 *   · 历史的「不接收自动追加」逻辑已移除（2026-12-15），写入改由审批流程按需配置
 *     （如「数据修改」环节定向写列）。
 *
 * 存储形态：逗号分隔的团队名（如 `美2组,TK`）—— 表格展示 / 导出都按文本走。
 */

/** bi_rows 的真列名（取数 fields 与导出都要带上它，见 api.ts 的 fetchBiRows / fetchAllBiRows） */
export const ELIMINATE_TEAMS_COLUMN = 'eliminate_teams'

/** 页面行对象上的 key（也是表格列 key / 导出列 key；中文列名，与表格里其它列一致） */
export const ELIMINATE_TEAMS_KEY = '淘汰团队'

/** 把库里的原始值拆成团队名清单（兼容中英文逗号、多余空白；空值返回空数组） */
export function eliminateTeamsOf (value: unknown): string[] {
  return String(value ?? '')
    .split(/[,，]/)
    .map(s => s.trim())
    .filter(Boolean)
}

/**
 * 「数据修改」卡片可写的**表外列**白名单：中文列名 → bi_rows 真列。
 *
 * 「淘汰团队」不在 BI 字段映射表（否则 BI 同步会把它刷掉），但审批流程要往里
 * 追加团队名（需求口径 2026-12-15）—— 白名单特批 + **追加语义**（读现值 →
 * 逗号拆分去重 → 拼回，不是覆盖），前端（保存期校验 approvalFlow / 卡片候选）
 * 与服务端（server/biRowUpdate 的白名单归一）共用这一份，口径不会漂。
 */
export const DATA_UPDATE_EXTRA_FIELDS: Record<string, string> = {
  [ELIMINATE_TEAMS_KEY]: ELIMINATE_TEAMS_COLUMN,
}
