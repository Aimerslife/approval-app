// 批量扫描未接线页面的模板结构
const fs = require('fs')
const path = require('path')
const pages = ['logic','createStream','editRule','approvalModel','mockRun','feeSettings','approvalDetail','approvalPage','roleSetting','userSetting','lossCalc','alarmSetting','approvalTypeSetting','knowledge','index','login']
const dir = path.join(__dirname, '..', 'src', 'pages')
const out = []
for (const name of pages) {
  const f = path.join(dir, name + '.vue')
  if (!fs.existsSync(f)) { out.push(`=== ${name}.vue MISSING ===`); continue }
  const src = fs.readFileSync(f, 'utf8')
  const lines = src.split(/\r?\n/)
  const total = lines.length
  // 模板起点
  const tIdx = lines.findIndex(l => l.includes('<template>'))
  const head = lines.slice(tIdx, tIdx + 8).join('\n')
  // 根容器关键词
  const tpl = lines.slice(tIdx).join('\n')
  const hasVContainer = /\bv-container/.test(tpl)
  const hasIgPage = /ig-page/.test(tpl)
  const hasDialog = /\bv-dialog/.test(tpl)
  const hasStyle = /<style/.test(src)
  // style 行数
  const sIdx = src.indexOf('<style')
  const styleLines = sIdx >= 0 ? src.slice(sIdx).split(/\r?\n/).length : 0
  out.push(`=== ${name}.vue | total ${total} lines | style ${styleLines} | v-container:${hasVContainer} ig-page:${hasIgPage} v-dialog:${hasDialog} ===`)
  out.push(head)
  out.push('')
}
fs.writeFileSync(path.join(__dirname, 'tmp-scan-out.txt'), out.join('\n'), 'utf8')
console.log('DONE')
