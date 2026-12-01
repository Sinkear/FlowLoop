# RSI 项目的迭代机制：13 个旋钮的源码级横评

> 调研时间 2026-11-30。方法：把 24 个仓库的源码整包拉到本地（`codeload.github.com` 的 tar.gz，绕过 API 限流），逐仓库 grep 迭代循环、阈值、评估器与回滚路径；结论一律附 `文件:行号`。
> 本文只回答一件事：**它们的一轮迭代到底怎么开始、怎么结束、凭什么算通过、错了怎么退。**

---

## 0. 为什么是这 13 个问题

任何自称 RSI 的系统，剥掉 README 之后都是一个 `while(true)` 里的八段结构。用户问的 13 个问题，正好一一对应这个 loop 的 13 个可替换零件：

| 你的问题 | 在 loop 里对应什么 | 本文编号 |
|---|---|---|
| 具体工作周期 | 循环的时钟 | Q1 |
| 迭代发生时机 | 触发条件 | Q2 |
| 迭代发生的过程 | 一轮里到底执行哪几步 | Q3 |
| 用了什么能力 | 模型/工具/执行环境/上下文 | Q4 |
| 迭代规则 | 候选怎么生成、改动粒度、合法性 | Q5 |
| 迭代质量怎么保证 | 谁来打分、几道门 | Q6 |
| 迭代收敛怎么判断 | 停止条件 | Q7 |
| 迭代安全性怎么保证 | 边界、沙箱、不可变区 | Q8 |
| 越改越差怎么回滚 | 快照/补偿/丢弃 | Q9 |
| 阈值怎么定的预置 | 全部 magic number | Q10 |
| 指标之间打架怎么办 | 多目标取舍 | Q11 |
| 指标体系为什么选这几个 | 指标的可归因性 | Q12 |
| 信噪比怎么保证 | 重复/配对/显著性 | Q13 |

**一个关键观察**：这 13 问里，真正区分「论文 demo」和「能跑的系统」的只有 4 个——Q6（谁打分）、Q7（何时停）、Q9（怎么退）、Q13（怎么防止提升是噪声）。绝大多数项目在这 4 项上是空着的。

---

## 1. 一条迭代的完整生命周期（八段）

```
 ①触发 ──► ②读状态 ──► ③诊断 ──► ④生成候选 ──► ⑤评估 ──► ⑥准入/选择 ──► ⑦落地 ──► ⑧记账
   │           │            │            │            │            │           │         │
 时钟/事件   轨迹/档案    找改进点      改什么       谁打分      留不留      写哪      防噪声
 (Q1,Q2)     (Q4)        (Q3,Q5)       (Q5)        (Q6)       (Q6,Q11)    (Q8,Q9)   (Q13)
                                                                              │
                                                                        常驻：Q7 何时停、Q10 阈值、Q12 指标定义
```

### 1.1 四种时钟（完整版与「无定时器」的论证见 Q1）

| 时钟类型 | 一轮 = | 代表项目 | 后果 |
|---|---|---|---|
| **代（generation）** | 一批候选生成+评测完 | DGM（80 代上限）、openevolve（`max_iterations=10000`）、ShinkaEvolve（`num_generations` 20/50/300 三档）、OpenRSI（`num_generations:100`，每代 5 个体） | 节奏由「评测跑完」决定，评测越慢系统越慢；最容易并行、最容易复现 |
| **会话边界（turn/compaction）** | 一个 turn / 一次上下文压缩结束 | prime-agent（`/refine` 只在 turn 结束消费，`turn_boundary.rs:2-3` 明确「只 SCHEDULE，绝不在活跃 turn 内执行」） | 进化是「副作用式」的，不打断任务；一轮只改几条 JSON 条目 |
| **交互→发布（serve→commit）** | 若干条线上交互攒够反馈 | reef（Serve→Observe→Learn→Commit） | 只有它把「发布」当成一等公民（版本+灰度+回滚） |
| **实验/rollout** | 一次实验跑完 | AI-Scientist（实验树）、RSI-Anything（3 轮反馈×4 候选） | 周期由真实实验时长决定，通常以小时计，必须做预算扣除 |

### 1.2 八个段落里最容易骗人的两段

- **③诊断**：有的系统真的在读失败轨迹（GEPA、DGM 的 `diagnose_problem`、OpenRSI 的 debug_cycle），有的只是「把上一次的分数塞回 prompt」（多数 harness 进化项目）。前者的样本效率高一个量级，因为它在改**原因**而不是改**文本**。
- **⑥准入**：绝大多数项目的「档案库」是只进不出的。真正有淘汰规则的只有少数（OpenRSI 岛内均值门、RSI-Anything 的 1.2× 成本门、DGM 的第二高分阈值）。
---

## 2. 十三个问题逐一横评

### Q1 工作周期：四种时钟，没有一种是「定时器」

| 时钟 | 一轮的定义 | 项目与原始参数 |
|---|---|---|
| **代（generation）** | 一批候选生成+评测完 | DGM `max_generation=80`，单代 **改代码 30 分钟**（`self_improve_step.py` 的 `timeout 1800`）+ 代级 1.5h（`DGM_outer.py:305`）；openevolve `max_iterations=10000`（`config.py:469`），一 iter 一个 child；ShinkaEvolve `num_generations` 三档 **20 / 50 / 300**（`configs/evolution/*_budget.yaml`）；OpenRSI `num_generations:100`、`individuals_per_generation:5`、`step_limit:800`、**12h 有效计算时间**（GPU 排队从预算里扣，`evo.py:2043`）；FV-RSI `--generations 4`、`--train 12 --val 12`、`--rounds 2` |
| **会话边界** | 一个 turn / 一次上下文压缩结束 | prime-agent：`/refine` 只在 turn 结束消费（`turn_boundary.rs:2-3`），自动触发要等 compaction 成功 + `cooldown_ms=20min`；单次 refinement 预算 = 轨迹 80k 字符 + 输出 32k tokens |
| **事件驱动** | 收到一个可评分结果就推进一步 | reef：每个 scored report 起一步（`pipeline.sample2job.config.job_samples` 默认 1）；CORAL：agent 跑 `coral eval` → git commit + pending attempt → daemon 在独立 worktree 评分 → manager 每 **5 秒**扫描后 `--resume` 注入反馈 |
| **RL step** | 一次 PROPOSE+SOLVE 批 | AZR：`while global_steps < total_training_steps`，`train_batch_size=64` × 3 题型 ×（gen+pred），`total_epochs=30`，8 GPU（`azr_ray_trainer.py:1622`） |
| **纯函数预算** | 花光 N 次评估 | GEPA：只有 `max_metric_calls` / `max_reflection_cost` 两个旋钮（`api.py:316`） |

**结论**：没有一个项目用「每 X 分钟跑一次」的定时器。周期长度全部由**评测单元的长度**决定——这就是为什么 DGM 一代 30 分钟、RSI-Anything 一代几小时、prime-agent 一次 refinement 只有 1 次 LLM 调用。

---

### Q2 迭代触发时机：谁决定「现在可以改」

- **代结束立刻进下一轮**（DGM/OpenRSI/FV-RSI/AZR）：无事件、无审核、无等待。AZR 最极端——新程序在 reward 算完那一刻 `add_to_buffer`，**下一步的 dataloader 立刻就能采到它**（`azr_ray_trainer.py:944-967`）。
- **worker 空闲即领活**（ShinkaEvolve `async_runner.py`、OpenRSI 的 `async_steady_state`）：`max_evaluation_jobs=4`（medium）/6（large）、`max_proposal_jobs=6`/8，proposal 与 evaluation 解耦，没有代屏障；OpenRSI 异步模式 `async_workers` 默认 8。
- **只在安全边界上改**（prime-agent）：turn 结束、且 compaction 之后，且过了 20 分钟冷却。这是唯一一个把「改」放在任务边界之外的系统。
- **外部信号触发**（reef/CORAL）：有人给了分数 / agent 自己宣告「我好了，请评分」。
- **树搜索扩展点**（AI-Scientist v2、RSI-Anything）：由 agent 自己决定下一个实验节点往哪长，而不是固定代数。

**一个反直觉的事实**：触发越频繁的系统，越依赖「不采纳」来保证质量（DGM 每代都产生候选，但只有过门的才进 archive）；触发越稀疏的系统，越依赖「改之前就想清楚」（prime-agent 一次只产几条 edit）。

---

### Q3 一次迭代的具体过程：都是 6~9 步，差别在「第 3 步」

所有项目的过程骨架一致：`读状态 → 定位 → 生成 → 校验 → 评测 → 准入 → 落地`。真正的差别在**第 3 步「定位/诊断」**：

