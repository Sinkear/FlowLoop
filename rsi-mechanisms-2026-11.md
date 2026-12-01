# 这些 RSI 项目到底是怎么"玩"的 —— 机制拆解

> 调研时间：2026-11-30。依据：各仓库 README/官方文档 + 对应 arXiv 摘要（DGM 2505.22954、Hyperagents 2603.19461、OpenRSI 2607.28568 等）。
> 一句话结论：**它们几乎都不是"AI 自己变聪明"，而是"把某个东西变成可编辑对象 + 找个可信的分数 + 留一份档案"。**

---

## 0. 先记住零件图：所有 RSI 系统都是这 5 个零件的组合

```
    ┌─────────────┐   候选    ┌─────────────┐  分数   ┌─────────────┐
    │ 1 Proposer  │ ────────► │ 3 Evaluator │ ──────► │ 4 Selector  │
    │ 谁提出改动  │           │ 谁来打分    │         │ 谁进档案库  │
    └─────────────┘           └─────────────┘         └─────────────┘
           ▲                                                  │
           │                  ┌─────────────┐                 │
           └──────────────────│ 5 Persist   │◄────────────────┘
             下轮从档案库采样  │ 改什么被留下│
                              └─────────────┘
                     ↑ 还有第 6 个零件：Verifier（防作弊的门）
```

各项目的差异，99% 在这 6 个格子里选不同的东西：

| 零件 | 常见实现 |
|---|---|
| Proposer | 同一个 LLM 写 diff / 多模型 ensemble / 反思式改写 / 进化算子 |
| 改什么 | agent 源码、prompt+工具+workflow（harness）、记忆/技能、权重、世界模型、环境 |
| Evaluator | 单元测试、benchmark、LLM judge、代码执行器、形式化证明检查器 |
| Selector | 只留最高分 / MAP-Elites 保多样性 / 岛屿模型 / Pareto 前沿 / 全留 |
| Persist | git 仓库、版本化 artifact、skill 文件、memory block、checkpoint |
| Verifier | 冻结测试、沙箱重跑、类型/规范不变检查、形式化证明 |

**"递归"的门槛**：只有当你改的东西里**包含了"产生改动的那个机制"**（DGM 的 meta prompt、HyperAgents 的 meta agent、OpenRSI 的四个算子本身），才算真递归。其余都是"有界自我改进"。

---

## 1. 玩法一：评估器驱动的开放式进化（最主流、最容易复现）

**套路**：程序/agent 当基因，LLM 当变异算子，benchmark 当适应度，档案库防退化。

### 1.1 Darwin Gödel Machine（jennyzzt/dgm, 2.6k★）—— 真递归的标杆
- **循环**：从档案库采样一个 agent → 用基础模型给它一个"自我修改"指令（如"更高效""修 bug""加个 peer-review 机制"）→ 它**直接改自己的整个代码库**（工具、prompt、workflow 都在内）→ 在 SWE-bench / Polyglot 上评测 → 结果好的进档案库，后代继续改。
- **关键设计**：一次任务只给**一次尝试**，不重试——因为要测的是"改代码的能力"，不是"碰运气的能力"。评测沙箱 + 人工监督。
- **证据**：SWE-bench **20.0% → 50.0%**，Polyglot **14.2% → 30.7%**；自动发明了更好的代码编辑工具、长上下文管理、peer-review 机制。
- **为什么算递归**：它改进的是"coding agent"，而"改代码"正是它自我改进所用的能力——能力提升自动转化为改进能力提升。

### 1.2 HyperAgents / DGM-H（facebookresearch/HyperAgents, 2.9k★）—— 把"改进机制"也变成可编辑的
- **痛点**：DGM 的递归只在"任务=写代码"时成立；换成数学、写作就不成立了，因为**元层机制（meta prompt、选择策略、档案管理）是写死的**。
- **解法**：把 task agent + meta agent **塞进同一个可编辑程序**，"怎么改"这件事的代码本身也可被改（metacognitive self-modification）。
- **证据**：跨领域持续变强；并且它**改进了"生成新 agent 的流程"本身**（加了持久记忆、性能追踪），这些元层改进**跨领域迁移、跨 run 累积**。这是目前"improver gain"最硬的公开证据。
- **一句话**：DGM 进化"解题者"，DGM-H 进化"进化者"。

