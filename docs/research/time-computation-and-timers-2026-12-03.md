# 时间计算与定时器实现调研（2026-12-03）

> 问题：规则集里有大量时间计算，现在代码里是定时器实现吗？定时器是不是很耗性能？有没有更好的实现？
>
> 结论先行：
>
> 1. **规则集里的时间计算不是定时器**。它是持久化时间戳的差值与区间运算，在 goal 终态时算一次。九类 RSI 规则、cron 的 next-run、gate 的 deadline 都是纯算术。
> 2. **定时器确实很多，但在当前规模下不是性能问题**。实测单条 sweep 查询 1.4–2.5 µs，空队列时派发热路径不查库；即使每秒 2 次的 Claim 写事务也只有十几 µs。
> 3. **真正的问题不是“定时器”，而是单个 select 循环里混入了慢 I/O**：issue 轮询（HTTP，单次超时 30s）、日报发送（IM）、worktree 清理（git）都在 500ms 派发循环里同步执行—�—一次慢请求就能把派发卡住几十秒。
> 4. **唯一明确该换掉的定时器**：ACP 事件泵用 2ms ticker 轮询内存队列（`internal/proto/acpbackend/backend.go:217`），每会话 500 次/秒无谓唤醒，且给流式输出平白增加 0–2ms 延迟。改成唤醒通道即可。
> 5. 建议按“先隔离慢 I/O → 再事件唤醒派发 → 最后按需上 deadline 调度器”的顺序做，不要整体重写。

## 1. “规则集”指什么

代码里没有名为 `ruleset` / 规则集的模块。按最可能的两个所指分别核对：

| 所指 | 位置 | 时间计算的性质 |
|---|---|---|
| RSI 九类规则 | `internal/service/rsi_analyze.go`、`internal/service/workflow.go` | 时间戳区间算术，终态算一次 |
| schedule / cron 规则 | `internal/service/cron.go`、`internal/daemon/daemon.go:2803` | 纯日历算术 + 5s ticker 查 due |

两者都不是“用定时器累加时间”。

## 2. RSI 规则集：时间从哪来

`Analyze`（`internal/service/rsi_analyze.go:87`）第一步 `BuildGoalWorkflow` 一次性装配工作流图，指标在 `computeWorkflowMetrics`（`internal/service/workflow.go:756`）里算完：

- `addBusy`（`internal/service/workflow.go:98`）读 `run.started_at/finished_at`，`parseTimeMS` 后累加 wall；
- 节点按 `StartedAtMS` 排序，关键路径 DP，并发度用区间扫描（`internal/service/workflow.go:929` 附近）；
- 所有 metric 单位 ms，随后九类规则只是把 metric 和常量阈值比较，例如：
  - 串行链 `agentChain >= ruleSerialChainThreshold(4) && cpShare >= 0.60`（`:441`）
  - 合并且增 wall `>= ruleMergeAddedWallMS(300000)`（`:536`）
  - 等人 `>= ruleHumanWaitFloorMS(600000)`（`:798`）
  - 派发等待 `>= ruleDispatchWaitFloorMS(300000)`（`:828`）

触发也是事件驱动：goal 事务提交后 `OnGoalTerminal`（`internal/service/rsi.go:221`）直接 `go runAnalysis`（`:245`），没有后台定时扫描。分析本身有 5 分钟 context 上限（`:248`）。

**所以：规则集里没有“每 N 秒采样一次”的时间计算。** 时间信息来自 run/子任务/决策行上的时间戳，天然可重算、可回放。

## 3. 定时器清单（daemon）

`internal/daemon/daemon.go:553-560` 一次性建 8 个 ticker，`574-598` 在同一个 `for-select` 里同步执行：

| ticker | 周期 | 每 tick 做什么 | 主要成本 |
|---|---|---|---|
| dispatchTick | 500ms | `dispatchOnce`：查空闲 worker → `Claim` 一条 SQL | 空队列约 14µs；有队列时事务 |
| scheduleTick | 5s | 扫 `schedule(enabled,next_run_at<=now)` | 索引查询 ~2µs |
| staleTick | 2min | 过期 30min 未派的 schedule fire | 索引/小表 |
| cleanupTick | 6h | 删过期 run worktree | **git 子进程，秒级** |
| digestTick | 1min | 判断日报是否到点；到点发 IM 卡 | **HTTP，秒级** |
| issueTick | 30s | 轮询所有 tracked repo 的 issue/PR | **HTTP，单请求超时 30s × N** |
| runawayTick | 1min | 扫失控 run 并 cancel | DB + 取消请求 |
| deliverTick | 10min | 重放“已批准但未交付”的 goal | 起 goroutine，快 |
| log tailer | 500ms | open+stat 日志文件并推 bus | 2 次 syscall/s，可忽略 |

