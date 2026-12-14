/// <reference path="../pb_data/types.d.ts" />
/**
 * 「提醒设置」加一列「手动催办冷却」：主页上点催办时，同一个审批人多久之内只收一条。
 *
 * 与 `interval_hours`（定时跑批"超时后多久再催一次"）**互相独立**：
 * 改自动提醒频率不该连带改手动催办的防打扰窗口，反之亦然。
 *
 * 老记录 / 没配过 / 读失败三种情况都由 src/utils/pushRules 的 normalizePushRules
 * 回落到默认 4 小时 —— 不会因为上线这个字段让手动催办突然发不出去或连发。
 */
migrate((app) => {
  const collection = app.findCollectionByNameOrId("pbc_1790800000");

  // add field：插在 interval_hours 之后（两个"多久一次"的字段挨着，读代码时最清楚）
  collection.fields.addAt(6, new Field({
    "help": "手动催办冷却（小时）：同一审批人在这段时间内只收一条主页催办（失败不占冷却）",
    "hidden": false,
    "id": "num1796900001",
    "max": null,
    "min": null,
    "name": "nudge_cooldown_hours",
    "onlyInt": true,
    "presentable": false,
    "required": false,
    "system": false,
    "type": "number"
  }));

  return app.save(collection);
}, (app) => {
  const collection = app.findCollectionByNameOrId("pbc_1790800000");

  // remove field
  collection.fields.removeById("num1796900001");

  return app.save(collection);
});
