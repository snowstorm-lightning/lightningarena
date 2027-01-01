# SDK 核心设计与调用契约

[架构总览](overview.md) · [术语](terminology.md) · [架构决策](../decisions/README.md) · [实施路线](../roadmap/v0.1.md)

本文记录 V0.1 的行为边界及 V0.2 新增入口。[源码学习指南](learning.md)说明两类调用链及实现限制。
当前能执行的命令见[项目 README](../../README.zh-CN.md)和[现有 CLI](../../lightningarena/cli.py)。

## 从三个调用者倒推接口

| 调用者 | 需要什么 | 能够独立替换什么 |
| --- | --- | --- |
| 研究者 | 用 SDK 或 CLI 运行一组任务，得到候选、轨迹和结果 | Agent、模型、上下文策略、预算 |
| 外部采样器 | 每步取得授权观察，自行生成动作，分辨正常结束和预算截断 | 整个决策循环，包括模型批处理 |
| 现有 OJ | 用户已经编写代码，Worker 只需执行判题并保存结果 | 队列、持久化和进度发布 |

三者共享任务版本、资源政策和验收语义。一个没有模型的 OJ 提交无需创建虚构的 Agent 或交互历史。

## 模块依赖

单个 Git 仓库、单个 Python `pyproject.toml`、单个 `lightningarena` 发行包。
以下为主要模块与职责。

```text
lightningarena/
  core.py           公开数据类型、动作与结果、预算约定
  tasks.py          算法与仓库任务定义、接口选择、公开视图
  data/             V0.2 数据来源、样本、关系、发布、SFT 导出及配对评测
  repository.py     V0.2 人工审核的仓库快照与独立验收
  datasets/examples/  随 wheel 分发的公开清单、样例和仓库快照
  artifacts.py      不可变制品引用与本地存储
  environments.py   交互状态、动作校验与终止
  workspaces.py     文件、Git 基线和变更
  runtime/          Docker 执行、语言命令与资源管理
  tools.py          受控文件操作、测试与授权命令
  agents.py         脚本、单次生成和多轮解题策略
  model_clients/    统一消息、模拟模型与外部模型适配
  evaluation/       可信验收、判定、奖励策略
  trajectories.py   事件记录、回放与重执行
  execution.py      单次尝试的生命周期
  session.py        V0.2 在模型调用处暂停并接收外部采样回复
  experiments.py    组合运行和结果汇总
  cli.py            命令解析与对象装配
  sdk.py            同步和异步调用
  examples.py       公开任务的确定性演示策略
backend/            FastAPI、数据库、队列、Worker、业务与适配器
frontend/           人类工作台与管理界面，继续使用平台 API
```

- 核心类型只表达数据和行为约定。任务加载、模型、Docker 和文件存储实现通过构造参数或入口装配。核心不读取平台 `.env`，也不在导入时连接任何服务。
- SDK 核心不依赖平台服务、FastAPI、SQLAlchemy、Redis 或数据库驱动。CLI 仅在选择已有管理命令或[内置 OJ 种子来源](../guide-oj.md)时按需加载对应平台适配器。
- 包目录使用 `model_clients/`。现有 [.gitignore](../../.gitignore) 中的 `models/` 会同时忽略同名代码目录。平台的 `backend.models` 继续表示 ORM 模型。
- 平台依赖位于 `platform` 可选组，开发安装选择 `dev`，容器显式安装平台依赖。前端沿用 npm 和现有锁文件。
- 对象装配由具体调用者负责。SDK 用户能传入自己的 Agent 和模型客户端。V0.1 只信任调用者安装的 Python 组件，模型生成的程序及任务代码只在隔离运行时执行。

## 同一套异步生命周期

```python
# 用法，普通脚本和已运行的异步事件循环各选一种。
result = arena.run(task, agent, budget=budget)
result = await arena.run_async(task, agent, budget=budget)
```

`run` 为普通同步脚本管理事件循环，`run_async` 供异步宿主直接等待。已有事件循环时提示使用异步入口，避免嵌套启动。两条路径进入相同的 EpisodeRunner。同步 Docker SDK 可放在有上限的执行线程中。等待超时或取消时，监督方仍需终止实际工作负载、确认回收并记录清理结果。

