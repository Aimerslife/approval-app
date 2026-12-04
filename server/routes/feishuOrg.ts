import { errorMessage } from '../../src/utils/errorMessage'
import { config } from '../config'
import { json, intParam, pickEnumParam } from '../http'
import { client, fetchOrgTreeFromFeishu, fetchUsersForDept, readOrgTreeCache, writeOrgTreeCache } from '../larkApi'
import type { Route } from '../router'

/*
 * 飞书组织架构相关路由（部门 / 用户 / 组织树缓存 / 选人辅助）。
 * lark 调用与缓存读写都在 server/larkApi.ts 与 server/pb.ts，这里只做参数解析与回包。
 */

const ID_TYPE_DEPTS = ['open_department_id', 'department_id'] as const
const ID_TYPE_USERS = ['open_id', 'union_id', 'user_id'] as const

export const feishuOrgRoutes: Route[] = [
  {
    // 批量获取部门信息
    // GET /api/feishu/departments?department_ids=od-xxx&department_ids=od-yyy
    method: 'GET',
    path: '/api/feishu/departments',
    async handle ({ res, url }) {
      const ids = url.searchParams.getAll('department_ids')
      if (ids.length === 0) {
        json(res, 400, { code: -1, msg: '缺少 department_ids 参数' })
        return
      }
      const result = await client.contact.department.batch({
        params: {
          department_ids: ids,
          ...pickEnumParam(url, 'department_id_type', ID_TYPE_DEPTS),
          ...pickEnumParam(url, 'user_id_type', ID_TYPE_USERS),
        },
      })
      json(res, 200, result)
    },
  },
  {
    // 获取子部门列表
    // GET /api/feishu/departments/children?parent_department_id=0&fetch_child=true&page_size=50&page_token=xxx
    method: 'GET',
    path: '/api/feishu/departments/children',
    async handle ({ res, url }) {
      const parentId = url.searchParams.get('parent_department_id') || '0'
      const result = await client.contact.department.children({
        path: { department_id: parentId },
        params: {
          fetch_child: url.searchParams.get('fetch_child') === 'true',
          page_size: intParam(url, 'page_size', 50),
          page_token: url.searchParams.get('page_token') || undefined,
          ...pickEnumParam(url, 'department_id_type', ID_TYPE_DEPTS),
          ...pickEnumParam(url, 'user_id_type', ID_TYPE_USERS),
        },
      })
      json(res, 200, result)
    },
  },
  {
    // 获取部门直属用户列表
    // GET /api/feishu/users?department_id=od-xxx&page_size=50&page_token=xxx
    method: 'GET',
    path: '/api/feishu/users',
    async handle ({ res, url }) {
      const deptId = url.searchParams.get('department_id')
      if (!deptId) {
        json(res, 400, { code: -1, msg: '缺少 department_id 参数' })
        return
      }
      const result = await client.contact.user.findByDepartment({
        params: {
          department_id: deptId,
          page_size: intParam(url, 'page_size', 50),
          page_token: url.searchParams.get('page_token') || undefined,
          ...pickEnumParam(url, 'department_id_type', ID_TYPE_DEPTS),
          ...pickEnumParam(url, 'user_id_type', ID_TYPE_USERS),
        },
      })
      json(res, 200, result)
    },
  },
  {
    // 获取单个用户信息
    // GET /api/feishu/users/:user_id?user_id_type=open_id
    method: 'GET',
    path: /^\/api\/feishu\/users\/([^/]+)$/,
    async handle ({ res, url, match }) {
      const userId = decodeURIComponent(match![1]!)
      const result = await client.contact.user.get({
        path: { user_id: userId },
        params: {
          ...pickEnumParam(url, 'department_id_type', ID_TYPE_DEPTS),
          ...pickEnumParam(url, 'user_id_type', ID_TYPE_USERS),
        },
      })
      json(res, 200, result)
    },
  },
  {
    // GET /api/org-tree/cache —— 从 PocketBase 读取缓存的架构树
    method: 'GET',
    path: '/api/org-tree/cache',
    async handle ({ res }) {
      const cached = await readOrgTreeCache()
      if (cached) {
        console.log('[OrgTree] 返回 PB 缓存')
        json(res, 200, cached)
      } else {
        json(res, 200, { code: -1, msg: '暂无缓存，请先刷新', data: null })
      }
    },
  },
  {
    // POST /api/org-tree/refresh —— 从飞书重新拉取并更新 PocketBase
    method: 'POST',
    path: '/api/org-tree/refresh',
    async handle ({ res }) {
      console.log('[OrgTree] 收到刷新请求，从飞书重新拉取...')
      const startTime = Date.now()
      const result = await fetchOrgTreeFromFeishu()
      const elapsed = ((Date.now() - startTime) / 1000).toFixed(1)
      console.log(`[OrgTree] 刷新完成，耗时 ${elapsed}s`)

      // 写入 PocketBase 缓存
      await writeOrgTreeCache(result)

      json(res, 200, result)
    },
  },
  {
    // 获取当前用户所在部门及成员列表（用于抄送/转办选人）
    // GET /api/feishu/department-users?open_id=xxx
    method: 'GET',
    path: '/api/feishu/department-users',
    async handle ({ res, url }) {
      const openId = url.searchParams.get('open_id')
      if (!openId) {
        json(res, 400, { code: -1, msg: '缺少 open_id 参数' })
        return
      }
      try {
        // 1. 查询用户详情，得到所属部门（department_ids 为 open_department_id）
        const userRes = await client.contact.user.get({
          path: { user_id: openId },
          params: { user_id_type: 'open_id' },
        })
        const deptIds = userRes.data?.user?.department_ids ?? []
        if (deptIds.length === 0) {
          json(res, 200, { code: 0, data: { department_id: '', department_name: '', users: [] } })
          return
        }
        const deptId = deptIds[0]!

        // 2. 查询部门信息（名称 + 真正的部门负责人）
        let deptName = deptId
        let leaderUserId: string | undefined
        try {
          const deptRes = await client.contact.department.get({
            path: { department_id: deptId },
            params: { department_id_type: 'open_department_id', user_id_type: 'open_id' },
          })
          const dept = deptRes.data?.department
          deptName = dept?.name || deptId
          // 部门负责人（user_id_type=open_id，与拉取成员时保持一致）
          leaderUserId = dept?.leader_user_id || undefined
        } catch (error) {
          console.warn('[DepartmentUsers] 获取部门信息失败，使用 id 兜底:', error)
        }

        // 3. 拉取该部门成员：以部门真实负责人作为 leader 标记，并过滤掉当前登录用户自己
        const users = (await fetchUsersForDept(deptId, leaderUserId))
          .filter(u => u.open_id !== openId)

        json(res, 200, {
          code: 0,
          data: { department_id: deptId, department_name: deptName, users },
        })
      } catch (error) {
        console.error('[DepartmentUsers] 获取失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error, '获取部门成员失败') })
      }
    },
  },
  {
    // 获取用户的企业与部门信息（登录时落库用）
    // GET /api/feishu/user-org?open_id=xxx
    method: 'GET',
    path: '/api/feishu/user-org',
    async handle ({ res, url }) {
      const openId = url.searchParams.get('open_id')
      if (!openId) {
        json(res, 400, { code: -1, msg: '缺少 open_id 参数' })
        return
      }
      try {
        // 1. 用户所属部门（飞书一个用户可属多部门，取第一个：与 department-users 口径保持一致）
        const userRes = await client.contact.user.get({
          path: { user_id: openId },
          params: { user_id_type: 'open_id' },
        })
        const deptIds = userRes.data?.user?.department_ids ?? []
        if (deptIds.length === 0) {
          json(res, 200, {
            code: 0,
            // 该用户没挂任何部门：部门信息全空，但**企业名照样给**
            // （企业名是写死的常量，与有没有部门无关；给空串会让这一栏莫名空白）
            data: {
              department_id: '',
              department_name: '',
              department_path: '',
              company_name: config.companyName,
            },
          })
          return
        }

        // 2. 沿 parent_department_id 逐级上溯拼祖先链（只用于部门路径）。
        //    飞书没有「一次取回全部祖先」的接口，只能逐级 department.get（深度通常 2~4 层）。
        //    guard 防御脏数据成环导致死循环。
        const names: string[] = []
        let deptId: string | undefined = deptIds[0]
        let guard = 0
        while (deptId && guard++ < 20) {
          const deptRes = await client.contact.department.get({
            path: { department_id: deptId },
            params: { department_id_type: 'open_department_id', user_id_type: 'open_id' },
          })
          const dept = deptRes.data?.department
          if (!dept) {
            break
          }
          names.push(dept.name || deptId)
          const parent = dept.parent_department_id
          // parent 为空或 '0' 即到顶（与 buildDeptTree 判定根节点的口径一致）
          if (!parent || parent === '0') {
            break
          }
          deptId = parent
        }

        // 上溯顺序是「叶子 → 根」，反转后才是「根 / … / 叶子」
        names.reverse()

        json(res, 200, {
          code: 0,
          data: {
            department_id: deptIds[0],
            // 最后一级 = 用户自己的部门
            department_name: names.at(-1) ?? '',
            department_path: names.join(' / '),
            // 企业名是**写死的常量**（server/config.ts 的 companyName），
            // 不从部门树推导 —— 顶层节点常常是「总经理」这种职位部门，推导出来的必然是职位名。
            company_name: config.companyName,
          },
        })
      } catch (error) {
        console.error('[UserOrg] 获取失败:', errorMessage(error))
        json(res, 500, { code: -1, msg: errorMessage(error, '获取企业与部门信息失败') })
      }
    },
  },
]