另有独立 goroutine：

- gate sweeper 1min（`internal/daemon/gate_sweeper.go:14`），只执行 gate 契约里声明的 timeout；
- verify sweeper 2min（`internal/daemon/verify_sweeper.go:14`），注释明确它是“事件路径看不到的崩溃兜底”；
- 每个已派发 run 一个 watchdog ticker，60s/次（`internal/daemon/machine_dispatch.go:760`）；
- 机器长轮询 30s（`:318`），CLI 侧每 1s `run.poll`（DESIGN.md 决策 6-26）。

## 4. 成本实测（当前本机 DB）

在 `~/.flowloop/flowloop.db` 上只读执行（表规模：run 22、sub_goal 0、blueprint_node 0、schedule 1、goal 8）：

```text
claim_friction_count  2.5 µs/query   SEARCH run USING INDEX idx_run_status
verify_sweep          1.5 µs/query   SCAN sub_goal
gate_sweep            1.5 µs/query   SCAN blueprint_node
schedule_due          2.3 µs/query   SEARCH schedule USING INDEX idx_schedule_enabled
digest_setting        1.4 µs/query   SEARCH app_settings (key)
```

完整 Claim 事务（BEGIN + UPDATE…RETURNING + ROLLBACK，空队列）≤14 µs/次（含 Python 客户端开销，Go 内应更低）。

极限估算：即使所有 ticker 都按最坏情况跑，每分钟约 120 次文件 stat + 12 次 schedule 查询 + 若干 µs 级 sweep，总量不到一个 CPU 核的千分之一。**当前规模下“定时器耗性能”不成立。**

但代价在别处：

1. **慢 I/O 与派发同线程**：`dispatchIssues` 在 select 循环里同步 HTTP（`internal/issue/issue.go:264`，客户端超时 30s），多个 repo 顺序轮询；`dispatchDigest` 同步发 IM；`cleanupWorktrees` 同步跑 git。这些 tick 一旦到点，500ms 派发就被 head-of-line 阻塞。
2. **O(N) 扫描会随数据长大**：`sub_goal WHERE status='verifying'` 和 `blueprint_node WHERE node_type='gate' AND state='running'` 都没有对应索引（`internal/store/schema.sql:425`、`:291`），现在表小无感，数据多了 sweep 会线性变慢。
3. **每 run 一个 watchdog ticker**：并发 run 数线性增加 goroutine 和 DB 查询；单个计时器很便宜，但架构上是 O(active runs)。
4. **2ms 轮询**：`eventForwarder.pump`（`internal/proto/acpbackend/backend.go:217`）用 ticker 每 2ms 看一次内存队列，`push`（`:185`）并不唤醒它。这是纯浪费，且是流式输出延迟的一个固定来源。

## 5. 可选实现对比

| 方案 | 派发延迟 | 空转成本 | 崩溃恢复 | 复杂度 | 评价 |
|---|---|---|---|---|---|
| A. 固定 ticker（现状） | ≤500ms + 1s 机器 poll | µs 级 DB | 天然：重启再扫 | 低 | 当前规模完全够用 |
| B. ticker + 事件唤醒 | ~ms | 接近 0 | 需保留低频兜底 | 中 | **推荐**：enqueue 时非阻塞 notify，dispatch 循环 `select` notify + 30s 兜底 tick |
| C. 单 timer + 最小堆 deadline 调度器 | 精确到毫秒 | 一次唤醒/事件 | 启动时从 DB 重建堆 | 中高 | 适合 schedule/gate/watchdog 统一收口；Go runtime 的 timer 本身就是堆，不要自造时间轮 |
| D. 时间轮 | 取决于槽粒度 | 低 | 同上 | 高 | 只有海量（10 万+）定时任务才值得；本项目不需要 |
| E. 外部调度（Temporal / systemd timers / cron daemon） | 精确 | 低 | 外部系统负责 | 很高 | 单机单用户工具引入运维依赖，得不偿失 |
| F. 纯事件驱动、无兜底扫描 | 最快 | 最低 | **丢失事件即永久卡死** | 低 | 不可取；项目已有“Event ≠ Truth”共识 |

