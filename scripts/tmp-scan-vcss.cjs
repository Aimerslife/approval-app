// 批量提取 Vuetify 组件 CSS 的关键结构（圆角/边框类名），决定覆盖选择器
const fs = require('fs')
const base = 'd:/project/vuetify_approval/vite-project/approval-app/node_modules/vuetify/lib/components'
const targets = [
  'VIconBtn/VIconBtn.css',
  'VField/VField.css',
  'VCard/VCard.css',
  'VSnackbar/VSnackbar.css',
  'VOverlay/VOverlay.css',
  'VMenu/VMenu.css',
  'VDialog/VDialog.css',
  'VDataTable/VDataTable.css',
  'VList/VList.css',
  'VChip/VChip.css',
  'VTabs/VTabs.css',
  'VSheet/VSheet.css',
]
const out = []
for (const t of targets) {
  const p = base + '/' + t
  if (!fs.existsSync(p)) { out.push(`==== ${t} : NOT FOUND ====`); continue }
  const css = fs.readFileSync(p, 'utf8')
  // 只抓 border-radius / border 声明所在的规则头（含类名），截取前后文
  const rules = []
  const re = /\.([a-zA-Z][\w-]*(?:[\w.\-\s:()[\]"'_,]+)?)\s*\{([^}]*)\}/g
  let m
  while ((m = re.exec(css))) {
    const body = m[2]
    if (/border-radius|border:|border-/.test(body) && rules.length < 14) {
      const sel = m[1].slice(0, 160)
      const br = (body.match(/border[^;]*(?:radius)?[^;]*;/g) || []).join(' | ').slice(0, 200)
      rules.push(`  .${sel}\n    => ${br}`)
    }
  }
  out.push(`==== ${t} ====\n` + rules.join('\n'))
}
fs.writeFileSync('d:/project/vuetify_approval/vite-project/approval-app/scripts/tmp-vcss.txt', out.join('\n'), 'utf8')
console.log('DONE')
