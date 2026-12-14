/// <reference path="../pb_data/types.d.ts" />
/**
 * bi_rows 增量加列：handle_status（处理情况，人工标记：淘汰 / 留存）。
 *
 * ⚠️ 这一列**刻意不写进** `src/utils/biRowFields.ts` 的 RAW/`BI_ROW_FIELDS`：
 *    · buildRecord 只遍历映射表里的列，所以 BI 同步 / Excel 上传的 PATCH 永远不会带上它，
 *      页面上标的「淘汰 / 留存」不会被下一次同步冲成空串；
 *    · snapshotSync 同样只遍历映射表，不会把空列回填进 data 快照（不产生无谓的全表重写）。
 *    反过来说：**不要**为了让它出现在产品卡片 / 列设置里就把它加进映射表 ——
 *    那等于把人工判定交给 BI 覆盖。
 *
 * 位置：紧跟 70 个业务列之后、data 快照之前（index 73）。
 * 老库走这份增量迁移，新库由全量迁移 + 本文件收敛到同一结构。
 */
migrate((app) => {
  const collection = app.findCollectionByNameOrId("pbc_1789660001");

  collection.fields.addAt(73, new Field({
    "autogeneratePattern": "",
    "help": "处理情况（人工标记：淘汰 / 留存）。不属于 BI 字段表，BI / Excel 同步不会覆盖",
    "hidden": false,
    "id": "txt1797200001",
    "max": 0,
    "min": 0,
    "name": "handle_status",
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

  collection.fields.removeById("txt1797200001");

  return app.save(collection);
})