项目自己的取向已经写在代码里：

- `verify_sweeper.go` 注释：正常路径走 run 终态 reconcile，sweep 只兜“崩溃/丢裁决”；
- `squad_review.go:60-170` 审查卡由 review run 的终态事件关闭，挂死 reviewer 走普通 run 生命周期；
- DESIGN.md 决策 4-4 明确记录了“10min 兜底定时器退役”——不再用定时器猜“意见是否齐了”。

这与“事件负责低延迟、DB 扫描负责最终一致”是同一套思路，应沿用。

## 6. 建议（按性价比排序）

### P0：把慢 I/O 移出派发循环（半天）

- `dispatchIssues` 改为独立 goroutine + 自带 ticker + single-flight（atomic 比较，防重入）；主循环不再碰 HTTP。
- `dispatchDigest` 到点后 `go sendDigest(...)`，加 single-flight 与当天已发标记（已有 `notify.digest_last_sent`，天然幂等）。
- `cleanupWorktrees` 改为 `go` 执行，或丢进一个低优先级后台队列。
- 原则：500ms 循环只做本地 SQLite 微秒级读写和 channel 投递。

### P0：ACP 事件泵换成唤醒通道（1 小时）

`push` 里在队列由空变非空时向 `notify chan struct{}`（cap 1）非阻塞投递；`pump` 在队列空时 `select { case <-notify: case <-closed: }`。删除 2ms ticker。顺带把流式事件延迟从 0–2ms 降到 ~0。

### P1：派发事件唤醒（半天到一天）

- `Enqueue`/`Claim` 成功路径向 daemon 的 `dispatchWake` 非阻塞发信号；
- `dispatchOnce` 保留 30s 兜底 tick，覆盖崩溃窗口和漏事件；
- 机器侧 `run.poll` 的 1s 长轮询属于跨进程协议，保持不动（DESIGN.md 决策 6-26 的 at-least-once 语义）。

### P1：补两个部分索引（10 分钟）

```sql
CREATE INDEX IF NOT EXISTS idx_sub_goal_verifying
  ON sub_goal(status) WHERE status='verifying';
CREATE INDEX IF NOT EXISTS idx_blueprint_node_held_gate
  ON blueprint_node(node_type, state) WHERE node_type='gate' AND state='running';
```

让 sweep 从 SCAN 变 SEARCH，代价接近零。

### P2：统一 deadline 调度器（1–2 天，按需）

只把**有明确绝对截止时间**的几类收进来：schedule.next_run_at、gate.held_since+timeout、verify 的 1h stale、run 的 max_duration/idle。做法：

- 一个 goroutine 持有 `(deadline, kind, id)` 最小堆，只 arm 一个 `time.Timer` 到最近 deadline；
- 状态变更时 push/cancel；到点批量处理 due；
- 启动时从 DB 重建堆（等于现有 startup sweep）；
- 删除 gate/verify/watchdog 的固定 ticker，保留一个低频（如 5min）兜底扫描防漏。

收益是 cron 从“最多晚 5s”变精确、watchdog 不再 O(active runs)、唤醒次数从“按周期”变“按事件”。代价是复杂度上升，**如果近期没有精确 cron/大规模并发的需求，可以不做**。

### P3：其余小项

- `WaitChildren`（`internal/service/subgoal.go:1696`）现在每 5s 查一次 DB，可改为订阅子任务终态事件 + 30s 兜底；
- 日志 tailer 的 500ms open/stat 可改为在 `logging` 写入点直接 publish（更彻底），或 inotify；
- `time.After` 放在循环里（`WaitChildren`、eval 轮询 2s）每次都会新建 timer，量小可忽略，但可换成复用 `time.Timer`；
- `reviewReadyTimers map[string]*time.Timer`（`internal/daemon/daemon.go:208`）已是死字段（全仓只声明/初始化，无读写），建议删除，避免后来者照着它加回“兜底定时器”。

