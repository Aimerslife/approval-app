import vuetify from 'eslint-config-vuetify'

/**
 * ⚠️ 别尝试包装/扩展这个返回值（2026-09 踩过两次，结论记在这里）：
 *   · `vuetify({ ts: true })` 返回的**不是普通数组**（Array.isArray 为 false、Object.keys 为空），
 *     是个 config-array 实例 —— 展开/拍平后再交给 ESLint 会报
 *       ConfigError: Config (unnamed): Unexpected key "0" found
 *   · 往**第一个参数**里加自定义项（如 ignores）也不行：
 *       ConfigError: Config (unnamed): Unexpected key "ts" found
 * 正确姿势：自定义规则/目录覆盖作为**后续位置参数**传入（buildConfig 会把它们 concat 到最后），
 * 不要展开返回值、也不要往 options 对象里塞配置。
 *
 * 已知：pocketbase/pb_migrations/*.js（PB 生成物）会报一片 no-undef
 * （migrate / Collection / Field / unmarshal 是 PB 运行时注入的全局），
 * 那是既有状况，不是本次改动引入的。
 */

/**
 * 降级为 warning 的规则（不再阻断 `yarn lint`，但仍会打印出来）。
 *
 * 这些规则要么与本项目既有约定冲突、要么属于 ES 版本差异造成的误报；
 * 逐条写清理由，新增代码若被提示请按理由判断，不要盲目关闭。
 */
const softRules = {
  /*
   * 项目里大量 `.map(fn)` / `.find(isX)` 这类**无 this 依赖**的简洁写法，
   * 改成 `(x) => fn(x)` 只是噪音；真正需要 this 的地方也用不到这条规则兜底。
   */
  'unicorn/no-array-callback-reference': 'warn',

  /*
   * 前端 TS lib 是 ES2022（见 tsconfig.app / @vue/tsconfig），**没有 toSorted/toReversed**；
   * 现有调用点多是"排副本"或"原地排序但外部不依赖原顺序"，
   * 已有代码处均带 `eslint-disable-next-line ... -- TS lib 未到 ES2023` 说明。
   */
  'unicorn/no-array-sort': 'warn',
  'unicorn/no-array-reverse': 'warn',

  /*
   * scripts/** 与 server/dev.js 是**命令行入口**：缺参数/端口被占时 process.exit(1)
   * 是正确行为，不该改成抛异常（会打印整段堆栈、退出码还依赖上层）。
   */
  'unicorn/no-process-exit': 'warn',

  /*
   * 项目里的正则都用**有界字符类**（`[^{}]*?`、`[^}]+?`、`[\w.]*`）而不是 `(.*)+` 这类
   * 可回溯嵌套量词，实际不存在 ReDoS 风险；该规则无法识别字符类边界，属误报。
   */
  'regexp/no-super-linear-backtracking': 'warn',

  /*
   * 审批流求值/画布编译是手写的状态机，复杂度天然偏高；
   * 拆分是单独的重构任务（见 README「待办」），不阻塞日常 lint。
   */
  complexity: 'warn',

  /*
   * 条件求值里 `x === undefined || x === null || x === ''` 是最直观的"空值"写法，
   * 改成 `[...].includes(x)` 每次调用都要构造数组，且核心求值代码可读性反而下降。
   */
  'unicorn/prefer-includes-over-repeated-comparisons': 'warn',

  /*
   * 模板/数据映射里的嵌套三元（`a ? b : c ? d : e`）在本项目里用于紧凑的展示文案，
   * 拆成 if/else 会打散数据字面量。
   */
  'unicorn/no-nested-ternary': 'warn',

  /*
   * 这里刻意用 JSON.parse(JSON.stringify(x)) 做深拷贝：structuredClone 遇到 Vue reactive
   * 代理 / 函数字段会直接抛错，且不会丢弃 undefined 之外的不可克隆值 —— 换过去会引入运行时崩溃。
   */
  'unicorn/prefer-structured-clone': 'warn',

  /*
   * 类型字面量的成员分隔符两种写法混用（`, ` / `; `）；本规则只影响风格。
   */
  '@stylistic/member-delimiter-style': 'warn',
}

export default vuetify(
  {
    ts: true,
  },
  {
    rules: softRules,
  },
  /*
   * Pinia 的 options 写法（defineStore 的 state/getters/actions）与测试里的 mock 函数
   * 都会在"类"之外使用 this，这是框架约定，不是缺陷。
   */
  {
    files: ['src/stores/**/*.ts', 'tests/**/*.ts'],
    rules: {
      'unicorn/no-this-outside-of-class': 'off',
    },
  },
  /*
   * 画布节点就地改 props.data 是 Vue Flow 的既定用法：节点卡片编辑的就是画布快照本身，
   * 保存期随画布一起编译落库（见组件内注释）；这里只对该文件关闭，避免掩盖其它组件的问题。
   */
  {
    files: ['src/components/flow/ApprovalNode.vue'],
    rules: {
      'vue/no-mutating-props': 'off',
    },
  },
  /*
   * PocketBase 的登录态是 SDK 自己写的 document.cookie（同源代理下由浏览器管理），
   * 不是业务手写 Cookie，禁用这条规则只针对该文件。
   */
  {
    files: ['src/pocketbase.ts'],
    rules: {
      'unicorn/no-document-cookie': 'off',
    },
  },
)
