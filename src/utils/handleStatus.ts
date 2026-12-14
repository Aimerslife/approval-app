/**
 * handleStatus.ts
 *
 * 「处理情况」：数据行上的**人工判定**标记，只有两个业务取值 —— 淘汰 / 留存。
 *
 * ## 为什么单独一个模块
 *
 * 这一列存在 `bi_rows.handle_status`（真列），但**不在** `utils/biRowFields` 的字段映射表里：
 *   · `server/biSync` 的 buildRecord 只写映射表里的列 → BI 同步 / Excel 上传不会覆盖它；
 *   · `server/snapshotSync` 只把映射表里的列回填进 `data` → 不会把空列刷进快照。
 * 也就是说：**它是页面自己维护的列**，数据源给不了、也不该给。
 *
 * 行对象上的 key 用中文（`处理情况`），与表格里其它字段一致（单元格读 `row['处理情况']`）；
 * PB 列名是 ASCII（`handle_status`），筛选用它（见 utils/biQuery 的 biColumnOf）。
 */

/** bi_rows 的 ASCII 列名 */
export const HANDLE_STATUS_COLUMN = 'handle_status'

/** 页面行对象上的 key（也是表格列 key / 筛选 field） */
export const HANDLE_STATUS_KEY = '处理情况'

/** 可选值（顺序即下拉顺序）。空串 = 未标记，不是一个可选项 */
export const HANDLE_STATUS_OPTIONS: readonly string[] = ['淘汰', '留存']

/** 空串表示"未标记"（PB 里就是空文本） */
export type HandleStatus = '' | '淘汰' | '留存'

/**
 * 把外部来的值归一成 淘汰 / 留存 / 空串。
 *
 * 只认这两个词（去掉首尾空格，顺手把全角空格换成半角 —— Excel 复制出来的值常带）；
 * 其它任何值（脏数据、旧口径的 0/1）都退化成"未标记"，
 * 而不是猜一个含义 —— 猜错等于替业务做了决定。
 */
export function normalizeHandleStatus (value: unknown): HandleStatus {
  const s = String(value ?? '').replace(/[\u3000\u00A0]/g, ' ').trim()
  return s === '淘汰' || s === '留存' ? s : ''
}
