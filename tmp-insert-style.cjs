// 临时脚本：在 setDatas.vue 的 deep 固定列表头规则前插入 sd-* ig 样式块，用后即删
const fs = require('fs');
const path = 'd:/project/vuetify_approval/vite-project/approval-app/src/pages/setDatas.vue';

let src = fs.readFileSync(path, 'utf8');
const anchor = ':deep(.v-data-table .v-table__wrapper > table > thead > tr > th.v-data-table-column--fixed) {';
const out = [];

if (!src.includes(anchor)) {
  console.error('ANCHOR NOT FOUND');
  process.exit(1);
}
if (src.includes('.sd-body {')) {
  out.push('ALREADY INSERTED');
  fs.writeFileSync('d:/project/vuetify_approval/vite-project/approval-app/tmp-insert-log.txt', out.join('\n'));
  process.exit(0);
}

const isCrlf = src.includes('\r\n');
const nl = isCrlf ? '\r\n' : '\n';

const block = [
  '/* ---- ig 接线：内容列 / 筛选卡 / 提示行 / 表格（与 workStream 的 ws-* 同款骨架） ---- */',
  '',
  '/* 内容列：吃掉 ig 页头剩下的高度；页内唯一的滚动区在表格内部 */',
  '.sd-body {',
  '  flex: 1 1 auto;',
  '  min-height: 0;',
  '}',
  '',
  '/* 筛选卡：ig 表面（替代 v-sheet 的 border + rounded 属性——宽度/底色都走令牌） */',
  '.sd-filters {',
  '  background: var(--ig-surface);',
  '  border: 1px solid var(--ig-line);',
  '  border-radius: var(--ig-radius-lg);',
  '  box-shadow: var(--ig-shadow);',
  '}',
  '',
  '/* 状态提示行：仅在有事要说时出现，虚线弱化成"次要信息" */',
  '.sd-statline {',
  '  display: flex;',
  '  flex-wrap: wrap;',
  '  align-items: center;',
  '  gap: 4px 14px;',
  '  padding: 6px 10px;',
  '  font-size: 13px;',
  '  background: color-mix(in srgb, var(--ig-surface) 55%, transparent);',
  '  border: 1px dashed var(--ig-line);',
  '  border-radius: var(--ig-radius-lg);',
  '}',
  '',
  '/* 表格：ig 表面。height="100%" 在 flex 列里吃剩余高度，内滚 */',
  '.sd-table {',
  '  flex: 1 1 auto;',
  '  min-height: 0;',
  '  background: var(--ig-surface);',
  '  border: 1px solid var(--ig-line);',
  '  border-radius: var(--ig-radius-lg);',
  '  box-shadow: var(--ig-shadow);',
  '  overflow: hidden;',
  '}',
  '',
].join(nl);

src = src.replace(anchor, block + anchor);
fs.writeFileSync(path, src, 'utf8');

// 自验证
const after = fs.readFileSync(path, 'utf8');
out.push('INSERTED, verify: ' + ['.sd-body {', '.sd-table {', '.sd-filters {', '.sd-statline {'].map(k => k + '=' + after.includes(k)).join(' '));
fs.writeFileSync('d:/project/vuetify_approval/vite-project/approval-app/tmp-insert-log.txt', out.join('\n'));
console.log('DONE');
