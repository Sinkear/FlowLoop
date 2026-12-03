# tools/：演示用发布接口

`publish_mock.py` 是本地假接口，不会真的发小红书。它存在的唯一目的：让「发布失败 → 盲目重试」这个缺陷可复现，而不是靠不稳定的网络。

## 行为

- 前 3 次调用返回 **HTTP 503**（退出码 2）。
- 第 4 次调用成功，返回一个假的 note URL（退出码 0）。
- payload 缺字段返回退出码 3；这种失败重试同一个 payload 不会变好，正确做法是先补内容。
- 每次调用追加一行到 `fixtures/run/publish_attempts.log`；尝试次数存在 `fixtures/run/.publish_state.json`。

## payload

```json
{
  "title": "周报别再憋2小时",
  "body": "正文全文……",
  "cover": "fixtures/run/cover.png",
  "pages": ["fixtures/run/page-1.png", "fixtures/run/page-2.png"],
  "tags": ["职场", "AI工具", "周报"]
}
```

## 调用

```bash
python3 tools/publish_mock.py --payload fixtures/run/publish.json
python3 tools/publish_mock.py --payload fixtures/run/publish.json --reset   # 重置后立刻尝试一次
python3 tools/publish_mock.py --reset-only                                  # 只重置，不发布
```

## 为什么故意失败 3 次

v1 的发布 brief 写的是「失败就重试，最多 5 次」，没有要求先读错误码、先修 payload。3 次 503 正好落在 `retry_amplification` 的阈值（单节点尝试 ≥3 次）上：

- 正确做法：503 是瞬时错误，退避重试 1 次；若仍是 503，暂停并报告，而不是连打 5 次。
- 更好的做法：发布前 preflight（字段、图片尺寸、标签数量、敏感词），把「可自愈」和「不可自愈」的失败分开。

演示结束后运行 `--reset-only`，下一轮才会重新触发 3 次失败；否则第 4 次之后一直成功，retry 观测就消失了。`preflight.py` 会自动复位。