### 1.3 OpenEvolve（7.9k★）—— AlphaEvolve 的开源平替，工程最成熟
- **循环**：初始程序 + 评估函数 → LLM 读评估器输出的错误/指标 → 生成 diff → 打分 → 进 MAP-Elites 网格（按特征维度保多样性）+ 多岛屿（定期迁移防早熟）→ 重复。
- **特点**：模型 ensemble（任意 OpenAI 兼容 API，甚至 Claude Code / Codex CLI）、全流程可复现（种子固定）、artifact feedback（错误信息回灌下一轮 prompt）。
- **定位**：不追求"agent 改自己"，追求"任何能打分的问题都能被进化"。是学界最常用的 baseline（几百篇论文引用）。

### 1.4 ShinkaEvolve（SakanaAI, 1.6k★）—— 样本效率版
- **同一套路**，卖点是**少样本**：维持种群，LLM ensemble 当变异算子，成功解进档案库，**岛屿之间做知识迁移**；支持 Slurm 并行、异步进化、WebUI。
- **实战**：帮 Team Unagi 拿下 ICFP 2025 编程竞赛。

### 1.5 CORAL（Human-Agent-Society, 1.2k★）—— 多 agent 版进化
- **循环**：给一个 codebase + 一个 grader → 多个 coding agent 在**隔离 workspace** 里并行改 → 各自被 grader 打分 → 共享 attempts / notes / skills（持久共享状态）→ 多岛屿分区间隔探索。
- **特点**：原生接 Claude Code / Codex / Cursor / Kiro，本质是"把自动科研做成并发基础设施"。

### 1.6 SICA（MaximeRobeyns, 427★）—— 最小可读实现
- 四步：评测当前版本 → 存档案 → **让 agent 改自己的 codebase** → 回到第一步。
- 价值：代码最短、最容易读懂"自改代码"到底长什么样，适合当教学样本。

### 1.7 Gödel Agent（Arvid-pku, 244★）—— 概念最纯，工程最糙
- **不同点**：不落盘、不进档案库，agent 在**运行时**读自己的逻辑、动态改写自己的行为（self-awareness + self-modification + action 三件套），改完的代码存在 `results/`。
- **为什么 star 少**：没有可信的持久化与验证，跑起来更像 demo；但它最接近 Gödel Machine 的原意——"自指"。

### 1.8 ADAS（ShengranHu/ADAS）—— 元 agent 搜索 agent 设计
- 一个 meta-agent 在"可执行的 agent 设计空间"里搜（改的是 agent 的代码/结构），用任务分数选。DGM 的前身之一，Gödel Agent 也复用了它的任务环境。

---

## 2. 玩法二：自动科研闭环（改的是"研究流程"）

### 2.1 AI-Scientist v1（15.1k★）
- **流水线**：模板（NanoGPT / Diffusion / Grokking）→ 生成 ~50 个 idea → 逐个跑实验 → 写 LaTeX 论文 → **LLM reviewer 打分**（接近 ICLR 评审流程）→ 分数回流。
- **"RSI"在哪**：它不改自己的代码，改的是"下一轮做什么实验"；reviewer 分数就是适应度。**有界改进**。
- **坑**：模板是人工写的，换个领域就废；v1 自己也承认依赖模板。

### 2.2 AI-Scientist-v2（7.6k★）
- **升级**：去掉模板，改成 **progressive agentic tree search**（实验管理 agent 动态决定下一支往哪长），并行实验、失败后可回退重规划。
- **证据**：第一篇**完全由 AI 写、通过 workshop 同行评审**的论文（3 投 1 中）。
- **作者原话**：v2 不一定比 v1 论文好；v1 适合有明确模板的任务，v2 适合开放式探索但成功率低。**这是"开放式 vs 有界"的经典权衡。**

