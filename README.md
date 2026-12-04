# approval-app 库存审批系统

基于飞书的库存审批 / BI 数据管理系统：审批单在飞书里发起与办理，库存数据从 BI 同步进本地 PocketBase，审批人、组织架构、头像全部实时来自飞书通讯录。

## 架构

一台机器跑**三个进程**，浏览器只访问前端端口：

```
浏览器 ──同源代理──▶ Vite 前端 (:3001)
                      ├─ /api/feishu/* /api/bi/* /api/mine/* ... ──▶ app server (:3002, server/index.ts)
                      └─ /api(兜底) /_ /files                        ──▶ PocketBase (:8091)
app server ──▶ 飞书开放平台（WSClient 长连接收事件 + REST 调 API）
           ──▶ BI（work.jiushuyun.com，定时/手动同步进 bi_rows）
           ──▶ PocketBase（管理员凭据执行删单/清空等管理员操作）
```

- **前端**（`src/`）：Vue 3 + Vuetify + Pinia + Vue Router。所有后端访问走同源代理（`src/pocketbase.ts` 默认 `window.location.origin`），代理规则在 `vite.config.mts` —— **声明顺序是功能性的**（`/api/bi` 等具体前缀指向 3002，兜底 `/api` 指向 8091），改错顺序就 404。
- **app server**（`server/`）：Node + tsx 直跑 TS。`index.ts` 只是组合根（装配 + 启动），业务在 `routes/` 按域拆分；飞书 API 封装在 `larkApi.ts`，PB 访问在 `pb.ts`，跑批在 `reminderRunner.ts`。
- **PocketBase**（`pocketbase/`）：数据 + 认证。库文件 `pocketbase/pb_data/data.db`；加列必须走**增量迁移**（`pocketbase/pb_migrations/`，改完要重启 PB 才执行）。

## 快速开始

```bash
yarn install

# 1. 配密钥：cp .env.example .env.local 后填飞书凭据等（见下面变量表）
# 2. 三个终端分别跑（或用 yarn dev 一键起前端+server）：
yarn pb          # PocketBase, http://0.0.0.0:8091
yarn dev:server  # app server, http://127.0.0.1:3002
yarn dev:vite    # 前端, http://localhost:3001
```

飞书登录走 OAuth：浏览器端拿授权码，PocketBase 用它换 PB token，页面身份与 PB 记录打通。

## 环境变量

加载顺序（先加载的赢，详见 `server/env.ts`）：`APPROVAL_ENV_FILE` 指向的文件 → `/etc/approval/env` → `.env.local` / `.env` → 真实进程环境。

| 变量 | 必填 | 默认 | 说明 |
| --- | :-: | --- | --- |
| `FEISHU_APP_ID` / `FEISHU_APP_SECRET` | ✅ | — | 飞书自建应用凭据（缺了启动即退出并提示） |
| `PB_ADMIN_EMAIL` / `PB_ADMIN_PASSWORD` | ✅ | — | PB 超管（删单/清空/快照回填要用管理员凭据执行） |
| `BI_ACCESS_KEY_ID` / `BI_ACCESS_KEY_SECRET` | ✅ | — | BI 开放接口密钥（**不要**再用 `VITE_` 前缀的旧变量，那会被打进浏览器产物） |
| `PORT` | | `3002` | app server 端口 |
| `PB_URL` | | `http://127.0.0.1:8091` | PocketBase 地址 |
| `PB_DB` | | `pocketbase/pb_data/data.db` | PB 库文件（BI 筛选选项直连 SQLite 做 DISTINCT） |
| `FEISHU_COMPANY_NAME` | | 写死的常量 | 登录落库的企业名 |
| `BI_BASE_URL` / `BI_COMPONENT_ID` / `BI_SHARD_DIMENSION` / `BI_SHARD_PARAM` | | 有默认 | BI 接口地址 / 组件 id / 分片维度 |
| `REMINDER_INTERVAL_MIN` | | `0`（关） | 进程内定时跑超时提醒的间隔（分钟）；生产建议用外部 cron 打 `POST /api/reminders/run?send=1` |
| `REMINDER_SEND` | | 关 | 设 `1` 定时器才真发消息，否则只算一遍打日志 |
| `APPROVAL_ENV_FILE` | | — | 指向仓库外的 env 文件（部署推荐） |

⚠️ 启动日志只报「配没配」，绝不打印值。

## 质量命令

```bash
yarn type-check          # 前端 + vite/vitest 配置（vue-tsc）
yarn type-check:server   # app server 独立类型检查（tsconfig.server.json，与 tsx 运行时同口径）
yarn test                # vitest 单测（tests/，覆盖审批条件求值 / 流程上下文 / 回退分支 / BI 列清单 / 路由分发）
yarn lint                # eslint
yarn build               # type-check + vite build
```

## 部署

### 局域网（内网）部署

可以，架构本身就是「一台服务器 + 多浏览器客户端」，无公网域名硬绑定：

1. `vite.config.mts` 的 `server` 段加 `host: true`（监听 0.0.0.0，否则局域网访问被拒；`allowedHosts` 只拦域名，IP 直连不受限）。
2. 飞书开放平台「安全设置 → 重定向 URL」加上 `http://<内网IP>:3001/...`。
3. **服务器需要出站互联网**（用户机器不需要）：飞书登录/长连接/BI 同步都在服务端发起，物理断网跑不了。
4. 催办/分享链接用 `VITE_PUBLIC_BASE_URL || origin` 拼接 —— 内网地址发到办公网外（如飞书手机端）打不开，这是固有代价。
5. `/_/`（PB 超管后台）也在代理清单里，内网全员浏览器可达 —— PB 管理员务必强口令。

### 生产形态

1. `yarn build` 出 `dist/`，用 nginx 托管静态资源，并**按 `vite.config.mts` 的声明顺序原样复刻代理规则**（顺序错了 404）。
2. app server 与 PocketBase 用 systemd 守护；密钥放 `/etc/approval/env`（`chmod 600`），systemd 里 `EnvironmentFile=/etc/approval/env`。
3. 超时提醒用外部 cron 定时打 `POST /api/reminders/run?send=1`（进程重启不漏跑、多实例不重发）。
4. PocketBase 需重启才会执行新增的迁移文件。

## 目录速览

- `src/pages/` 业务页面（审批、分析、设置…）；`src/types/approval.ts` 审批域类型与条件求值（纯函数，服务端与前端共用）
- `src/utils/` 纯逻辑（审批流编译、回退分支 `rejectLoopBack.ts`、BI 列清单 `biRowFields.ts` —— 70 列有模块级自检、`devLog.ts` 仅 DEV 输出调试日志、`fetchTimeout.ts` 统一 fetch 超时兜底）
- `server/routes/` HTTP 路由按域分模块；`server/biSync.ts` BI 拉取与上传去重；`server/snapshotSync.ts` data 快照回填
- `tests/` vitest 单测；`data/people.json` 团队表（服务端落盘，启动时前端拉取覆盖打包快照）