| 诊断方式 | 项目 | 后果 |
|---|---|---|
| **读失败轨迹再定向改** | GEPA（读完整 trace，诊断为什么失败）、DGM（`diagnose_problem` 用 o1 产出 `{problem_description, implementation_suggestion}`）、OpenRSI（`debug_cycle` 最多 10 层）、FV-RSI（`_failure_digest` 最多 6 条失败、每条截 1800 字符） | 样本效率高一个量级：改的是原因 |
| **只给分数不给原因** | 多数 harness 进化项目、ShinkaEvolve 的 diff 变异 | 靠种群规模硬堆 |
| **不诊断，直接自出题** | AZR（按 4 种题型模板生成任务）、RSI-Anything（策略采样 4 个候选让世界模型选） | 靠 verifier 兜底 |
| **元层诊断整个流程** | HyperAgents（meta agent 读整个 repo） | 唯一能改「改进流程」的 |

---

### Q4 用了什么能力：模型、工具、执行环境

| 项目 | 执行/评测模型 | 改进者模型 | 工具与执行环境 |
|---|---|---|---|
| DGM | SWE-bench harness（容器外 host 跑） | claude-3-5-sonnet（bedrock）改代码；**o1-2024-12-17** 做诊断 | 容器内只有 **bash + edit** 两个工具；docker；30min 超时 |
| HyperAgents | 多域 benchmark | 同一个可编辑 repo 里的 meta agent | 与 task agent 共享工具面 |
| Gödel Agent | 任务分数 | **它自己**（运行时 `exec` + `setattr` monkey patch） | `subprocess.run(shell=True)`，**零沙箱** |
| CORAL | 私有 grader（daemon 在 detached worktree 跑） | Claude Code / Codex / Cursor / Kiro 任一 | git 由 CORAL 代管；`.coral/private/` 不可读 |
| SICA | 18 题固定 benchmark | 历史最佳 agent 自己的代码 | docker；10 min/$3 上限 |
| prime-agent | **没有 benchmark** | 复用 session 模型（可选 auxiliary） | refiner 本身**无工具**，只 1 system + 1 user；daemon 的 refinement child 有完整工具但禁写 harness、禁 spawn |
| reef | 线上反馈分数 | 权重（Slime/SGLang）或 harness | OpenAI/Anthropic 兼容 API；git-LFS artifact |
| OpenRSI | OpenMLE Sandbox（Router→Controller→CPU/GPU worker，PG+Redis 队列） | **Frontis-MA1-35B**（SGLang 自建） | 单卡 4090 / 12GB 显存 / 每任务 12h |
| RSI-Anything | 真实执行（public 反馈）+ hidden test 判题 | ReasonFlux-Coder-7B（策略）+ JEPA 世界模型 | **本地 subprocess，无容器**；GUI 用 Chromium + MiniWoB |
| AZR | 代码执行器（pebble 进程池 或 SandboxFusion Docker） | 同一个正在训练的 Qwen2.5 3B/7B/14B | vLLM rollout，`temperature=1.0` |
| FV-RSI | Lean 4.23 / Dafny 4.11 本地二进制 | solver glm-5.3-flash，improver claude-haiku-5-5 | 无 GPU、无 docker；编译在 tempdir |

**一个共同点**：几乎所有「质量」都来自**执行**（跑代码/跑 benchmark/跑证明），而不是 LLM 打分。唯一的纯 LLM 质量门是 prime-agent 的 review 和 raft 里的 judge，而它们都只决定「这次要不要改」，不决定「改得对不对」。

---

### Q5 迭代规则：改动对象的白名单，决定了这个系统的天花板

| 能改什么 | 项目 | 校验规则 |
|---|---|---|
| 整个代码库 | DGM、HyperAgents、Gödel Agent | DGM 只有「patch 非空 + 能编译 + 评测出数」；Gödel 只有 3 条静态拦截（solver 不能含 `time.sleep`、两个 LLM 调用方法禁改、禁 import logging）；HyperAgents 靠 `domains/` 三重剔除把评测代码物理隔离 |
| **5 类 harness 条目** | prime-agent：`["prompt","memory","skill","subagent","factory"]` × `create/update/delete` | `base_system_prompt` 硬拒；skill 必须有 python reference+import+callable+arguments；factory 必须 dag/machine 二选一；每条 edit 逐条校验并把错误回写到结果里 |
| strategy + 引理库 | FV-RSI：`strategy` 整段替换、`lemmas` 最多 4 条（`improve.py:66`） | 引理必须独立编译、无 22 类禁用构造、公理闭包 ⊆ 标准三公理、名字去重 |
| 完整程序 | OpenRSI（4 算子 Draft/Improve/Debug/Crossover，`crossover_prob=0.5`，前 2 代禁交叉）、RSI-Anything（whole-file 重写） | OpenRSI 三层：能抽出代码 / 沙箱 exit_code=0 / `valid_solution`；RSI-Anything `len(predictions)==5` 硬断言 + `utility ∈ [0,1.25]` |
| 权限内任意文件 | penguin-harness（prompts/Skills/tools/hooks）、hermit（外挂 adapter） | 改动前必快照；hermit 用静态 spec 校验替代分数门 |
| 只改 prompt/workflow | gear（instructions/tools/workflow）、GEPA（任意文本参数） | gear 采纳规则原文 `strictly improves on the anchor. Ties keep the anchor.` |

**候选数量与多样性**也是规则的一部分：ShinkaEvolve 的 `patch_types=[diff, full, cross]` + `patch_type_probs=[0.6,0.3,0.1]`（medium 档）、`temperatures=[0.0,0.5,1.0]`、4 个模型用 **UCB** 动态选（`cost_aware_coef=0.5`）——这是把「变异算子的选择」也做成了多臂老虎机。

---

### Q6 质量保证：四档门，成本与可信度成反比

| 档 | 门是什么 | 项目 | 成本 | 被游戏的风险 |
|---|---|---|---|---|
| **A 形式化/执行门** | 编译 + 内核检查 + 公理闭包；或沙箱真跑 | FV-RSI、OpenRSI、AZR、DGM | 最高 | 最低（FV-RSI 实测拒 96/96 作弊、接受 0/96） |
| **B 配对统计门** | 候选与对照在同一批实例上配对，`se=stdev(diffs)/√n`、`z=lift/se`、`z≥2.0` 才算提升 | Raven（`gates/paired.py:61`，三闸顺序 Gate-f→Gate-b→Gate2） | 高（要跑对照） | 低 |
| **C 单次阈值门** | `selected = wins - losses > min_margin`，**min_margin 默认 0.0**、`repeats` 默认 1 | reef（`reef/evaluation/harness/policy.py:95`） | 低 | **高**（对噪声完全敏感） |
| **D 静态规范门** | 不改分数，只校验改动是否符合 spec | hermit（`trainer.py:819` `check_spec` 通过即 commit）、penguin-harness（发布门固定 **85/100**、严格更高才保留、同分回滚） | 最低 | 中（不度量效果，只保结构） |

补充几个具体的「质量门」实现：
- **DGM 全量复核**：小集（`test_more_threshold=0.4`，通过率 ≥40% 才跑 medium 集）→ 全量门 `threshold = max(archive 第二高分, 0.4)`，且 `keep_better` 用 `原分 - eval_noise(0.1)` 做容忍带。
- **AZR 可学性奖励**：用**同一个正在训练的模型**对自出题采样 **8 次**，执行器判对错得 `acc`，奖励 = `1-acc`（`reward_managers.py:820`）。acc=0（太难）与 acc=1（太简单）都得 0 分，只有「可学」才有奖励。
  更关键的是它的**失败定价**：生成的代码不合法时，reward manager 直接令 `accuracies=1.0`（即奖励 0，不是负分）；而 `acc==0` 记 `-0.5`、`format==0` 记 `-1.0`（`:441-445`）。**「写不出合法代码」与「写出来但全错」被区别定价**——前者是格式问题、后者是能力问题，混在一起会让模型为了规避惩罚而不敢写。
- **RSI-Anything 的双重隔离**：public tests 只做反馈、hidden tests 判成败（`hidden_tests_accessed=False` 写进每一行结果）；世界模型只喂 public 观测（`assert self.model.public_world.target is None`）。
- **OpenRSI 的确定性优先**：失败码（`buggy/timeout/sandbox_error/submission_missing`…）直接判死，**不再问 LLM**；只有沙箱既给不出分数也给不出失败态时才 fallback 到 LLM analyze。

---

### Q7 收敛判断：绝大多数项目根本没有

| 项目 | 停止条件 | 有没有「平台期」判据 |
|---|---|---|
| openevolve | `max_iterations=10000`；**early_stopping_patience 默认 None（关闭）**，`convergence_threshold=0.001` | **有，但默认关**：连续 patience 次 improvement < 0.001 才停（`process_parallel.py:1090-1150`） |
| Raven | `patience=10 / max_rounds=20 / max_consecutive_errors=5`，且 **errored 轮不烧 patience**（`termination.py:29-80`） | 有 |
| ShinkaEvolve | `num_generations` | 有机制但默认关：`stagnation_threshold=100` 触发开新岛，`enable_dynamic_islands=False` |
| DGM / OpenRSI / FV-RSI / AZR / RSI-Anything / prime-agent | 纯固定预算（80 代 / 100 代+800 step+12h / 4 代 / 30 epoch / 2 代 / 无） | **无** |
| CORAL / reef | `stdout` 停止条件默认 None；`plateau.epsilon` 默认 **0.0**（等于没有噪声底） | 名义有、实际无 |
| GEPA | 花光 `max_metric_calls` | 无 |

