# 04. AI 接入与安全边界

> 管理端当前已经从单次模型调用升级为多智能体质量工作流；本章讲安全边界，
> 完整编排和自评估见
> [09-multi-agent-and-evaluation.md](09-multi-agent-and-evaluation.md)。

LightningArena 的 AI 不是简单把数据库里的所有信息发给模型。它的核心设计是：AI 可以帮助解释、提示、审查和出题，但不能看到隐藏用例内容，也不能把完整答案直接交给用户。

## 阅读导航

- **建议前置**：[03. 数据模型与题目模式](03-data-and-problem-modes.md)，尤其是隐藏用例边界。
- **建议时间**：第一遍 35–45 分钟。
- **第一遍重点**：学习者链路与管理员链路、允许/禁止上下文、三道隐藏用例防线。
- **第二遍再看**：provider profile、trace、修复上下文和可视化 spec。

本章先讲安全合同，再讲实现。阅读时始终问两个问题：“这段数据的使用者是谁？”以及
“它是否会离开 LightningArena 进入外部模型服务？”

## AI 能做什么

当前 AI 能力主要有两类：

1. 学习者侧：
   - 提交解释：为什么失败、可能原因、下一步建议。
   - 代码审查：复杂度、边界风险、I/O 格式问题。
   - 渐进提示：按轻提示、方向提示、重提示三个强度给动态提示。
   - 对话：围绕当前提交上下文继续问。
2. 管理员侧：
   - 生成题目草稿。
   - 导入粘贴的外部题面、样例、解释和解法材料，并重写成平台草稿。
   - 生成多语言官方解法。
   - 校验草稿和用例。
   - 自动修复 validation failed 的草稿，但隐藏内容仍会被过滤。

