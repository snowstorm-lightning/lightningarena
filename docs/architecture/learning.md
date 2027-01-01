# 从源码理解 LightningArena V0.1

这份指南针对 `refactor/v0.1` 的实际实现。建议一边读一边跑完一个短任务，然后只改变一个变量。
程序使用 Python 3.11+，判题依赖本地 Docker 和 `lightningarena-judge:latest`。安装步骤见[中文 README](../../README.zh-CN.md)。
[开发进度](../CODEX_PROGRESS.md)列出了实测条件。演示策略预先写好了答案，不能用来估计模型解题能力。

V0.2 延续以下执行路径，新增[编程数据与训练导出](programming-data.md)、[分步会话](session-and-inference.md)和[配对评测](../guide-comparison.md)。参见 [V0.2 验收范围](../roadmap/v0.2.md)。

## 先跑一遍，再跟代码

```bash
uv run arena tasks list
uv run arena run two-sum --interface function --agent mock
uv run arena run stats --agent scripted
```

命令返回 JSON。把其中的 `directory` 赋给 `RUN_DIR`，保留该目录和当前工作目录下的 `.arena/private/`。
把第二个命令换成 `--interface stdio` 可以单独测标准输入输出。一个任务尝试称为 Episode，它有自己的 ID、预算和结果。

```bash
uv run arena replay "$RUN_DIR"
uv run arena replay "$RUN_DIR" --reexecute
uv run arena evaluate "$RUN_DIR"
```

第一条命令只读记录。第二条重新执行记录中的动作，检查观察、候选、判定和终止原因。第三条直接取候选，不执行求解动作。
后两条都用 Docker，不需要调用模型。重评另写 `evaluations/`，原始 `result.json` 不变。
重执行比较的是关键语义，忽略容器身份和公开 unittest 耗时。模型服务中断等外部事件无法靠重复工具动作重现。

## 从哪一层开始读

```mermaid
flowchart TD
    CLI[cli.py] --> SDK[sdk.py]
    CLI --> Exp[experiments.py]
    Exp --> SDK
    SDK --> Run[execution.EpisodeRunner]
    SDK --> Trace[trajectories.Recorder]
    Run --> Trace
    Run --> Agent[agents.Agent]
    Agent --> Model[model_clients]
    Model --> Art[artifacts.ArtifactStore]
    Run --> Env[environments.Environment]
    Env --> Tools[tools.check_action]
    Env --> Work[workspaces.Workspace]
    Work --> Candidate[Candidate]
    Run --> Grader[evaluation.independent.Evaluator]
    Grader --> Candidate
    Env --> Runtime[runtime.async_docker.Runtime]
    Grader --> Runtime
    Runtime --> Docker[runtime.docker.DockerSession]
    Grader --> Compare[evaluation.algorithm]
    OJ[backend JudgeTask] --> Compare
    OJ --> Adapter[backend SandboxExecutor]
    Adapter --> Docker
    API[后台 API] --> Author[services.authoring_jobs]
    Worker[出题 Worker] --> Author
```

箭头表示调用或数据依赖。上半部分只依赖 SDK 和 Docker。旧 OJ 在平台侧管理 ORM、Redis、角色、统计及进度通知，出题和解题各自维护状态。
不用给已有用户提交虚构一次 Agent 交互。平台的 `AgentRun` 表继续表示出题记录。

| 顺序 | 源码 | 带着什么问题读 |
| --- | --- | --- |
| 1 | [core.py](../../lightningarena/core.py)、[tasks.py](../../lightningarena/tasks.py)、[两个清单](../../lightningarena/datasets/examples/) | 什么可以给 Agent 看？一个接口如何固定下来？ |
| 2 | [sdk.py](../../lightningarena/sdk.py)、[execution.py](../../lightningarena/execution.py) | 谁能结束一次尝试？取消和超时分别在哪里处理？ |
| 3 | [examples.py](../../lightningarena/examples.py)、[agents.py](../../lightningarena/agents.py)、[模型客户端](../../lightningarena/model_clients/__init__.py) | 一次决策如何变成工具动作？为什么调用次数会多于步骤数？ |
| 4 | [environments.py](../../lightningarena/environments.py)、[tools.py](../../lightningarena/tools.py)、[workspaces.py](../../lightningarena/workspaces.py) | 谁能写文件？谁生成最终 Patch？ |
| 5 | [异步资源归属](../../lightningarena/runtime/async_docker.py)、[Docker 运行时](../../lightningarena/runtime/docker.py) | 为什么取消一个 Python 等待还要结束容器？ |
| 6 | [独立验收](../../lightningarena/evaluation/independent.py)、[共享判题](../../lightningarena/evaluation/algorithm.py) | 程序退出码、输出正确性和训练奖励有什么关系？ |
| 7 | [制品](../../lightningarena/artifacts.py)、[轨迹](../../lightningarena/trajectories.py)、[实验](../../lightningarena/experiments.py) | 事后如何证明这一次到底运行了什么？ |