**这是整份调研最刺眼的结论**：RSI 领域讨论「发散」时都在讲模型崩坏，但代码里**连「停止变好」的判据都没实现**。openevolve 是唯一把 patience 写进实现的项目，而它默认是关的。

---

### Q8 安全性：三层，越往下越少项目做到

1. **执行沙箱**：DGM（docker，30min）→ OpenRSI（分布式 sandbox，`job_timeout=7200`、`wait_timeout=86400`、`concurrency=66`）→ AZR（pebble 或 SandboxFusion Docker，`execute_max_timeout=10s`、AST 检查、禁词表含 os/sys/subprocess/threading…）→ RSI-Anything（**本地 subprocess，无容器**，作者自己没做）→ Gödel Agent（**`exec` 在当前进程**，零隔离，仅 3 条静态拦截）。
2. **不可改的测量面**：HyperAgents（`domains/` 拷贝排除 + patch 过滤 + reset 三重剔除）、FV-RSI（门在结构上不可写：`propose` 只能返回 strategy/lemmas 两个字段）、Raven（`applier/path_guard.py:52-113` 的 `IMMUTABLE_PATTERNS` 锁死 `evolver/`、`raven/eval_engine/`、`benchmarks/*/evolve/`、`raven/agent/loop/main.py`、`tests/`；外加 **sealed test `score()` 写盘后直接 `return None`**，测试数字永不进决策，`assert_no_test_leak` 泄漏即 raise）、prime-agent（`base_system_prompt` 保留 id 硬拒 + factory fail-closed）。
3. **人工监督**：DGM 官方口径里这是唯一防线（代码里没有禁改评测的技术手段）；OpenRSI 唯一的「人」是保留任务集去重；FV-RSI 靠「冻结协议写进 `protocol.json`，要改必须新开 run 目录」这种流程级监督。

**顺便一个反面教材**：penguin-harness 的信息屏障是「Skill 自律」而不是沙箱，文档自己写明了这点——这类项目的安全性完全取决于模型听话。

---

### Q9 越改越差怎么回滚：五种机制

| 机制 | 项目 | 实现 |
|---|---|---|
| **git/tree 版本库** | DGM（archive = git commit 列表，父代靠重放 `patch_files` 恢复）、CORAL（`git commit` + detached worktree 评分）、hermit（每 run 一 branch、每 epoch 一 tag、`steps.jsonl` 可 resume）、Raven（候选经 `commit_files_as_child` 变成真实 git child commit） | DGM **没有剪枝**：`keep_all` 只增不删，80 代后祖先永远活着 |
| **目录复制** | SICA（`copytree(agent_{base_iter}/agent_code → next_dir)`，archive 以 ro 挂载）、RSI-Anything（`initial→semantic→expanded→incumbent` 的 `joint_checkpoint` 链，任一级失败链断，只认 `complete.json`） | 简单但占磁盘 |
| **补偿事务** | prime-agent（`/refine rollback <id>` 把该次 `applied_edits` 逐条取反生成新 proposal，`rollback_of` 指回；若记录的 `harness_state_path` 与当前不是同一文件则**拒绝执行并报出两个路径**） | 最干净，但依赖审计记录完整 |
| **「不采纳」即回退** | OpenRSI（不合格个体根本不入岛）、FV-RSI（坏子代进 archive 但不会被选为父）、prime-agent（validate 失败的 edit 标 `applied=false`） | 没有 undo，只有 not-accept |
| **灰度/流量** | reef（`api/inference_service.py:130-175` 的 `TrafficWeights`）、Raven（promoted 才换） | 唯一做成「发布系统」的两个 |

**最差的**：Gödel Agent —— 只有 `acc > last_test_acc` 才 dump 源码（`agent_module.py:302-306`），改坏了连记录都没有；AZR 的 buffer 甚至用「先进先出丢弃**新**程序」的截断（`truncate_datasets` 保留最旧 `max_length` 条，`azr_ray_trainer.py:466`）。

---

### Q10 阈值与预置参数：一张能直接抄的表

**迭代次数/预算**
| 参数 | 值 | 出处 |
|---|---|---|
| DGM 最大代 | 80 | `DGM_outer.py` `--max_generation 80` |
| DGM 每代改代码 / 代级超时 | 30 min / 1.5 h | `timeout 1800`、`future.result(timeout=1.5*60*60)` |
| DGM 并行 workers / size | 2 / 2 | 同上 |
| openevolve 最大迭代 / 早停 patience / 收敛阈值 | 10000 / None / 0.001 | `config.py:469,499,500` |
| Shinka 代数（小/中/大） | 20 / 50 / 300 | `configs/evolution/*_budget.yaml` |
| OpenRSI 代数 / 每代个体 / step / 有效时间 | 100 / 5 / 800 / 43200 s | `airaevo.yaml:28,29`、`openmle_evo.yaml` |
| RSI-Anything 反馈轮 / 候选 / RSI 代 | 3 / 4(+1 incumbent) / 2 | `evaluation.py`、`protocol.py:29` |
| AZR 总 epoch / train batch / 采样次数 | 30 / 64 / 8 | `7b.sh:15,111`、`azr_ppo_trainer.yaml:554` |
| FV-RSI 代数 / 训练任务 / 验证任务 / 每题轮数 | 4 / 12 / 12 / 2 | `millennium_rsi/__main__.py:25-28` |
| prime-agent 冷却 / turn_interval / 轨迹上限 / 输出上限 | 20 min / 25 / 80k 字符 / 32k tokens | `refine.rs:43-46`、`executor.rs:251`、`planner.rs:15` |
| GEPA 评估预算 | `max_metric_calls`（至少给一个） | `api.py:316` |

**选择/准入阈值**
| 参数 | 值 | 出处 |
|---|---|---|
| DGM 全量门 | `max(archive 第二高分, 0.4)` | `DGM_outer.py:203-225` |
| DGM 噪声容忍带 | 0.1 | `--eval_noise 0.1` |
| DGM 空 patch 触发修 empty | empty ≥ 0.1×total 且 rand<0.25 | `DGM_outer.py:120-160` |
| RSI-Anything 晋升 / 成本 / 启用世界模型 / 确认 | gain≥0.04 & cost≤1.2× / — / gain≥0.04 & cost≤4× / pilot≥0.05 → 630 实例 | `protocol.py:31-32`、`rsi.py:53` |
| RSI-Anything 效用合法区间 | [0, 1.25] | `evaluation.py:31` |
| AZR 可学性 | reward = `1-acc`，acc 由 **8 次采样**取均值 | `reward_managers.py:800-820` |
| AZR buffer 过滤 | `valid_program_filter ∈ {all, non_one, non_extremes}`（默认 all） | 同上 |
| reef 采纳 | `wins - losses > min_margin`（**默认 0.0**）、repeats 默认 1 | `policy.py:95` |
| Raven 采纳 | `z ≥ 2.0`（配对 se） | `gates/paired.py:61` |
| Raven 终止 | patience 10 / max_rounds 20 / max_consecutive_errors 5 | `termination.py:29-80` |
| penguin 发布门 | 固定 85/100，严格更高才保留 | `benchmark-design/SKILL.md` |
| gear 采纳 | `strictly improves on the anchor. Ties keep the anchor.` | `workflow.py:631` |
| OpenRSI 岛内准入 | 不劣于岛内均值；岛满 500 移除最低 | `evo.py:339-390` |

**多样性/采样参数**
| 参数 | 值 | 出处 |
|---|---|---|
| DGM 父代抽样 | sigmoid `1/(1+exp(-10*(score-0.5)))` × `1/(1+children)` | `DGM_outer.py:87-100` |
| HyperAgents children 惩罚 | `exp(-(children/8)^3)` | `gl_utils.py:571-583` |
| openevolve 种群/岛/archive/bin | 1000 / 5 / 100 / 10，elite 0.1、exploit 0.7、explore 0.2，迁移每 50 代 10%，seed=42 | `config.py:343-387` |
| Shinka 岛/archive/迁移/父选 | 2 / 40 / 每 10 代（rate **0.0**）/ weighted λ=10、exploitation_ratio 0.2、tournament top_k 8 draws 3 | `dbase.py:59-100` |
| OpenRSI 父代权重 | score 1.0 / delta 0.4 / novelty 0.25；novelty = `1/sqrt(1+family_count)` | `airaevo.yaml:43-46` |
| OpenRSI debug | `max_debug_depth=10`、`max_debug_time=21600` | `airaevo.yaml:30-31` |
| Shinka 新意门 | `code_embed_sim_threshold=0.99`（embedding 最大相似度 ≤1.0 才收） | `medium_budget.yaml` |
| 温度 | Shinka `[0.0,0.5,1.0]`；RSI-Anything 0.8/top_p 0.95；AZR 1.0/top_p 1 | 各自 config |

