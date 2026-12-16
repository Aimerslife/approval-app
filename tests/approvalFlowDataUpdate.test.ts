import { describe, expect, it } from 'vitest'
import { graphToFlowFrom } from '@/utils/approvalFlow'

/*
 * 「数据修改」卡片配置的**编译透传**回归（2026-12-15，工单 1797321003448 排查定案）：
 * 画布节点 data.dataUpdate 上的 `append`（追加写库）/ `requireConfirm`（提交确认闸）/
 * `confirmText`（自定义确认文案）此前被编译器剥掉 —— 工单快照的 spec 里只剩
 * enabled + fields[{field,value}]，运行期（useNodeSubmit 的确认闸、dataUpdateSteps
 * 的 append 追加）永远读不到，画布勾了也白勾。单测此前直接构造 flow spec、没走
 * 编译器，所以一直没暴露。
 */

/** 画布上的「数据修改」节点（与 createStream 的 dataUpdateDataOf 同一形状） */
function duNode (id = 'du1') {
  return {
    id,
    type: 'dataUpdate',
    data: {
      title: '数据修改1',
      dataUpdate: {
        enabled: true,
        requireConfirm: true,
        confirmText: '  本次提交将追加淘汰团队  ',
        fields: [{ field: '淘汰团队', value: '{:团队}', append: true }],
      },
    },
  }
}
const startNode = { id: 'start', type: 'start', data: {} }
const endNode = { id: 'end', type: 'end', data: {} }
const line = (source: string, target: string) => ({ id: `${source}-${target}`, source, target, data: {} })

describe('graphToFlowFrom 数据修改配置透传', () => {
  it('主路径：append / requireConfirm / confirmText 原样进 spec（不再被剥）', () => {
    const r = graphToFlowFrom(
      [
        startNode,
        { id: 'ap0', type: 'approval', data: { title: '审批', members: [{ name: '王五', type: 'manager' }] } },
        duNode(),
        endNode,
      ],
      [line('start', 'ap0'), line('ap0', 'du1'), line('du1', 'end')],
    )
    expect(r.error).toBeUndefined()
    const du = r.flow.find(n => n.type === 'dataUpdate') as { spec?: Record<string, any> } | undefined
    expect(du).toBeTruthy()
    expect(du?.spec?.enabled).toBe(true)
    expect(du?.spec?.requireConfirm).toBe(true)
    expect(du?.spec?.confirmText).toBe('本次提交将追加淘汰团队')
    expect(du?.spec?.fields).toEqual([{ field: '淘汰团队', value: '{:团队}', append: true }])
  })

  it('没配的可选键不写进 spec（形状与老数据兼容）', () => {
    const plain = graphToFlowFrom(
      [
        startNode,
        { id: 'ap0', type: 'approval', data: { title: '审批', members: [{ name: '王五', type: 'manager' }] } },
        {
          id: 'du1',
          type: 'dataUpdate',
          data: { title: '数据修改1', dataUpdate: { enabled: true, fields: [{ field: '淘汰团队', value: '华东组' }] } },
        },
        endNode,
      ],
      [line('start', 'ap0'), line('ap0', 'du1'), line('du1', 'end')],
    )
    expect(plain.error).toBeUndefined()
    const du = plain.flow.find(n => n.type === 'dataUpdate') as { spec?: Record<string, any> } | undefined
    expect(du?.spec).toEqual({ enabled: true, fields: [{ field: '淘汰团队', value: '华东组' }] })
  })
})
