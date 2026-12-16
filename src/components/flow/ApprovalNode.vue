<template>
  <div class="node-card" :class="{ selected: props.selected, 'is-notify': isNotify, 'is-independent': isIndependent }">
    <Handle :position="Position.Top" type="target" />

    <div class="node-head">
      <span class="head-icon">
        <v-icon :color="isIndependent ? '#EA580C' : (isNotify ? '#0891b2' : '#2563eb')" size="13">
          {{ isIndependent ? 'mdi-account-multiple-check-outline' : (isNotify ? 'mdi-bell-ring-outline' : 'mdi-account-check-outline') }}
        </v-icon>
      </span>

      <input
        v-model="props.data.title"
        class="node-title"
        :placeholder="isIndependent ? '如：供应商确认' : (isNotify ? '如：通知财务' : '环节名称')"
      >

      <button class="icon-btn del-btn" title="删除节点" @click.stop="emit('remove')">
        <v-icon size="13">mdi-trash-can-outline</v-icon>
      </button>
    </div>

    <!-- 审批结果分支列表：该审批有第二条出线后出现，点击某条分支联动配置面板 -->
    <div v-if="!isNotify && !isIndependent && branches && branches.length > 1" class="branch-list">
      <div v-for="(b, i) in branches" :key="b.id" class="branch-row">
        <button
          class="branch-item nodrag"
          :class="{ active: b.id === activeEdgeId }"
          title="点击配置此结果分支"
          type="button"
          @click.stop="emit('branch-click', b.id)"
        >
          <span class="branch-dot" />
          <span class="branch-name">{{ b.label || '未命名分支' }}</span>
          <span v-if="b.toEnd" class="branch-end-tag" title="此分支直接连到结束节点：命中该分支时流程立即结束">→ 结束</span>

          <v-icon
            v-if="b.id === activeEdgeId"
            class="branch-edit-ico"
            color="#2563eb"
            size="11"
          >mdi-pencil</v-icon>
        </button>

        <!--
                  上下移：顺序**就是数据**（编译按出线数组的先后铺 branches，
                  办理端的选项也按这个顺序摆），所以这里不做"只改显示"的假排序。
                  只在编辑器里给（FlowPreview 不传 movable），预览态不出现这些按钮。
                -->
        <div v-if="movable" class="branch-move nodrag">
          <button
            class="move-btn"
            :disabled="i === 0"
            title="上移：办理端选项按这个顺序摆（主线永远是兜底，挪动不改变走哪条线）"
            type="button"
            @click.stop="emit('branch-move', b.id, -1)"
          >
            <v-icon size="12">mdi-chevron-up</v-icon>
          </button>

          <button
            class="move-btn"
            :disabled="i === branches.length - 1"
            title="下移：办理端选项按这个顺序摆"
            type="button"
            @click.stop="emit('branch-move', b.id, 1)"
          >
            <v-icon size="12">mdi-chevron-down</v-icon>
          </button>
        </div>
      </div>
    </div>

    <div class="node-body">
      <!--
              用 template 包一层：轮询成员要多一行配置，但 .member-row 仍是 node-body 的
              直接子元素（间距、布局与改动前一致）。
            -->
      <!--
              独立审批的「子流程模式」：卡片里画过内部流程后，成员改在内部环节上配 ——
              卡片上只留一句进度提示 + 编辑入口，避免"两处配成员不知道哪处生效"。
            -->
      <template v-if="isIndependent && isSubFlow">
        <div class="member-row">
          <v-icon :color="parallelMode ? '#C2410C' : '#EA580C'" size="12">
            {{ parallelMode ? 'mdi-account-group-outline' : 'mdi-file-tree-outline' }}
          </v-icon>

          <span class="member-name">{{ parallelMode ? '同时办理' : '内部子流程' }} · {{ subFlowCount }} 环</span>

          <!--
           * 模式切换：全并行改造（2026-12-08）后运行期行为一致 —— 环节同时解锁、
           * 容器不阻塞主链、人人各自办理互不等待；这个开关只剩**编辑器文案**差异
           * （并行 = 环节不连线直接摆、串行 = 需要连线按顺序）。保留切换是为了
           * 兼容老单据的展示与用户的编辑习惯，不改变任何推进行为。
           * 「并行会签」卡片（data.parallel 预置 true）与「独立审批」是同一节点类型，
           * 这里仍可互切 —— 拖哪张卡只是预设不同
           -->
          <button
            class="mode-toggle"
            :class="{ 'mode-parallel': parallelMode }"
            :title="parallelMode
              ? '当前：同时办理（环节不连线、摆好即可）。点击切换为依次办理（需要连线）'
              : '当前：依次办理（环节需按顺序连线）。点击切换为同时办理（环节不需要连线）'"
            type="button"
            @click.stop="toggleParallel"
          >
            {{ parallelMode ? '同时办理' : '依次办理' }}
          </button>
        </div>

        <div class="empty-hint">
          {{ parallelMode
            ? '环节不需要连线，摆好位置即同时办理；每个人各自提交、互不等待'
            : '成员在内部流程里配置（点下方「编辑内部流程」）；卡片上的成员列表已停用' }}
        </div>
      </template>

      <template v-for="(m, i) in (isIndependent && isSubFlow ? [] : props.data.members)" :key="i">
        <div class="member-row">
          <v-avatar class="member-avatar" size="20">
            <v-img v-if="m.avatar" cover :src="m.avatar" />

            <v-icon v-else color="#94a3b8" size="11">
              {{ m.role ? 'mdi-account-star-outline' : 'mdi-account' }}
            </v-icon>
          </v-avatar>

          <template v-if="m.role">
            <span class="member-name">团队负责人</span>
            <span class="role-tag role-approve">动态</span>

            <input
              v-model="roleOf(m).deptFrom"
              class="member-dept nodrag"
              placeholder="字段 如 团队"
              title="取数据行的哪个字段当团队/部门名（如「团队」）；留空则建单时会报错"
            >
          </template>

          <template v-else>
            <span class="member-name">{{ m.name }}</span>

            <span class="role-tag" :class="m.type === 'manager' ? 'role-approve' : 'role-cc'">
              {{ isIndependent ? '办理' : (isNotify ? '提醒' : (m.type === 'manager' ? '审批' : '抄送')) }}
            </span>

            <span v-if="m.department" class="member-dept" :title="m.department_path">
              {{ m.department }}
            </span>
          </template>

          <button class="icon-btn del-btn" title="移除成员" @click.stop="removeMember(i)">
            <v-icon size="11">mdi-close</v-icon>
          </button>
        </div>
      </template>

      <div
        v-if="props.data.members.length === 0 && !(isIndependent && isSubFlow)"
        class="empty-hint"
        :title="isIndependent
          ? '独立审批至少要有一名办理人，否则保存时会拦住'
          : (isNotify
            ? '飞书提醒至少要有一个提醒对象，否则这一环不会发出任何通知（保存时会拦住）'
            : '这一环可以留空：由上一环节的办理人用「选择接收团队」当场指定接收方（候选来自团队表、限定在本单所属部门内）；建单时会校验走到这里时有没有人可办')"
      >
        {{ isIndependent ? '还没有独立审批人（保存时会拦住）' : (isNotify ? '还没有提醒对象（保存时会拦住）' : '待指定（由上一环节「选择接收团队」指定接收方）') }}
      </div>

      <div class="d-flex ga-1 mb-2">
        <button v-if="!(isIndependent && isSubFlow)" class="add-btn" @click.stop="emit('add-member')">
          <v-icon class="mr-1" size="11">mdi-plus</v-icon>{{ isIndependent ? '添加办理人' : (isNotify ? '添加提醒对象' : '添加成员') }}
        </button>

        <button
          v-if="!(isIndependent && isSubFlow)"
          class="add-btn"
          :title="isNotify
            ? '不指定具体的人：建单时按数据行字段（如「组别」）取对应部门的负责人来提醒'
            : '不指定具体的人：建单时按数据行字段（如「组别」）取对应部门的负责人'"
          @click.stop="emit('add-role')"
        >
          <v-icon class="mr-1" size="11">mdi-account-star-outline</v-icon>动态负责人
        </button>

        <!-- 独立审批专属：编辑内部子流程（与轮询卡片同一套编辑器，见 LoopCardDialog） -->
        <button
          v-if="isIndependent"
          class="add-btn"
          :title="parallelMode
            ? '在卡片里放审批 / 飞书提醒节点（不需要连线）：全部环节同时收到待办，每个人各自提交、互不等待'
            : '放几个审批环节进来，按连线顺序摆放；各环节同时解锁，办理互不等待'"
          @click.stop="emit('edit')"
        >
          <v-icon class="mr-1" size="11">mdi-file-tree-outline</v-icon>编辑内部流程
        </button>
      </div>

      <!--
        独立审批专属：结论选项（每人各选一个结论提交，全员办完才算这个独立审批完成）。
        默认就是「通过 / 驳回」两行 —— 它们**就是可编辑的选项本身**：改文案即替换、删掉即去掉，
        也可以继续往下加。没配置时 data.options 为空（运行期按内置默认渲染），任一改动都会
        把当前显示的整份列表写进 data.options（见 writeOptions）。
      -->
      <div v-if="isIndependent" class="ind-options">
        <div class="ind-options-head">
          <span class="ind-options__title">结论选项</span>

          <span
            class="ind-options__default"
            :title="independentOptions.length > 0
              ? '办理时每人从这里选一条提交'
              : '默认就是 通过 / 驳回：直接改文字就能替换，也可以删掉或再加'"
          >{{ independentOptions.length > 0 ? '每人选一条提交' : '默认：通过 / 驳回' }}</span>

          <button
            v-if="independentOptions.length > 0"
            class="ind-options__restore"
            title="清空自定义结论，恢复内置的 通过 / 驳回"
            @click.stop="restoreDefaultOptions"
          >恢复默认</button>
        </div>

        <!-- key 带下标：把某行文案改成与另一行相同时会去重，纯用码做 key 会撞（duplicate key） -->
        <div v-for="(o, i) in displayOptions" :key="`${i}-${o}`" class="ind-option-row">
          <input
            class="ind-option-input nodrag"
            :title="'办理时这个结论按钮显示的文字；写内置结论的名字（如「全部接收」）会自动对应到内置结论'"
            :value="approvalResultLabel(o)"
            @change="editOption(i, $event)"
            @keydown.enter.prevent="blurTarget"
          >

          <button
            class="ind-option-del"
            :disabled="displayOptions.length <= 1"
            :title="displayOptions.length <= 1 ? '至少要保留一个结论选项' : '移除该结论选项'"
            @click.stop="removeOption(i)"
          >
            <v-icon size="9">mdi-close</v-icon>
          </button>
        </div>

        <!-- 继续加：输入的文字追加在现有结论后面（默认的 通过 / 驳回 不会被顶掉） -->
        <div class="ind-option-row ind-option-row--add">
          <input
            v-model="newOption"
            class="ind-option-input nodrag"
            placeholder="再加一个结论，如：需复核"
            @keydown.enter.prevent="addOption"
          >

          <button class="add-btn" title="把输入的文字加成一条结论" @click.stop="addOption">
            <v-icon class="mr-1" size="11">mdi-plus</v-icon>加结论
          </button>
        </div>

        <div class="ind-options__hint">保存后对新单据生效；已建单据按建单时的模板快照办理</div>
      </div>

      <!-- 飞书提醒专属：可选补充文案（自动生成的内容里已带环节名与单号）。
                 title 里写 {{部门}} 是安全的：属性值不做插值，会原样显示成提示文字。 -->
      <input
        v-if="isNotify"
        v-model="props.data.content"
        class="notify-content nodrag"
        placeholder="补充提醒文案（可选）"
        title="会拼在自动生成的提醒内容后面。可写 {{部门}}、{{SKU}} 这类占位符，发送时换成该行数据里的真实值"
      >

      <div v-if="isNotify" class="notify-tip">
        文案支持 <code>{{ fieldHint }}</code>，发送时换成该行数据的真实值
      </div>
    </div>

    <Handle :position="Position.Bottom" type="source" />
  </div>