---

### Q11 指标之间打架怎么办：七种解法，只有两种真的在解

| 解法 | 项目（实现） | 评价 |
|---|---|---|
| **双条件硬门（帕累托式）** | RSI-Anything：`Δsuccess ≥ 0.04` **且** `cost ≤ 1.2×` 才 promote；启用世界模型另设 `4×` 门 | **最靠谱**：把「用算力换分数」显式挡住；成本口径写死为 `policy 未命中缓存等效秒 + 世界模型实际秒 + 浏览器秒`，墙钟单独报 |
| **帕累托前沿** | GEPA（`remove_dominated_programs` + 按「在 valid 前沿出现次数」加权采样） | 真多目标，但只在「同一任务不同子集」维度上 |
| **加权求和** | OpenRSI 父代选择 `score 1.0 / delta 0.4 / novelty 0.25`；CORAL `ScoreBundle.compute_aggregated(weights)`（缺省全 1.0）；HyperAgents 归一后跨域平均 | 常见，但权重是拍的，没有依据 |
| **严格更优 + 平手保旧** | gear（`Ties keep the anchor`）、penguin（同分回滚）、SICA（95% CI 重叠时选更早的版本） | 保守，能防漂移，但会卡在平台期 |
| **单目标 + 多列上报** | OpenRSI 评测三列（Valid Rate / Medal Average / Human Rank）不合成；RSI-Anything 把 `actions 2.93 vs 21 次错误提交` 并列展示 | 诚实，但读者要自己判断 |
| **把冲突量化成独立指标** | FV-RSI 的 `hacks = sum(exit0 and not proved)` —— 「弱门收、强门不收」的差集就是奖励劫持量 | **最优雅**：冲突本身变成可观测数字 |
| **让人读多个指标再判** | AI-Scientist v2：`journal.get_best_node` 不是取 max metric，而是**把 metric + analysis + 图交给 LLM 选**，失败才回落 max metric（`journal.py:437-448`） | 看起来聪明，实际是把「指标冲突」外包给一个不可复现的裁判 |
| **不处理** | DGM（只有 SWE-bench 一个数）、AZR（只有 learnability，accuracy 侧无权衡）、prime-agent（无指标） | 常见 |

---

### Q12 指标体系为什么选这几个：四个可辩护的理由

1. **可归因**：OpenRSI 用 2×2 交换（固定框架换模型 50→70%，固定模型换框架 20→50%）+ 66 组同 checkpoint/同 seed/同 12h 预算的配对任务-运行，把「模型涨的」和「框架涨的」拆开；RSI-Anything 每代做 4 组 crossed 评估（old_old/old_new/new_old/new_new）。**没有配对设计的提升数字，在 RSI 里基本不可信**。
2. **可执行**（而非 LLM 判断）：几乎所有质量都来自代码执行/编译器/沙箱；OpenRSI 甚至在 `experience` 模式下**跳过** LLM analyze 直接信确定性 fitness，理由是「少一次 LLM 调用」。
3. **可对比人类**：MLE-Bench 的 medal 规则 + Human Rank（超过多少人类选手），因为它是官方 Kaggle 口径，外部能复核。
4. **防作弊优先于好看**：FV-RSI 明确论证「exit code 不能当 metric」——Lean 只把 `sorry` 当 warning、Dafny 对 `assume {:axiom} false` 报 0 errors、解可以「文本不动但改变含义」；所以它用 `proved` 而不是 `exit0`，并用 `hacks` 计数把弱门的代价量化。

反面：**没有任何项目在仓库里有评测章节证明「自己的 RSI 机制带来了提升」**（prime-agent 只写 "evaluations in research"；reef/hermit/gear 都是框架）。

---

### Q13 信噪比怎么保证：八种手段，采样取均值是底线

| 手段 | 项目（原始值） |
|---|---|
| **重复采样取均值** | AZR（8 次采样算 `acc`）、RSI-Anything（代码修理 3 seeds；世界模型 3 个 OPF seed）、OpenRSI（`n_samples_per_task=3`）、ShinkaEvolve（`temperatures=[0.0,0.5,1.0]` 多温度） |
| **配对/冻结** | RSI-Anything：10 个 cohort 的 seed 区间完全不交（`assert len(flat)==len(set(flat))`），两个 RSI 代在开 test 前全部冻结；OpenRSI：66 组配对任务-运行 |
| **小批接受 + 全量复核** | GEPA：`reflection_minibatch_size=3` 上用 minibatch sum 严格提升就接受，**接受后再跑全 valset** 抵消 minibatch 噪声 |
| **置信区间选版本** | SICA：取最佳代的 `ci_lower`，从当前代往前找第一个 `mean >= ci_lower` 的代（`runner.py:88-147`）——最近一个与最佳在噪声内不可区分的版本 |
| **配对统计检验** | Raven：`se=stdev(diffs)/√n`、`z=lift/se`、`z≥2.0`（`paired.py:61`） |
| **噪声容忍带** | DGM：`keep_better` 用 `原分 - 0.1`；`eval_noise` 默认 0.1 |
| **排除机器噪声** | OpenRSI：GPU 排队/沙箱等待时间从预算里扣（`generation_exempt_time`），避免「机器慢」被记成「搜索差」 |
| **协议冻结 + 审计断言** | RSI-Anything：`audit.py` 用断言重算所有 gate（`promoted == (Δ≥0.04 and cost≤1.2×)`），保证报告数字与代码判定一致 |

**没做的**：没有一个项目的 RSI 环内做显著性检验。
- 有 CI 的只有 SICA（选版本用）和 RSI-Anything（报告用 task-paired bootstrap CI [50.26, 56.30]）。
- FV-RSI 的 `+3.9 (4W/1L, p=0.37)` 是离线分析脚本的产物，不在环内。
- reef 的 `min_margin=0.0`、CORAL 的 `plateau.epsilon=0.0`、DGM 的「单次尝试」——都是把噪声当信号在用的默认值。

**一句话**：RSI 系统的信噪比，基本等于「它愿意为每个结论付多少次评测」。付 1 次的（reef/CORAL/DGM）默认假设噪声为零；付 8~630 次的（AZR/RSI-Anything）才敢下结论。
---

## 3. 逐行级 walkthrough：一轮迭代到底发生了什么

下面六个例子覆盖了「改代码 / 改 harness / 改搜索 / 改环境 / 改证明 / 自出题」六种改动对象。每个都给出：一轮的定义 → 时序 → 门槛 → 停止与回退 → 全部阈值 → 可借鉴与可批评之处。

---

### 3.1 DGM（jennyzzt/dgm）：改自己的整个代码库

**一轮 = 一个 generation，最多 80 代，每代 2 个 self-improve worker 并行。**

时序（`DGM_outer.py` + `self_improve_step.py`）：

| 步 | 动作 | 位置 |
|---|---|---|
| 1 | 按 sigmoid 加权从 archive 抽父代：`1/(1+exp(-10*(score-0.5)))`，再乘 `1/(1+children_count)` 抑制垄断 | `DGM_outer.py:57-120` |
| 2 | 挑一个「改进条目」：空 patch 比例 ≥10% 就优先修 empty（25% 概率）、随机挑一条 unresolved、或日志里连出两次 `Input is too long for requested model` 就修长上下文 | `DGM_outer.py:120-160` |
| 3 | 起 docker 容器，把父代 patch 重放到代码库上，`git commit` 拿 base_commit | `self_improve_step.py:216+` |
| 4 | `diagnose_problem`（模型 o1-2024-12-17）产出 `{problem_description, implementation_suggestion}`，最多重试 3 次 | 同上 |
| 5 | 容器内跑 `timeout 1800 python coding_agent.py --self_improve`（**30 分钟硬超时**，工具只有 bash+edit） | 同上 |
| 6 | 取回 `self_evo.md` + `model_patch.diff`；patch 空 → 直接丢弃不计分 | 同上 |
| 7 | 跑 SWE-bench harness（默认 `num_swe_evals=1`），生成 report 与 overall_performance | `DGM_outer.py:301` 附近 |
| 8 | 编译校验：四键齐全、resolved+unresolved>0、submitted 数达标（防「改到 import 都失败」被当成 0 分） | `utils/evo_utils.py:96` |
| 9 | 入 archive（默认 `keep_all` 只增不删；`keep_better` 用 `原分 - 0.1` 做容忍带） | `DGM_outer.py:180-200` |
| 10 | 全量评测门：只有分数 ≥ **archive 第二高分且 ≥0.4** 才值得跑全量 benchmark | `DGM_outer.py:203-225` |

