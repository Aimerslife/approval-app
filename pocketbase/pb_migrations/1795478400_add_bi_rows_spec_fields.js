/**
 * bi_rows 增量加列：规格与售价 5 个 number 字段（2026-11 新 Excel 新增）。
 *
 * 来源：src/utils/biRowFields.ts 的 RAW 在「是否属于灯具」(is_lamp) 之后新增了 5 行。
 * 全量迁移（1789660100_updated_bi_rows.js）是「删除重建」式的，库里已有数据不能重跑，
 * 所以这里用增量迁移只加这 5 列 —— 新库走全量迁移、老库走这份，最终结构一致。
 *
 * 新列（PB fields index 25 起，紧跟 is_lamp 的 24）：
 *   pack_length_cm  包装尺寸-长(CM)
 *   pack_width_cm   包装尺寸-宽(CM)
 *   pack_height_cm  包装尺寸-高(CM)
 *   unit_weight_g   单品毛重(g)
 *   price           售价
 */
migrate((app) => {
  const collection = app.findCollectionByNameOrId("pbc_1789660001");

  collection.fields.addAt(25, new Field({
    "help": "包装尺寸-长(CM)（BI 中文字段名：包装尺寸-长(CM)）",
    "hidden": false,
    "id": "num1795478401",
    "max": null,
    "min": null,
    "name": "pack_length_cm",
    "onlyInt": false,
    "presentable": false,
    "required": false,
    "system": false,
    "type": "number"
  }));

  collection.fields.addAt(26, new Field({
    "help": "包装尺寸-宽(CM)（BI 中文字段名：包装尺寸-宽(CM)）",
    "hidden": false,
    "id": "num1795478402",
    "max": null,
    "min": null,
    "name": "pack_width_cm",
    "onlyInt": false,
    "presentable": false,
    "required": false,
    "system": false,
    "type": "number"
  }));

  collection.fields.addAt(27, new Field({
    "help": "包装尺寸-高(CM)（BI 中文字段名：包装尺寸-高(CM)）",
    "hidden": false,
    "id": "num1795478403",
    "max": null,
    "min": null,
    "name": "pack_height_cm",
    "onlyInt": false,
    "presentable": false,
    "required": false,
    "system": false,
    "type": "number"
  }));

  collection.fields.addAt(28, new Field({
    "help": "单品毛重(g)（BI 中文字段名：单品毛重(g)）",
    "hidden": false,
    "id": "num1795478404",
    "max": null,
    "min": null,
    "name": "unit_weight_g",
    "onlyInt": false,
    "presentable": false,
    "required": false,
    "system": false,
    "type": "number"
  }));

  collection.fields.addAt(29, new Field({
    "help": "售价（BI 中文字段名：售价）",
    "hidden": false,
    "id": "num1795478405",
    "max": null,
    "min": null,
    "name": "price",
    "onlyInt": false,
    "presentable": false,
    "required": false,
    "system": false,
    "type": "number"
  }));

  return app.save(collection);
}, (app) => {
  const collection = app.findCollectionByNameOrId("pbc_1789660001");

  collection.fields.removeById("num1795478401");
  collection.fields.removeById("num1795478402");
  collection.fields.removeById("num1795478403");
  collection.fields.removeById("num1795478404");
  collection.fields.removeById("num1795478405");

  return app.save(collection);
})
