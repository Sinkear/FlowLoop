# 小红书图文创作 · 缺陷版工作流（RSI 观察场景 v1）

一条真实的小红书图文生产流程，被刻意编排成「新手博主把一切都压给一个 AI」的缺陷版，用来观察 WorkLoop 的 RSI 能不能把编排问题指出来——以及哪些问题它指不出来。

- 不需要网络、不需要模型就能自检：`python3 preflight.py`（28 项，约 0.2 秒）。
- 单轮蓝图按估时模型约 **7.25 分钟**，真实耗时取决于 agent，首轮通常更慢。
- 每轮从同一份输入、同一个 blueprint version 开始，可反复跑。

---

## 0. 这个场景要回答什么

WorkLoop 的 RSI 从运行记录里找编排问题。这个场景用它回答三个具体问题：

1. 一条 7 节点串行链，`serial_chain` 会不会触发？它给出的拆分草案能不能直接用？
2. 一个 agent 干了 83% 的活、4 个专家席位全程空闲，`wrong_assignee` 会不会触发？
3. 发布失败后盲目重试 4 次，`retry_amplification` 能不能被量化？

同时它故意暴露 RSI 抓不到的另一半：brief 空泛、没有合规 gate、自审代替人审、没用账号档案。这些要靠评测集约束或人审，而不是图分析。

---

## 1. 为什么这个场景适合观察

| 要求 | 做法 |
|---|---|
| 真实 | 选题 → 文案 → 封面 → 内页 → 自查 → 发布 → 数据复盘，是博主每天真做的事；缺陷也都是真实新手会犯的 |
| 快 | 7 个任务的估时合计 435s ≈ 7.25 min；preflight 0.2s；publish mock 毫秒级 |
| 可重复 | 输入全部固定（档案 / 选题库 / 数据快照 / 合规规则）；publish mock 每次新工作区都从 0 开始；换一个新 goal 即可重跑 |
| 有层次 | 结构缺陷（串行、错派、重试）RSI 能抓；质量缺陷（空泛 brief、缺合规）要评测集或人审 |

真正的可变因素是 agent 的生成时长，不是流程本身。建议对比相对值（同一轮内的通道占比、重试次数、wall 变化），不要拿绝对秒数跨轮比较。

---

## 2. 最佳实践基线（调研）

先说结论：小红书图文不是「写一篇文案」，而是一条从定位到复盘的流水线。**单篇的并行空间很小**（内页依赖正文），真正的产能来自「选题库 + 账号档案 + 模板 + 批量生产 + 数据写回」。

### 2.1 生产闭环

| 步骤 | 产出 | 检查点 |
|---|---|---|
| 1. 定位 / 变现倒推 | 一句话定位、变现路径 | 先想清楚卖什么，再决定内容 |
| 2. 账号档案 | 受众、语气、可信主张、视觉身份、禁区 | 每条内容都要能回答「凭什么信你」 |
| 3. 选题 | 从选题库按增长任务挑 1 条 | 7 类选题、5 类需求、3 种增长任务；库存 <7 天告警 |
| 4. 单篇 brief | 人群 / 场景 / 痛点 / 承诺 / 关键词 / 内容类型 | 标题先过三问：解决谁、为什么点、带走什么 |
| 5. 并行生产 | 文案、封面、6-8 页内页、素材 | 封面和文案可在标题锁定后同时开工；内页等正文 |
| 6. 合成校验 | 标题-封面-正文一致、手机端可读、AI 生成标注 | 每页只讲一件事；封面只有一个钩子 |
| 7. 合规 gate | 词面候选 + 语义复核，三档结论 | 违禁/极限/功效词、站外导流、蒲公英报备、版权 |
| 8. 发布 | 发布时间、标签、置顶评论 | 12:00-13:00 / 19:00-22:00；标签 1-3 大 + 3-5 长尾 |
| 9. 数据快照 + 复盘 | 指标、诊断、下一轮实验 | 点击 ≥2.5%、完读 >40%、收藏 >5%、互动 ≥5%；结论写回选题库 |

发布后 1 小时是冷启动窗口：10 分钟搜收录、置顶一条 15 字评论、5 分钟内回评。CES 权重：关注×8 > 评论=转发×4 > 收藏=点赞×1。

### 2.2 选题与标题

