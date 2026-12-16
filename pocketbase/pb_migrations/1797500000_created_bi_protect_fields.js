/// <reference path="../pb_data/types.d.ts" />
/**
 * BI 字段保护清单（「数据 → 字段保护」）。
 *
 * 背景：BI 同步 / Excel 上传对**已存在的行**是"按唯一键整行覆盖"的替换语义 ——
 * 审批流程运行期（「数据修改」卡片）回写到 bi_rows 的字段（接收数量、处理状态这类
 * 人工/流程值），下一次同步就会被 BI 的值冲掉。
 *
 * 这张集合只存**字段名清单**，不存业务数据：一行一个受保护的 BI 中文列名（`field_key`，
 * 与 src/utils/biRowFields.ts 的 key 对齐，唯一索引防重）。生效方式在 server/biSync.ts：
 * 更新已存在的行时，受保护字段从 PATCH 载荷里省略（PB 的 PATCH 只更新提交的字段，
 * 省略 = 保留库内现值），差异判定也把它们剔除 —— 否则每次同步都会把"值没变"误判成"有更新"。
 *
 * 口径（2026-12-14 与需求定案）：
 *   · 只保护**字段值**，不保护**行**：整行从 BI 导出里消失时该行仍会被删除（替换语义）；
 *   · 新增行不受影响（没有"旧值"可保，全字段写入）；
 *   · **「清空 BI 数据」不清这张清单**（server/purgeData.ts 的 PURGE_KEPT 里有它）——
 *     清空的是可从 BI 重新拉回的镜像，保护清单是人工配置，删了就得重新勾一遍。
 *
 * 规则：读 = 任何登录用户（前端要展示清单）；写 = 管理员及以上（与 field_visibility_rules 同档）。
 */
migrate(app => {
  const collection = new Collection({
    createRule: '@request.auth.role = "superAdmin" || @request.auth.role = "approval"',
    deleteRule: '@request.auth.role = "superAdmin" || @request.auth.role = "approval"',
    fields: [
      {
        autogeneratePattern: '[a-z0-9]{15}',
        help: '',
        hidden: false,
        id: 'text1797500001',
        max: 15,
        min: 15,
        name: 'id',
        pattern: '^[a-z0-9]+$',
        presentable: false,
        primaryKey: true,
        required: true,
        system: true,
        type: 'text',
      },
      {
        autogeneratePattern: '',
        help: '受保护的 BI 中文列名（biRowFields 的 key，如「接收数量」），唯一索引建在它上面',
        hidden: false,
        id: 'text1797500002',
        max: 0,
        min: 0,
        name: 'field_key',
        pattern: '',
        presentable: true,
        primaryKey: false,
        required: true,
        system: false,
        type: 'text',
      },
      {
        autogeneratePattern: '',
        help: '对应的 PocketBase ASCII 列名（展示/排错用，真正生效以 field_key 归一为准）',
        hidden: false,
        id: 'text1797500003',
        max: 0,
        min: 0,
        name: 'field',
        pattern: '',
        presentable: false,
        primaryKey: false,
        required: false,
        system: false,
        type: 'text',
      },
      {
        autogeneratePattern: '',
        help: '备注（如「审批流程回写，勿覆盖」；可空）',
        hidden: false,
        id: 'text1797500004',
        max: 0,
        min: 0,
        name: 'note',
        pattern: '',
        presentable: false,
        primaryKey: false,
        required: false,
        system: false,
        type: 'text',
      },
      {
        hidden: false,
        id: 'autodate1797500005',
        name: 'created',
        onCreate: true,
        onUpdate: false,
        presentable: false,
        system: false,
        type: 'autodate',
      },
      {
        hidden: false,
        id: 'autodate1797500006',
        name: 'updated',
        onCreate: true,
        onUpdate: true,
        presentable: false,
        system: false,
        type: 'autodate',
      },
    ],
    id: 'pbc_1797500000',
    indexes: [
      'CREATE UNIQUE INDEX `idx_bi_protect_fields_key` ON `bi_protect_fields` (`field_key`)',
    ],
    listRule: '@request.auth.id != ""',
    name: 'bi_protect_fields',
    system: false,
    type: 'base',
    updateRule: '@request.auth.role = "superAdmin" || @request.auth.role = "approval"',
    viewRule: '@request.auth.id != ""',
  })

  return app.save(collection)
}, app => {
  const collection = app.findCollectionByNameOrId('pbc_1797500000')
  return app.delete(collection)
})
