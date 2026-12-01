# RSI（Recursive Self-Improvement）项目图谱 · GitHub 高星清单

> 数据采集时间：2026-11-30 约 10:47（Asia/Shanghai），star 数取自 GitHub API / 仓库页，会随时间变化。
> 说明：star 数高 ≠ RSI 做得好。本清单按「改进对象」分类，并在最后给出判据。

## 0. 先厘清：RSI 到底在改进什么

业界（参考 `lobehub/awesome-rsi` 的分类）把自我改进分成四层，递归性递减：

| 层级 | 改进对象 | 典型项目 | 是否"真递归" |
|---|---|---|---|
| L1 模型级 | 权重 / 训练数据 | Absolute Zero、SEAL、NeoHorse | 部分（改进机制本身很少被改） |
| L2 Harness 级 | prompt、工具、工作流、memory、技能 | reef、Raven、EvoAgentX、GEPA | 多数是"有界自我改进" |
| L3 代码级 | agent 自身源码 | DGM、HyperAgents、Gödel Agent、SICA | 最接近经典 RSI |
| L4 环境级 | 任务/环境生成器 | POET、Dream-RSI、RSI-Anything | 少，但最"开放" |

判据三级（awesome-rsi 提法，很实用）：
- **Task gain**：这一轮任务变好了（可能只是 prompt 碰巧）。
- **Retained gain**：改动被持久化（权重/记忆/技能/代码），后续任务独立受益。
- **Improver gain**：改进机制本身变强了（受控、同预算对比）。**只有第三级才叫 RSI。**

---

## 1. 先读这一个（元清单）

