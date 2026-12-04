import { errorMessage } from '../../src/utils/errorMessage'
import type { Route } from '../router'
import { json, readBody } from '../http'
import { addPerson, readPeople, updatePersonDept } from '../people'

/*
 * 人员配置（data/people.json）：
 *   · GET    /api/people —— 读整份清单。前端**启动时**拉一次，覆盖打包里那份快照 ——
 *     否则"别人新增的团队"要等重新构建才看得见（打包快照是死的）。
 *   · POST   /api/people —— 新增一行并落盘（「角色设置 → 人员配置 → 新增团队」走这里）。
 *     浏览器写不了仓库里的文件，必须由服务端落盘；校验与前端共用 types/people 的纯函数。
 *   · PATCH  /api/people —— 修改某个团队的所属部门（body: { group, parent }）。
 */

export const peopleRoutes: Route[] = [
  {
    method: 'GET',
    path: '/api/people',
    async handle ({ res }) {
      json(res, 200, { code: 0, data: await readPeople() })
    },
  },
  {
    method: 'POST',
    path: '/api/people',
    async handle ({ req, res }) {
      try {
        const body = await readBody(req)
        const rows = await addPerson(body)
        console.log(`[People] 新增团队「${String(body?.group ?? '')}」（共 ${rows.length} 条）`)
        json(res, 200, { code: 0, data: rows })
      } catch (error) {
        // 400 而不是 500：绝大多数是"没填全 / 重名"，属于用户输入问题，前端要把原因原样弹出来
        json(res, 400, { code: -1, msg: errorMessage(error, '保存失败') })
      }
    },
  },
  {
    method: 'PATCH',
    path: '/api/people',
    async handle ({ req, res }) {
      try {
        const body = await readBody(req)
        const rows = await updatePersonDept(body)
        console.log(`[People] 团队「${String(body?.group ?? '')}」部门改为「${String(body?.parent ?? '')}」（共 ${rows.length} 条）`)
        json(res, 200, { code: 0, data: rows })
      } catch (error) {
        json(res, 400, { code: -1, msg: errorMessage(error, '保存失败') })
      }
    },
  },
]
