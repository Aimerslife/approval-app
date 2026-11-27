/**
 * 审批结论语义色（error/success/primary 三档）—— 全站唯一实现。
 *
 * 口径：驳回/处置类 = error、推进类（通过 / 接收 / 收量 / 进入审批）= success、
 * 其余（含自定义码）= primary。
 *
 * 之前这份清单在 ApprovalHandleForm / ApprovalNode / singleJudge 三处各复制一份
 * （注释互相指认「改口径要几处一起改」），现在收编到这里。
 *
 * 为什么不 import types/approval 的 RECEIVE_QTY_RESULT：types/approval 反向依赖
 * utils/conditionMath（见其文件头说明），utils 再依赖它就是循环；'receive_qty'
 * 与 RECEIVE_QTY_RESULT 同值，两处必须一起改 —— types/approval.ts 的
 * RECEIVE_QTY_RESULT 定义处也留了互相指认的注释。
 */
export function approvalResultColor (result: string): string {
  if (['reject', 'discard', 'scrap', 'dispose'].includes(result)) {
    return 'error'
  }
  return ['pass', 'receive', 'receive_qty', 'enter_approval'].includes(result)
    ? 'success'
    : 'primary'
}
