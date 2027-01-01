# CodeContests 与竞赛提交数据

[数据源](guide-sources.md) · [算法验收](guide-algorithms.md) · [转换实现](../lightningarena/data/contests.py)

## CodeContests

先审核数据来源、划分、题面及用途。可将已获准评测的 Python 标准输入输出题导入本地私有目录。以下命令假设手中已有训练分片，环境已安装 `data` 可选依赖。

```bash
uv run --extra data arena data import contests-v1 ./train.parquet \
  --adapter codecontests --split train --allow evaluate
```

[官方记录结构](https://github.com/google-deepmind/code_contests/blob/main/contest_problem.proto)允许一题有多份解答和多组测试。[Hugging Face 数据卡](https://huggingface.co/datasets/deepmind/code_contests/blob/main/README.md)展示了并列数组形式。适配器读取转换后的字典列表或并列数组，按来源平台和题名稳定分组。同一题的不同渠道副本保留原划分。改写、翻译和跨平台重题仍需人工核对。

- 只从 `solutions` 选择首份符合大小限制的非空 Python 3 解答，语言标记为 `3` 或 `PYTHON3`。跳过 Python 2 和 `incorrect_solutions`。历史通过记录须经 Arena 独立复验才可标记已验证。
- 仅 `public_tests` 进入公开样例。原始 `private_tests` 和扩充的 `generated_tests` 依次进入受限验收集合，按输入去重。公开发行数据中的检查无法证明盲测能力。
- 需要文件输入输出的题只保留题面与来源。测试列错位、预期冲突、超出数量或字节限制时整组放弃自动验收，记录显示 `missing_checks`。缺少参考解的题仍可评测其他候选。仅选择适用 Arena 现有比较规则和资源限制的题，特殊判题器与交互题需另行适配。

本轮仅用[合成记录](../tests/test_contest_adapter.py)检查转换，未下载或运行完整 CodeContests。

## 单条 CodeNet 历史提交

可将已审核的 [Project CodeNet](https://github.com/IBM/Project_CodeNet) Python 3 提交转换为普通 Arena 本地记录，使用 `interface=stdio`、提交级 `id` 和原始 `source_id`，同题共享 `group_id`。同时提供题面、原始划分和逐项使用授权。仅在确认参考解来源后填入 `solution`。历史错误提交、运行耗时和内存保留在来源记录中，不直接作为正确解、修复轨迹或本机测量结果。当前未实现完整 CodeNet 目录导入。