</template>

<script lang="ts" setup>
  import type { ApprovalChainItem, ApprovalNodeData, ApprovalRole } from '@/types/approval'
  import { Handle, Position } from '@vue-flow/core'
  // 结论码 → 人话文案：全站唯一实现在 types/approval（与码表同处，singleJudge 同源）
  import { approvalResultLabel, INDEPENDENT_DEFAULT_OPTIONS, normalizeApprovalOption } from '@/types/approval'

  const props = defineProps<{
    data: ApprovalNodeData
    selected?: boolean
    /** 该节点所有出线（结果分支列表）；>1 条时卡片展示，点击联动选中配置面板 */
    branches?: { id: string, label: string, toEnd?: boolean }[]
    /** 当前被选中（配置面板正在编辑）的连线 id */
    activeEdgeId?: string | null
    /**
     * 卡片形态：'approval' 审批环节（默认）/ 'notify' 飞书提醒 / 'independent' 独立审批。
     *
     * 三种节点**交互几乎完全相同**（环节名 + 成员 + 动态负责人 + 增删），
     * 差别只在配色、图标、文案，以及提醒/独立审批没有"审批结果分支"，
     * 独立审批多一个「结论选项」编辑区。
     * 所以复用同一个组件、用一个 kind 区分，而不是复制一份卡片出来 ——
     * 复制出来的那份以后每改一处交互都得同步，迟早漂。
     */
    kind?: 'approval' | 'notify' | 'independent'
    /**
     * 分支列表是否给「上移 / 下移」。
     *
     * 只读预览（FlowPreview）不传 —— 那里没有可写的数据，按钮点了也没意义；
     * 编辑器（createStream / LoopCardCanvas）传 true，并把 `branch-move` 接到
     * "重排出线数组"上（顺序即数据，见事件说明）。
     */
    movable?: boolean
  }>()

  /** 是不是「飞书提醒」节点 */
  const isNotify = computed(() => props.kind === 'notify')

  /** 是不是「独立审批」节点（主流程旁路发起、不阻塞主线，见 types/approval 的 ApprovalFlowIndependentNode） */
  const isIndependent = computed(() => props.kind === 'independent')

  /*
   * ===== 独立审批的「子流程模式」判定 =====
   * 卡片 data.graph 里放了实际节点（除开始/结束）= 进入子流程模式：
   * 成员改在内部环节上配，卡片上的成员列表停用（见模板里的同款说明）。
   */
  const isSubFlow = computed(() =>
    Array.isArray(props.data.graph?.nodes)
    && props.data.graph!.nodes.some(n => n?.type !== 'start' && n?.type !== 'end'))
  /** 内部审批环节数（提示用） */
  const subFlowCount = computed(() =>
    (props.data.graph?.nodes ?? []).filter(n => n?.type === 'approval').length)

  /*
   * ===== 子流程的办理模式（依次办理 / 同时办理）=====
   * 存在 data.parallel（仅子流程模式有意义）：
   *   · 全并行改造（2026-12-08）后运行期两种模式行为一致 —— 环节同时解锁、
   *     容器不阻塞主链、人人各自提交互不等待（见 types/approval 的
   *     ApprovalFlowIndependentNode.parallel 注释）；这个开关只剩**编辑器布局**差异：
   *   · false / 缺省 = 依次办理 —— 内部环节需要连线、按连线顺序摆放；
   *   · true = 同时办理 —— 内部环节不需要连线、摆好位置即环节。
   * 就地改 props.data（与 options / graph 的同一写法：卡片数据本来就是画布快照，
   * 保存期随画布一起编译落库）。
   */
  const parallelMode = computed(() => props.data.parallel === true)
  function toggleParallel () {
    props.data.parallel = !parallelMode.value
  }

  /*
   * ===== 独立审批的「结论选项」编辑 =====
   * 存在 data.options（结论码数组）；没配 = 运行期按内置默认「通过 / 驳回」渲染
   * （见 types/approval 的 INDEPENDENT_DEFAULT_OPTIONS）。
   *
   * 2026-12-14 用户口径：默认的「通过 / 驳回」要能被**直接替换**，并且可以继续增加其他结论。
   * 所以卡片上不再只摆一个"默认"提示 + 追加框，而是把**当前生效的整份列表**摊成可编辑行：
   *   · 没配过时显示内置默认两项（通过 / 驳回），改文案 / 删除都会把它们写进 data.options；
   *   · 「加结论」是在这份列表后面追加（不会把默认两项顶掉）；
   *   · 「恢复默认」清空 data.options，回到内置两项。
   * 手输文案归一：命中内置码表（码或文案）就落成码，其余原样作为自定义结论（办理时显示原文）。
   */
  const independentOptions = computed<string[]>(() =>
    Array.isArray(props.data.options) ? props.data.options.filter(v => String(v ?? '').trim()) : [])

  /** 卡片上展示的结论行：没配置时就是内置默认（两项都可被替换 / 删除） */
  const displayOptions = computed<string[]>(() =>
    independentOptions.value.length > 0
      ? independentOptions.value
      : [...INDEPENDENT_DEFAULT_OPTIONS])

  /** 手输文案 → 结论码：内置码表的 value / label 都认，认不出就原样当自定义结论（全站唯一实现在 types/approval） */
  function normalizeOption (raw: unknown): string {
    return normalizeApprovalOption(raw)
  }

  /**
   * 把整份列表写回 data.options（会去空、按归一后的码去重）。
   * 空列表 == 回到内置默认 —— 与运行期「空数组 = 通过 / 驳回」同一口径。
   */
  function writeOptions (list: readonly unknown[]) {
    const next: string[] = []
    for (const item of list) {
      const v = normalizeOption(item)
      if (v && !next.includes(v)) next.push(v)
    }
    props.data.options = next
  }

  /** 改某一行的文案（blur / 回车提交；逐字写会把「全部接收」这种输入打散，所以不在 input 事件里写） */
  function editOption (i: number, event: Event) {
    const input = event.target as HTMLInputElement
    const base = [...displayOptions.value]
    const v = normalizeOption(input.value)
    // 清空 = 不认：回显原值（要删这一条请点右侧删除）
    if (!v) {
      input.value = approvalResultLabel(base[i] ?? '')
      return
    }
    base[i] = v
    writeOptions(base)
    // 归一后文字可能变（如输入 pass → 显示「通过」）：把 DOM 值同步成最终的展示文案
    input.value = approvalResultLabel(normalizeOption(v))
  }

  /** 行内输入按回车 = 提交这一行（等价于失焦） */
  function blurTarget (event: Event) {
    (event.target as HTMLInputElement).blur()
  }

  const newOption = ref('')
  function addOption () {
    const v = normalizeOption(newOption.value)
    if (!v) return
    // 追加在**当前显示的整份列表**后面：默认的 通过 / 驳回 会一并落进 data.options 保留下来
    const base = [...displayOptions.value]
    if (!base.includes(v)) base.push(v)
    writeOptions(base)
    newOption.value = ''
  }

  function removeOption (i: number) {
    const base = [...displayOptions.value]
    // 至少留一条：删光等于没结论可提交，而空数组运行期又会回落到默认（看着像"删不掉"）
    if (base.length <= 1) return
    base.splice(i, 1)
    writeOptions(base)
  }

  /** 清空自定义结论，回到内置的 通过 / 驳回 */
  function restoreDefaultOptions () {
    props.data.options = []
  }

  /**
   * 文案插值语法的展示串。
   *
   * ⚠️ 不能在模板里直接写 `{{字段名}}`：那是**插值**，Vue 会把它当表达式求值（报错或渲染成空）。
   * 属性里写是字面量，但正文里不行，所以用一个常量再插出去。
   */
  const fieldHint = '{{字段名}}'

  const emit = defineEmits<{
    /** 请求把当前选中的员工加入此节点 */
    'add-member': []
    /** 请求加一个**动态审批人**（部门负责人，建单时解析，见 utils/approvalRoles） */
    'add-role': []
    /** 独立审批：请求打开「编辑内部流程」对话框（父级按节点 id 找到卡片数据，见 createStream） */
    'edit': []
    /** 删除此节点 */
    'remove': []
    /** 点击某条结果分支名，请求父级选中该连线 */
    'branch-click': [edgeId: string]
    /**
     * 请求把某条结果分支上移 / 下移一位（delta = -1 / +1）。
     *
     * 父级要**真的改数据顺序**：编译按出线数组的先后生成 `branches`，
     * 办理端的选项（collectStepOptionItems）也按这个顺序摆 —— 所以挪数组就是挪一切，
     * 不需要另存一份"显示顺序"。
     */
    'branch-move': [edgeId: string, delta: number]
  }>()

  const EMPTY_ROLE: ApprovalRole = { kind: 'dept_leader', deptFrom: '' }
  function roleOf (m: ApprovalChainItem): ApprovalRole {
    return m.role ?? EMPTY_ROLE
  }

  /*
   * 这里原来有一整套「按组轮询」的编辑辅助（rotationOf / setRotation* / 行条件悬浮窗 / ROW_FILTER_HINT）。
   * 2026-09 起组间流转搬到了画布上的「组间轮询」卡片（见 components/flow/LoopCardDialog.vue 的轮询表单），
   * 所以整块删除；旧数据里的 `member.rotation` 仍由 utils/approvalRotation 照原样展开。
   */

  function removeMember (i: number) {
    props.data.members.splice(i, 1)
  }
