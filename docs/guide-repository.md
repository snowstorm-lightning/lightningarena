# 从 GitHub 修复记录构造离线仓库任务

[仓库导入器](../lightningarena/repository.py) · [合成样例与测试](../tests/test_repository_import.py) · [独立验收边界](architecture/data-and-evaluation.md)

适合有使用授权、依赖已装在判题镜像内的小型 Python 仓库。维护者先审查 Issue 与已合并的 PR，选择修复前的代码、允许公开的测试和允许提交的路径。Arena 根据两个固定快照生成参考补丁，在 Docker 中分别验证问题复现、修复生效和既有行为。导入成功仅表示文件与清单一致。

## 准备可信输入

在工作区之外或被忽略的私有目录准备 UTF-8 JSON 清单。它包含验收材料，禁止提交、输出到日志或交给模型。离线模式从清单同目录的 `base/` 和 `head/` 读取选定路径，保留路径层次。无需 Git 工作目录。

| 清单字段 | 含义 |
| --- | --- |
| `id`、`version` | 稳定的任务标识和版本字符串。标识仅用小写字母、数字、连字符、下划线 |
| `license`、`allow_evaluation` | 记录核对过的许可来源。仅在确认可评测后设置布尔值 `true`。训练、分发和模型外发需另行审核 |
| `repository`、`issue`、`pull_request` | GitHub 的 `owner/repo` 和两个正整数编号。维护者负责核实 Issue 与 PR 关联 |
| `instructions` | 已人工去除答案、链接提示及敏感信息的公开任务说明。不会自动把评审讨论拼入题面 |
| `base_commit`、`head_commit` | PR 基准和修复分支头的完整小写 40 位提交 ID |
| `files` | 公开基准文件的相对路径到原始字节 SHA-256 小写十六进制摘要的映射 |
| `changes` | 参考修复涉及的现有源文件及新内容摘要，路径必须属于 `submit`。排除 PR 的验收测试和无关修改 |
| `submit` | 可以修改并提交的基准文件路径数组，允许多种修复路径。不得包含公开测试入口 |
| `test_module` | 公开 unittest 模块名，例如 `tests.test_cli`。对应文件必须在基准内 |
| `entrypoint` | 使用标准输入输出的 Python 模块名，对应文件必须在基准内 |
| `checks` | 可信侧单独准备的 `goal` 和 `regression` 两组验收。每组含 1–32 个带字符串 `input` 和 `output` 的对象。两组之间及组内均不可重复使用输入 |

清单可参照[测试夹具](../tests/test_repository_import.py)的构造方式。只处理明确列出的常规 UTF-8 Python 文件，最多 64 个，单文件不超过 128 KiB，工作树不超过 1 MiB。禁止链接、隐藏目录及越界路径。选定文件的树摘要描述这个子集，不能代替完整上游 Git 树。

## 可选步骤 · 从 GitHub 生成待审核快照

已有固定快照和完整清单可跳过此步骤。若只选定了公开仓库、Issue、已合并的 PR 和文件范围，在私有目录编写上表中的配置 `selection.json`，做两处调整。

1. 省略 `base_commit`、`head_commit`。若已填入，Arena 会核对它们与 PR 当前记录是否一致。
2. 将 `files` 和 `changes` 改为路径数组，例如 `["main.py", "test_app.py"]` 和 `["main.py"]`。仍需明确指定 `submit`、已脱敏的任务说明、许可、评测授权及两组本地验收规则。

```bash
uv run arena data repository prepare .arena/private/selection.json .arena/private/repair
```

该命令仅查询指定的 Issue 和 PR，按两个提交 ID 取回选定文件并计算摘要。成功时创建新的私有目录，包含 `manifest.json`、`base/` 与 `head/`，状态为 `pending_review`。不会把 Issue 或 PR 讨论写入清单和题面，也不会将本地规则上传。SDK 对应入口为 `prepare_repository(specification, destination)`，返回清单路径。

请审核两个提交的实际差异、问题关联、公开文件和许可，再离线导入。仅凭 PR 已合并不能证明基准复现该问题，仍需独立验收。

## 导入与验证

在仓库根目录使用已有环境运行以下命令。每次导入指定一个新目录，避免覆盖已有版本。

```bash
uv run arena data repository import .arena/private/repair/manifest.json .arena/repair-v1
uv run arena data repository verify .arena/repair-v1
```

如需直接读取 GitHub 公开文件，在导入命令后加 `--github`。该模式先核对 Issue 的仓库与编号、公开 PR 的合并状态及两个提交 ID，再按文件清单从固定提交读取并校验摘要。它不接收访问令牌，不下载整个仓库，也不执行仓库安装脚本。离线导入只依赖审核人提供的清单和快照，不联网验证历史。无法读取原始文件的跨仓库 PR 可使用人工核对过的离线快照。

- `public/task.toml` 与 `public/workspace/` 是可加载的任务。只有这部分能按授权交给求解环境。
- `private/assessment.json` 与 `private/digest` 供可信控制端使用，保存来源、参考补丁与验收定义。摘要用于一致性检查，需另行保证清单和存储可信。
- 验证要求基准的目标行为均为答案错误或运行错误，既有行为均通过。参考补丁必须使两组全部通过。每次调用在新容器中运行 `python -B -m` 指定的模块，单次只接收所需输入。预期输出保留在控制端，忽略末尾换行再比较。结果只返回聚合状态、版本、摘要和镜像标识。

验收失败时请复核任务、基准与判题镜像。保留验证报告用于后续发布。导入器不把公开 unittest 作为私有判题依据，也不把任意 PR 或导入结果自动加入训练集。

## 交给 SDK

可信调用方保存私有目录，明确传入配套评测器。下面的 `agent` 由调用者提供，真实外部模型需要单独确认数据外发范围。

```python
from lightningarena import run_async
from lightningarena.repository import load_repository, verify_repository

async def solve(agent):
    folder = ".arena/repair-v1"
    proof = await verify_repository(folder)
    if not proof["verified"]:
        raise ValueError("Review the repository task")
    task, evaluator = load_repository(folder, image=proof["image"])
    if (task.fingerprint, evaluator.checks_digest) != (proof["task_digest"], proof["checks_digest"]):
        raise ValueError("Repository task changed")
    return await run_async(task, agent, evaluator=evaluator, image=proof["image"])
```

当前只支持有稳定命令行行为的任务，不包含任意依赖安装、任意私有 pytest、跨服务集成、自动判断开源授权或大规模历史抓取。维护者需要筛选基准文件并单独提供可信回归规则。