## 一次调用的控制权

```python
import lightningarena as arena

task = arena.load_task("two-sum", "function")
agent = arena.example_agent(task, "mock")
result = arena.run(task, agent, budget=arena.Budget(steps=16, calls=20))
print(result.episode_status, result.termination_reason)
print(result.evaluation_verdict, result.failure_origin, result.reward)
```

普通脚本的 `run` 只负责建立事件循环。Notebook 或异步服务中用 `await arena.run_async(task, agent)`。
两者都装配一次 `EpisodeRunner.run`。它调用 `Environment.reset`，解析实际镜像 ID，然后让 Agent 清空上一轮历史。
一个 `act` 最多产生一个 `Action`。每次 `step` 返回 `StepResult`，其中包含 `Observation`、正常终止标记、截断标记和原因。
Agent 可以提出 `finish`，只有环境接受后，Runner 才会冻结候选。外部采样器可以自己驱动这一层。

```python
async def sample(task, choose):
    env = arena.Environment(task)
    try:
        obs = await env.reset()
        while True:
            step = await env.step(await choose(obs))
            if step.truncated:
                return None
            if step.terminated:
                return await env.freeze()
            obs = step.observation
    finally:
        await env.close()
```

调用者拿到候选后可用 `await arena.Evaluator(task).evaluate(candidate)` 独立验收。
直接交互时外部策略自行约束推理费用和等待时间，环境仍限制步骤、工具和测试。接入者提供的 Python 策略和模型客户端属于可信代码。
模型生成的程序只能通过 Docker 执行。

## 调用链 A · Two Sum

1. [任务清单](../../lightningarena/datasets/examples/two-sum/task.toml)给出两个接口各自的模板和公共样例。`load_task` 每次只取一个接口。旧 OJ 保留 `acm` 与 `both`，SDK 清单使用 `stdio` 和 `function`。
2. `example_agent` 用 `scripted_actions` 生成动作。脚本直接按序返回动作，多轮模拟则让 `MockModelClient` 逐次返回 JSON，再由 `CodingAgent.parse` 解析。二者都通过 `list_files`、`read_file` 读取模板，先写入一份有缺陷的代码。
3. `Environment._test` 取当前 `solution.py`。函数模式经 [wrap_function_submission](../../lightningarena/evaluation/function_mode.py) 包成从标准输入读取参数的程序。标准输入输出模式直接运行。`Runtime.once` 为每个公开输入创建新容器。
4. `execute_program` 返回进程状态。正常退出后用 `outputs_match` 比较，错误输出仍判 WA。公开反馈允许显示该样例的输入、期望和实际输出。演示策略再次写入、复测、查看差异并提交。
5. `freeze` 只保存用户源码及任务、接口等标识。`Candidate.restore` 重算摘要。`Evaluator.evaluate` 独立准备验收输入，每次执行都重建容器。预期输出仅由可信进程使用。事件只记录聚合判定。
6. 若已有人类答案，无需启动 Agent。直接用 `lightningarena.evaluation.algorithm.judge(AlgorithmTask(...), code)` 即可。旧平台的 [JudgeTask](../../backend/worker/tasks/judge_task.py) 通过 `judge_cases` 共享判定、分数汇总和隐藏结果过滤，并在平台回调中写库和发进度。

验证入口见[基线](../../tests/test_v01_baseline.py)、[SDK 判题](../../tests/test_sdk_judge.py)和[策略矩阵](../../tests/test_agents.py)。

## 调用链 B · 修复统计库

