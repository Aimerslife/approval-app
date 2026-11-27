/// <reference path="../pb_data/types.d.ts" />
/**
 * 给 approval_chain 加 loss_calc（损耗测算回写快照，json 字段）。
 *
 * 为什么需要：损耗测算页（/lossCalc）目前是纯内存演算，算完关页即丢。
 * 业务要求把测算结论（三方案分布、总净损益、最优方案、测算参数）回写到
 * 该产品行关联的审批单上，办理人打开单据时在详情**最前面**先看到测算结论。
 *
 * 写入口径（唯一写入方：lossCalc.vue 的 writeBackToOrders）：
 *   1. 按单的 relation（bi_rows id）圈定写入范围，同参数可反复覆盖（保留最新一次测算）；
 *   2. 可以为空 —— 加字段之前的历史单/从未回写的单读取侧按「无测算」整块隐藏；
 *   3. 不建索引：读取只在详情页按单取，全量列表不需要按它筛。
 *
 * 前缀 1795760000 排在已有迁移（最大 1789800000 creator）之后；
 * 按名字取集合，不写死 pbc_xxx id（见 1789660150 的说明）。
 */
migrate((app) => {
  const collection = app.findCollectionByNameOrId("approval_chain")

  // 已加过就不重复加（避免 duplicate field 报错）
  if (collection.fields.getById("json1795760000")) {
    return
  }

  // add field（接在 creator(index 6) 之后）
  collection.fields.addAt(7, new Field({
    "hidden": false,
    "id": "json1795760000",
    "maxSize": 0,
    "name": "loss_calc",
    "presentable": false,
    "required": false,
    "system": false,
    "type": "json"
  }))

  return app.save(collection)
}, (app) => {
  const collection = app.findCollectionByNameOrId("approval_chain")

  // remove field
  collection.fields.removeById("json1795760000")

  return app.save(collection)
})