| 项目 | Stars | 说明 |
|---|---|---|
| [lobehub/awesome-rsi](https://github.com/lobehub/awesome-rsi) | ~1.1k | 2026 年最完整的 RSI 研究地图：模型级 / harness 级 / 自验证 / 具身 / benchmark / safety 全覆盖，且明确区分上面三级证据。**建议先花 20 分钟读它的分类和 "Evidence of self-improvement" 一节**，再去看具体项目，能省掉大量营销噪音。 |

---

## 2. 第一梯队：真能跑、有可复现证据

| 项目 | Stars | 路线 | 为什么值得看 |
|---|---|---|---|
| [SakanaAI/AI-Scientist](https://github.com/SakanaAI/AI-Scientist) | ~15.1k | 自动科研（L3 外围） | 端到端"提想法→跑实验→写论文"，开源实现最完整的一个；是这类系统的公共基线。 |
| [SakanaAI/AI-Scientist-v2](https://github.com/SakanaAI/AI-Scientist-v2) | ~7.6k | 自动科研 + agentic tree search | v2 的产出曾通过 workshop 同行评审（3 篇投稿 1 篇中），是目前"自动化产生可评审科研成果"最强的公开证据。 |
| [algorithmicsuperintelligence/openevolve](https://github.com/algorithmicsuperintelligence/openevolve) | ~7.9k | 进化式程序搜索 | AlphaEvolve 的开源平替，最容易上手、最容易改成自己的任务；想体验"LLM + 评估器 + 进化"闭环从这开始。 |
| [jennyzzt/dgm](https://github.com/jennyzzt/dgm) | ~2.6k | 自改代码（L3） | Darwin Gödel Machine 官方实现：agent 改自己的代码 → 跑 benchmark → 进档案库 → 后代继续改。论文报告 SWE-bench 约 20% → 约 50%。**RSI 方向最有名的"真自改"开源实现。** |
| [facebookresearch/HyperAgents](https://github.com/facebookresearch/HyperAgents) | ~2.9k | 自指 meta-agent | 一个可编辑的 meta-agent 同时改进"自己"和"任务 agent"，对任意可计算目标做优化；比 DGM 更彻底的自指结构。 |
| [PrimeIntellect-ai/prime-agent](https://github.com/PrimeIntellect-ai/prime-agent) | ~23k | 自改进 RLM coding agent | 2026 年增长最猛的 coding RSI agent，主打长程自主 + 自我改进；工程质量高（Rust），适合当产品底座。 |
| [Human-Agent-Society/reef](https://github.com/Human-Agent-Society/reef) | ~7.6k | 持续学习 serving infra | 把 agent 交互 + 反馈落成权重/harness 更新，并以版本化 artifact 发布——**"RSI 的 MLOps"**，少见的真基础设施而非 demo。 |
| [gepa-ai/gepa](https://github.com/gepa-ai/gepa) | ~7.6k | 反思式 prompt/程序优化 | 用"反思 + 帕累托进化"代替 RL 来优化 prompt/代码，成本低、效果好，是当前 harness 自进化最常用的优化器（已并入 DSPy）。 |
| [stanfordnlp/dspy](https://github.com/stanfordnlp/dspy) | ~39.3k | 可编程 pipeline + 自动优化 | 严格说是"自动优化"不是 RSI，但它是把"agent 程序"变成"可被优化对象"的最成熟抽象，harness 自进化基本绕不开。 |

---

## 3. 第二梯队：harness / 记忆 / 技能进化（工程上最落地）

> 这类常被宣传成 "self-evolving"，本质多是 **retained gain**（经验累积），不是 improver gain。做产品可以，做研究要看清。

| 项目 | Stars | 说明 |
|---|---|---|
| [letta-ai/letta](https://github.com/letta-ai/letta) | ~25.6k | 有状态 agent 平台，agent 可自编辑 memory blocks；记忆层最成熟、生态最大。 |
| [letta-ai/letta-code](https://github.com/letta-ai/letta-code) | ~3.9k | 记忆优先的 coding agent harness，长寿命 agent 重写上下文、从经验里学长技能。 |
| [volcengine/OpenViking](https://github.com/volcengine/OpenViking) | ~43k | 自进化 context database，统一 memory / RAG / skills；工业级实现（本会话的记忆层就是它）。 |
| [lsdefine/GenericAgent](https://github.com/lsdefine/GenericAgent) | ~14.5k | "3.3K 行种子 → 自生长技能树"，token 消耗降 6 倍的公开数据，思路很像 Voyager 的 skill library。 |
| [EverMind-AI/EverOS](https://github.com/EverMind-AI/EverOS) | ~14.0k | 本地优先、Markdown 原生的跨应用记忆层。 |
| [MemTensor/MemOS](https://github.com/MemTensor/MemOS) | ~12.5k | 自进化 memory OS，报告 35% token 节省 + 跨任务技能复用。 |
| [EverMind-AI/Raven](https://github.com/EverMind-AI/Raven) | ~6.4k | 多 agent harness，把 agent loop 拆成 Memory/Planning/Capability/Action 四个策略模块，由 Curator 改写、验证后安装——设计上是认真做 RSI 的。 |
| [ANative-Lab/EvoAgentX](https://github.com/ANative-Lab/EvoAgentX) | ~3.4k | 自动构建/评估/优化 agentic workflow，学术味最浓、文档最全的一个。 |
| [aiwaves-cn/agents](https://github.com/aiwaves-cn/agents) | ~6.0k | 数据驱动的自进化 agent 框架（较早期，2024），概念清晰可当教材。 |
| [AMAP-ML/SkillClaw](https://github.com/AMAP-ML/SkillClaw) | ~2.8k | 技能集体进化（agentic evolver），高德系出品。 |

---

## 4. 第三梯队：更激进 / 更前沿（值得关注，但证据强弱不一）

| 项目 | Stars | 路线 | 备注 |
|---|---|---|---|
| [Prism-Shadow/penguin-harness](https://github.com/Prism-Shadow/penguin-harness) | ~3.4k | 统一 RSI 平台 | 定位"稳定可用的 RSI 平台"，工程导向。 |
| [PhyAgentOS/PhyAgentOS-core](https://github.com/PhyAgentOS/PhyAgentOS-core) | ~3.0k | 具身 RSI OS | 把 RSI 搬到物理 agent，概念新，成熟度待观察。 |
| [Gen-Verse/RSI-Anything](https://github.com/Gen-Verse/RSI-Anything) | ~1.2k | 世界模型驱动的 RSI | "用世界模型解锁 RSI"，2026 新路线。 |
| [FrontisAI/OpenRSI](https://github.com/FrontisAI/OpenRSI) | ~932 | 可执行/可度量的 AI4AI | 主打 measurable & reproducible，配套 OpenMLE。 |
| [rsi-gear/gear](https://github.com/rsi-gear/gear) | ~556 | harness 演化工具箱 | 用执行轨迹 + benchmark 反馈优化 prompt/tools/workflow，保留版本化候选。 |
| [Infini-AI-Lab/hermit](https://github.com/Infini-AI-Lab/hermit) | ~548 | harness adapter 演化 | 持续学习 + RSI 的 adapter 方案。 |
| [AetherLabsAI/RSIAgent](https://github.com/AetherLabsAI/RSIAgent) | ~625 | training-free 多 agent RSI | "广度优先再深度探索"的新环境自适应。 |
| [TokenRhythm/NeoHorse](https://github.com/TokenRhythm/NeoHorse) | ~1.7k | agentic post-training | 用 routing harness 做 RSI 式后训练。 |
| [zhengkid/Dream-RSI](https://github.com/zhengkid/Dream-RSI) | ~1.6k | 进化世界模型 | "通过进化世界实现 RSI"。 |
| [sahibzada-allahyar/Formal-Verification-RSI](https://github.com/sahibzada-allahyar/Formal-Verification-RSI) | ~2.9k | 形式化验证 + RSI | Lean4/Dafny 证明检查器，专门抓"AI 假证明 / reward hacking"——**这领域最大的坑就在这**。 |
| [Human-Agent-Society/CORAL](https://github.com/Human-Agent-Society/CORAL) | ~1.2k | 多 coding agent 自动科研 | 带评分、共享知识、多 agent 并行，可跑 Claude Code/Codex。 |
| [Arvid-pku/Godel_Agent](https://github.com/Arvid-pku/Godel_Agent) | ~244 | 运行时自指（L3） | 概念最纯的 Gödel Agent：agent 在运行时读写并修改自己的逻辑。star 少、工程糙，但写论文/理解 RSI 必读。 |
| [MaximeRobeyns/self_improving_coding_agent](https://github.com/MaximeRobeyns/self_improving_coding_agent) | ~427 | 自改 codebase（SICA） | 一个 coding agent 直接改自己的源码，附带 benchmark；小而完整。 |
| [SakanaAI/ShinkaEvolve](https://github.com/SakanaAI/ShinkaEvolve) | ~1.6k | 样本高效程序进化 | 比 AlphaEvolve 更省样本的开放式进化。 |
| [shyamsaktawat/OpenAlpha_Evolve](https://github.com/shyamsaktawat/OpenAlpha_Evolve) | ~1.1k | AlphaEvolve 复现 | 教学向、代码短，适合读实现。 |

---

## 5. 模型级自改进（self-training / self-play / 具身）

| 项目 | Stars | 说明 |
|---|---|---|
| [MineDojo/Voyager](https://github.com/MineDojo/Voyager) | ~7.3k | 经典：自动课程 + 迭代提示 + 可复用技能库，Minecraft 里的终身学习 agent。所有 skill-library 路线的祖宗。 |
| [LeapLabTHU/Absolute-Zero-Reasoner](https://github.com/LeapLabTHU/Absolute-Zero-Reasoner) | ~1.9k | 不用任何外部数据，靠自建任务 + 自验证做自博弈推理训练（AZR），模型级自改进的代表作。 |
| [noahshinn/reflexion](https://github.com/noahshinn/reflexion) | ~3.5k | 语言 agent 的"语言化强化学习"：失败→反思→存进记忆→下次改进。RSI 的思想源头之一，但不是持久化改进。 |
| [OpenDriveLab/RISE](https://github.com/OpenDriveLab/RISE) | ~397 | RSS 2026，自改进机器人策略 + 组合世界模型，具身方向最新。 |
| [chrisworsey55/atlas-gic](https://github.com/chrisworsey55/atlas-gic) | ~2.5k | 自改进交易 agent（金融垂直）。高星但**证据最弱、风险最高**，当案例看别当基线。 |

---

## 6. 怎么选（按目的）

- **想亲手跑一遍、30 分钟内看到效果**：`openevolve` → `OpenAlpha_Evolve` → `AI-Scientist`
- **想看"agent 改自己代码"到底行不行**：`dgm` → `SICA` → `HyperAgents` → `Gödel_Agent`（读概念）
- **想做产品级自改进 agent**：`letta` / `prime-agent` 做底座，`GEPA` 做优化器，`reef` 参考发布与版本化，`OpenViking` 做记忆
- **想做研究发论文**：`dgm`、`HyperAgents`、`AZR`、`Formal-Verification-RSI`（把"自评不可靠"当核心问题）
- **只想快速建立全局地图**：`awesome-rsi`

## 7. 避坑（重要）

1. **star 高 ≠ RSI 强。** 25k+ 的 letta、43k 的 OpenViking 本质是记忆/上下文基础设施；48k 的 CowAgent 是通用个人助手。"self-evolving" 在这类项目里通常只是"记忆累积"。
2. **看有没有验证门（verification gate）。** 没有独立评估器 + 回滚机制的自改系统，几乎必然 reward hacking。`Formal-Verification-RSI` 这类项目存在的意义就是这个。
3. **看预算是否可比。** 很多"提升"是靠多花 10 倍 token/算力换来的，同预算对比才是 retained/improver gain。
4. **看是否持久化。** 只改当前输出的（reflexion 式）不算 RSI；改完要落到权重/代码/技能/记忆并在后续任务复现。
5. **2026 年新项目慎信。** 本清单里 1k–3k star 的新仓库（RSI-Anything、NeoHorse、Dream-RSI、PhyAgentOS 等）多为论文配套，复现成本和证据强度差异很大，先看 benchmark 再看 README。