import http from 'node:http'
import * as lark from '@larksuiteoapi/node-sdk'
import { errorMessage } from '../src/utils/errorMessage'
// 全部配置统一从 server/config.ts 取（env 只在那里读一次、默认值只有一份、启动即校验）
import { assertRequiredKeys, config, configSummary, optionalWarnings } from './config'
// 本次实际加载到的 env 文件列表：启动日志打出来，省得"我改了怎么没生效"要靠猜
import { loadedEnvFiles } from './env'
import { PEOPLE_FILE_PATH } from './people'
import { runReminderBatch } from './reminderRunner'
import { dispatch, type Route } from './router'
import { approvalRoutes } from './routes/approval'
import { biRoutes } from './routes/bi'
import { feishuMiscRoutes } from './routes/feishuMisc'
import { feishuOrgRoutes } from './routes/feishuOrg'
import { peopleRoutes } from './routes/people'
import { reminderRoutes } from './routes/reminders'
import { userRoutes } from './routes/users'

/*
 * app server 组合根：只做「装配 + 启动」，不写任何业务 ——
 *   · HTTP 业务在 server/routes/*（按域分模块）；
 *   · 飞书 API 封装在 server/larkApi.ts，PB 访问在 server/pb.ts；
 *   · 跑批封装在 server/reminderRunner.ts。
 *
 * 飞书凭据**只从环境变量取**（本地 .env.local / 服务器 /etc/approval/env，见 server/env.ts）。
 * 校验统一在 server/config.ts：缺了必填项就打印"缺什么、去哪配"并退出 ——
 * 绝不静默用一个"刚好能跑"的硬编码值（那等于把应用密钥写进源码，推到远端就是泄密，
 * 而且密钥轮换后旧值还留在 git 历史里，很难清干净）。
 */
assertRequiredKeys()

const PORT = config.port
const BASE_URL = `http://127.0.0.1:${PORT}`

// ========== 启动长连接 ==========

const wsClient = new lark.WSClient({
  appId: config.feishuAppId,
  appSecret: config.feishuAppSecret,
  loggerLevel: lark.LoggerLevel.info,
})

async function handleMessage (data: any) {
  const { message } = data
  const msgId = message.message_id
  const content = JSON.parse(message.content)
  console.log('收到飞书消息', msgId, content)
}

wsClient.start({
  eventDispatcher: new lark.EventDispatcher({}).register({
    'im.message.receive_v1': handleMessage,
    'card.action.trigger': async (data: any) => {
      console.log('收到卡片事件', data)
    },
  }),
})

console.log('飞书长连接服务已启动')

// ========== HTTP API ==========

const routes: Route[] = [
  ...feishuOrgRoutes,
  ...feishuMiscRoutes,
  ...reminderRoutes,
  ...biRoutes,
  ...approvalRoutes,
  ...peopleRoutes,
  ...userRoutes,
]

http.createServer(dispatch(routes)).listen(PORT, () => {
  /*
   * 启动自检：把"配置从哪来、配没配"打出来。
   * ⚠️ 只报有/无，**绝不打印值** —— 顺手 console.log(config) 就把飞书密钥、
   * PB 管理员密码、BI accessKeySecret 全写进日志了（云上日志往往还转存）。
   */
  console.log(`[配置] ${configSummary()}`)
  console.log(loadedEnvFiles.length > 0
    ? `[配置] 已加载 env 文件：${loadedEnvFiles.join('、')}`
    : '[配置] 未读到任何 env 文件（变量应来自进程环境，例如 systemd 的 EnvironmentFile）')
  for (const warning of optionalWarnings()) {
    console.warn(`[配置] ⚠️ ${warning}`)
  }

  console.log(`服务端口: ${BASE_URL}`)
  console.log(`  缓存读取: GET /api/org-tree/cache`)
  console.log(`  刷新更新: POST /api/org-tree/refresh`)
  console.log(`  部门: GET /api/feishu/departments?department_ids=xxx`)
  console.log(`  子部门: GET /api/feishu/departments/children?parent_department_id=0`)
  console.log(`  部门用户: GET /api/feishu/users?department_id=xxx`)
  console.log(`  用户详情: GET /api/feishu/users/:user_id`)
  console.log(`  企业部门: GET /api/feishu/user-org?open_id=xxx`)
  console.log(`  发送卡片: POST /api/feishu/send-card`)
  console.log(`  BI 同步: POST /api/bi/sync（?dryRun=1 只校验不写库，?prune=1 顺带删除多余行）`)
  console.log(`  人员配置: GET /api/people（读） / POST /api/people（新增） / PATCH /api/people（改部门）→ ${PEOPLE_FILE_PATH}`)
  console.log(`  我的审批: GET /api/mine/orders?tab=pending（按档懒加载，需登录 token）`)
  console.log(`  删除成员: DELETE /api/users?id=xxx（仅超级管理员）`)
  console.log(`  测试视角: GET /api/users/roles（列全员角色/部门，仅超级管理员）`)
  console.log(`  超时提醒: POST /api/reminders/run（默认 dry-run；?send=1 真发）`)
  console.log(`  执行日志: GET /api/reminders/log（「提醒设置」页的「执行日志」板块读它；只记本次启动以来的轮次）`)
})

/*
 * 进程内定时跑超时提醒。
 *
 * 默认**不开**：本地起服务不该给同事发真实提醒（dry-run 也照样要有人看才有意义）。
 * 要开就在 .env.local 里设 REMINDER_INTERVAL_MIN=30（分钟）；
 * 加 REMINDER_SEND=1 才会真的发消息 —— 不设就只是算一遍并打日志。
 * 生产更推荐用外部 cron 打 POST /api/reminders/run?send=1：
 * 进程重启不会漏跑，也不会因为多开几个实例重复发。
 *
 * ⚠️ 这个 tick 与「提醒设置」里的**推送间隔**是两回事：
 *     tick = 跑批多久看一次（决定"到点后最迟晚多久发"）；
 *     间隔 = 同一单两次提醒之间至少隔多久（页面里配，默认 24h）。
 *     要让"每 4 小时催一次"准点，tick 必须明显小于 4 小时（比如 10~30 分钟）。
 */
const remindMin = config.reminder.intervalMin
if (remindMin > 0) {
  const sending = config.reminder.send
  const tick = async () => {
    try {
      // 触发来源记 'timer'：执行日志里要能分清"定时器跑的"与"cron / 页面手动打的"
      const report = await runReminderBatch(!sending, undefined, 'timer')
      // 被规则挡掉时单独说一句：否则"记了几行日志但什么都没动"会被误读成没有超时单
      if (report.gate) {
        console.log(`[Reminders] 本轮按推送规则跳过：${report.gate}`)
        return
      }
      console.log(`[Reminders] 跑批：扫描 ${report.scanned}，应提醒 ${report.due}，已发 ${report.sent}`
        + `（推送间隔 ${report.intervalHours}h）`
        + `${report.skippedInterval ? `，间隔未到跳过 ${report.skippedInterval}` : ''}`
        + `${report.errors.length > 0 ? `，错误 ${report.errors.length}` : ''}`)
    } catch (error) {
      console.warn('[Reminders] 跑批失败:', errorMessage(error))
    }
  }
  setInterval(tick, remindMin * 60_000)
  console.log(`[Reminders] 已启用定时跑批：每 ${remindMin} 分钟（真发消息：${sending ? '是' : '否，dry-run'}）`)
}