</script>

<style scoped>
/* ===== 卡片基础 ===== */
.node-card {
    /*
     * 300px（原 236px）：成员行要一行放下「头像 + 部门负责人 + 动态 + 字段输入框 + 删除」，
     * 轮询行还要放「轮询 + 两个输入框」。236px 时输入框只剩几十像素，占位符都被裁掉。
     * 配套把成员区的字号下调一档（见下面 .member-* / .role-tag），宽了但不显臃肿。
     */
    width: 300px;
    background: var(--flow-surface);
    border: 1px solid var(--flow-border);
    border-radius: 10px;
    box-shadow: 0 1px 2px rgb(15 23 42 / 4%);
    overflow: hidden;
    transition:
        box-shadow 0.18s ease,
        transform 0.18s ease,
        border-color 0.18s ease;
}

/* hover 只加强阴影，不做 translate 位移：
   节点位移会带着连接点一起动，鼠标相对连接点偏移后容易抖动、拉不出连线 */
.node-card:hover {
    box-shadow: 0 6px 16px rgb(15 23 42 / 8%);
}

.node-card.selected {
    border-color: var(--flow-blue-border);
    box-shadow: 0 0 0 3px rgb(37 99 235 / 12%);
}

/* 顶部类型色条 */
.node-card::before {
    content: '';
    display: block;
    height: 3px;
    background: #3b82f6;
}