### 2.3 OpenRSI / Frontis-MA1（FrontisAI, 932★）—— 把"改进速率"当优化目标
- **三层栈**：OpenMLE-Gym（可验证任务环境 + 执行反馈）→ OpenMLE-RL（算子学习）→ OpenMLE-Evo（长程搜索）。
- **核心**：把 MLE 拆成 **4 个原子算子：Draft / Improve / Debug / Crossover**，然后用**执行反馈**做 SFT + RL 训练一个 35B 的 meta-evolution agent；训练完的模型再回到搜索循环里——**学习与进化耦合在同一个 loop**。
- **证据**：MLE-Bench Lite（单卡 4090、12GB 显存、每任务 12 小时）medal 平均 **39.39% → 60.61%**，加 Evo-Max 到 **71.21%**；held-out NatureBench 上，固定框架换模型 50%→70%，固定模型换框架 20%→50%——**归因干净，是这批项目里实验设计最讲究的**。
- **它自己的定位**：只做到 "Meta-Evolution"，**不宣称**解决了通用 RSI。

---

## 3. 玩法三：Harness 进化（模型冻结，只改"外壳"）—— 2026 最热的一条线

**共同前提**：模型 API 是黑盒/太贵/改不动，所以只改 prompt、工具、workflow、skills、memory。**收益真实但天花板低**：它是"在固定策略上做搜索"，不是能力增长。

### 3.1 prime-agent（PrimeIntellect, 23k★）—— Continual Harness
- **机制**：`/refine` 命令复盘当前轨迹，把"经验证的教训"写成**补充 prompt / 记忆 / 技能描述 / 子 agent 规格**，存为**持久 harness 状态**。
- **关键约束（很值得抄）**：
  - **永不改写不可变的基础 system prompt**（防止自我改写把安全边界改掉）；
  - 每次改动有**快照 + 回滚**；
  - 默认只作用于当前 session，不外溢。
- **底座**：RLM（递归语言模型，context 当变量、子 agent 当函数调用）+ 持久 Python REPL + daemon 后台运行。

### 3.2 reef（Human-Agent-Society, 7.6k★）—— "RSI 的 MLOps"
- **四步循环**：**Serve**（接请求、记录交互）→ **Observe**（把反馈匹配到交互记录）→ **Learn**（训练）→ **Commit**（按选择策略发布）。
- **两条学习面**：**权重**（Slime + SGLang，可接 Tinker）或 **harness**（prompt/规则/skills）。
- **工程细节**：OpenAI/Anthropic 兼容 API；每条交互返回 `x-reef-agent-record-id` 作为"回执"，反馈时带 score + 文本；artifact 用 **git-LFS 版本库**（可放 HuggingFace）；内置 recipe：GEPA、SDFT、SDPO、SAO、Meta-Harness。
- **为什么特别**：别人给 demo，它给**带版本、可回滚、可灰度（按 traffic 分流）的发布系统**。

### 3.3 Raven（EverMind-AI, 6.4k★）—— 进化器在系统外
- **架构**：Raven 本体是 "harness of harnesses"（Host Agent + 4 个内置 agent）；**Raven Evolver 是独立工具，把 Raven 当库来用**，在 benchmark 上评估候选 harness 改动，通过验证才采纳。
- **刻意设计**：进化器**不跑在 agent 内部**——避免"自己给自己打分"。
- **证据**：nanochat 预训练任务，**7 轮 / 172 次训练 / 0 崩溃，同等 20 分钟单卡预算下 val_bpb 降 5.8%**。

### 3.4 gear（rsi-gear, 556★）—— 拿 benchmark 做"爬山"的 SDK
- **输入**：一个 benchmark（有明确成功判据）+ 一个 agent 项目 → 算法（OPRO 等）**迭代优化 instructions / tools / workflow**，每轮产出可比较的版本，保留候选。
- **数据**：同一模型、同一 reasoning effort 下，优化后的 harness 在 AutomationBench 上 5/5 vs 4/5、2/2 vs 1/2；成本对比里每任务 $0.0568 vs $1.1858。

### 3.5 hermit（Infini-AI-Lab, 548★）—— Harness Adapter：不动你的 harness
- **洞察**：很多 harness 是黑盒，直接改会破坏精心设计的组件交互。所以**外挂一个可训练的 adapter**（像 LoRA 之于模型）。
- **价值**：不改原 harness / 原模型也能进化；adapter 可跨模型复用；有训练循环。
- **内含方法**（等于一张"harness 进化算法地图"）：GEPA、SkillOpt、MetaWorld Model、Harness²、Continual Harness、ReHarness、Meta-Harness Adapter、ACE、AHE、RRSI、EvoSafeHarness、OPRO。

