/// <reference path="../pb_data/types.d.ts" />
/**
 * bi_rows 增量加列：eliminate_teams（淘汰团队，审批「不接收」自动追加的团队名清单）。
 *
 * ⚠️ 这一列**刻意不写进** `src/utils/biRowFields.ts` 的 RAW/`BI_ROW_FIELDS`（口径同
 *    1797200000_add_bi_rows_handle_status.js 的 handle_status）：
 *    · buildRecord 只遍历映射表里的列，所以 BI 同步 / Excel 上传的 PATCH 永远不会带上它，
 *      审批里追加的团队名不会被下一次同步冲成空串；
 *    · snapshotSync 同样只遍历映射表，不会把空列回填进 data 快照（不产生无谓的全表重写）。
 *
 * 写入口：POST /api/bi/eliminate-teams（server/biEliminateTeams —— 追加去重 / 摘除都在服务端做，
 * 浏览器对 bi_rows 没有写权限）。触发点：composables/useNodeSubmit —— 团队提交「不接收」结论后异步追加。
 * 存储形态：逗号分隔的团队名（如 `美2组,TK`），见 src/utils/eliminateTeams。
 *
 * 位置：紧跟 handle_status（index 73）之后。
 */
migrate((app) => {
  const collection = app.findCollectionByNameOrId("pbc_1789660001");

  collection.fields.addAt(74, new Field({
    "autogeneratePattern": "",
    "help": "淘汰团队（审批中团队选「不接收」时自动追加）。不属于 BI 字段表，BI / Excel 同步不会覆盖",
    "hidden": false,
    "id": "txt1797300001",
    "max": 0,
    "min": 0,
    "name": "eliminate_teams",
    "pattern": "",
    "presentable": false,
    "primaryKey": false,
    "required": false,
    "system": false,
    "type": "text"
  }));

  return app.save(collection);
}, (app) => {
  const collection = app.findCollectionByNameOrId("pbc_1789660001");

  collection.fields.removeById("txt1797300001");

  return app.save(collection);
})