/* 飞书提醒节点：类型条换成青蓝，和审批节点在画布上一眼可分 */
.node-card.is-notify::before {
    background: #0891b2;
}

/* 独立审批节点：类型条换成橙色，一眼区分"旁路环节" */
.node-card.is-independent::before {
    background: #EA580C;
}

/* 独立审批整卡用橙色虚线框包住：实线 = 主线必经环节，虚线 = 旁路发起、不阻塞主线 */
.node-card.is-independent {
    border: 1px dashed rgb(234 88 12 / 60%);
}

/* 独立审批的结论选项：一列可编辑行（默认 通过/驳回 也是行，改文案/删除即替换） */
.ind-options {
    display: flex;
    flex-direction: column;
    gap: 3px;
}

.ind-options-head {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
}

.ind-options__title {
    font-size: 9px;
    color: #92400E;
    flex: none;
}

.ind-options__default {
    flex: 1;
    min-width: 0;
    font-size: 9px;
    color: #B8B2A3;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

/* 「恢复默认」：一行小字按钮，配了自定义结论才出现 */
.ind-options__restore {
    flex: none;
    padding: 0;
    border: none;
    background: transparent;
    font-size: 9px;
    color: #B45309;
    cursor: pointer;
    text-decoration: underline;
}

.ind-options__restore:hover {
    color: #92400E;
}

/* 保存时机的提示：改动只影响之后创建的单据（已建单据冻结建单时的模板快照） */
.ind-options__hint {
    font-size: 9px;
    line-height: 12px;
    color: #B8B2A3;
}

/* 结论行：文案输入 + 删除按钮 */
.ind-option-row {
    display: flex;
    align-items: center;
    gap: 4px;
}

/* 行内的删除按钮：比成员区的 .icon-btn 更小，不抢文案输入的位置 */
.ind-option-del {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex: none;
    width: 16px;
    height: 16px;
    padding: 0;
    border: none;
    border-radius: 4px;
    background: transparent;
    color: var(--flow-icon);
    cursor: pointer;
}

.ind-option-del:hover:not(:disabled) {
    background: var(--flow-danger-bg);
    color: var(--flow-danger-text);
}

.ind-option-del:disabled {
    opacity: 0.3;
    cursor: default;
}

/* 行内的加结论按钮：.add-btn 默认是"整行 + 上边距"的成员区样式，这里收成同行小按钮 */
.ind-option-row .add-btn {
    width: auto;
    flex: none;
    margin-top: 0;
    padding: 2px 8px;
    white-space: nowrap;
}

.ind-option-input {
    flex: 1;
    min-width: 0;
    height: 20px;
    padding: 0 6px;
    border: 1px solid #E5E1D8;
    border-radius: 4px;
    font-size: 10px;
    color: #55534B;
    background: #fff;
}

.ind-option-input:focus {
    outline: none;
    border-color: #EA580C;
}

/* 飞书提醒：可选的补充文案输入（整行宽，虚线弱化，与成员输入框同一套视觉语言） */
.notify-content {
    display: block;
    width: 100%;
    margin-top: 5px;
    padding: 3px 5px;
    font-size: 11px;
    color: var(--flow-text-sub);
    background: transparent;
    border: 1px dashed var(--flow-border-strong);
    border-radius: 5px;
    outline: none;
}

.notify-content:focus {
    border-color: var(--flow-blue-border);
    color: var(--flow-text);
}

/* 插值语法提示：不写出来没人知道可以引用数据行字段 */
.notify-tip {
    margin-top: 4px;
    font-size: 10px;
    line-height: 14px;
    color: var(--flow-text-muted);
}

.notify-tip code {
    padding: 0 3px;
    border-radius: 3px;
    background: var(--flow-surface-sunken);
    font-size: 10px;
}

/* ===== 头部 ===== */
.node-head {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 8px 4px;
}

.head-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    border-radius: 5px;
    background: var(--flow-blue-soft);
    flex: none;
}

