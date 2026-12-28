# 07. 第一次贡献：从小改动走完整个反馈循环

当你已经跑通过产品、看过整体架构，并追过一次核心请求，就可以做第一次改动。本章的目标
不是指定一个永远不会变化的“新手任务”，而是教你如何选择低风险切口、控制改动范围并用
测试证明没有破坏关键边界。

## 前置条件与完成标准

开始前建议完成：

- [00. 第一天上手](00-first-day.md)
- [01. 项目整体架构](01-architecture.md)
- [02. 判题链路](02-judge-pipeline.md) 的“第一遍只读主线”

完成标准是一份可审查的小改动：

```text
需求能用一句话描述
→ 找到了真实入口和相邻测试
→ 改动只落在必要层
→ 局部测试通过
→ 交付检查通过
→ 行为变化已写入相关文档
```

## 选择第一个任务

优先选择可观察、可回退、不改变安全模型的任务：

- 修正文案、空状态或错误提示。
- 给现有 schema/helper 补一个明确的边界测试。
- 修复一个局部样式或键盘可访问性问题。
- 改进已有日志中的可定位信息，但不记录 secret、用户代码或隐藏用例。
- 为已有配置或排障方式补充准确文档。

第一次贡献不建议直接选择：

- 修改 Docker sandbox 隔离参数。
- 改写 Redis ack/retry/reclaim 语义。
- 修改隐藏用例过滤。
- 新增数据库字段但不做迁移。
- 让 Agent 自动绕过验证或人工审批。
- 在多个层同时做大规模重构。

这些任务不是不能做，而是需要先读对应专题并扩大验证范围。

## 第一步：把需求缩成可验证的一句话

一个好的小任务描述包含“触发条件、预期行为、验证方式”：

> 当题库 API 返回空列表时，页面展示本地化空状态；前端测试覆盖中英文文案。

避免用“优化一下前端”“重构提交逻辑”这种无法判断完成与否的描述。任务范围不清时，
测试范围也会失控。

## 第二步：从行为定位入口

按下面的顺序搜索：

1. 在浏览器中复现行为，记录页面、按钮、请求和响应。
2. 用可见文案、API path、函数名或 schema 名搜索。
3. 先读命中位置的上下文，再读它调用的下一层。
4. 同时寻找相邻测试。

常用命令：

```bash
rg -n "可见文案|函数名|/api/v1/path" frontend/src backend
rg -n "对应函数名|组件名|API 名" tests frontend/src -g '*test*'
```

不要根据文件名猜实现，也不要因为第一次搜索命中过大文件就通读整个文件。

## 第三步：判断改动属于哪一层

| 需求 | 通常先改 | 何时还要改其他层 |
| --- | --- | --- |
| 展示、交互、加载状态 | React component / i18n | API 数据合同不够时 |
| 请求参数或响应格式 | schema + API/service | 前端消费方和测试要同步 |
| 业务规则 | service | route 只处理鉴权、参数和状态码 |
| 持久字段 | model + Alembic migration | schema、service、seed、文档通常也要同步 |
| 判题状态与执行 | submission/queue/worker/sandbox | 必须扩大可靠性和安全测试 |
| AI 输入输出 | prompt/schema/service | 必须复查隐藏用例与 secret redaction |

LightningArena 倾向让 route 保持薄，让业务逻辑进入 service。不要为了少改一个文件，把权限或业务
规则塞进前端；浏览器不是安全边界。

## 第四步：先确定测试，再修改

在写代码前回答两个问题：

1. 哪个现有测试最接近这个行为？
2. 如果实现写错，什么断言会失败？

典型映射：

| 改动区域 | 测试入口 |
| --- | --- |
| 提交调度 | `tests/test_submission_service.py` |
| Redis Streams | `tests/test_queue_streams.py` |
| Worker | `tests/test_judge_consumer.py`、`tests/test_judge_worker.py` |
| Function mode | `tests/test_function_mode.py` |
| AI 安全 | `tests/test_ai_service.py` |
| 出题 Agent | `tests/test_problem_authoring_agent.py` |
| 前端 API/schema/i18n | `frontend/src/**/*.test.ts(x)` |

先运行最小相关测试，确认基线正常；完成修改后运行同一测试。这样能区分原有环境问题和本次
改动引入的问题。

## 第五步：做最小完整修改

“最小”不等于只改一行，而是把一个行为闭环所需的内容一次补齐。例如新增响应字段时，
最小完整范围可能包括：

- 后端 Pydantic schema。
- service 映射。
- 前端 schema 和类型。
- UI 消费。
- 后端/前端测试。
- 对外行为文档。

但它通常不包括顺手重命名无关变量、格式化整棵目录或重构相邻模块。

## 第六步：按风险逐层验证

先运行局部测试，再运行仓库交付检查：

```bash
uv run ruff check .
uv run pytest
(cd frontend && npm run build)
(cd frontend && npm test)
```

如果改动涉及真实运行链路，再复用 Compose 环境做最小验收：

```bash
docker compose ps
docker compose up -d api worker
docker compose ps
```

只有 Dockerfile、镜像内容或依赖确实改变时才使用 `--build`。判题、WebSocket/SSE、
沙箱或权限改动还应按 [验收手册](../ACCEPTANCE_HARNESS.md) 检查相应流程。

## 第七步：做安全复查

提交前逐项确认：

- 普通用户响应没有隐藏用例输入、期望输出或实际输出。
- 日志和 Agent trace 没有 secret、token、原始导入材料或完整解法代码。
- 管理员功能有服务端角色检查，不只隐藏了前端入口。
- 用户代码仍只在 Docker sandbox 中执行。
- Function mode 和 ACM mode 没有只修一边。
- 中文和英文页面没有出现混杂文案。

如果某项与你的改动无关，可以说明“不涉及”，但不要默认忽略。

## 第八步：更新文档并准备交接

行为变化后至少检查：

- `README.md`
- `README.zh-CN.md`
- `docs/project-guide/` 中对应章节
- `docs/CODEX_PROGRESS.md`
- `docs/CODEX_HANDOFF.md`

交接说明应写清结果、测试和已知限制。不要只写“已完成”，也不要把一次性的调试过程全部
堆进教学文档。

## 一个完整的小例子

假设要改善“Worker 离线时的错误提示”：

1. 在页面复现 Submit 返回 503。
2. 从 Network 找到 submission API。
3. 搜索 `Judge service unavailable`，定位 service 和前端错误格式化。
4. 先运行提交服务和前端 API 错误测试。
5. 只修改安全错误码/文案映射，不改变 heartbeat 或 inline fallback 策略。
6. 补中英文断言。
7. 跑局部测试、完整检查和 Compose 最小验收。
8. 更新排障章节，明确生产仍返回 503 的原因。

这个例子的重点是：体验可以改善，但不能顺手把生产 fallback 改成在 API 进程判题。

## 本章检查点

完成第一次贡献后，你应该能回答：

1. 为什么先找相邻测试，再动实现？
2. 哪些规则必须由服务端保护？
3. 什么情况下数据库改动必须带 Alembic migration？
4. 为什么“最小修改”仍可能跨 schema、service、UI、测试和文档？
5. 哪些改动需要 Compose 或浏览器层验收？

下一步按职责选择 [04. AI 安全](04-ai-and-safety.md)、
[05. 前端导览](05-frontend-tour.md) 或
[06. 运行与排障](06-ops-and-testing.md) 深入；准备维护管理员 Agent 时，再进入
[08. 管理员 Agent](08-admin-agent-and-visualization.md)。
