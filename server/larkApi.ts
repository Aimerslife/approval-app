import type { OrgTreeNode, OrgTreeResult } from './pb'
import * as lark from '@larksuiteoapi/node-sdk'
import { config } from './config'
import { readOrgTreeCache } from './pb'

/*
 * 飞书 API 封装（原先堆在 index.ts）：
 *   · client —— 所有 lark 调用共用的 SDK 客户端（凭据只从 env 来，见 server/config.ts）；
 *   · 组织架构树的全套机器（拉部门 / 拉成员 / 补头像 / 建树 / PB 缓存）；
 *   · sendFeishuText —— 发文本消息（发卡片路由与超时提醒共用）；
 *   · orgAdmins —— 组织管理员（超时升级的推送对象）。
 *
 * 注意：这里**不**启动 WS 长连接 —— 那是 index.ts（组合根）的事。
 */

export const client = new lark.Client({
  appId: config.feishuAppId,
  appSecret: config.feishuAppSecret,
})

// ========== 类型 ==========

interface FlatDeptItem {
  name: string
  parent_department_id: string
  open_department_id?: string
  department_id?: string
  leader_user_id?: string
  member_count?: number
}

export interface UserBrief {
  open_id: string
  name: string
  en_name?: string
  email?: string
  mobile?: string
  avatar?: string
  is_tenant_manager: boolean
  is_leader: boolean
}

/** 收集异步迭代器的全部 items（自动处理分页） */
async function collectAllItems<T> (
  iteratorFactory: () => Promise<{ [Symbol.asyncIterator]: () => AsyncGenerator<{ items?: T[] } | null> }>,
): Promise<T[]> {
  const all: T[] = []
  const iterable = await iteratorFactory()
  for await (const chunk of iterable) {
    if (chunk && chunk.items) {
      all.push(...chunk.items)
    }
  }
  return all
}

/** 将平铺的部门列表构建为树结构 */
function buildDeptTree (flatDepts: FlatDeptItem[]): { tree: OrgTreeNode[], totalMembers: number } {
  const map = new Map<string, OrgTreeNode>()
  let totalMembers = 0

  for (const d of flatDepts) {
    const id = d.open_department_id || d.department_id || ''
    if (!id || map.has(id)) {
      continue
    }
    map.set(id, {
      id,
      name: d.name,
      member_count: d.member_count ?? 0,
      has_child: false,
      children: [],
    })
    totalMembers += d.member_count ?? 0
  }

  // 统计每个部门有多少子节点（用于设置 has_child）
  for (const d of flatDepts) {
    const parentId = d.parent_department_id
    const parent = parentId ? map.get(parentId) : undefined
    if (parent) {
      parent.has_child = true
    }
  }

  // 挂载子节点
  for (const d of flatDepts) {
    const id = d.open_department_id || d.department_id || ''
    const node = map.get(id)
    if (!node) {
      continue
    }
    const parentId = d.parent_department_id
    const parent = parentId ? map.get(parentId) : undefined
    if (parent && parent.id !== id) {
      parent.children.push(node)
    }
  }

  // 顶层节点
  const tree = flatDepts
    .filter(d => d.parent_department_id === '0')
    .map(d => map.get(d.open_department_id || d.department_id || '')!)
    .filter(Boolean)

  return { tree, totalMembers }
}

/** 从单个用户接口提取最高清头像 URL */
function pickBestAvatar (avatar?: { avatar_72?: string, avatar_240?: string, avatar_640?: string, avatar_origin?: string } | null): string | undefined {
  return avatar?.avatar_origin || avatar?.avatar_640 || avatar?.avatar_240 || avatar?.avatar_72 || undefined
}

/** 分批获取部门用户（控制并发数） */
export async function fetchUsersForDept (deptId: string, leaderUserId?: string): Promise<UserBrief[]> {
  const users: UserBrief[] = []
  try {
    const iterable = await client.contact.user.findByDepartmentWithIterator({
      params: {
        department_id: deptId,
        user_id_type: 'open_id',
        department_id_type: 'open_department_id',
      },
    })
    for await (const chunk of iterable) {
      if (!chunk || !chunk.items) {
        continue
      }
      for (const u of chunk.items) {
        const openId = u.open_id || ''
        const avatarUrl = pickBestAvatar(u.avatar)
        users.push({
          open_id: openId,
          name: u.name,
          en_name: u.en_name,
          email: u.email,
          mobile: u.mobile,
          avatar: avatarUrl,
          is_tenant_manager: u.is_tenant_manager === true,
          is_leader: !!leaderUserId && openId === leaderUserId,
        })
      }
    }
  } catch (error) {
    console.warn(`[OrgTree] 获取部门 ${deptId} 用户失败:`, error)
  }
  return users
}