AI API 路由在 [backend/api/ai.py:27](../../backend/api/ai.py#L27)，业务逻辑在 [backend/ai/service.py:25](../../backend/ai/service.py#L25)。

## 先分清两条 AI 链路

| 链路 | 使用者 | 入口 | 能看到什么 | 不能看到什么 |
| --- | --- | --- | --- | --- |
| 学习者侧 AI | 普通刷题用户 | 工作台右侧 AI Copilot，后端在 `backend/api/ai.py` | 题面、公开样例、用户代码、公开结果、隐藏失败摘要 | 隐藏输入、隐藏期望输出、隐藏实际输出、导入原文 |
| 管理员出题/导入 Agent | 管理员或内容管理员 | 管理后台 Agent tab，后端在 `backend/api/admin_agent.py` | 管理员提交的草稿材料、公开/隐藏用例的校验摘要、草稿元数据 | 对普通用户公开导入原文；修复 prompt 也不能原样泄露隐藏内容 |

学习者侧 AI 的目标是解释、审查和提示；管理员 Agent 的目标是生成、导入、校验和发布前审查。两条链路复用 provider profile，但安全上下文和 API 权限不同。

## Provider profile

LightningArena 使用 OpenAI-compatible provider 抽象，不把某一家模型服务写死在业务里。前端通过 `GET /api/v1/ai/profiles` 获取可用 profile，普通用户只看到可用模型，管理员可以看到不可用原因摘要。

入口：

- AI profiles API：[backend/api/ai.py:30](../../backend/api/ai.py#L30)
- 服务初始化选择 profile：[backend/ai/service.py:25](../../backend/ai/service.py#L25)
- AI 配置字段：[backend/core/config.py:57](../../backend/core/config.py#L57)
- AI 响应语言映射：[backend/core/locales.py:36](../../backend/core/locales.py#L36)

## 安全上下文：什么能给 AI，什么不能

![AI 安全上下文边界](assets/ai-safety.svg)

这张图现在按 JudgeTask 写入、Submission API 响应和 AIService context 三层展示过滤位置。
“页面没有渲染某字段”不算其中一层，真正的数据最小化必须发生在服务端。

AIService 构造提交上下文时只遍历公开 testcase result。隐藏 result 只会影响 `hidden_failure_notice`，不会带输入输出内容。看 [backend/ai/service.py:112](../../backend/ai/service.py#L112) 和 [backend/ai/service.py:132](../../backend/ai/service.py#L132)。

用户代码和问题文本还会经过 secret redaction，入口在 [backend/ai/service.py:287](../../backend/ai/service.py#L287)。

## 提示和解释的约束

`AIService` 对不同能力设置了不同规则：

- explain/review 使用当前提交上下文，但产品语义不同：explain 面向最近一次 verdict，解释失败原因、可疑区域和下一步；review 面向代码审查，检查算法思路、复杂度、边界和 I/O 风险。
- hint 使用题目上下文、语言和当前代码，但不使用隐藏用例。前端显示为“轻提示 / 方向提示 / 重提示”，强度逐级增加。
- chat 明确加规则：只使用公开 testcase details、不暴露隐藏用例、不返回完整 AC 解法。

chat 的 rules 在 [backend/ai/service.py:62](../../backend/ai/service.py#L62)，hint 的 rules 在 [backend/ai/service.py:90](../../backend/ai/service.py#L90)。

即使模型返回字段不稳定，AIService 也会做 schema 兼容和兜底解析，例如 `_parse_explain`、`_parse_review`、`_parse_chat`，避免前端直接渲染不可控结构。

注意区分两类“提示”：

- **官方提示**：题目作者写好的固定内容，显示在工作台左侧题目详情中，类似 LeetCode 的 hint。它来自题目数据，不调用 AI，也不依赖用户当前代码。
- **AI 提示**：学习者在右侧 AI 判题助手里主动请求的动态内容。它会结合当前题目、语言和代码，但仍然不能看到隐藏用例。

## 出题/导入 Agent 流程

管理员 Agent 是一个“生成/导入、校验、修复、入库、审批”的闭环。详细设计见
[08-admin-agent-and-visualization.md](08-admin-agent-and-visualization.md)，这里先从安全边界理解：

![管理员出题 Agent 流程](assets/agent-flow.svg)

图中流程已经对应当前多智能体实现：需求规划、候选作者、确定性验证、并行专项 critic、
独立 evaluator、混合质量门禁、有限修复、草稿持久化和人工批准。运行项目后可在交互导览
的“Agent 质量”主题逐步查看每个角色为什么存在。

关键代码：

- 最大修复次数配置读取：[backend/services/problem_authoring_agent.py:91](../../backend/services/problem_authoring_agent.py#L91)
- 草稿校验器：[backend/services/problem_authoring_agent.py:142](../../backend/services/problem_authoring_agent.py#L142)
- 创建草稿流程：[backend/services/problem_authoring_agent.py:441](../../backend/services/problem_authoring_agent.py#L441)
- 导入草稿流程：[backend/services/problem_authoring_agent.py:468](../../backend/services/problem_authoring_agent.py#L468)
- 统一模型生成、校验、修复和持久化流程：[backend/services/problem_authoring_agent.py:899](../../backend/services/problem_authoring_agent.py#L899)
- 导入专用 prompt：[backend/ai/prompts/problem_authoring.py:22](../../backend/ai/prompts/problem_authoring.py#L22)
- 批准草稿发布正式题目：[backend/services/problem_authoring_agent.py:1097](../../backend/services/problem_authoring_agent.py#L1097)
- 题解可视化 schema：[backend/schemas/problem_authoring.py:186](../../backend/schemas/problem_authoring.py#L186)

Agent 的输出先进入 `ProblemDraft`，不会直接变成正式题。草稿通过 validation 后仍需要管理员审批；
审批时才创建正式 `Problem`、`TestCase` 和 `Solution`，并把草稿中的 `visualization_json` 复制到正式题目。
导入原文和 source metadata 不会复制到正式 `Problem`。

## 导入题目 Agent 的边界

导入题目 Agent 接收管理员粘贴的大段原始材料和可选来源链接。和原创出题不同，它的 prompt 会先要求模型抽取题意、样例、约束和解法线索，再输出 LightningArena 现有 `AuthoredProblemDraft` JSON schema。关键约束是：

- 题面、样例解释和官方解法必须重写，不能逐句复制外部原文。
- 导入的代码只能作为思路参考，官方解法要按 LightningArena 当前语言和模式重新整理。
- 函数模式、ACM 模式和双模式仍要符合当前平台的输入输出合同。
- ACM 原文如果已经有规范样例和 Python 官方代码，服务会先尝试通用结构化预解析和沙箱预检；预检结果只进入 Agent trace 和模型上下文，最终题面、样例解释和官方题解仍由模型重写。
- 原始材料保存到 `ProblemDraft.source_metadata_json`，只在管理员草稿体系内用于追溯。
- 管理员 run/session 响应也不会回显完整 `raw_material`，只展示长度摘要。
- 普通题面接口、普通用户页面和学习者侧 AI 上下文不返回 `raw_material`。

入口包括 [ProblemImportRequest](../../backend/schemas/problem_authoring.py#L78)、[POST /api/v1/admin/agent/problem-imports](../../backend/api/admin_agent.py#L129) 和 [build_import_prompt](../../backend/ai/prompts/problem_authoring.py#L165)。

## 学习者回答的独立评估

提示、解释、代码审查和对话先按原有 prompt 生成结构化响应，再由独立 evaluator 检查
公开上下文依据、隐藏数据声明、完整答案泄露、页面语言和下一步可执行性。Evaluator
看不到隐藏用例值，只看到问题摘要、公开 verdict 摘要和待展示回答。

不合格时后端不会原样返回风险内容：它会清空可能泄露的结构化字段，改用短安全建议，
并在 `evaluation` 中保留分数和 issue。Evaluator 不可用时回退到已有的强制 response
schema，不让评估依赖拖垮 OJ 主流程。实现位于
[`AIService._evaluate_learner_response`](../../backend/ai/service.py)。

## Agent trace 和追问上下文

Agent run/step trace 是管理员排障工具，但不能当作原始 prompt 日志使用。API 返回 trace 前会清洗：

- `raw_material` 只保留长度。
- `prompt`、`code`、`official_solution_code`、`official_solutions`、`testcases`、`hidden_testcases`、`case_results` 等字段会被 redacted。
- `validation` 会压缩成摘要。
- 嵌套对象和长文本会截断。

清洗入口是 [backend/api/admin_agent.py:957](../../backend/api/admin_agent.py#L957)。对 Agent run 追问时，service 也会用安全上下文，不会把原始导入材料、隐藏用例或完整代码再次发给模型，入口在 [backend/services/problem_authoring_agent.py:2401](../../backend/services/problem_authoring_agent.py#L2401)。

## Agent 修复为什么安全

草稿校验失败后，Agent 可能把失败摘要发回模型要求修复。但它不会把上一版隐藏用例内容原样发回。`_validation_repair_context` 会：

- 收集隐藏用例中的较长敏感值。
- 对题面、解法、解释、validation notes 做替换。
- 只保留公开样例内容。
- 对隐藏用例只给数量和聚合 case summary。

入口：[backend/services/problem_authoring_agent.py:2308](../../backend/services/problem_authoring_agent.py#L2308)。

## Agent 可视化的安全边界

出题和导入 prompt 会要求模型在非平凡题目中尽量返回 `visualization`，但可视化也受安全边界约束：

- 可视化必须解释同一个官方解法。
- `steps` 必须有可渲染 `state`，并且至少包含 `operation`、`decision`、`delta` 中的两个字段。
- 输入只能用公开样例或很小的自造 toy input。
- 隐藏用例内容不能进入 `visualization.input`、`state` 或步骤说明。

服务端 schema 约束在 [AuthoredVisualizationStep](../../backend/schemas/problem_authoring.py#L186) 和
[AuthoredVisualization](../../backend/schemas/problem_authoring.py#L204)。发布后普通题目详情只返回正式题目的
`visualization_json`，读取入口是 [ProblemService._visualization](../../backend/services/problem_service.py#L295)。

## 隐藏用例的三道防线

1. **判题写库时隐藏内容不写到结果表**：见 [backend/worker/tasks/judge_task.py:223](../../backend/worker/tasks/judge_task.py#L223)。
2. **普通提交详情过滤隐藏结果**：见 [backend/api/submissions/__init__.py:85](../../backend/api/submissions/__init__.py#L85)。
3. **AI 上下文只加入公开 result**：见 [backend/ai/service.py:112](../../backend/ai/service.py#L112)。

这三层分别保护数据库结果、API 响应和外部 AI provider。

## 常见追问

**如果模型返回完整答案怎么办？**

服务端响应 schema 中保留 `full_solution_revealed` 这类安全标记，并且解析时会强制置为 false。产品层也把 AI 定位成提示和解释，而不是直接生成完整答案给普通用户。

**如果隐藏用例失败，AI 怎么帮助用户？**

AI 不知道隐藏输入输出，只知道有隐藏用例失败。它可以基于题面、代码、公开用例和 verdict 提醒常见边界类别，比如空数组、重复值、极限大小、格式问题。

**管理员能看到隐藏用例，是否会泄露到 AI？**

管理员 API 可以管理隐藏用例，但出题 Agent 的修复上下文和普通 AI 解释上下文都做了隐藏内容省略或 redaction。管理员 UI 不是安全边界，服务端检查才是安全边界。

**导入原文会不会发给普通用户或普通 AI 功能？**

不会。导入原文只在创建导入草稿时发送给管理员选择的 AI provider，并保存为管理员可见的草稿元数据。批准后的正式题目只继承重写后的题面、样例、用例和官方解法；普通问题接口和学习者侧 AI prompt 不读取 `source_metadata_json`。

## 代码导航

- AI API：[backend/api/ai.py:27](../../backend/api/ai.py#L27)
- AIService：[backend/ai/service.py:25](../../backend/ai/service.py#L25)
- Locale registry：[backend/core/locales.py:5](../../backend/core/locales.py#L5)
- 提交安全上下文：[backend/ai/service.py:112](../../backend/ai/service.py#L112)
- 隐藏失败摘要：[backend/ai/service.py:132](../../backend/ai/service.py#L132)
- secret redaction：[backend/ai/service.py:287](../../backend/ai/service.py#L287)
- 出题 Agent：[backend/services/problem_authoring_agent.py:441](../../backend/services/problem_authoring_agent.py#L441)
- 导入题目 Agent：[backend/services/problem_authoring_agent.py:468](../../backend/services/problem_authoring_agent.py#L468)
- 统一 Agent 生成流程：[backend/services/problem_authoring_agent.py:899](../../backend/services/problem_authoring_agent.py#L899)
- Agent 修复上下文：[backend/services/problem_authoring_agent.py:2308](../../backend/services/problem_authoring_agent.py#L2308)
- Admin Agent API：[backend/api/admin_agent.py:57](../../backend/api/admin_agent.py#L57)
- Agent 详细设计：[docs/project-guide/08-admin-agent-and-visualization.md](08-admin-agent-and-visualization.md)
- 本地交互式 Agent 导览：[docs/project-guide/interactive/index.html](interactive/index.html)

## 本章检查点

- 学习者 AI 与管理员出题 Agent 的输入为什么不能共用一份“大上下文”？
- 隐藏用例失败时，模型能得到什么，不能得到什么？
- 导入原文保存在哪里，发布正式题目时会复制什么？
- 为什么 trace 清洗和 API 权限必须由服务端完成？
- 模型输出通过 schema 是否就代表可以直接发布？

只维护学习者 Copilot 时，到这里即可转向测试或实现。维护管理员内容流水线时，下一站是
[08. 管理员 Agent 与题解可视化](08-admin-agent-and-visualization.md)。