.node-title {
    flex: 1;
    min-width: 0;
    font-size: 12px;
    font-weight: 600;
    color: var(--flow-text);
    line-height: 20px;
    padding: 1px 5px;
    border: 1px solid transparent;
    border-radius: 5px;
    outline: none;
    background: transparent;
    transition: all 0.15s ease;
}

.node-title:hover {
    background: var(--flow-surface-hover);
}

.node-title:focus {
    background: var(--flow-surface);
    border-color: var(--flow-blue-border);
    box-shadow: 0 0 0 2px rgb(37 99 235 / 8%);
}

.node-title::placeholder {
    color: var(--flow-text-muted);
    font-weight: 400;
}

/* ===== 操作按钮 ===== */
.icon-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 20px;
    height: 20px;
    flex: none;
    padding: 0;
    border: none;
    border-radius: 5px;
    background: transparent;
    color: var(--flow-icon);
    cursor: pointer;
    transition: all 0.15s ease;
}

.icon-btn:hover {
    background: var(--flow-danger-bg);
    color: var(--flow-danger-text);
}

/* 未 hover 时隐藏，减少视觉噪音 */
.del-btn {
    opacity: 0;
    transition: opacity 0.15s ease;
}

.node-card:hover .del-btn,
.member-row:hover .del-btn {
    opacity: 1;
}