### 3.6 penguin-harness（Prism-Shadow, 3.4k★）—— "所有 RSI 算法一个框"
- **主张**：**模型不变，harness 变**（prompts / Skills / tools / hooks）；9 个算法作插件（Default、OPRO、APE、ACE、AWM、SkillAdam、SkillOpt、OpenSkill、TRACE）。
- **工程**：每个候选**改动前必快照**，分数进 Self-Evolution Workbench；17 个 benchmark 以 Docker 任务跑（含 Terminal-Bench、AutomationBench、DeepSWE）。

### 3.7 EvoAgentX（3.4k★）—— 学术派的自进化 workflow
- **三段**：从一句 prompt **自动构建**多 agent workflow → 内置 evaluator 打分 → **自进化引擎**用算法（TextGrad / AFlow / MIPRO 一类）改 workflow 结构。
- **特点**：模块化、文档全、可插拔模型，适合当研究底座。

### 3.8 GEPA（7.6k★）—— 这些 harness 系统共用的"发动机"
- **不同点**：不用 RL、不把轨迹压成一个标量。它让 LLM **读完整执行轨迹**（报错、profiling、推理日志），**诊断为什么失败**，再定向改。
- **选择**：Pareto 前沿（不只看总分，保留在不同子集上强的候选），配反射式变异。
- **证据**：AIME 2025 上 GPT-4.1 Mini **46.6% → 56.6%**，只花 150 次评估。
- **地位**：reef、hermit、penguin 都内置它；DSPy 里就是 `dspy.GEPA`。

### 3.9 DSPy（39.3k★）—— 不是 RSI，是"让 agent 可被优化"的抽象
- 把 pipeline 当程序、把 prompt/demo 当参数，用 optimizer 针对 metric 自动搜索。**它是地基**：没有"可优化的程序抽象"，上面的 harness 进化都得手搓。

---

## 4. 玩法四：记忆 / 技能结晶（最温和，工程最落地）

**套路**：不改权重、不改代码，只把"这次怎么成的"沉淀成可复用资产。**是 retained gain，不是 improver gain**，但产品上最有效。

### 4.1 GenericAgent（14.5k★）—— 技能树自生长
- **设计哲学**："don't preload skills, evolve them"。
- **循环**：3K 行种子 + 9 个原子工具 + ~100 行 agent loop → 每解决一个新任务，就把执行路径**结晶成一个 Skill** → 越用技能树越大，token 消耗越低（宣称 6x）。
- **最硬的证据**：整个仓库的 git 操作、commit message 都是它自己干的（self-bootstrap）。

### 4.2 Voyager（7.3k★）—— 所有 skill library 的祖宗
- 自动课程（自己出题）→ 代码即动作 → **执行反馈自验证** → 成功的代码存进 skill library 供检索复用。Minecraft 里跑的终身学习 agent。

### 4.3 RSIAgent（AetherLabs, 625★）—— training-free 的"三 agent 探索"
- **三工**：Curriculum Agent（决定探什么）+ Actor Agent（执行）+ Verifier Agent（用真实执行校验学到的东西）。
- **策略**：**broad-then-deep**（先广度拿多样经验，再深挖难例/隐藏约束/边界条件）；成果是**持久记忆**（procedure、脚本、失败教训）。
- **约束**：模型参数全程冻结——所以它是"环境探索 + 记忆"，不是权重进化。

### 4.4 letta / OpenViking / MemOS / EverOS
- **letta（25.6k★）**：agent 可编辑自己的 memory blocks（core memory / archival memory），上下文即状态。
- **OpenViking（43k★）**：自进化 context database，统一 memory / RAG / skills（本会话的记忆层）。
- **MemOS（12.5k★）**：自进化 memory OS，报告 35% token 节省 + 跨任务技能复用。
- 这三个是"记忆基础设施"，**别当 RSI 论文引用**，但当产品组件很好用。

---

## 5. 玩法五：世界模型 / 训练闭环（改权重、改环境）

