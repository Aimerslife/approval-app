/// <reference path="../pb_data/types.d.ts" />
/**
 * 「部门责任人」表 —— 规则表那 10 个部门（公司 / 运营销售 / 开发 / …）各自的责任人名单，
 * 在「角色设置 → 责任划分 → 责任人设置」页签里从通讯录点名维护。
 *
 * 为什么是**独立一张表**、而不是挂在 responsibility_rules 每条规则上：
 * 责任人跟着**部门**走，不跟着二级原因走 —— 同一个"开发"部门在 24 条规则里承担不同比率，
 * 但负这份责的人是同一批；挂在规则上意味着同一个部门要点 24 遍，改一次人要动全表。
 *
 * 存储形状：一个部门一行（dept 唯一），owners 为 json 数组、只存展示所需的最小快照
 * （见 ResponsibilityOwner）：[{ open_id, name, email, department_path }, …]。
 * 头像不进库，展示时按 open_id 现查（stores/avatarDirectory）。
 * 没配过人的部门**没有行**（读侧统一回落空名单），没有"空数组行"的噪音。
 *
 * 规则（与 responsibility_rules 同口径）：
 *   · 读：任何登录用户；
 *   · 写：管理员及以上 —— 权限判断不能只做在前端。
 */
migrate((app) => {
  const collection = new Collection({
    "createRule": "@request.auth.role = \"superAdmin\" || @request.auth.role = \"approval\"",
    "deleteRule": "@request.auth.role = \"superAdmin\" || @request.auth.role = \"approval\"",
    "fields": [
      {
        "autogeneratePattern": "[a-z0-9]{15}",
        "help": "",
        "hidden": false,
        "id": "text1796000001",
        "max": 15,
        "min": 15,
        "name": "id",
        "pattern": "^[a-z0-9]+$",
        "presentable": false,
        "primaryKey": true,
        "required": true,
        "system": true,
        "type": "text"
      },
      {
        "autogeneratePattern": "",
        "help": "部门名：规则表那 10 列之一（公司 / 运营/销售 / 开发 / 研发 / 合规管理 / 设计部 / PMC / 采购部 / 物流部 / 工厂）",
        "hidden": false,
        "id": "text1796000002",
        "max": 0,
        "min": 0,
        "name": "dept",
        "pattern": "",
        "presentable": true,
        "primaryKey": false,
        "required": true,
        "system": false,
        "type": "text"
      },
      {
        "help": "该部门的责任人（通讯录点名，可多个）：[{ open_id, name, email, department_path }, …]",
        "hidden": false,
        "id": "json1796000003",
        "maxSize": 2000000,
        "name": "owners",
        "presentable": false,
        "required": false,
        "system": false,
        "type": "json"
      },
      {
        "hidden": false,
        "id": "autodate1796000004",
        "name": "created",
        "onCreate": true,
        "onUpdate": false,
        "presentable": false,
        "system": false,
        "type": "autodate"
      },
      {
        "hidden": false,
        "id": "autodate1796000005",
        "name": "updated",
        "onCreate": true,
        "onUpdate": true,
        "presentable": false,
        "system": false,
        "type": "autodate"
      }
    ],
    "id": "pbc_1796000000",
    "indexes": [
      "CREATE UNIQUE INDEX idx_pbc_1796000000_dept ON responsibility_owners (dept)"
    ],
    "listRule": "@request.auth.id != \"\"",
    "name": "responsibility_owners",
    "system": false,
    "type": "base",
    "updateRule": "@request.auth.role = \"superAdmin\" || @request.auth.role = \"approval\"",
    "viewRule": "@request.auth.id != \"\""
  });

  return app.save(collection);
}, (app) => {
  const collection = app.findCollectionByNameOrId("pbc_1796000000");
  return app.delete(collection);
})
