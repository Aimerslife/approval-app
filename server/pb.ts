import { errorMessage } from '../src/utils/errorMessage'
import http from 'node:http'
import https from 'node:https'
import { config } from './config'

/*
 * PocketBase 的服务端侧访问（原先堆在 index.ts）。
 * 这里只放「读写 PB 缓存」这类 app server 自己要用的封装；
 * 业务同步（bi_rows / 快照 / 删单）各自在 dedicated 模块里。
 */

/** PB 的 REST 地址（来自 server/config.ts） */
export const PB_URL = config.pbUrl

/** PB REST API 简单请求（JSON 进出；非 JSON 响应原样返回字符串） */
export function pbRequest (method: string, path: string, body?: unknown): Promise<{ status: number, data: any }> {
  return new Promise((resolve, reject) => {
    const url = new URL(path, PB_URL)
    const isHttps = url.protocol === 'https:'
    const fetcher = isHttps ? https : http
    const bodyStr = body ? JSON.stringify(body) : undefined
    const req = fetcher.request(
      url.toString(),
      {
        method,
        headers: {
          'Content-Type': 'application/json',
          ...(bodyStr ? { 'Content-Length': String(Buffer.byteLength(bodyStr)) } : {}),
        },
      },
      resp => {
        let raw = ''
        resp.on('data', (chunk: Buffer) => (raw += chunk.toString()))
        resp.on('end', () => {
          let data: any = raw
          try {
            data = JSON.parse(raw)
          } catch { /* 非 JSON 保留字符串 */ }
          resolve({ status: resp.statusCode ?? 200, data })
        })
      },
    )
    req.on('error', reject)
    if (bodyStr) {
      req.write(bodyStr)
    }
    req.end()
  })
}

/** 组织架构树的节点（飞书部门 + 注入的用户，见 larkApi.ts 的 fetchOrgTreeFromFeishu） */
export interface OrgTreeNode {
  id: string
  name: string
  member_count: number
  has_child: boolean
  children: OrgTreeNode[]
}

/** 组织架构缓存的结构（与飞书拉下来的格式一致） */
export interface OrgTreeResult {
  code: number
  msg: string
  data: {
    tree: OrgTreeNode[]
    total_departments: number
    total_members: number
  }
}

/** 从 PocketBase 读取缓存（org_tree_cache 集合中取第一条记录） */
export async function readOrgTreeCache (): Promise<OrgTreeResult | null> {
  try {
    const { status, data } = await pbRequest('GET', '/api/collections/org_tree_cache/records?perPage=1&sort=-updated')
    if (status !== 200 || !data?.items?.length) {
      return null
    }
    const record = data.items[0]
    if (!record.tree_data) {
      return null
    }
    return JSON.parse(JSON.stringify(record.tree_data)) as OrgTreeResult
  } catch (error) {
    console.warn('[PB] 读取缓存失败:', errorMessage(error))
    return null
  }
}

/** 将组织架构树写入 PocketBase（新增一条记录） */
export async function writeOrgTreeCache (result: OrgTreeResult): Promise<void> {
  try {
    const { status, data } = await pbRequest('POST', '/api/collections/org_tree_cache/records', {
      tree_data: result,
    })
    if (status < 200 || status >= 300) {
      console.warn(`[PB] 写入缓存返回 HTTP ${status}:`, JSON.stringify(data).slice(0, 300))
      return
    }
    console.log('[PB] 组织架构树已写入缓存')
  } catch (error) {
    console.warn('[PB] 写入缓存失败:', errorMessage(error))
  }
}