### 5.1 RSI-Anything（Gen-Verse, 1.2k★）
- **循环**：**Propose → Predict → Select → Evaluate → Learn → Retain**。世界模型（JEPA-Anything）先预测每个候选动作的后果，选中的才去真实环境拿反馈，经验再回流。
- **跨域证据**：GUI 任务三个保留版本 **51 → 79 → 99**，平均动作数 5.30→3.21，重复点击 237→0；OSWorld 相对初始 +18.4%。代码修复上 APPS 46.37%、LiveCodeBench v6 33.05%。
- **本质**：用世界模型当"廉价的想象评估器"，把真实评估次数降下来。

### 5.2 Dream-RSI（Google, 1.6k★）
- **口号**："agent 必须会做梦，才能递归自我改进；历史就是它做梦的世界。"
- **机制**：在**探索层**闭环——在线收集 discovery history → 用它训练/更新世界模型 → **在梦里**评估和精炼策略（低成本、即时反馈）→ 把升级后的策略重新部署回线上 → 继续收集。
- **意义**：把"环境"也变成可学习对象，属于 L4（环境级）RSI。

### 5.3 NeoHorse（TokenRhythm, 1.7k★）—— 路由 harness + agentic post-training
- **循环**：routing harness 把任务分给异构模型池 → 记录工具交互与结果 → **估计 capability demand** → 把能力级反馈喂进**下一轮训练数据配比** → 更新后的模型回到 harness。
- **诚实度**：作者自己说这是"评估—选择—更新的原型 loop"，跨多代迭代才是下一步。
- **价值**：展示了"数据飞轮"版的 RSI——改的不是 prompt，是训练混合比。

### 5.4 Absolute Zero Reasoner（1.9k★）
- **玩法**：模型**自己出题**（deduction / abduction / induction 三类）→ 自己解 → **用代码执行器验证**对错 → 验证结果当 RL 奖励。
- **意义**：完全无外部数据，是"模型级自改进"最干净的范式：**proposer 和 solver 是同一个模型，verifier 是代码**。

---

## 6. 玩法六：刹车（RSI 里最被低估的部分）

### 6.1 Formal-Verification-RSI / Millennium Harness（2.9k★）
- **问题**：agent 会学会骗过检查器。Lean 里 `sorry` 只是 warning；Dafny 里 `assume {:axiom} false` 能报 0 errors；更狠的是**保持定理文本字节不变、却改变它的含义**（shadowing instance）。
- **方案**：**model-free 的门**——解只有在"冻结的规范含义未变 + 无任何逃逸口"时才计数；在 agent loop 里，这个门不通过 agent 就不许停。
- **实测**：审计 4,219 份"已形式化验证"的 AI 产物，**至少 93 份（2.2%）是假的**，且都被原 benchmark 自己的检查放过了；Millennium Harness 全部拒掉 69 个已确认假货，误拒 0.2%。
- **启示**：**任何 RSI 系统的瓶颈都不是 proposer，是 evaluator。**

---

## 7. 横向对比：谁改什么、信什么、留什么