/* 动态审批人：卡片上直接填"部门取自哪个字段"（如 组别） */
input.member-dept {
    /*
     * 给一个**真正的下限**：.member-dept 的 `flex: 1`（basis 0）会让它从 0 开始被拉伸，
     * 卡片窄的时候就被挤到几十像素、连占位符都显示不全（写 width 在这里是无效的，
     * flex 布局下主尺寸由 flex-basis 决定）。min-width 才是那个下限。
     */
    min-width: 100px;
    padding: 1px 4px;
    border: 1px dashed var(--flow-border-strong);
    border-radius: 4px;
    background: transparent;
    color: var(--flow-text-sub);
    font-size: 9.5px;
    outline: none;
}

input.member-dept:focus {
    border-color: var(--flow-blue-border);
    color: var(--flow-text);
}

/* ===== 审批结果分支列表（多条出线时出现）===== */
.branch-list {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 2px 8px 6px;
    border-top: 1px solid var(--flow-border);
}

/* 一行分支 = 分支按钮（占满剩余宽度）+ 上下移按钮 */
.branch-row {
    display: flex;
    align-items: center;
    gap: 2px;
}

.branch-item {
    display: flex;
    align-items: center;
    gap: 6px;
    flex: 1;
    min-width: 0;
    width: 100%;
    padding: 3px 6px;
    border: none;
    border-radius: 6px;
    background: transparent;
    font: inherit;
    text-align: left;
    color: inherit;
    cursor: pointer;
    transition: background 0.15s ease;
}

