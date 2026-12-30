const DAY = 86_400_000

export const totalTokens = (tokens) =>
  tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write

const sum = (values) => values.reduce((total, value) => total + value, 0)

const moneyFormat = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" })
const countFormat = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 })
export const money = (value) => moneyFormat.format(value)
export const count = (value) => countFormat.format(value)

// Every request sends the conversation again, mostly from cache, so cache reads would swamp the rest in one number.
export function tokenSplit(list) {
  const cached = sum(list.map((tokens) => tokens.cache.read))
  const tokens = sum(list.map(totalTokens)) - cached
  return `${count(tokens)} tokens${cached > 0 ? ` + ${count(cached)} cached` : ""}`
}

export function duration(ms) {
  const seconds = Math.round(ms / 1000)
  if (seconds < 60) return `${seconds}s`
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m ${seconds % 60}s`
  return `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`
}

// Undefined when the prompt that started the turn is not loaded: OpenCode pages transcripts, so a sum would be partial.
export function lastTurn(messages) {
  const start = messages.findLastIndex((message) => message.type === "user")
  if (start === -1) return
  const steps = messages.slice(start).filter((message) => message.type === "assistant" && message.time.completed)
  if (steps.length === 0) return
  return {
    cost: sum(steps.map((step) => step.cost ?? 0)),
    tokens: steps.flatMap((step) => step.tokens ?? []),
    time: sum(steps.map((step) => step.time.completed - step.time.created)),
  }
}

// One row per top-level session, most recently active first, with its subagents' usage added in.
export function sessionRows(sessions, from = 0) {
  const byID = new Map(sessions.map((session) => [session.id, session]))
  const root = (session) => {
    const parent = byID.get(session.parentID)
    return parent ? root(parent) : session
  }
  return [...Map.groupBy(sessions, (session) => root(session).id)]
    .map(([id, family]) => ({
      name: byID.get(id).title ?? "Untitled",
      projectID: byID.get(id).projectID,
      cost: sum(family.map((session) => session.cost)),
      tokens: sum(family.map((session) => totalTokens(session.tokens))),
      updated: Math.max(...family.map((session) => session.time.updated)),
    }))
    .filter((row) => row.updated >= from)
    .sort((a, b) => b.updated - a.updated)
}

// Length is proportional to value, in eighths of a cell. Anything above zero stays visible.
export function bar(value, max, width) {
  if (!(value > 0)) return ""
  const eighths = Math.max(1, Math.round((value / max) * width * 8))
  return "█".repeat(Math.floor(eighths / 8)) + ["", "▏", "▎", "▍", "▌", "▋", "▊", "▉"][eighths % 8]
}

// Splits width between the values. Rounding the running total keeps the pieces adding up to width.
export function shares(values, width) {
  const total = sum(values)
  if (total === 0) return values.map(() => 0)
  const edge = (index) => Math.round((sum(values.slice(0, index)) / total) * width)
  return values.map((_, index) => edge(index + 1) - edge(index))
}

// Column chart as lines of text, top line first.
export function columns(values, height, width) {
  const max = Math.max(...values)
  return Array.from({ length: height }, (_, line) => {
    const below = (height - 1 - line) * 8
    return values
      .map((value) => {
        const eighths = value > 0 ? Math.max(1, Math.round((value / max) * height * 8)) : 0
        return " ▁▂▃▄▅▆▇█"[Math.min(8, Math.max(0, eighths - below))].repeat(width)
      })
      .join(" ")
  })
}

const midnight = (time, days = 0) => {
  const date = new Date(time)
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days)
}
const localDay = (date) => new Date(`${date}T00:00`)

// Seven weekday lines (Sunday first), one cell per week: undefined outside the range, 0 for no steps, else 1 to 4.
export function heatmap(activity, { from, to }, maxWeeks) {
  const levels = new Map()
  const max = Math.max(...activity.map((day) => day.steps))
  for (const day of activity) levels.set(localDay(day.date).getTime(), Math.ceil((day.steps / max) * 4))
  const first = midnight(from)
  const last = midnight(to)
  const lastSunday = midnight(last, -last.getDay())
  const weeks = Math.round((lastSunday - midnight(first, -first.getDay())) / (7 * DAY)) + 1
  const shown = Math.min(weeks, maxWeeks)
  const start = midnight(lastSunday, -7 * (shown - 1))
  return {
    start: first > start ? first : start,
    clipped: shown < weeks,
    lines: Array.from({ length: 7 }, (_, weekday) =>
      Array.from({ length: shown }, (_, week) => {
        const day = midnight(start, week * 7 + weekday)
        if (day >= first && day <= last) return levels.get(day.getTime()) ?? 0
      }),
    ),
  }
}

const MAX_PERIODS = 31

// Equal runs of whole local days covering the range, at most MAX_PERIODS of them.
export function periods({ from, to }) {
  const first = midnight(from)
  const days = Math.round((midnight(to) - first) / DAY) + 1
  const size = Math.ceil(days / MAX_PERIODS)
  return Array.from({ length: Math.ceil(days / size) }, (_, index) => ({
    from: Math.max(from, midnight(first, index * size).getTime()),
    to: Math.min(to, midnight(first, (index + 1) * size).getTime()),
  }))
}

// OpenCode reports steps per day but not cost, so ask for each period that had activity.
export function loadTrend(client, { range, activity }) {
  const days = activity.map((day) => localDay(day.date).getTime())
  return Promise.all(
    periods(range).map(async (period) => {
      const start = midnight(period.from).getTime()
      if (!days.some((day) => day >= start && day < period.to)) return { ...period, cost: 0, tokens: 0, steps: 0 }
      const usage = await client.experimental.session.stats({ ...period, tools: "none" })
      return { ...period, cost: usage.cost, tokens: totalTokens(usage.tokens), steps: usage.steps }
    }),
  )
}

const folder = (path) => path.split(/[\\/]/).filter(Boolean).at(-1)

export async function loadUsage(client, days) {
  const from = days && Date.now() - days * DAY
  // Activity is dated in UTC unless told otherwise.
  const timezone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const stats = (project, tools = "none") => client.experimental.session.stats({ from, project, timezone, tools })
  const [total, projects, sessions] = await Promise.all([
    stats(undefined, "detail"),
    client.project.list(),
    // shortcut: one unpaged request, about 0.6 KB per session; follow cursor.next if histories outgrow the limit
    client.session.list({ limit: 100_000 }),
  ])
  // Sessions can outlive their entry in the project list, so fall back to the folder they ran in.
  const names = new Map([
    ...sessions.data.map((session) => [session.projectID, folder(session.location.directory)]),
    ...projects.map((project) => [project.id, project.name || folder(project.canonical) || project.id]),
  ])
  const rows = sessionRows(sessions.data, from)
  const byProject = await Promise.all(
    [...new Set(rows.map((row) => row.projectID))].map(async (id) => {
      const usage = await stats(id)
      return { name: names.get(id) ?? id, cost: usage.cost, tokens: totalTokens(usage.tokens), count: usage.sessions }
    }),
  )
  return {
    total,
    projects: byProject.filter((row) => row.tokens > 0).sort((a, b) => b.tokens - a.tokens),
    models: total.models.map((item) => ({
      name: `${item.model.providerID}/${item.model.id}${item.model.variant ? ` (${item.model.variant})` : ""}`,
      cost: item.cost,
      tokens: totalTokens(item.tokens),
      parts: item.tokens,
      count: item.steps,
    })),
    sessions: rows.map((row) => ({ ...row, project: names.get(row.projectID) ?? row.projectID })),
  }
}