| 调用 | 返回与约束 |
| --- | --- |
| `await env.reset()` | 用固定的公开任务快照初始化一个 Episode，返回初始 Observation |
| `agent.reset(public_task)` | 清空旧计划、历史和临时状态。同一可变 Agent 实例不在并发任务间共享 |
| `await agent.act(observation)` | 提出至多一个 Action。内部可调用 `await model.generate(request)`，每次真实请求单独计量 |
| `await env.step(action)` | 返回 StepResult，包含公开观察、`terminated`、`truncated`、原因及可用资源信息。接受 `finish` 后拒绝更多动作 |
| `await env.freeze()` | 由可信调用方触发，按终止策略检查资格、停止写入、固定候选摘要。重复读取同一冻结结果不产生新版本 |
| `await env.close()` | 释放本次求解的资源，重复关闭安全。初始化中断也需清理已取得的资源 |
| `await evaluator.evaluate(candidate)` | 可信评测端校验版本和摘要，建立并回收新的运行环境，返回结构化判定。奖励按独立策略计算 |

只需接管模型推理时，使用 [Session](session-and-inference.md) 复用上述逻辑。需要自行选择每个动作时，可直接驱动环境。以下伪代码展示默认主动提交路径。
调用者负责自己的模型调用和用量记录，环境仍强制执行动作、权限与运行上限。
私有评测定义只由可信验收端持有，采样策略只能得到允许公开的信息。

```python
candidate = None
try:
    observation = await env.reset()
    while True:
        action = await policy.choose(observation)
        step = await env.step(action)
        if step.truncated:
            break
        if step.terminated:
            if step.reason == "agent_finished":
                candidate = await env.freeze()
            break
        observation = step.observation
finally:
    await env.close()

if candidate is not None:
    evaluation = await evaluator.evaluate(candidate)
```

生产实现还需在外层记录异常、取消、资源消耗和终态。默认 `require_finish` 只接受主动提交，
预算耗尽时不把未提交的工作自动送评。若以后增加 `evaluate_last_state`，按实验显式选择并分组统计。

## 单机实验与可复现性

- 实验先确定任务版本、Agent 与模型配置、重复次数、随机种子、预算、接口、镜像和评测规则。运行时给每次尝试独立的 Episode ID。记录真实解析后的版本，模型端没有提供的信息标为未知。
- 默认串行。`max_concurrency` 限制同时活跃的 Episode，模型请求与容器的并发分别受本机资源限制。单个 Episode 串行执行动作。队列等待时间与求解时间分开报告。
- 复用只读任务快照、不可变制品和镜像。每个 Episode 独占可变 Agent 状态、工作目录、任务容器、计数器、取消信号和记录文件。取消其中一个不会结束其他尝试。
- 先保存逐次结果，再汇总。按逻辑尝试去重，分开报告成功数、总尝试数、有效判定数、预算耗尽、模型和基础设施失败。重评另有记录，显式选择用于汇总的评测版本，避免从多次重评中挑最优值。

例如，同一模型、相同任务与资源上限下，先比较一次生成与多轮修复，再固定多轮策略只更换上下文管理。
按任务配对报告结果，附调用次数、Token、墙钟时间和缺失用量比例。实测、估算和缺失分别记录。

## CLI 入口

| 入口 | 状态与职责 |
| --- | --- |
| `arena --version`、`arena benchmark`、`arena report`、`arena create-admin` | 已有入口，保持含义和权限。涉及平台的命令在缺少可选依赖时给出安装提示 |
| `arena tasks list`、`arena run` | 列举公开任务、运行单个 Episode |
| `arena experiment run` | 按给定配置运行有限并发的对照实验 |
| `arena replay`、`arena evaluate` | 分别查看交互证据与独立重新验收。动作重执行必须显式选择，仍需 Docker |
| `arena data` | [导入、验证、发布与导出](programming-data.md)，[来源关系](../guide-lineage.md)、[仓库审核](../guide-repository.md)及[配对评测](../guide-comparison.md) |

SDK 和 CLI 对同一配置应得到语义一致的候选和结果，允许 ID、时间和实测消耗不同。
无需在 V0.1 新增平台数据库表、Agent Web 页面、分布式任务调度或后训练接口服务。