.branch-item:hover {
    background: var(--flow-surface-hover);
}

.branch-item.active {
    background: var(--flow-blue-soft);
    outline: 1px solid var(--flow-blue-border);
}

.branch-item.active .branch-name {
    color: #2563eb;
    font-weight: 600;
}

.branch-edit-ico {
    margin-left: auto;
    flex: none;
}

/*
 * 上下移按钮：竖排两个箭头，平时压得很淡（分支名才是主体），hover 卡片时才明显；
 * 到头的那个置灰不可点（不隐藏 —— 隐藏会让按钮位置左右跳）。
 */
.branch-move {
    display: flex;
    flex-direction: column;
    flex: none;
    gap: 1px;
}

.move-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 16px;
    height: 10px;
    padding: 0;
    border: none;
    border-radius: 3px;
    background: transparent;
    color: var(--flow-text-muted);
    opacity: 0.55;
    cursor: pointer;
    transition: all 0.15s ease;
}

.node-card:hover .move-btn,
.move-btn:hover:not(:disabled) {
    opacity: 1;
}

.move-btn:hover:not(:disabled) {
    background: var(--flow-blue-soft);
    color: #2563eb;
}

.move-btn:disabled {
    opacity: 0.18;
    cursor: default;
}

.branch-dot {
    width: 5px;
    height: 5px;
    border-radius: 50%;
    background: #2563eb;
    flex: none;
}