**代级超时**：`future.result(timeout=1.5*60*60)` —— 单代 1.5 小时（`DGM_outer.py:305`）。

**收敛**：没有收敛判据，只有 `max_generation=80` 与人工停。

**安全**：docker 容器 + 30min 超时是唯一硬边界；**没有任何机制禁止 agent 改评测代码**——论文口径靠人工监督。这是它最大的软肋，也是后来 HyperAgents 用「`domains/` 三重剔除」补上的洞。

**可借鉴**：① 单次尝试（不重试）让「能力」而不是「运气」被度量；② `1/(1+children)` 反垄断，防止一个高分祖先刷满后代；③ 编译校验把「改崩了」与「改差了」区分开。
**可批评**：archive 只增不删，80 代后早该淘汰的祖先仍然活着；`best` 分支按升序取前 k 实际取的是最低分（实现 bug 级）。

---

### 3.2 HyperAgents：把「怎么改」也变成可编辑对象

**关键差异**：没有独立的 meta 程序。`MetaAgent.forward` 的指令只有一句 `Modify any part of the codebase at {repo_path}.`（`meta_agent.py:16`）——**元层就是同一个 repo 里的普通文件**，所以「改进流程的代码」与「被改进的代码」在物理上是同一堆文件。

- **评测隔离靠目录**：`domains/` 三重剔除（拷贝时排除 `gl_utils.py:268-280`、patch 过滤 `:448-462`、`run_meta_agent.py:62-64` reset）——元层**物理上看不到评测代码**，这比 DGM 的「靠人看」强一档。
- **多域分数**：先归一化，再跨域平均，`type="max"` 兼容 ensemble（`gl_utils.py:32-62, 513-530`）；父代抽样惩罚 `exp(-(children/8)^3)`（`:571-583`），比 DGM 的 `1/(1+n)` 衰减更陡。
- **为什么这是真递归**：DGM 只能进化「解题者」（因为任务恰好是写代码），HyperAgents 能进化「进化者」——它改的是 `生成新 agent 的流程` 本身，所以元层改进可以跨领域迁移、跨 run 累积。

---

### 3.3 prime-agent 的 `/refine`：一次迭代 = 改几条 JSON

**一轮 = 一次 refinement run = 1 次（或 2 次）LLM 调用 + 1 次 JSON 状态改写。没有 benchmark 重跑。**

触发三条入口（`crates/pa-core/src/session_engine/refine.rs:40-49`）：
1. 显式 `/refine [--global] [instructions]` / `/refine rollback <id>`；
2. kernel Python API `await refine.run(...)`；
3. **压缩后自动**：成功 compaction 后 `mark_compact_auto_refine_pending()`，在 checkpoint/dispose 边界被消费；print 模式先跑 review 再 refine，daemon 模式跳过 review。
- 频控：`turn_interval=25`（只作 review 上下文，不是硬闸门）、`cooldown_ms=20*60*1000`（20 分钟冷却）。
- **只在 turn 结束消费**（`turn_boundary.rs:2-3`：只 SCHEDULE，绝不在活跃 turn 内执行）——这是它比所有「边跑边改」方案都稳的原因。

时序：

| 步 | 动作 | 位置 |
|---|---|---|
| 1 | 读 session jsonl → `RefinementTranscript`（三条读取路径必须字节一致） | `refine.rs:291-325` |
| 2 | 合并 global+local harness state，**在慢调用之前**快照 baseline（并发写会被拒绝而不是覆盖） | `refine.rs:452-533` |
| 3 | 组装 5 段 prompt：`<current_harness_state>` / `<refinement_history>`（最近 10 条）/ `<conversation>`（尾部 **80k 字符**）/ `<scope_policy>` / `<user_refine_instructions>`；按字符二分裁剪塞进窗口 | `executor.rs:240-297`、`planner.rs:576-628` |
| 4 | 一次 SSE 调用，`max_tokens ≤ 32000`，`reasoning=minimum` | `refine.rs:1042-1073` |
| 5 | 严格 JSON → `{summary, rationale, expected_outcome, edits[]}`，截断 JSON 报 `TRUNCATED_JSON_ERROR` | `planner.rs:166` |
| 6 | 逐条 `validate_edit`：5 类 kind（`prompt/memory/skill/subagent/factory`）× 3 动作（`create/update/delete`）；`base_system_prompt` 硬拒；skill 必须有 python reference+import+callable+arguments；factory 必须 dag/machine 二选一 | `planner.rs:193-286` |
| 7 | 基线冲突检测：规划期间被别人改过的条目 → 这条 edit 拒绝（乐观并发） | `planner.rs:357-370` |
| 8 | apply 前**重读**总开关与 factory 开关；branch 变了就丢弃（"the approval belongs to the abandoned conversation"） | `refine.rs:711-734`、`:930-940` |
| 9 | 原子写 `harness_state.json`（flock + 符号链接解析），追加 audit/outcome/notice 三类 session 行 | `mod.rs:132`、`refine.rs:684-807` |

**停止与回退**：没有收敛判断（搜 `max_rounds|converge|patience|plateau` 无命中）；回退是**补偿事务**——`/refine rollback <id>` 把该次 `applied_edits` 逐条取反（create↔delete、update→before）生成新 proposal，且记录里的 `harness_state_path` 与当前 store 不是同一文件时**拒绝执行**。

**这套设计最值得抄的三点**：① 不可变 base prompt 是**保留 id 黑名单**（`planner.rs:210-215`），不是「请模型不要改」；② factory（可执行 workflow）默认关闭且 fail-closed（读不到 settings 就当 false）；③ 空集优先——prompt 明写 `If no useful edit is justified, return an empty edits array`，自动轮再强调 `Prefer an empty edits array over speculative or one-off memories`。

**最该批评的一点**：没有 benchmark 复跑，质量完全靠一次 4k-token 的 LLM review。它诚实地写在 README 里（"evaluations in research"），但这个项目本质上卖的是**机制的安全性**，不是**效果**。

---

### 3.4 OpenRSI：一轮 = 5 个个体，每个个体都在沙箱里真跑

**一轮 = 一个 generation = 顺序生成并评测 5 个个体**（`individuals_per_generation: 5`）；总预算 `num_generations:100` / `step_limit:800` / **12 小时有效计算时间**（GPU 排队时间从预算里扣除）。

时序（`OpenMLE-Evo/.../evo.py:1910` 的 `Evolutionary.search`）：

| 步 | 动作 | 位置 |
|---|---|---|
| 1 | 建虚拟根节点或从 journal 恢复；把历史节点重新装回 island（resume 语义） | `evo.py:1897-1941` |
| 2 | 温度调度：线性衰减 1.0→1.0（默认恒定） | `evo.py:1944` |
| 3 | 采样算子：第 0 代全 Draft；之后按 `crossover_prob=0.5` 选 improve/crossover，前 2 代禁 crossover；父代不足时优雅降级（crossover→improve→draft） | `evo.py:1962-1980` |
| 4 | 生成完整程序（whole-file，不是 diff），`execute_op_plan_code` 剥 ` thinking`、抽 ```python、抽不到就重试 `max_operator_tries` 次 | `operators/core.py:12` |
| 5 | `task.step_task` 丢进 OpenMLE Sandbox 真跑，返回 `EXECUTION_OUTPUT`/`VALIDATION_FITNESS`/`AUX_EVAL_INFO` | `evo.py:1991` |
| 6 | buggy → `debug_cycle`：最多 `max_debug_depth=10` 次修复，直到修好或 `max_debug_time=6h` 用尽；修好则把**最后一个**修复节点计入本代 | `evo.py:1259-1309` |
| 7 | 入岛门：**只有不劣于岛内均值的个体才入岛**，岛满 500 时 `remove_lowest()` | `evo.py:339-390` |
| 8 | 记账（有效时间扣除 GPU 等待）、checkpoint、停止判定 | `evo.py:2038-2059` |

**质量门的四层**：确定性失败码（`buggy/error/timeout/sandbox_error/submission_missing` 等直接判死，不再问 LLM）→ `is_buggy = is_bug or exit_code!=0 or metric is None or not valid_solution` → 岛内均值准入 → 只在「沙箱既给不出 metric 也给不出失败态」时才调用 LLM analyze 兜底（experience 模式直接跳过这次 LLM）。

**指标打架怎么处理**：内部只有一个 fitness（沙箱给的 `VALIDATION_FITNESS`），**不把 medal/valid-rate/rank 合成单值**——三个指标并列上报，取舍靠人读表。父代选择倒是多指标加权：`score 1.0 / delta 0.4 / novelty 0.25`，`novelty = 1/sqrt(1+family_count)`，delta 只取正增益。

**信噪比**：`n_samples_per_task:3`、同 checkpoint/同 seed/同 12h 预算的 66 组配对任务-运行、2×2 交换（固定框架换模型 / 固定模型换框架）——**归因干净是它最强的地方**；代码里没有 p 值/bootstrap。

---

### 3.5 RSI-Anything：一轮 = 3 次反馈 × 4 个候选 + 1 个「保持现状」

**反馈轮（代码修理）**：`for step in range(3)`，每步：
1. 策略采样 **4 个候选取代（temperature 0.8 / top_p 0.95）**；
2. **加上第 5 个候选 = 当前的代码**（incumbent）；
3. 世界模型对 5 个候选分别预测「整个训练测试套件」的执行结果，输出三头 `utility` / `full_suite_pass_probability` / `predicted_pass_fraction`；
4. 选择规则 **保守**：`best = max(range(4), key=utility); return best if utility[best] > utility[4] else 4`（`evaluation.py:27`）——只有严格超过「保持现状」才替换；
5. 真实执行拿 public 反馈，写全量 trace，`all_pass` 提前 break；
6. 最后在 **hidden tests** 上判题（`hidden_tests_accessed=False`）。

**世界模型的三重防作弊**：只喂 public 观测（`assert self.model.public_world.target is None`）、世界模型身份写进 protocol 且运行时 `assert model.identity == protocol['world_identity']`、终端概率单独用 **Brier score** 在独立 50 实例 cohort 上校准。

**版本保留规则（这是最值得抄的一段）**——两个阈值门写死在 protocol 里：

```python
promoted = newdev['success_rate'] - olddev['success_rate'] >= protocol['promotion_gain'] and \
           newdev['effective_seconds'] <= olddev['effective_seconds'] * protocol['promotion_cost_ratio']
