/// <reference path="../pb_data/types.d.ts" />
/**
 * 角色 → 可访问页面（「规则设置 → 权限设置」勾选写入）。
 *
 * 一行一个角色（`role`：superAdmin / approval / normal，唯一索引），
 * `paths` 是该角色**允许访问**的路由路径数组（`router.options.routes` 里的业务路由 path）。
 *
 * 没有这一行 = 该角色走 `utils/permissions` 的静态权限表（默认口径，未登记路由放行）；
 * 有这一行 = `canAccess` 翻转为「勾了才放行」（运行时覆盖表，见 utils/routeAccess），
 * 路由守卫 / 侧边栏菜单 / 按钮门控共用同一判定，保存后立即生效。
 *
 * 规则：读 = 任何登录用户（守卫与菜单人人要判）；写 = 超级管理员
 * （管理员能改字段显示但改不了页面授权——这层是权限本身，口径更高）。
 */
migrate(app => {
  const collection = new Collection({
    createRule: '@request.auth.role = "superAdmin"',
    deleteRule: '@request.auth.role = "superAdmin"',
    fields: [
      {
        autogeneratePattern: '[a-z0-9]{15}',
        help: '',
        hidden: false,
        id: 'text1797100001',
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
        help: '角色档位（users.role 的值）：superAdmin / approval / normal，唯一索引建在它上面',
        hidden: false,
        id: 'text1797100002',
        max: 0,
        min: 0,
        name: 'role',
        pattern: '',
        presentable: true,
        primaryKey: false,
        required: true,
        system: false,
        type: 'text',
      },
      {
        help: '该角色可访问的路由路径数组（router 业务路由 path）；空数组 = 除保底页外全部禁访',
        hidden: false,
        id: 'json1797100003',
        maxSize: 20_000,
        name: 'paths',
        presentable: false,
        required: false,
        system: false,
        type: 'json',
      },
      {
        hidden: false,
        id: 'autodate1797100004',
        name: 'created',
        onCreate: true,
        onUpdate: false,
        presentable: false,
        system: false,
        type: 'autodate',
      },
      {
        hidden: false,
        id: 'autodate1797100005',
        name: 'updated',
        onCreate: true,
        onUpdate: true,
        presentable: false,
        system: false,
        type: 'autodate',
      },
    ],
    id: 'pbc_1797100000',
    indexes: [
      'CREATE UNIQUE INDEX `idx_role_route_rules_role` ON `role_route_rules` (`role`)',
    ],
    listRule: '@request.auth.id != ""',
    name: 'role_route_rules',
    system: false,
    type: 'base',
    updateRule: '@request.auth.role = "superAdmin"',
    viewRule: '@request.auth.id != ""',
  })

  return app.save(collection)
}, app => {
  const collection = app.findCollectionByNameOrId('pbc_1797100000')
  return app.delete(collection)
})