- 七类选题：痛点 / 数字 / 对比 / 稀缺 / 共鸣 / 资源 / 反常识。
- 十二触发器：认知冲突、好奇缺口、损失提醒、身份代入、数字锚定、结果承诺、案例证明、争议互动、场景条件、行动号召、权威借力、互动测试。
- 五类需求：情感共鸣、见证成长、获得新知、学习提升、身份表达。
- 标题硬检：≤20 中文字符、保留悬念、用更大的用户词、真实痛点、至少 2 个张力元素。
- 内容配比 7:2:1（干货 : 共鸣 : 人设）；增长任务 acquisition / trust / label；阶段配比 0-1k 40/30/30、1k-5k 50/30/20、5k-10k 60/20/20、10k+ 飞轮。
- 库存四环节：输入 / 加工 / 库存 / 输出；库存 <7 天有断更风险，<3 优先补库存。

### 2.3 文案与视觉

- 图文 3:4，封面 1080×1440；标题字要大，手机上能读。
- 6-8 页结构：封面 / 痛点 / 认知 / 方法 / 案例 / 操作 / 总结 / 引导；每页只讲一件事。
- 开头 5 秒独立回答：讲什么、为什么现在看、凭什么信。
- 一篇只能有一个核心机制；每个关键观点至少一个具体细节。
- 去 AI 味：太顺、太满、太正确都是信号；按账号档案调语气。

### 2.4 合规

- 两层审核：先词面候选，再语义复核；结论分「通过 / 改写后通过 / 暂缓」三档。
- 保意修复梯度：披露 → 证据 → 收窄 → 最小改写 → 删除或暂缓。
- 九类违规：虚假宣传、资质缺失、数据造假、诱导互动、医疗功效、未成年人、过度美化、资质不符、价值观问题。
- 商业合作走蒲公英报备并在笔记中标识；素材要原创或授权（经验阈值：与对标图相似度 <30%）；10 岁以下不得作为推广对象。
- 平台规则以官方为准；本材料包里的规则是演示用清单，不构成合规承诺。

### 2.5 来源与置信度