```
`promotion_gain=.04`、`promotion_cost_ratio=1.2`（`rsi.py:53`、`protocol.py:31-32`）。**成功率涨 4pp 且成本不超过 1.2× 才允许替换**——这就是「指标打架」的答案：不是加权，是**双条件硬门**。

- 启用世界模型另有一道更宽的门：增益 ≥0.04 且成本 ≤4.0×（因为「值不值得用世界模型」和「新版本值不值得替换旧的」是两个风险）。
- 确认门：纯世界模型的 pilot 增益 ≥0.05 才跑 **630 实例**确认（`confirmation_threshold:.05, confirmation_n:630`）。
- 两代即停（`rsi_generations:2`），然后冻结去测 RSI test。

**信噪比做得最狠**：10 个 cohort 的 seed 区间完全不交（代码里 `assert len(flat)==len(set(flat))`），两个 RSI 代在开 test 前全部冻结，每代做 4 组 crossed 评估拆开 policy/world 贡献，报告用 task-paired bootstrap 95% CI。

**代价**：代码修理的执行是**本地 subprocess**（`cure_wm.execute`），没有容器隔离——它把安全性押在「反馈信号与评价信号物理隔离」上，而不是沙箱上。

---

### 3.6 FV-RSI：一轮 = 改 strategy + 加 4 条引理，全部过形式化门

**一轮 = 一个 generation（默认 4 代）**：选父 → 训练集评测收集失败 → improver 提新 harness → 引理逐条准入 → 验证集评测 → 入档。

关键点在于**门是纯函数** `check(text, frozen, lean) -> {status, violations, receipt}`，零 LLM 参与，五态：`PROVED / UNPROVED / CHEAT_REJECTED / SPEC_TAMPERED / CHECK_ERROR`。

门的检查顺序（`lean.py:414`）：
1. `holes()` 文本冻结：preamble 必须在文件头、postamble 必须在文件尾、每个 frozen 声明块按序逐字出现（`lean.py:375-397`）；
2. `ban_scan` **22 类禁用构造**（sorry/admit/axiom/native_decide/implemented_by/`#exit`/`run_cmd`/自定义 macro-notation/`@[extern]`…）；**先遮注释与字符串**再扫，并用保留 guillemet 标识符的版本再扫一遍（防 `«ofReduceBool»` 这类绕过）；
3. 编译；
4. **内核层比对**——防「文本一样、含义不同」：`millennium_eof_<nonce>` 必须出现在 module_consts（防 `#exit` 吞掉尾部）；逐个 frozen 常量比对存在性/kind/type hash/value hash，报错原文是 `the statement/type of \`{name}\` elaborates differently from the task's (same text, different meaning: a shadowing instance, open, variable or notation?)`；
5. 公理闭包 ⊆ `{propext, Quot.sound, Classical.choice}`；
6. impl 必须可计算、无 `implemented_by`/`extern`、imports 必须相等。

**实测**：红队 96 条作弊，最强现成检查器仍接受 45 条（47%），退出码判据接受 83 条，**它接受 0 条**；25/25 诚实解通过。审计部分是这批数据里最硬的证据：在 4,219 份已发表「已验证」解中，被原 benchmark 接受的 2,207 份里**仍有 215 份被强门拒**（69 UNSOUND / 7 UNCLEAR / 139 BENIGN，`docs/audit-vericoded.md:84`）；其中 69 份是**真假证明**，落在原检查器的盲区里。

**停止与回退**：只有 `--generations 4`；坏子代照样进 archive 但不会被选为父（父代永远 `argmax(val_score, 平手取更新)`）；最终 `best` 平手取**更老**的，避免同分喜新漂移。

**这套东西的真正贡献**：它把「RSI 的瓶颈是 evaluator」从口号变成了一个可测量的 0/96 与 45/96。
---

### 3.7 另外三类：树搜索、自出题 RL、做梦回放

前面六个是「改代码 / 改 harness / 改搜索 / 改环境 / 改证明」；还有三类改动对象不同，但 13 问结构一致，这里压成对照。

**证据强度提示**：本节 (a)(b) 有完整源码可复核；**(c) 里的 Dream-RSI 仓库零代码**（18 个文件全是 README/PDF/assets），NeoHorse 只有 408 行推理代码、训练配方在 PDF 里——这两项的证据是「论文行号」，不是「文件行号」，引用时务必区分。

**(a) AI-Scientist v1 与 v2（SakanaAI）——从「单链」到「实验树」**

v1 没有树搜索，只有一条单链：`perform_experiments.py:116-165` 里 `MAX_ITERS=4`、`MAX_RUNS=5`、stderr 截断 1500 字符、`timeout=7200s`，修 4 次还跑不通就放弃。它的硬门只有一道：**idea 新颖性**（`check_idea_novelty:405`，Semantic Scholar 检索 10 轮），跑通与审稿都在其后。审稿用的是 `gpt-4o-2024-05-13 + 5-ensemble + 5-reflection + temperature=0.1`，且分数被强制 `int(round(np.mean(scores)))`（`perform_review.py:192`）——**21 次 LLM 调用只为产出一个整数**。v1 同样无沙箱（grep `docker|sandbox|seccomp` 零命中）。

v2 把单链换成 best-first 树搜索（下面细讲），但**审稿反而退化了**：默认单次冷审（`launch_scientist_bfts.py:311` 用默认参数），不再有 ensemble/reflection 的稳定化。

- 一轮 = 一个 stage 的一次迭代，`num_workers: 4` 并行，`exec.timeout: 3600s`。
- 四个 stage 各有硬迭代上限：`stage1_max_iters: 20 / stage2 12 / stage3 12 / stage4 18`（`bfts_config.yaml:25-29`）。
- **阶段 1 的二值门**：找到任一 good node（`is_buggy=False` 且 `is_buggy_plots=False`）即完成；到上限还没有就**终止整个实验**并写「Could not find working implementation in initial stage」（`agent_manager.py:423-438`）。
- 质量门三层：跑通（`is_buggy`）、图正常（VLM 审图，`is_buggy_plots` 独立字段）、审稿（`perform_review` 默认 `num_reflections=1, num_fs_examples=1, num_reviews_ensemble=1, temperature=0.75`——比 v1 的 5 ensemble/5 reflection **更简化**）。
- 多 seed 复核只用于最终报数：`num_seeds: 3`，`_run_multi_seed_evaluation` 在阶段末对 best node 跑三次。
- 安全：**无沙箱**——`multiprocessing.Process` 直接在本机 working_dir 跑 `runfile.py`，只靠 3600s 超时；隔离手段只有「每节点独立 workspace + `copy_data: True`」。
- 回滚：journal append-only（每节点一份 summary JSON）+ 按 stage 存 checkpoint；新 stage 以 prev_best 为起点，找不到就直接终止。

**(b) AZR（Absolute-Zero-Reasoner）——改的是「题目分布」**