/** 并发获取单个用户详情，补充缺失的头像数据 */
async function enrichUserAvatars (users: UserBrief[]): Promise<void> {
  const missing = users.filter(u => !u.avatar)
  if (missing.length === 0) {
    return
  }

  console.log(`[OrgTree] 共 ${missing.length} 个用户缺少头像，开始用 getUser 补充...`)
  const CONCURRENCY = 5
  let done = 0
  for (let i = 0; i < missing.length; i += CONCURRENCY) {
    const batch = missing.slice(i, i + CONCURRENCY)
    await Promise.all(batch.map(async user => {
      try {
        const result = await client.contact.user.get({
          path: { user_id: user.open_id },
          params: { user_id_type: 'open_id' },
        })
        const u = result.data?.user
        const avatarUrl = pickBestAvatar(u?.avatar)
        if (avatarUrl) {
          user.avatar = avatarUrl
        }
      } catch {
        // 静默失败，该用户继续无头像
      }
    }))
    done += batch.length
    if (missing.length > 10) {
      console.log(`[OrgTree] 头像补充进度: ${Math.min(done, missing.length)}/${missing.length}`)
    }
  }
  const enriched = missing.filter(u => u.avatar).length
  console.log(`[OrgTree] 头像补充完成: 已补充 ${enriched}/${missing.length} 个`)
}

// ========== 组织架构树获取（核心逻辑，被 refresh 端点复用） ==========

/** 从飞书拉取完整组织架构树（含用户+头像），返回与旧 GET /api/feishu/org-tree 相同格式 */
export async function fetchOrgTreeFromFeishu (): Promise<OrgTreeResult> {
  // 1. 拉平所有部门
  console.log('[OrgTree] 开始拉取全公司部门...')
  const flatDepts = await collectAllItems<FlatDeptItem>(() =>
    client.contact.department.childrenWithIterator({
      path: { department_id: '0' },
      params: { fetch_child: true, department_id_type: 'open_department_id' },
    }),
  )
  console.log(`[OrgTree] 获取到 ${flatDepts.length} 个部门`)

  // 2. 建树
  const { tree, totalMembers } = buildDeptTree(flatDepts)

  // 3. 拉取每个部门的用户
  const leaderMap = new Map<string, string>()
  for (const d of flatDepts) {
    const id = d.open_department_id || d.department_id || ''
    if (id && d.leader_user_id) {
      leaderMap.set(id, d.leader_user_id)
    }
  }

  const allDeptIds = flatDepts.map(d => d.open_department_id || d.department_id || '').filter(Boolean)
  console.log(`[OrgTree] 开始拉取 ${allDeptIds.length} 个部门的用户...`)

  const CONCURRENCY = 5
  const userMap = new Map<string, UserBrief[]>()
  for (let i = 0; i < allDeptIds.length; i += CONCURRENCY) {
    const batch = allDeptIds.slice(i, i + CONCURRENCY)
    const results = await Promise.all(batch.map(id => fetchUsersForDept(id, leaderMap.get(id))))
    for (const [idx, id] of batch.entries()) {
      userMap.set(id, results[idx])
    }
    console.log(`[OrgTree] 用户拉取进度: ${Math.min(i + CONCURRENCY, allDeptIds.length)}/${allDeptIds.length}`)
  }

  // 4. 补充缺失头像
  const allUsers = new Map<string, UserBrief>()
  for (const users of userMap.values()) {
    for (const u of users) {
      if (!allUsers.has(u.open_id)) {
        allUsers.set(u.open_id, u)
      }
    }
  }
  await enrichUserAvatars([...allUsers.values()])

  // 注入用户到树节点
  function injectUsers (nodes: OrgTreeNode[]) {
    for (const node of nodes) {
      (node as any).users = userMap.get(node.id) || []
      injectUsers(node.children)
    }
  }
  injectUsers(tree)

  return {
    code: 0,
    msg: 'success',
    data: { tree, total_departments: flatDepts.length, total_members: totalMembers },
  }
}

/**
 * 通过飞书发一条**文本**消息（发卡片路由与超时提醒共用）。
 * 用文本而不是卡片：提醒里没有可点的按钮，卡片能表达的东西这里一个都不需要，
 * 少一层 schema 出错的余地。
 */
export async function sendFeishuText (
  receiveId: string,
  receiveIdType: 'email' | 'open_id',
  text: string,
): Promise<void> {
  await client.request({
    method: 'POST',
    url: `/open-apis/im/v1/messages?receive_id_type=${receiveIdType}`,
    data: { receive_id: receiveId, msg_type: 'text', content: JSON.stringify({ text }) },
  })
}

/** 组织管理员（组织架构缓存里 is_tenant_manager）—— 超时升级的推送对象（open_id 供无邮箱的管理员用） */
export async function orgAdmins (): Promise<Array<{ name?: string, email?: string, open_id?: string }>> {
  const cached = await readOrgTreeCache()
  const out: Array<{ name?: string, email?: string, open_id?: string }> = []
  const walk = (nodes: any[]) => {
    for (const n of nodes ?? []) {
      for (const u of n.users ?? []) {
        if (u.is_tenant_manager) {
          out.push({ name: u.name, email: u.email, open_id: u.open_id })
        }
      }
      walk(n.children ?? [])
    }
  }
  walk((cached?.data?.tree ?? []) as any[])
  return out
}

export { readOrgTreeCache, writeOrgTreeCache } from './pb'