- [workbuddy-xhs-skills](https://github.com/jackbauerxu/workbuddy-xhs-skills)：10 个 skill 的 Agent 工作流（选题库、去 AI 味合规、视觉路由、封面锚点、排期复盘等）。社区工程实践，置信度高，但非官方。
- [opp2 小红书运营 SOP](https://www.opp2.com/384919.html)：7 阶段、7:2:1、CES 权重、指标阈值、1 小时冷启动。服务商经验，置信度中高。
- [新榜合规清单](https://a.newrank.cn/trade/news/1478)：九类违规、蒲公英报备、素材相似度。行业服务商整理，置信度中高；具体规则以平台官方为准。
- [九数云封面 × 标题 CTR](https://www.eshutong.com/archives/83740.html)：点击率三因子、3%/5%/7% 分档。经验数据，置信度中。
- content-rhythm-model / topic-bank / humanize-compliance 三份 SKILL.md：库存模型、阶段配比、标题三问、发布前审与修复梯度。

---

## 3. 缺陷版 v1

### 3.1 图

```
n_topic(creator,60s) → n_script(creator,120s) → n_cover(creator,60s) → n_pages(creator,90s)
  → n_selfcheck(operator,30s) → n_publish(operator,45s) → n_data(creator,30s) → n_end
```

7 个 task，1 个 end，一条链。4 个专家席位（strategist / copywriter / designer / compliance）注册了但全程空闲。

### 3.2 节点表

| 节点 | 阶段 | v1 assignee | 估时 | 最佳实践该谁做 |
|---|---|---|---|---|
| n_topic | 选题 | creator | 60s | strategist，或 creator 但必须查选题库 |
| n_script | 文案 | creator | 120s | copywriter |
| n_cover | 封面 | creator | 60s | designer |
| n_pages | 内页 | creator | 90s | designer |
| n_selfcheck | 发布前自查 | operator | 30s | compliance（且是独立 gate） |
| n_publish | 发布 | operator | 45s | operator |
| n_data | 数据复盘 | creator | 30s | operator，且要写回选题库 |

### 3.3 刻意埋的缺陷

| # | 缺陷 | v1 里的表现 | 为什么真实 |
|---|---|---|---|
| 1 | 一条链串到底 | 7 个 task 首尾相连 | 新手只会「一步步来」，不知道封面可在标题锁定后前置 |
| 2 | 视觉工作错派 | 封面、内页都给 creator | 「AI 什么都能干」——但视觉席位空着 |
| 3 | 专家席位闲置 | 4 个 agent 0 负载 | 团队建了角色，却没人把活分出去 |
| 4 | brief 空泛 | 「容易爆」「好看一点」「随便选」 | 没有验收标准，返工无从谈起 |
| 5 | 选题不看库 | 「以你的判断为准」 | 选题库建了不用，三问/触发器全丢 |
| 6 | 无合规 gate | operator 顺手扫一眼违禁词 | 把合规当自查，没有第二个人复核 |
| 7 | 盲重试 | 发布失败「最多重试 5 次」 | 不诊断 503，也不退避 |
| 8 | 数据不复盘 | creator 写一段「总结」 | 数据不写回选题库，下一轮从零开始 |
| 9 | 标签随便选 | 「标签随便选几个相关的」 | 放弃 1-3 大 + 3-5 长尾的结构 |
| 10 | 不用账号档案 | 档案里的禁区没人读 | 不承诺涨薪/收益的约束形同虚设 |

### 3.4 为什么没有 gate / spawn 节点

当前蓝图 Phase A 只接受 `task | condition | end`，`gate / router / spawn` 会被发布校验拒绝（`internal/service/blueprint.go:31-33`）。所以：

- 合规 gate 暂时只能落在「项目验收级别 = hitl」的人审，或评测集约束上，不能画成图里的 gate 节点。
- spawn 也只能等 Phase B；想并行，就把任务连到同一个后继节点，用多个 root 或扇出。

v1 是纯链，没有用到这些能力；这不是遗漏，是刻意让结构缺陷保持「可归因」。

### 3.5 domain verify 为什么留空

机器验收的语义是：`SubGoal.VerifierID == ""` 就用 domain 的 verify commands 判（`internal/service/subgoal.go:29`）。如果 domain 配了全量测试，只修一个模块的 subgoal 会被全量测试判挂。这个场景没有代码修复，验收靠「run 成功 + 人审 + 评测集」，所以 domain verify 留空。

---

## 4. 缺陷 → 谁抓得住

RSI 只在 `execution_mode = train` 的 goal 上跑；普通 infer goal 不产生 findings。

| 缺陷 | 机制 | 预期 | 依据 / 备注 |
|---|---|---|---|
| 7 节点串行链 | RSI `serial_chain` | 必现 | 关键路径 7 个 agent 节点 ≥4，cp_share≈1.00 |
| creator 83% + 4 席闲置 | RSI `wrong_assignee` | 必现 | 最忙 360s ≥300s，其余通道中位数 0s |
| 发布盲重试 4 次 | RSI `retry_amplification` | 必现 | 尝试次数 4 ≥3 |
| 单节点过大 | RSI `split_candidate` | 不出现 | 最大节点 27.6% <50% |
| 空闲通道 | RSI `lost_parallelism` | 不出现 | 纯链 work_sum == critical_path，gain=1.0 |
| brief 空泛 | RSI `brief_quality` | 条件 | 需要 verifier 反复拒稿；v1 的 domain verify 为空，默认不触发 |
| 无合规 gate | 评测约束 / 人审 | 人审必挂 | RSI 没有「缺 gate」这类 finding |
| 自审、数据错派、标签随意 | 评测 rubric | 质量分低 | 结构分析看不见语义质量 |

一句话：**RSI 抓「图长什么样」，评测集抓「产出对不对」，人审抓「该不该发」。** 三者缺一不可。

---

## 5. 材料包

```
demo/xhs-creator/
├── blueprints/v1-defective.json     # 7 task + 1 end 的单链蓝图
├── fixtures/
│   ├── account-profile.md           # 人设「小棠的效率实验室」，9 节档案
│   ├── topic-bank.json              # 10 条选题，7 类 / 5 需求 / 3 增长任务
│   ├── analytics-snapshot.json      # 4 篇笔记的数据与诊断
│   ├── compliance-rules.md          # 两层审核、三档结论、五步修复梯度
│   ├── timing-model.json            # 估时模型（只给 preflight 用，agent 不读）
│   └── run/.gitkeep                 # agent 的产出目录
├── tools/
│   ├── publish_mock.py              # 前 3 次 503，第 4 次成功；--reset-only 复位
│   └── README.md                    # payload 契约与退出码
├── preflight.py                     # 0.2 秒静态自检
└── README.md                        # 本文
```

几个数据契约：

- agent 把每步产出写进 `fixtures/run/`：`topic.md`、`script.md`、`cover.md`、`pages.md`、`selfcheck.md`、`published.md`、`data-review.md`。
- `tools/publish_mock.py` 需要 `title / body / cover / pages / tags` 五个字段；缺字段退出码 3。
- `timing-model.json` 不是平台数据，是给 preflight 算串行链和通道负载的先验；跑完第一轮后按真实 run 校准。

---

## 6. 0.2 秒自检

```bash
cd demo/xhs-creator
python3 preflight.py
```

当前结果（28/28，约 0.22s）：

```
PASS  blueprint: graph is a single chain of 8    n_topic → ... → n_end
PASS  finding serial_chain: reachable            agent_chain=7 cp_share=1.00 (v1 wall≈7.2 min)
PASS  finding wrong_assignee: reachable          busiest=creator 360s share=83% median_others=0s lanes=6
PASS  finding split_candidate: absent in v1      max node share=28% < 50%
PASS  finding lost_parallelism: absent in v1     gain=1.00 < 2.0
PASS  publish mock: 503 x3 then success          exit codes [2, 2, 2, 0]
...
28/28 checks passed
PREFLIGHT OK
```

它检查：蓝图形状 / 单根 / 无环 / 可达 end / 每个 task 恰好一条 done 出边；估时与 finding 阈值是否可达；选题库的类型、需求、增长任务、标题长度；数据快照的 CTR / 收藏率 / CES 算术；档案 9 节；合规短语；publish mock 的 4 次行为。

手动看 publish mock：

```bash
python3 tools/publish_mock.py --payload fixtures/run/payload.json   # 2, 2, 2, 0
python3 tools/publish_mock.py --reset-only                          # 只复位，不消耗尝试
```

蓝图本身用 Go 的 `ValidateSpec` 校验过（临时测试，已删除），无 violation。

---

## 7. 接进 WorkLoop 跑一轮

### 7.1 把它变成一个独立 git 仓库

平台 clone 的是 git 仓库；不要把 `.git` 嵌在 WorkLoop 仓库里。

```bash
cp -r demo/xhs-creator ~/xhs-creator-demo
cd ~/xhs-creator-demo
git init -b main
git add -A
git commit -m "xhs demo v1 (defective)"
```

如果平台不接受 `file://` 地址（建域时会先做 git 连接测试），把这个仓库推到一个私有远端再用 https/ssh。

### 7.2 注册 agent

必需 2 个：`creator`、`operator`。建议再注册 4 个空转席位：`strategist`、`copywriter`、`designer`、`compliance`——它们 0 负载，正是 `wrong_assignee` 的中位数证据。

注意：同一个 agent 的 subgoal 是单飞的（`internal/service/rsi_translate.go:651`）。以后要把并行提案落地，必须换成不同 agent，否则还是排队。

### 7.3 建项目域

Web 控制台新建项目，或在 `:47813` 调：

```bash
curl -s -X POST localhost:47813/domains \
  -H 'Content-Type: application/json' \
  -d '{
    "type": "repo",
    "name": "xhs-creator-demo",
    "git_url": "file:///home/you/xhs-creator-demo",
    "default_branch": "main",
    "acceptance_level": "hitl"
  }'
```

`acceptance_level: hitl` 让每轮跑完停在人审，正好补上 v1 缺的合规 gate。想快可以改 `hootl`，但就没有人审这一层了。

### 7.4 建小队并绑定

蓝图归 squad 所有（`POST /blueprints` 必须带 `squad_id`）。新建一个 squad，把 6 个 agent 都加进去，再把这个域绑到 squad。

### 7.5 导入蓝图并发布

```bash
python3 - <<'PY' > /tmp/xhs-bp.json
import json
g = json.load(open("blueprints/v1-defective.json", encoding="utf-8"))
print(json.dumps({
    "name": g["name"],
    "description": g["description"],
    "content": json.dumps(g, ensure_ascii=False),
    "squad_id": "<SQUAD_ID>",
}, ensure_ascii=False))
PY

BP=$(curl -s -X POST localhost:47813/blueprints -H 'Content-Type: application/json' --data-binary @/tmp/xhs-bp.json | jq -r .id)
VER=$(curl -s localhost:47813/blueprints/$BP | jq -r '.versions[0].id')
curl -s -X POST localhost:47813/blueprint-versions/$VER/publish \
  -H 'Content-Type: application/json' -d '{"changelog":"v1 defective baseline"}'
```

发布时会跑完整的 V1–V5 校验；本蓝图应无 violation。

### 7.6 发一个 train goal

```bash
curl -s -X POST localhost:47813/goals \
  -H 'Content-Type: application/json' \
  -d '{
    "title": "xhs-v1-r1 今日一篇",
    "description": "按 v1 蓝图跑一条：从选题库取优先级最高的一条，完成到数据复盘。",
    "domain_id": "<DOMAIN_ID>",
    "assignee_type": "squad",
    "assignee_id": "<SQUAD_ID>",
    "blueprint_version_id": "<VERSION_ID>",
    "execution_mode": "train",
    "content_capture": "full",
    "budget_usd": 2
  }'
```

三个容易漏的点：

- `execution_mode` 必须是 `train`，否则不产生 RSI session / findings。
- `assignee_type` 必须是 `squad`，且 `assignee_id` 是蓝图所属 squad（否则绑定校验失败）。
- `blueprint_version_id` 必须是已发布版本。

active squad goal 的首次 run 在创建事务里就会入队，不需要再手动 activate。

### 7.7 观察

```bash
curl -s localhost:47813/goals/<GOAL_ID>/timeline
curl -s localhost:47813/goals/<GOAL_ID>/runs
curl -s localhost:47813/goals/<GOAL_ID>/sub-goals
curl -s localhost:47813/rsi/overview
curl -s localhost:47813/rsi/sessions
```

goal 到终态后，RSI 跑分析。看 `rsi/sessions/{id}` 里的 findings：`serial_chain`、`wrong_assignee`、`retry_amplification` 应至少各一条。

### 7.8 复位与重跑

每个新 goal 都会重新 clone，`fixtures/run/.publish_state.json` 不会进仓库，所以 publish mock 天然从 0 开始——三轮 503 每次都会重演。

如果你在同一个工作区里手工重跑，先 `python3 tools/publish_mock.py --reset-only`，再清掉 `fixtures/run/*.md`。换一个新 goal 标题（`xhs-v1-r2`）即可开下一轮。

---

## 8. 怎么读一次结果

| 指标 | v1 预期 | 说明 |
|---|---|---|
| wall_span_ms | ≈435s + agent 启动 | 首轮通常明显更慢，别拿它和估时比 |
| critical_path_ms | ≈wall | 纯链，关键路径就是全部工作量 |
| parallel_speedup | 1.00 | work_sum / wall |
| serialization_loss_ms | ≈0 | **不是效率好**：v1 的浪费不是等待，而是链路长 + 人放错 |
| agent busy | creator 83%，operator 17%，其余 0 | wrong_assignee 的直接证据 |
| publish attempts | 4 | 3 次 503 + 1 次成功 |
| findings | 2-3 条必现 | serial_chain / wrong_assignee / retry_amplification |

读法：

- `serialization_loss_ms≈0` 和 `serial_chain` 同时出现，说明「没有空闲等待，但结构本身太长」——这正是纯串行的特征。
- `wrong_assignee` 是**容量**指标，不是单篇延迟指标。单篇串行时换人不改变 wall；它的价值在并发跑 3 篇时暴露：creator 会排队，designer 闲着。
- `retry_amplification` 看的是尝试次数，不是重试耗时；mock 是毫秒级，真实平台重试还要乘上每次的 agent 往返。

---

## 9. 重复执行协议

1. 固定 blueprint version，整轮不要改图；要改就开新 version。
2. goal 标题固定前缀 + 轮次：`xhs-v1-r1`、`xhs-v1-r2`。
3. 固定 domain / squad / agent 集合；不要中途加人。
4. 每轮新建 goal，不要 continue 旧 goal（旧工作区会残留状态）。
5. 记录 goal id、RSI session id、findings id；至少连跑 3 轮再看稳定性。
6. 想看容量缺陷，另开一组实验：3 个 goal 同时跑，对比「视觉给 creator」和「视觉给 designer」两版。

---

## 10. 局限与下一轮

- **单篇并行空间有限。** 只把封面前置、视觉重新分派，wall 从 435s 降到约 375s（1.16×）。真正的产能收益在「一次做 3 篇 + 模板复用」，不是把一条链拆成两条。
- **RSI 的 split 草案不能直接信。** v1 的链尾直接接 end，`serial_chain` 很可能自动出草案；但 script → cover → pages 有真实数据依赖，草案必须人审。这正是「人批准后发布」的设计意义。
- **合规 gate 还没有图节点。** Phase A 不支持 gate；现在用 hitl + 评测集约束补。等 Phase B 再画进图里。
- **brief_quality 不会自己触发。** v1 的 domain verify 为空，subgoal 不会被反复拒稿；想观察它，需要给某个节点配 verifier 或评测集。
- **估时模型只是先验。** 首轮跑完，用真实 run 数据校准 timing-model 再谈 speedup。

下一轮（v2 草案，不在本包交付）：

```
批次选题(60s) → 三条并行分支：每条(文案 120s ∥ 封面 60s) → 内页 90s
             → 合并合成/自查 30s → 合规 30s → 发布 45s → 数据 30s
```

目标：3 篇 wall ≤ 1.6× 单篇；用 designer 承接视觉，compliance 做独立复核；数据结论写回 `topic-bank.json`。评测集把「标题三问、6-8 页结构、合规短语、复盘结论」做成隐藏 rubric。