## 7. 不建议做的事

- **不要**为了“去定时器”而改成纯事件驱动。SQLite 是唯一真相，重启后必须有 DB 重建路径；现有 sweep 正是这个路径。
- **不要**自造时间轮。Go runtime 的 timer 已经是最小堆，单 timer + deadline 堆足够。
- **不要**引入 Temporal/Redis delayed queue/systemd timers。单机单用户、单二进制分发，运维成本远大于收益。
- **不要**动 RSI 的时间计算。它已经是“时间戳 + 纯函数”的正确形态，改成采样定时器只会丢精度、增成本。

## 8. 测量方法（可复现）

```bash
python3 - <<'EOF'
import sqlite3, time, os
db = sqlite3.connect(f"file:{os.path.expanduser('~/.flowloop/flowloop.db')}?mode=ro", uri=True)
q = "SELECT id, goal_id, title, created_at FROM sub_goal WHERE status='verifying'"
print(list(db.execute("EXPLAIN QUERY PLAN " + q)))
t = time.perf_counter()
for _ in range(2000): db.execute(q).fetchall()
print("%.1f us/query" % ((time.perf_counter()-t)/2000*1e6))
EOF
```

`EXPLAIN QUERY PLAN` 里的 `SCAN` 就是需要补索引的信号；`SEARCH ... USING INDEX` 则说明谓词已命中索引。
## 9. 实施结果（2026-12-03）

P0/P1/P2 已落地，P3 未做。

- **P0（慢 I/O 隔离）**：issue 轮询移到独立的 `runIssuePoller`（30s）；daily digest 由 `triggerDigest` 在后台执行并用 `atomic.Bool` 单飞；worktree 清理在调度器 handler 内起 goroutine。500ms 共享 select 循环已删除，慢 HTTP / IM / git 不再阻塞派发。
- **P0（ACP 泵）**：`internal/proto/acpbackend/backend.go` 的 `eventForwarder` 改为 `notify`（cap 1）+ `done` 唤醒的纯事件泵，删除 2ms `time.NewTicker`。空闲会话零唤醒，事件转发延迟从 0–2ms 降为即时。
- **P1（派发唤醒）**：新增 `dispatchWake`（cap 1）。`run:enqueued`、worker 释放槽位、新 worker 创建都会唤醒 `runDispatchLoop`；30s tick 只做丢唤醒的兜底（`dispatchFallbackInterval`）。
- **P1（索引）**：`internal/store/store.go` 迁移列表新增两个部分索引：`idx_sub_goal_verifying`（`status='verifying'`）与 `idx_blueprint_node_held_gate`（`node_type='gate' AND state='running'`），verify/gate sweep 由 SCAN 变 SEARCH。
- **P2（单 timer 调度器）**：新增 `internal/daemon/scheduler.go`：一个最小堆 + 一个 `time.Timer` + 一个 goroutine，deadline 种类覆盖 schedule（按 `next_run_at` 精确 arm）、gate（`held_since+timeout_after`，1min ceiling 兜底）、verify、digest、deliver、runaway、stale schedule、worktree cleanup、per-run watchdog。启动时 `seedDeadlines` 从 DB 重建，等价于原 startup sweep。调度器 handler 内 panic 被 recover，不会杀死唯一 timer。
- **P2（watchdog）**：删除每 run 一个 ticker goroutine 的 `runMachineWatchdog`，改为 `watchdogs` 状态表 + 每个 run 一条调度器 deadline；`machineWatchdogTick` 与既有测试不变。
- **顺带**：删除死字段 `reviewReadyTimers`；删除 `runVerifySweeper`/`runGateSweeper`/`runMachineWatchdog` 三个固定循环。
- **重试下限**：已过期的 schedule 以 5s 节奏重试（避免 fire 失败时热循环），已过期的 gate 至少延后 1s 再扫。
- **验证**：`go build ./...`、`go vet ./...`、`go test ./...` 全绿；新增 `internal/daemon/scheduler_test.go`（堆序/替换/删除/到期执行/取消退出）与 `internal/proto/acpbackend/forwarder_test.go`（唤醒、关闭、空跑、close 后 push 不 panic）。
