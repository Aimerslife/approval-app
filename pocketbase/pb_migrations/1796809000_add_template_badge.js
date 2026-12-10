/// <reference path="../pb_data/types.d.ts" />
/**
 * 给 app_chain（审批模板）与 approval_chain（审批单）加 badge（模板标志，text 字段）。
 *
 * 为什么模板和单据各一份：标志在模板管理页设置（表格 chip 展示 + 预设三选 / 自定义文本），
 * 建单期随模板快照**烙进单据**（与 flow / branchTerminal / types 同一个承诺：
 * 模板之后怎么改都不影响已建的单）—— 单据渲染弃置段时读自己快照里的标志，不回查模板。
 *
 * 值口径（见 src/utils/templateBadge.ts）：
 *   'normal' 正常审批流 / 'discard' 弃置环节 / 'ref' 模板流程 / 其它文本 = 自定义标志；
 *   空 = 未设置。**只是分类标签**：单据时间线的弃置段渲染按流程结构自动识别，
 *   不读这个字段（审批真正走到弃置环节的那几环标出段首标题与背景）。
 *
 * 不建索引：读取只在详情页按单取，列表不需要按它筛。
 */
migrate((app) => {
  const tpl = app.findCollectionByNameOrId("app_chain")
  if (!tpl.fields.getById("text1796809000")) {
    tpl.fields.addAt(7, new Field({
      "autogeneratePattern": "",
      "hidden": false,
      "id": "text1796809000",
      "max": 30,
      "name": "badge",
      "presentable": false,
      "required": false,
      "system": false,
      "type": "text"
    }))
    app.save(tpl)
  }

  const ord = app.findCollectionByNameOrId("approval_chain")
  if (!ord.fields.getById("text1796809000")) {
    ord.fields.addAt(8, new Field({
      "autogeneratePattern": "",
      "hidden": false,
      "id": "text1796809000",
      "max": 30,
      "name": "badge",
      "presentable": false,
      "required": false,
      "system": false,
      "type": "text"
    }))
    app.save(ord)
  }
}, (app) => {
  const tpl = app.findCollectionByNameOrId("app_chain")
  tpl.fields.removeById("text1796809000")
  app.save(tpl)

  const ord = app.findCollectionByNameOrId("approval_chain")
  ord.fields.removeById("text1796809000")
  app.save(ord)
})