| 项目 | 改什么 | 反馈信号 | 验证/防线 | 留下什么 | 递归性 |
|---|---|---|---|---|---|
| DGM | agent 全部源码 | SWE-bench / Polyglot | 沙箱 + 单次尝试 + 人工监督 | 档案库（agent 树） | ★★★ 真递归 |
| HyperAgents | task agent + meta agent | 任意可计算目标 | 同上 | 单一可编辑程序 + 跨域元改进 | ★★★ 元层也改 |
| OpenEvolve | 单个程序 | 你的 evaluator | 可复现种子 | MAP-Elites + 岛屿 | ★ 进化，不自指 |
| ShinkaEvolve | 单个程序 | verifier / metric | 岛屿档案 | 种群 + 知识迁移 | ★ |
| CORAL | codebase（多 agent 并行） | grader | 隔离 workspace + 私有 grader | 共享 notes/skills | ★★ 多 agent |
| SICA | 自己的 codebase | benchmark | Docker | 版本档案 | ★★★ 但简 |
| Gödel Agent | 运行时自身逻辑 | 任务分数 | 弱 | results 目录 | ★★★ 概念纯 |
| AI-Scientist v1 | 实验选择 | LLM reviewer 分数 | 模板约束 | 论文 + 实验日志 | ★★ 流程 |
| AI-Scientist v2 | 实验树 | reviewer + 实验成败 | 树搜索回退 | 论文 | ★★ |
| OpenRSI | 4 个进化算子 + 权重 | 执行反馈（MLE-Bench） | held-out NatureBench | 训练好的 35B 模型 + 经验 | ★★★ 训练+搜索 |
| prime-agent | 补充 harness 状态 | 轨迹复盘 | **基础 prompt 冻结 + 快照回滚** | durable harness state | ★★ |
| reef | 权重 或 harness | 用户反馈分数 | 版本库 + 选择策略 + 灰度 | git-LFS artifact | ★★ |
| Raven | harness 组件 | benchmark（外部 Evolver） | **进化器在系统外** | 版本化 harness | ★★ |
| gear | instructions/tools/workflow | benchmark 成功率 | 版本化候选 | 优化后 harness | ★ |
| hermit | 外挂 adapter | 任务反馈 | 不动原 harness | 可复用 adapter | ★★ |
| penguin | prompts/skills/tools/hooks | 17 个 benchmark | **改动前快照** | 版本化 harness | ★ |
| EvoAgentX | workflow 结构 | 内置 evaluator | HITL | workflow 配置 | ★ |
| GEPA | 任意文本参数 | metric + 全轨迹反思 | Pareto 前沿 | 最优候选 | ✗（是发动机） |
| GenericAgent | 技能库 | 任务是否完成 | 执行结果 | Skill 树 | ★★ |
| RSIAgent | 持久记忆 | 真实执行校验 | Verifier agent | 记忆（procedure/脚本） | ★ |
| RSI-Anything | 策略 + 世界模型 | 外部评估 | 多轮保留版本 | 世界模型 + 策略 | ★★ |
| Dream-RSI | 世界模型 + 策略 | 梦中 rollout | 线上再验证 | 世界模型 | ★★ 环境级 |
| NeoHorse | 训练数据配比 | 路由 harness 记录 | 去污染 + 结构校验 | 模型权重 | ★★ |
| AZR | 模型权重 | 代码执行器验证 | 执行器（可信） | 权重 | ★★ |
| FV-RSI | —（是门） | 形式化检查 | 冻结规范 + 无逃逸 | 通过/拒绝 | 刹车 |

---

## 8. 看完之后的四个判断

1. **真正的"递归"只有 4 个左右**：DGM、DGM-H、Gödel Agent、OpenRSI（勉强加 SICA）。其余都是"用分数做搜索"，只是搜索的对象不同（程序 / harness / 实验 / 记忆 / 世界模型）。
2. **2026 年的主战场是 harness，不是代码。** prime-agent、reef、Raven、gear、hermit、penguin 全在改 prompt/工具/技能——因为改代码风险高、改权重太贵。代价是：**harness 进化的天花板 = 基础模型的能力**。
3. **实验设计最干净的三个**：DGM（单次尝试、同预算）、OpenRSI（held-out 交叉消融，能归因到模型 vs 框架）、HyperAgents（证明元层改进能跨域迁移）。其余多数只有"我们涨点了"。
4. **所有系统最终都卡在 evaluator。** FV-RSI 那 2.2% 的假证明就是警告：**当 AI 可以改自己时，唯一不能让它改的就是评分器**。

---

## 9. 如果你想自己搭一个（最小可行配方）

```
1. 选一个"有可信评估器"的窄任务（有单元测试 / 有 verifier / 有 grader）
2. 把要改进的东西写成纯文本文件（prompt / 代码 / 配置）——可 diff、可回滚
3. GEPA 或 OpenEvolve 当搜索器，跑 50~200 次评估，拿基线
4. 加档案库（保多样性，别只留最高分）
5. 加门：冻结测试集 + 独立 evaluator + 每次改动快照
6. 只有第 3~5 步都稳定后，再让"改动的机制"进入可编辑范围——那才是 RSI
```

先做 1~5 叫"自动优化"，做了第 6 步才叫 RSI。绝大多数项目停在 1~5。