// 临时排查：打印 setDatas.vue 中含 v-data-table-column--fixed 行的真实字符，用后即删
const fs = require('fs');
const src = fs.readFileSync('d:/project/vuetify_approval/vite-project/approval-app/src/pages/setDatas.vue', 'utf8');
src.split('\n').forEach((l, i) => {
  if (l.includes('v-data-table-column--fixed')) console.log(i + 1, JSON.stringify(l));
});
console.log('crlf:', src.includes('\r\n'), 'len:', src.length);
