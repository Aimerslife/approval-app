/// <reference path="../pb_data/types.d.ts" />
/**
 * 部门 → 数据字段显隐（「规则设置 → 数据字段显示」）。
 *
 * 一行一个部门，`dept_path`（如「总经理 / 财务部 / 财务BP组」）是唯一键——
 * 部门名可能重名，路径才是身份；`dept` / `dept_id` 只用于展示与排错。
 *
 * 只存**隐藏**的字段（`hidden_fields`，BI 字段 key 的数组）：
 *   · 空数组 / 压根没有这一行 = 不限制，沿用字段清单的默认可见性（默认全部可见）；
 *   · 没存过的字段永远按"可见"处理，BI 新增字段不会被旧配置意外藏起来
 *     （与 users.preferences.columnVisibility 的稀疏口径一致）。
 *
 * 生效方式：登录人的 `users.department_path` 命中同路径的规则时，
 * 该部门成员的「数据管理 / 任务」表格不再渲染这些字段（见 stores/fieldVisibility
 * 与 composables/useDataTableLayout）。
 *
 * 规则：读 = 任何登录用户（前端要按部门取自己的规则）；写 = 管理员及以上。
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
        id: 'text1797000001',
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
        help: '飞书部门 open_department_id：部门改名后仍能对上（仅展示与排错用，匹配以 dept_path 为准）',
        hidden: false,
        id: 'text1797000002',
        max: 0,
        min: 0,
        name: 'dept_id',
        pattern: '',
        presentable: false,
        primaryKey: false,
        required: false,
        system: false,
        type: 'text',
      },
      {
        autogeneratePattern: '',
        help: '部门名（通讯录树节点名，仅展示用）',
        hidden: false,
        id: 'text1797000003',
        max: 0,
        min: 0,
        name: 'dept',
        pattern: '',
        presentable: true,
        primaryKey: false,
        required: true,
        system: false,
        type: 'text',
      },
      {
        autogeneratePattern: '',
        help: '部门完整路径，如「总经理 / 财务部 / 财务BP组」：与 users.department_path 同一口径，唯一索引建在它上面',
        hidden: false,
        id: 'text1797000004',
        max: 0,
        min: 0,
        name: 'dept_path',
        pattern: '',
        presentable: false,
        primaryKey: false,
        required: true,
        system: false,
        type: 'text',
      },
      {
        help: '该部门隐藏的 BI 字段 key 数组；空数组 = 不限制（默认全部可见）',
        hidden: false,
        id: 'json1797000005',
        maxSize: 20_000,
        name: 'hidden_fields',
        presentable: false,
        required: false,
        system: false,
        type: 'json',
      },
      {
        hidden: false,
        id: 'autodate1797000006',
        name: 'created',
        onCreate: true,
        onUpdate: false,
        presentable: false,
        system: false,
        type: 'autodate',
      },
      {
        hidden: false,
        id: 'autodate1797000007',
        name: 'updated',
        onCreate: true,
        onUpdate: true,
        presentable: false,
        system: false,
        type: 'autodate',
      },
    ],
    id: 'pbc_1797000000',
    indexes: [
      'CREATE UNIQUE INDEX `idx_field_visibility_rules_dept_path` ON `field_visibility_rules` (`dept_path`)',
    ],
    listRule: '@request.auth.id != ""',
    name: 'field_visibility_rules',
    system: false,
    type: 'base',
    updateRule: '@request.auth.role = "superAdmin" || @request.auth.role = "approval"',
    viewRule: '@request.auth.id != ""',
  })

  return app.save(collection)
}, app => {
  const collection = app.findCollectionByNameOrId('pbc_1797000000')
  return app.delete(collection)
})
