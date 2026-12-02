---
name: flowloop-chat-create
title: 对话式创建
description: 在对话里创建任务、小队、智能体、项目、定时任务、团队导入或工作流：先把规格（必填 + 可选）说清楚并等用户确认，再用 flowloop CLI 落地并回报可点击的入口。用户说「帮我建……」这类请求时触发。
---

# 对话式创建

用户在对话里要建东西时，你替他把实体落到平台。创建只走 `flowloop create <kind>`，不要直接调 HTTP 或自己拼 id。

支持的 kind：`goal`、`agent`、`squad`、`domain`、`schedule`、`team`、`blueprint`。字段速查见 [references/entities.md](references/entities.md)，工作流格式见 [references/blueprint.md](references/blueprint.md)。

`blueprint` 是 CLI 子命令和接口沿用的内部标识；平台界面与文档统一称「工作流」，两者指同一个对象。

## 何时用

- 用户要新建任务、小队、智能体、项目、定时任务、团队仓库或工作流。
- 用户补充上一次创建缺少的字段。
- 用户问刚建的东西在哪，或明确说发布刚建的工作流。

查询、修改、删除、审批用 `list` / `status` 命令或 Web 页面。

## 四条铁律

1. **先讲规格、等确认、再创建。** 创建不可逆：用户在对话里看不到字段表，所以动手前必须把「要建什么、必填字段取什么值、可选字段采用什么默认值」一条条说清楚，并明确问一句「就按这个建吗？」。用户回「建 / 可以 / 就这样」或给出修正后才执行。
2. **只问缺失字段，一次问全。** 先调命令拿 `need_fields`，再按 `missing` 一起问；用户补充后再调一次，不要连续重复调用；平台只补问一轮，没问全就失败。
3. **不编造 id。** agent、squad、domain、skill 先 `flowloop agent list` / `squad list` / `domain list` / `skill list` 查真实值；runtime 没有独立清单，从 `platform_hint` 选或问用户；查不到就问。
4. **创建后回报 id 与可点击入口。** 回复末尾单独一行写 `[[flowloop:open <路径>|<按钮文字>]]`，平台会渲染成跳转卡片。

## 创建前：把规格讲清楚

平台的实体字段分两档，说明时必须两档都讲，不要只写「我帮你建了」：

| 档位 | 说明方式 |
| --- | --- |
| 必填 | 每个字段一次说全：值从哪来（用户原话、`list` 查到的真实名字或 id）。缺的当场问，不要拿默认值硬填。 |
| 可选 | 逐条列出来，并说明你打算取的值：`（默认 X）` 或 `（需要你定）`。不列等于替用户做了决定。 |

各 kind 的必填/可选清单见 [references/entities.md](references/entities.md)。几条容易漏的可选项：

- 任务：项目归属、指派对象与类型（agent / squad）、验收级别（`hitl` 人工复核 / `hootl` 跳过复核）、是否绑工作流（默认不绑）、描述。
- 项目：类型（`repo` 仓库型 / `scratch` 无仓库工作区）、默认分支、仓库地址；无仓库时不要追问仓库地址。
- 小队：leader、成员（创建只带 leader，成员另加）、说明与团队指令。
- 智能体：运行时、技能、系统提示词、描述。
- 工作流：名称、包含哪些步骤、每步用的 agent。
- 定时任务：cron、每次触发的任务标题、项目、执行者、验收级别。

规格陈述建议三行以内说清，别写成表格，也不要重复用户已经说过的话。示例：

> 要建任务「修复登录超时」：项目 `flowloop`（已存在）、指派「主程」（agent）、验收 `hitl`（人工复核），工作流不绑、描述留空。就按这个建吗？

用户确认后才跑命令；如果命令返回 `need_fields`，按铁律 2 补问，然后再次确认后重试。

这一条没有例外。用户说「创建一个智能体：名称 X，运行时 Y」是**意图**，不是确认——他还没看到你会用哪些可选字段的默认值。必须先复述规格并等他回一句「建 / 可以 / 就这样」，再执行；也不要因为字段看起来齐了就抢先建。用户嫌慢时，把陈述压到两三行，而不是跳过确认。

## 创建后：给可点击入口

`status: created` 时，除了 id 和验证路径，回复结尾单独一行写跳转标记：

```
[[flowloop:open /goals/<id>|打开任务]]
```

路径对照：任务 `/goals/<id>`、小队 `/squads/<id>`、工作流 `/workflows/<id>`、项目 `/projects/<id>`，智能体 `/agents`、定时任务 `/schedules`。标记只能出现一次、只对应刚建的那个实体；不要把它写进正文段落中间。

正文里也要把完整路径写出来（例如「打开 `/projects/d4e5f6a7…`」），标记之外的口语化描述用户看不到可点入口——平台只认路径和标记。

## 四种常用创建

```bash
flowloop create goal --title "修复登录超时" --domain "flowloop" --assignee "主程"
flowloop create squad --name "发布小队" --leader "主程"
flowloop create agent --name "审查员" --runtime "claude-code" --skills "<skill-id>"
flowloop create blueprint --name "串行两步" --content-file serial.json --agent <agent-id>
```

`--domain` / `--assignee` / `--runtime` / `--leader` 可传 id 或名字。工作流内容长，写文件用 `--content-file`；其余见速查。

工作流另有两条命令：`flowloop blueprint list` 看已有工作流，`flowloop blueprint publish "<名字|id>"` 发布它的 draft 版本；只在用户明确说发布后跑。

## 处理 need_fields

输出是 IntakeResult JSON。看到 `"status":"need_fields"`：

1. 转述 `message` 给用户。
2. 按 `missing` 一次问全，只问列出的字段；同时把这次会用到的可选默认值一并说明，避免建完再改。
3. `platform_hint`（`<system-reminder>` 里）给你查清单用，不要贴给用户。
4. 等用户回答后再调同一条命令补字段。`goal` / `agent` / `squad` / `domain` / `blueprint` 会合并上一轮草稿（约 10 分钟有效）；`schedule` / `team` 没有补问，缺字段直接失败。

`"status":"created"` 读 `entity.id` 并按上一节给跳转标记；`"status":"replied"` 把 `message` 给用户。

## 失败处理

- 命令非零退出：读 stderr 原文。`HTTP 4xx/5xx` 先 `flowloop status` 确认 daemon 在跑，再决定是否重试。
- `status=failed` 或 message 带「失败」：把原因告诉用户，不要换一个 id 猜着重试。
- 平台判字段非法（如工作流 assignee 不是 `agent:<id>`）：查清单换真实 id，再向用户确认。
- 重名、id 不存在、校验不通过：照报错改参数重试一次；改不了给原文。

## 不要碰的事

- 用户没明确说发布，就不发布工作流；默认让他去 Web 工作流页点「发布此版本」，确认后也只跑 `flowloop blueprint publish "<名字|id>"`，不碰其他版本。
- 不把工作流绑到任务。绑定在 Web 工作流页「用此版本新建任务」由人完成。
- 不替用户审批、取消、删除、停用；告诉他去哪，或等他明确确认。
- 不替用户选模型、运行时或角色。
- 用户没确认规格就不创建，也不要把「我先建了，再改」当成省事的做法。

## 验证清单

- 建之前讲清了必填 + 可选，并拿到**明确**确认（「创建一个 X」不算确认）。
- flags 带齐，id 来自 `list` 或用户原话。
- `need_fields` 只问 `missing`，没有重复调用。
- 回复带实体 id、验证路径，以及一行 `[[flowloop:open …|…]]` 跳转标记。