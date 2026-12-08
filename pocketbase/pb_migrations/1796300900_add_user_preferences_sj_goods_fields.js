/// <reference path="../pb_data/types.d.ts" />
/**
 * user_preferences 补三个「责任审批页」独立的产品字段设置（json）字段。
 *
 * ## 为什么必须有
 *
 * 责任审批页（pages/singleJudge.vue）这次把产品数据从「行内展开块」改成了
 * **表格行内列**（与主页审批单表格同一版式），并给它配了一套**独立的**
 * 字段显隐 / 高亮 / 排序偏好，键分别是
 * `sjGoodsVisibility` / `sjGoodsHighlight` / `sjGoodsOrder`。
 *
 * 为什么不复用 GoodsInfo 的 `goodsField*`：那边是「审批抽屉 / 产品卡」的**详情视图**偏好
 * （每字段一行纵排、默认全显示），这一页是**表格行内列**——两边列的粒度、默认口径、
 * 使用场景都不同，各存一套互不干扰（详情里关掉的字段，责任审批页还显示着，不是 bug）。
 *
 * ## 为什么必须有迁移（血泪史）
 *
 * **PB 对 schema 中不存在的字段是静默忽略的**：update 请求照样返回 200、
 * 库里一个字节都没写进去、前端也拿不到任何错误。
 * 表现就是「字段设置改完，刷新 / 换设备又全变回默认」，看日志完全查不出来
 * （goodsFieldVisibility 这次踩过，见 1792108900 迁移的注释）。
 *
 * ## 口径
 *
 * 三个字段与 goodsField* 同一套：**只存与默认值不同的项** ——
 *   显隐存"被关掉的"、高亮存"被勾上的"（默认不高亮）、顺序只在真的重排过时才写全量。
 */
migrate((app) => {
  const collection = app.findCollectionByNameOrId("pbc_1789400001")

  // 插在 approvalPanelOpen 之后、created 之前（位置只为后台看起来整齐，不影响功能）
  collection.fields.addAt(9, new Field({
    "help": "责任审批页产品列的显隐。只存被关掉的项。",
    "hidden": false,
    "id": "json1796300901",
    "maxSize": 0,
    "name": "sjGoodsVisibility",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "json"
  }))

  collection.fields.addAt(10, new Field({
    "help": "责任审批页产品列的高亮。只存被勾上的项（默认不高亮）。",
    "hidden": false,
    "id": "json1796300902",
    "maxSize": 0,
    "name": "sjGoodsHighlight",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "json"
  }))

  collection.fields.addAt(11, new Field({
    "help": "责任审批页产品列的排列顺序（字段 key 数组）。没重排过就留空，读取侧回落默认顺序。",
    "hidden": false,
    "id": "json1796300903",
    "maxSize": 0,
    "name": "sjGoodsOrder",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "json"
  }))

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("pbc_1789400001")

  collection.fields.removeByName("sjGoodsVisibility")
  collection.fields.removeByName("sjGoodsHighlight")
  collection.fields.removeByName("sjGoodsOrder")

  return app.save(collection)
})