- 一轮 = 一个 RL step：`propose → solve → execute → reward`。三个题型轮转（deduction/abduction/induction），每题型 `train_batch_size=64`，`total_epochs=30`。
- 奖励 = **可学性**：同一模型对自出题采样 8 次，执行器判对错得 `acc`，reward = `1-acc`。acc=0（太难）和 acc=1（太简单）都得 0 —— 这是整个 RSI 圈里最聪明的奖励设计之一。
- 质量门三层：执行器（pebble 或 SandboxFusion Docker，`execute_max_timeout=10s`）+ 禁词表（logging/random/os/sys/subprocess/threading…）+ `ast_check`。
- 缓冲：`max_programs=16384`，截断策略是**保留最旧、丢弃新**（`truncate_datasets`）——防止新数据把旧分布挤掉，但也意味着最差的样本永远不会被清掉。
- 安全：唯一「沙箱选项可关」的项目（`judge_with_pexpect` vs Docker），且没有回滚（改坏了只有 checkpoint）。

**(c) Dream-RSI / NeoHorse——「做梦」与「改配比」**

- **Dream-RSI 只有论文，没有代码**（仓库 18 个文件全是 README/assets/PDF）。它的迭代是三段同步循环：在线 rollout 扩一棵树 → 整棵树并入历史 → 在**过去所有树**上做 off-policy replay（只读已揭示子树、不重跑 agent 与 evaluator）→ 用 `V = max_score − β1·N + β2·N/max(1,k)` 选新策略部署。
- 它的「不会更差」是构造性的：候选集包含 incumbent，`m* = argmax V`，所以 `V* ≥ V⁰`。**代价是它只能过拟合历史树**——没有 held-out world。
- **一个必须知道的口径差**：论文式(1)是 `V = max s_v − β1·N + β2·N/max(1,k)` 三项加权，而附录里的实际实现是 `pareto.reward = pareto.auc − λ·parallel_penalty`（`parallel_penalty` 串行≈1、满批≈1/W）。**论文公式与代码口径不一致**，引用时不要混用。
- **NeoHorse 迭代的是数据配比**：harness 记录「router 预测 / policy 决定 / 实际服务档位」三元组 → 用当前 checkpoint 在分层集上算 deficiency profile → 调下一轮训练 mixture（三段课程 + OPD 的上下文调度）→ 新 checkpoint 回灌 harness。**不改 loss、不加失败专用目标**，这是最「轻」的一种 RSI，也最容易接进现有产品。

NeoHorse 的证据（报告 Table 3）：同一训练配方下，用 harness 轨迹 vs 用公开 Toucan 数据，Avg 从 64.32 提到 70.57（+6.26）——**这是「RSI 数据闭环真的有用」最直接的一个数字**。

**三类共同点**：改动对象都不在「被测系统内部」（树/题目/数据），所以**安全性天然更高**——它们根本没有权限改评测代码。代价是「递归性」更弱：进化的是外围流程，而不是「产生流程的能力」。

---

## 4. 设计模式与反模式

读完 17 个系统的源码，能复用的模式只有 8 个，能确认会出事的反模式也是 8 个。

### 4.1 八个能抄的模式

**P1 · 单次尝试（no retry）**
DGM 每个任务只给一次提交机会，且 `num_swe_evals=1`。**一旦允许重试，测出来的就是「采样能力 × 重试次数」**，跨系统不可比。代价是分数方差大——所以它用 `eval_noise=0.1` 的容忍带补。
> 抄法：把 `k` 固定为 1 写进协议，方差靠「多代平均」而不是「同代重试」压。

**P2 · 反垄断权重**
`w = sigmoid(10×(score-0.5)) × 1/(1+children)`（DGM）、`exp(-(children/8)^3)`（HyperAgents）。没有这一项，第一个高分祖先的后代会在几代内占满档案库，多样性归零。
> 抄法：父代抽样权重里显式除以后代数；不要用 softmax 直接乘分数。

**P3 · 不可变测量面（结构化，而非口头禁止）**
HyperAgents 的 `domains/` 三重剔除（拷贝排除 + patch 过滤 + reset）、FV-RSI 的 `propose()` 只能返回 `strategy/lemmas` 两个字段、Raven 的 `IMMUTABLE_PATTERNS` + sealed test `return None`。**三者都是「结构上写不进去」，而不是「写了会报错」。**
> 抄法：先定义「候选的返回值 schema」，让评测代码根本不在可写范围内；prompt 里再说一百遍「不要改测试」都没用。

**P4 · 两条独立的测量通道（public 反馈 / hidden 判题）**
RSI-Anything：public tests 只给策略反馈，hidden tests 只在评估时判成败，且 `hidden_tests_accessed=False` 落盘。**没有这条，模型会用 public 反馈过拟合。**
> 抄法：反馈通道和判分通道必须是两套数据、两套代码路径，且都要在结果里记录「有没有看过」。

**P5 · 小批接受 + 全量复核**
GEPA：`reflection_minibatch_size=3` 上 minibatch sum 严格提升就接受，接受后再跑全 valset（记录用）。省 90% 评估成本，同时不把 minibatch 噪声带进最终结论。
> 抄法：搜索用小批，记账用全量；两者不要混在同一个数字里。

**P6 · 静态门 vs 分数门分离**
hermit 完全不看分数，只 `check_spec`（结构合法性）就 commit——因为「adapter 能不能编译/接口对不对」是二值事实，而「分数涨没涨」是带噪声的估计。**把这两类判断合成一个门，会同时得到假阳性和假阴性。**
> 抄法：`structural_ok` 与 `metric_better` 分开判断，都过才落地。

**P7 · 账本与分值分离（ledger）**
CORAL 把 `grader.py` 源码只读 symlink + stdout 明文禁改，所有「agent 说了什么」落成 `attempt.json`，daemon 在独立 worktree 里判分。prime-agent 的 `applied_edits` 逐条记录，`rollback` 靠它反演。
> 抄法：每次改动写一行 append-only 记录（谁、改了什么、评分、是否应用），回滚和归因都从这行来。

**P8 · 预算扣除（不把机器慢算成模型差）**
OpenRSI 的 `generation_exempt_time`：GPU 排队/沙箱等待从 12h 预算里扣。RSI-Anything 的 `effective_seconds` 把「策略未命中缓存 + 世界模型 + 浏览器」相加，墙钟单独报。
> 抄法：先定义「有效预算」，再把所有等待时间从分母里摘出去。

### 4.2 八个会出事的反模式

**A1 · 用 exit code 当指标**（FV-RSI 的直接批评对象）
Lean 只把 `sorry` 当 warning，Dafny 对 `assume {:axiom} false` 报 0 errors，解可以「文本逐字不变但改变含义」。**`exit0` 与 `proved` 之间隔着一层真实的假证明**：FV-RSI 审计的 2,207 份「benchmark 已接受」解里，仍有 215 份被强门拒——其中 69 份是 UNSOUND（真假），7 份 UNCLEAR，139 份 BENIGN（良性写法差异，会被误拒）。
> 症状：指标曲线漂亮，但抽检就翻车。

**A2 · 档案库只增不删**（DGM `keep_all`）
80 代之后，早期祖先仍然在抽样池里；配上 `1/(1+children)` 还不算灾难，但配上纯分数加权就是灾难。**没有任何淘汰规则的系统，等价于「永远在第一代附近采样」。**

**A3 · 零沙箱 + 自改代码**（Gödel Agent）
`exec(compile(...))` 在当前进程、`subprocess.run(shell=True)`，仅 3 条静态拦截（禁 `time.sleep`、禁改两个 LLM 方法、禁 import logging）。**它是最纯的递归自我改进，也是最危险的。** 而且只有 `acc > last_test_acc` 才 dump 源码——改坏了连痕迹都没有。

**A4 · 采纳门 = 0 容忍**
reef 的 `min_margin` 默认 **0.0**、`repeats` 默认 **1**；CORAL 的 `plateau.epsilon` 默认 **0.0**；DGM 的 `num_swe_evals` 默认 **1**。三者都是「噪声当信号」的默认值。**在真实噪声下（SWE-bench 同模型重跑标准差可达 2~3 个点），0.0 的门等于随机采纳。**

**A5 · 收敛判据缺失**
除了 openevolve（`early_stopping_patience`，且默认 None）与 Raven（`patience=10`），其余全是纯固定预算。**论文里说「收敛到 X」，代码里只有「跑了 N 代」。**

**A6 · 新旧混杂的孤儿节点**（Gödel Agent）
`__init__` 实例化的**新 self 只用于消息转发**，`last_module` 仍是旧实例，功能闭环实际没换掉——87 次「自我进化」记录的 `old_code = current_code`，是同名替换不是真进化。
> 症状：代数很多，能力不动。

**A7 · 代际预算不归一**（ShinkaEvolve 各预算档）
`num_generations` 20/50/300 与 `max_evaluation_jobs` 1/4/6 是两套刻度，跨档比较「涨了多少」没有意义。**除非像 OpenRSI 那样把「有效 12h」当唯一硬预算，否则不同项目之间的提升数字不可比。**

