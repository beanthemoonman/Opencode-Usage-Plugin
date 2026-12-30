import assert from "node:assert/strict"
import { test } from "node:test"
import { bar, columns, duration, heatmap, lastTurn, loadTrend, loadUsage, periods, sessionRows, shares, tokenSplit } from "../src/usage.js"
import tui from "../src/tui.js"

const tokens = (input) => ({ input, output: 1, reasoning: 1, cache: { read: 1, write: 1 } })
const step = (cost, created, completed) => ({ type: "assistant", cost, tokens: tokens(6), time: { created, completed } })
const session = (id, updated, extra) => ({
  id, projectID: "p1", title: id, cost: 1, tokens: tokens(6), time: { created: 0, updated }, location: { directory: "C:\\code\\gone" }, ...extra,
})

test("the plugin entry has an id and a setup function", () => {
  assert.equal(tui.id, "opencode-usage")
  assert.equal(typeof tui.setup, "function")
})

test("lastTurn sums only the finished steps after the last prompt", () => {
  const messages = [{ type: "user" }, step(9, 0, 9), { type: "user" }, step(1, 0, 2000), step(2, 3000, 4000), step(5, 5000)]
  assert.deepEqual(lastTurn(messages), { cost: 3, tokens: [tokens(6), tokens(6)], time: 3000 })
})

test("lastTurn reports nothing when the prompt is not loaded or no step finished", () => {
  assert.equal(lastTurn([step(1, 0, 1)]), undefined)
  assert.equal(lastTurn([{ type: "user" }]), undefined)
})

test("tokenSplit keeps cache reads apart and counts everything else, cache writes included", () => {
  const request = { input: 100, output: 20, reasoning: 30, cache: { read: 900, write: 0 } }
  assert.equal(tokenSplit([request, request, request, request]), "600 tokens + 3.6K cached")
  assert.equal(tokenSplit([{ ...request, cache: { read: 0, write: 50 } }]), "200 tokens")
})

test("sessionRows adds nested subagents to their root, filters by activity and sorts by it", () => {
  const rows = sessionRows(
    [
      session("old", 10),
      session("root", 20),
      session("child", 50, { parentID: "root" }),
      session("grandchild", 40, { parentID: "child" }),
      session("orphan", 60, { parentID: "deleted" }),
    ],
    15,
  )
  assert.deepEqual(rows.map((row) => [row.name, row.cost, row.tokens, row.updated]), [
    ["orphan", 1, 10, 60],
    ["root", 3, 30, 50],
  ])
})

test("duration", () => {
  assert.deepEqual([4000, 90_000, 3_720_000].map(duration), ["4s", "1m 30s", "1h 2m"])
})

test("loadUsage names projects and requests the range for each", async () => {
  const requests = []
  const client = {
    project: { list: async () => [{ id: "p1", canonical: "C:\\code\\shop" }, { id: "global", canonical: "/" }] },
    session: {
      list: async () => ({ data: [session("a", Date.now()), session("b", Date.now(), { projectID: "global" }), session("c", Date.now(), { projectID: "deadbeef" })] }),
    },
    experimental: {
      session: {
        stats: async (input) => {
          requests.push(input)
          return { cost: 1, tokens: tokens(input.project === "p1" ? 96 : 6), sessions: 1, models: [] }
        },
      },
    },
  }
  const usage = await loadUsage(client, 7)
  assert.deepEqual(usage.projects.map((row) => [row.name, row.tokens]), [["shop", 100], ["global", 10], ["gone", 10]])
  assert.deepEqual(requests.map((input) => input.project), [undefined, "p1", "global", "deadbeef"])
  assert.deepEqual(requests.map((input) => input.tools), ["detail", "none", "none", "none"])
  assert.ok(requests.every((input) => Math.abs(Date.now() - 7 * 86_400_000 - input.from) < 5000))
})

test("bar and columns scale to the largest value and keep small values visible", () => {
  assert.deepEqual([0, 1, 50, 100].map((value) => bar(value, 100, 3)), ["", "▏", "█▌", "███"])
  assert.equal(bar(0, 0, 3), "")
  assert.deepEqual(columns([0, 1, 50, 100], 2, 1), ["      █", "  ▁ █ █"])
})

test("shares always fill the width", () => {
  assert.deepEqual(shares([1, 1, 1], 10), [3, 4, 3])
  assert.deepEqual(shares([0, 0], 10), [0, 0])
})

test("heatmap places days by weekday and week, and clips the oldest weeks", () => {
  // Wednesday December 2 to Thursday December 10, 2026
  const range = { from: +new Date(2026, 11, 2, 15), to: +new Date(2026, 11, 10, 9) }
  const activity = [{ date: "2026-12-02", steps: 1 }, { date: "2026-12-10", steps: 100 }]
  const _ = undefined
  assert.deepEqual(heatmap(activity, range, 10).lines, [[_, 0], [_, 0], [_, 0], [1, 0], [0, 4], [0, _], [0, _]])
  const clipped = heatmap(activity, range, 1)
  assert.equal(clipped.clipped, true)
  assert.deepEqual(clipped.start, new Date(2026, 11, 6))
})

test("periods cover the range without gaps", () => {
  for (const days of [7, 30, 90, 800]) {
    const to = +new Date(2026, 11, 27, 18)
    const range = { from: to - days * 86_400_000, to }
    const result = periods(range)
    assert.ok(result.length <= 31)
    assert.equal(result[0].from, range.from)
    assert.equal(result.at(-1).to, to)
    assert.ok(result.every((period, index) => period.from < period.to && (index === 0 || period.from === result[index - 1].to)))
  }
})

test("loadTrend requests only periods with activity", async () => {
  const requests = []
  const stats = async (input) => (requests.push(input), { cost: 2, tokens: tokens(6), steps: 3 })
  const range = { from: +new Date(2026, 11, 1, 15), to: +new Date(2026, 11, 3, 9) }
  const trend = await loadTrend({ experimental: { session: { stats } } }, { range, activity: [{ date: "2026-12-01", steps: 3 }] })
  assert.deepEqual(trend.map((period) => [period.cost, period.tokens, period.steps]), [[2, 10, 3], [0, 0, 0], [0, 0, 0]])
  assert.deepEqual(requests, [{ from: range.from, to: +new Date(2026, 11, 2), tools: "none" }])
})