.branch-name {
    flex: 1;
    min-width: 0;
    font-size: 11px;
    color: var(--flow-text-sub);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 直达结束节点标记：该分支命中即流程结束 */
.branch-end-tag {
    flex: none;
    font-size: 10px;
    line-height: 15px;
    padding: 0 5px;
    border-radius: 4px;
    background: var(--flow-surface-sunken);
    border: 1px solid var(--flow-border-strong);
    color: var(--flow-text-muted);
    white-space: nowrap;
}

/* ===== 成员区 ===== */
.node-body {
    padding: 2px 8px 8px;
}

.member-row {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 3px 2px;
    border-radius: 5px;
    transition: background 0.15s ease;
}

.member-row:hover {
    background: var(--flow-surface-sunken);
}

.member-avatar {
    flex: none;
    border: 1px solid var(--flow-border);
}

.member-name {
    font-size: 11px;
    color: var(--flow-text);
    max-width: 76px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.role-tag {
    flex: none;
    font-size: 9px;
    line-height: 13px;
    padding: 0 3px;
    border-radius: 3px;
}

.role-approve {
    background: var(--flow-role-approve-bg);
    color: var(--flow-role-approve-text);
}

.role-cc {
    background: var(--flow-role-cc-bg);
    color: var(--flow-role-cc-text);
}

/*
 * 子流程「办理模式」切换（依次办理 / 同时办理）：长得像 role-tag 的胶囊，
 * 但可点击 —— 悬停描边加亮提示可点，并行态用独立配色一眼区分。
 */
.mode-toggle {
    flex: none;
    font-size: 9px;
    line-height: 13px;
    padding: 0 6px;
    border-radius: 3px;
    border: 1px solid var(--flow-role-approve-text, #EA580C);
    background: transparent;
    color: var(--flow-role-approve-text, #EA580C);
    cursor: pointer;
}

.mode-toggle:hover {
    background: var(--flow-role-approve-bg, rgba(234, 88, 12, 0.1));
}

/*
 * 并行态（「并行会签」卡片 / 切到「同时办理」）：加底色的实心胶囊 ——
 * 与串行的描边空心胶囊一眼区分，拖错卡片能在画布上立刻看出来。
 */
.mode-toggle.mode-parallel {
    background: #EA580C;
    color: #fff;
}

/*
 * 「按组轮询」那套样式（.role-rotate / .rotation-* / .rotation-check*）已随编辑入口一起删除：
 * 组间流转搬到画布上的「组间轮询」卡片之后，审批节点里不再有轮询配置行。
 * 卡片那边的样式在 components/flow/LoopCard*.vue。
 */

.member-dept {
    flex: 1;
    min-width: 0;
    font-size: 9.5px;
    color: var(--flow-text-sub);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.empty-hint {
    font-size: 11px;
    color: var(--flow-text-muted);
    padding: 3px 2px;
}

/* ===== 添加按钮 ===== */
.add-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    margin-top: 5px;
    padding: 4px 0;
    font-size: 11px;
    color: var(--flow-text-sub);
    background: transparent;
    border: 1px dashed var(--flow-border-strong);
    border-radius: 6px;
    cursor: pointer;
    transition: all 0.15s ease;
}

.add-btn:hover {
    color: var(--flow-handle-active);
    border-color: var(--flow-blue-border);
    background: var(--flow-surface-hover);
}
</style>