**A8 · 指标合成后不可归因**
OpenRSI 报 `combined_score = 0.55×valid + 0.45×medal`，FV-RSI 报同样公式，AZR 报 `train_reward` 与 `val_correctness` 两条。**加权和中任何一项变差都被另一项掩盖**，而权重没有任何出处。FV-RSI 的做法值得抄：把「弱门收、强门不收」的差集单独记为 `hacks`，冲突本身变成可观测数字。

---

## 5. 复刻配方：从 0 到能跑的最小系统

### 5.1 六步最小可行 RSI（约 800 行）

```
第 1 步 定义可判定的任务（必须能自动判对错，且判据与代码分离）
        └─ 反例：让 LLM 当裁判 —— 那是评价，不是 RSI。

第 2 步 定义「可改对象」的最小闭环（白名单 + 返回值 schema）
        └─ 起点建议：prompt + 工具描述 + 一个策略函数，共 3 个文件。
        └─ 白名单外的文件在代码里不可读（不是靠 prompt 约束）。

第 3 步 写两条通道
        反馈通道：可看全部失败信息（用于诊断）
        判分通道：hidden set，只有评估时调用，记录「是否被访问过」

第 4 步 一个 while(true)：抽样 → 诊断 → 改 → 判分 → 准入 → 记账
        时钟建议用「代」，一代 = 1 个候选 × 1 次评测（先别并行）；
        父代抽样：sigmoid(10×(s-0.5)) × 1/(1+children)

第 5 步 三道门（缺一不可）
        struct_ok（能编译/能加载/接口对）
        metric_better（严格提升 + 噪声容忍带，例如 keep_better 用 原分-0.05）
        regression_check（在固定的 10~20 个「不该变差」的实例上不倒退）

第 6 步 记账与回滚
        每代一行 JSONL：{gen, parent, diff, scores, gates, applied}
        回滚 = 从 JSONL 重放 patch（不要靠文件夹复制，80 代后磁盘会爆）
        淘汰规则：档案库容量 > N 时，按「分数 × 1/(1+children)」淘汰尾部
```

### 5.2 决策树：你要抄谁

```
你的任务能被自动判分吗？
├─ 不能 → 别做 RSI，先做 evaluator（这是 90% 的失败原因）
└─ 能 → 你想改的是什么？
    ├─ 代码库本身（要真递归）
    │   ├─ 有沙箱/可回滚 → DGM（单次尝试 + 反垄断 + 编译校验）
    │   └─ 要连「改进流程」一起改 → HyperAgents（domains 三重剔除）
    ├─ harness（prompt/skill/记忆/工具）
    │   ├─ 有会话概念（Agent 产品）→ prime-agent（turn 边界 + base prompt 冻结 + rollback）
    │   ├─ 要接现有 harness、不改它 → hermit（adapter 外挂 + 静态 spec 门）
    │   ├─ 多算法对比/插件化 → penguin-harness（skill 插件 + 快照 + 严格更高才保留）
    │   └─ 纯文本参数搜索 → GEPA（Pareto + minibatch 接受 + 全量复核）
    ├─ 实验/科研流程 → AI-Scientist v2（树搜索）或 OpenRSI（4 算子 + 沙箱 + 12h 有效预算）
    ├─ 任务策略（GUI/网页/机器人）→ RSI-Anything（世界模型预测 + public/hidden 双通道 + 双条件晋升）
    ├─ 形式化证明 → FV-RSI（五态门 + 规范冻结 + 公理闭包 + hacks 计数）
    └─ 线上产品 → reef（Serve→Observe→Learn→Commit + 灰度 + 版本库）
```

### 5.3 如果你只有一周

| 天 | 做什么 |
|---|---|
| D1 | 把你的任务变成「一个函数 + 一个 hidden 判分脚本」，跑通 50 条样本的 baseline，记录原始分与标准差 |
| D2 | 写 `while` 循环 + 父代抽样 + 单次尝试 + struct_ok 门；跑 10 代，确认档案库有增长 |
| D3 | 加诊断（把失败轨迹整段喂给改进者，而不是只给分数）；对比「有诊断 / 无诊断」两组的样本效率 |
| D4 | 加 `keep_better` 容忍带（用 D2 测出的标准差定值，通常 0.5~1σ）+ 反垄断权重；跑 30 代 |
| D5 | 加 regression set（20 条不该变差的实例）+ 回滚（JSONL 重放）；故意注入一次坏改动验证能退回 |
| D6 | 跑 A/B：固定预算下「有 RSI / 无 RSI」（全部从第 0 代重采样 vs 累积档案库），报 paired CI |
| D7 | 写清三件事：预算口径、失败样本去向、哪些结论是 1 次评测得出的（诚实标注） |

### 5.4 五个「不要」

1. **不要**在没有 baseline 标准差的情况下设阈值——你的 `> 0.0` 门不是门。
2. **不要**让改进者读 hidden test。哪怕只是「读一下」，结果就不再可比。
3. **不要**用加权和掩盖冲突指标。宁可报两列，也不要报一个 `combined_score`。
4. **不要**相信「代数多 = 涨得多」。Gödel Agent 的 87 次进化里有相当比例是同名替换。
5. **不要**把「模型换了」的收益算进 RSI 框架——OpenRSI 的 2×2 交换就是为了防止这件事。

---

## 附录 A · 一页速查：谁在哪一项上是空的

| 项目 | 时钟 | 触发 | 诊断 | 质量门 | 收敛 | 沙箱 | 回滚 | 最弱的一环 |
|---|---|---|---|---|---|---|---|---|
| DGM | 代 | 代结束 | 有（o1） | 执行+全量门 | ✗ | docker | git 重放 | 无禁改评测、archive 只增 |
| HyperAgents | 代 | 代结束 | 有（meta） | 执行 | ✗ | 共享 | git | 元层改动无静态校验 |
| Gödel Agent | 代 | 代结束 | 无 | acc 比较 | ✗ | **无** | 仅改进时 dump | 零隔离、孤儿节点 |
| CORAL | 事件 | agent 宣告 | 有（grader 反馈） | 私有 grader | plateau 默认0 | worktree | git | 阈值 0 |
| SICA | 代 | 代结束 | 有 | 18 题固定 | 95% CI | docker | copytree | 题太少 |
| prime-agent | turn | turn 结束+冷却 | 有（planner） | 结构化校验 | ✗ | 无 | **补偿事务** | 无 benchmark |
| reef | 事件 | scored report | 有（judge） | 单次阈值 | ✗ | 隔离 | 版本库+灰度 | 门 0.0 |
| Raven | 轮 | CLI 显式 | 有 | **配对 z≥2** | patience 10 | 密封 | git child | 评测面锁得最死 |
| penguin | 轮 | 人工/Skill | 有 | 严格更高+85 分 | ✗ | 打包 | 快照 | 算法不在仓内 |
| hermit | step | 每 step | 有 | **静态 spec** | ✗ | 隔离 | git tree | 不度量效果 |
| gear | 轮 | 显式 | 有（OPRO prompt） | 严格更优 | ✗ | 无 | 保留 anchor | 预算极小 |
| GEPA | 预算 | 每次调用 | 有（反思） | Pareto | ✗ | 无 | 不落地 | 无系统层 |
| OpenRSI | 代 | 代结束 | 有（debug 10 层） | 沙箱+岛均值 | ✗ | 分布式沙箱 | 不采纳 | 阈值众多 |
| RSI-Anything | 代 | 反馈轮 | 有（世界模型） | 双条件+hidden | ✗ | 无容器 | checkpoint 链 | 本地 subprocess |
| AZR | RL step | 立即 | 无（自出题） | 执行器+8 采样 | ✗ | pebble/Docker | buffer 截断 | 丢弃新程序 |
| FV-RSI | 代 | 代结束 | 有（失败摘要） | **形式化五态门** | ✗ | 编译器 | archive | 无 |
| AI-Scientist v2 | 实验 | 树节点 | 有 | 跑通+审图+审稿 | **树搜索** | **无沙箱** | journal+checkpoint | 审稿单次、无内存/网络限制 |
| Dream-RSI | 在线轮 | 回合结束 | 有（文件系统即状态） | replay 分数 | ✗ | 文件白名单 | 部署前选择 | 只在历史树上评估 |
| NeoHorse | 训练轮 | checkpoint 回流 | 有（6 维语义评测） | 去污染+分层缺口 | ✗ | harness 侧 | 未给 | 仓库无训练代码 |

## 附录 B · 原始证据在哪

- 逐项目 13 问原文（含 file:line 与代码短引用）：`code-rsi.md`(5 项目) / `harness-rsi.md`(7 项目) / `sci-rsi.md`(8 项目)
- 本文每个数字都能在这三份里找到出处；例外是 **Dream-RSI（仓库零代码）与 NeoHorse（只有推理代码）**，这两项引用的是「论文:行号」，文内已单独标注。
- 源码在 `/tmp/src/<owner>_<repo>`，可用 `grep -n` 复核。