1. [仓库清单](../../lightningarena/datasets/examples/stats/task.toml)关联一个独立样例 Git 提交和树 ID。加载器只读清单列出的普通文件，拒绝链接，重算树 ID。提交 ID 记录来源，树 ID 验证实际文件。运行时不克隆仓库。
2. `Environment.reset` 启动本次专用工作容器。`list_files → search → read_file → run_tests` 定位并复现 `mean` 对空序列的异常。命令由清单固定，工具只允许选择授权名称。
3. `apply_patch` 先校验所有路径、行号和上下文，再一次性替换内存文件树。第一版修复使空输入通过，却破坏了正常输入。Agent 再次读文件，用 `edit_file` 修改唯一匹配位置，然后运行测试并读取 `get_diff`。
4. 同一 Episode 复用工作容器。每次公开测试从文件树复制到新临时目录，进程写出的缓存、链接和后台修改不会自动进入下轮提交。这牺牲了部分增量构建性能，换来一致的交付范围。
5. `finish → freeze` 先回收工作容器，再对比可信基线。只有 `src/*.py` 在提交范围内，新增文件也进入补丁。即使工作区中的测试被改成总是通过，独立验收仍从原始树应用补丁。
6. `run_mean` 在新容器中调用目标函数。驱动程序接触本次必要输入，预期值与比较逻辑留在进程外。可信控制器分别检查问题修复和旧行为。修改冻结后的工作副本不会改变判定。

先读[环境反例测试](../../tests/test_environment.py)，再读[取消、并发和重放测试](../../tests/test_experiments.py)。
当直接运行公开测试的程序本身不可信时，不能把公开测试的退出码当作最终奖励。

## 研究时应控制哪些变量

- `ScriptedAgent` 可排除模型波动。`SingleShotAgent` 只生成一次编辑，随后按固定逻辑提交。`CodingAgent` 能看到公开反馈、调整计划并再次编辑。CLI 的 `single` 和 `mock` 都是演示替身。真实文本请求需要显式配置 OpenAI-compatible 客户端。
- `FullHistoryContext` 超限即失败。`SlidingWindowContext` 优先保存最近完整动作与反馈对，记录省略数。必要内容放不下时也会失败。上下文估算基于字节数，真实模型未报告 Token 时保留 `null`，预留估算单列。
- 比较策略时保持任务摘要、评测种子、镜像、预算一致。`Experiment.run` 给每个工厂传入任务和种子，各自创建独立 Agent。种子不会自动控制外部推理服务。实验默认串行，容器和请求均有独立并发限制。
- `episode_status` 描述控制流程，`evaluation_verdict` 描述提交结果。主动提交错误答案仍可完成一次尝试，奖励为 0。候选通过得 1。无有效判定时奖励为空。比较时同时报告成功数除以总尝试数，以及成功数除以有效判定数，保留预算、模型和设施失败。
- 可以把示例的 `steps` 改为 2，验证预算截断不会提交候选。用 `--agents single mock` 对比成本时，固定答案的成功率只证明流程可运行。

## 如何复核与扩展

`manifest.json` 保存任务、源码、模型配置、预算和镜像标识。`trajectory.jsonl` 用递增序号、步骤 ID 和调用 ID 连接模型请求、动作和公开观察。`candidate.json` 独立保存候选，`artifacts.json` 列出获准导出的附件。文件摘要用于一致性检查，不能证明不受信任的记录由谁生成。只复核可信来源的轨迹和本地镜像。

使用 `ArtifactStore.put` 保存文件，`ContentPart` 引用其类型和摘要。读取分别要求工作区、模型、评测或导出权限。可通过 `dataclasses.replace(task, parts=(part,))` 给 SDK 任务附加有序片段，并把同一个 `store` 传给 `run`。模拟客户端验证了 PNG、WAV 和普通文件的引用。当前真实客户端仅支持文本，未提供音视频推理、转码或通用二进制编辑。

默认额外检查在本机按任务种子生成，换机器后若缺少原种子，只能声称做了新的评测。需要改变规则时给 `reevaluate` 显式传入新版评测器，保留原结果。真实私有基准应单独维护评测材料与访问权限。样例能够验证两个明确契约，尚不能代表任意 Python 项目或大型仓库的修复能力。

LightningArena 输出可核查的交互和结果。LightningMind 后续负责采样、训练和参数更新，LightningLab 负责研究假设、实验选择和分析。V0.1 没有实现训练算法、分布式调度或自主研究系统。继续阅读[架构决策](../decisions/README.md)和[V0.1 验收矩阵](../roadmap/v0.1.md)。
