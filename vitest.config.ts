import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

// Unit-test-only config (do not share with vite.config.mts):
// - node environment: pure logic modules, no DOM / Vuetify needed
// - only picks up tests/**/*.test.ts
// - '@' alias matches the main config
export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    include: ['tests/**/*.test.ts'],
    /*
     * 固定用 VM 池（vmThreads / vmForks 均可，取 threads 版并行度更好）。
     *
     * 默认的 threads/forks 池在 Node 26 + vitest 5.1.2 组合下，worker 以原生 ESM 加载
     * 测试文件，与文件内 `import { describe } from 'vitest'` 解析出的 runner 不是同一
     * 模块实例 —— 收集阶段 initSuite 读 runner.config 时 runner 还是 undefined，
     * 表象是每个套件都报 `TypeError: Cannot read properties of undefined (reading 'config')`
     * 且 0 tests。vm 池经 VitestModuleRunner 打通模块图，无此问题（2026-12-03 实测：
     * threads/forks 全挂、vmThreads/vmForks 52/52 全过）。
     */
    pool: 'vmThreads',
  },
})
