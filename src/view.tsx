/** @jsxImportSource @opentui/solid */
import { useTerminalDimensions } from "@opentui/solid"
import { createMemo, createResource, createSignal, For, Match, Show, Switch } from "solid-js"
import { bar, columns, count, duration, heatmap, lastTurn, loadTrend, loadUsage, money, shares, totalTokens } from "./usage.js"

const RANGES = [
  { title: "7d", days: 7 },
  { title: "30d", days: 30 },
  { title: "90d", days: 90 },
  { title: "All", days: undefined },
]
const VIEWS = ["Overview", "Activity", "Trend", "Tokens", "Tools"]
const SESSIONS_SHOWN = 50
const HEAT = ["·", "░", "▒", "▓", "█"]
const CHART_HEIGHT = 8
// Colorblind-safe as adjacent segments in this order. Themes may define a single hue, so these are fixed.
const COLORS = {
  dark: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b"],
  light: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac"],
}
const PARTS = [
  { title: "Cache read", value: (tokens) => tokens.cache.read },
  { title: "Input", value: (tokens) => tokens.input },
  { title: "Output", value: (tokens) => tokens.output },
  { title: "Reasoning", value: (tokens) => tokens.reasoning },
  { title: "Cache write", value: (tokens) => tokens.cache.write },
]

const day = (time) => {
  const date = new Date(time)
  const year = date.getFullYear() === new Date().getFullYear() ? undefined : "2-digit"
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric", year })
}
const percent = (value, total) => (total > 0 ? `${((value / total) * 100).toFixed(1)}%` : "–")

function Band(props) {
  const { context } = props
  const tokens = createMemo(() => {
    const session = context.data.session.get(props.sessionID)
    // Matches data.session.cost: a subagent's own session shows only itself.
    const ids = session?.parentID ? [props.sessionID] : context.data.session.family(props.sessionID)
    return ids.reduce((total, id) => {
      const info = context.data.session.get(id)
      return total + (info ? totalTokens(info.tokens) : 0)
    }, 0)
  })
  const turn = createMemo(() => lastTurn(context.data.session.message.list(props.sessionID)))
  return (
    <Show when={tokens() > 0}>
      <text fg={context.theme.text.muted} wrapMode="none" truncate>
        {`${money(context.data.session.cost(props.sessionID))} · ${count(tokens())} tokens`}
        {turn() ? ` · last turn ${money(turn().cost)}, ${count(turn().tokens)} tokens, ${duration(turn().time)}` : ""}
      </text>
    </Show>
  )
}

// `bars` holds one list of { text, fg } segments per row, drawn after the first column.
function Table(props) {
  const text = props.context.theme.text
  const Row = (row) => (
    <box flexDirection="row" width="100%">
      <text fg={row.fg} flexGrow={1} flexShrink={1} flexBasis={0} wrapMode="none" truncate>
        {row.cells[0]}
      </text>
      <Show when={props.bars}>
        <box flexDirection="row" width={props.barWidth} marginLeft={1} flexShrink={0}>
          {/* An empty text still takes up a cell. */}
          <For each={row.bar?.filter((part) => part.text)}>
            {(part) => (
              <text fg={part.fg} flexShrink={0} wrapMode="none">
                {part.text}
              </text>
            )}
          </For>
        </box>
      </Show>
      <For each={row.cells.slice(1)}>
        {(cell) => (
          <text fg={row.fg} width={12} flexShrink={0} wrapMode="none">
            {cell.padStart(12)}
          </text>
        )}
      </For>
    </box>
  )
  return (
    <box flexShrink={0} width="100%">
      <Row fg={text.muted} cells={props.head} />
      <For each={props.rows}>{(cells, index) => <Row fg={text.base} cells={cells} bar={props.bars?.[index()]} />}</For>
    </box>
  )
}

function Loaded(props) {
  const text = props.context.theme.text
  return (
    <Show
      when={!props.resource.error}
      fallback={<text fg={text.feedback.error.base}>{`Could not load usage: ${props.resource.error?.message ?? props.resource.error}`}</text>}
    >
      <Show when={!props.resource.loading && props.resource()} fallback={<text fg={text.muted}>Loading…</text>}>
        {props.children}
      </Show>
    </Show>
  )
}

function Overview(props) {
  const text = props.context.theme.text
  const row = (item) => [item.name, money(item.cost), count(item.tokens), count(item.count)]
  return (
    <>
      <Table context={props.context} head={["Project (bar: tokens)", "Cost", "Tokens", "Sessions"]} rows={props.data.projects.map(row)} {...props.ranked(props.data.projects.map((item) => item.tokens))} />
      <Table context={props.context} head={["Model (bar: tokens)", "Cost", "Tokens", "Steps"]} rows={props.data.models.map(row)} {...props.ranked(props.data.models.map((item) => item.tokens))} />
      <Table
        context={props.context}
        head={["Session (whole-session totals)", "Cost", "Tokens", "Last used"]}
        rows={props.data.sessions
          .slice(0, SESSIONS_SHOWN)
          .map((item) => [`${item.name} · ${item.project}`, money(item.cost), count(item.tokens), day(item.updated)])}
      />
      <Show when={props.data.sessions.length > SESSIONS_SHOWN}>
        <text fg={text.muted}>{`${props.data.sessions.length - SESSIONS_SHOWN} older sessions not listed`}</text>
      </Show>
    </>
  )
}

function Activity(props) {
  const text = props.context.theme.text
  const total = () => props.data.total
  const map = createMemo(() => heatmap(total().activity, total().range, Math.floor((props.width - 4) / 2)))
  const busiest = createMemo(() => total().activity.toSorted((a, b) => b.steps - a.steps).slice(0, 10))
  const Cell = (cell) => <span style={{ fg: cell.level ? props.colors[0] : text.muted }}>{`${HEAT[cell.level] ?? " "} `}</span>
  return (
    <>
      <text fg={text.base} flexShrink={0}>{`Longest streak: ${total().streak} ${total().streak === 1 ? "day" : "days"}`}</text>
      <box flexShrink={0}>
        <text fg={text.muted}>{`Steps per day, ${day(map().start)} to ${day(total().range.to)}${map().clipped ? " (older weeks do not fit)" : ""}`}</text>
        <For each={map().lines}>
          {(line, weekday) => (
            <text fg={text.muted} wrapMode="none">
              {["Sun ", "Mon ", "Tue ", "Wed ", "Thu ", "Fri ", "Sat "][weekday()]}
              <For each={line}>{(level) => <Cell level={level} />}</For>
            </text>
          )}
        </For>
        <text fg={text.muted} wrapMode="none">
          {"    none "}
          <For each={[0, 1, 2, 3, 4]}>{(level) => <Cell level={level} />}</For>
          {`${count(busiest()[0]?.steps ?? 0)} steps`}
        </text>
      </box>
      <Table
        context={props.context}
        head={["Busiest days", "Steps"]}
        rows={busiest().map((item) => [day(`${item.date}T00:00`), count(item.steps)])}
        {...props.ranked(busiest().map((item) => item.steps))}
      />
    </>
  )
}

function Columns(props) {
  const text = props.context.theme.text
  const values = () => props.periods.map(props.value)
  const max = () => Math.max(...values())
  const width = () => Math.max(1, Math.min(6, Math.floor((props.width - 10) / props.periods.length) - 1))
  const first = () => (props.periods.length > 1 ? day(props.periods[0].from) : "")
  const last = () => day(props.periods.at(-1).from)
  return (
    <box flexShrink={0}>
      <text fg={text.base}>{props.title}</text>
      <Show when={max() > 0} fallback={<text fg={text.muted}>None in this range</text>}>
        <For each={columns(values(), CHART_HEIGHT, width())}>
          {(line, index) => (
            <text fg={props.color} wrapMode="none">
              <span style={{ fg: text.muted }}>{`${(index() === 0 ? props.format(max()) : "").padStart(9)} `}</span>
              {line}
            </text>
          )}
        </For>
        <text fg={text.muted} wrapMode="none">
          {`${"0".padStart(9)} ${first().padEnd(props.periods.length * (width() + 1) - 1 - last().length)}${last()}`}
        </text>
      </Show>
    </box>
  )
}

function Trend(props) {
  const [trend] = createResource(() => props.data.total, (total) => loadTrend(props.context.client, total))
  const label = (period) => {
    const [from, to] = [day(period.from), day(period.to - 1)]
    return from === to ? from : `${from} to ${to}`
  }
  return (
    <Loaded context={props.context} resource={trend}>
      {(periods) => (
        <>
          <Columns context={props.context} title="Cost" periods={periods()} value={(item) => item.cost} format={money} width={props.width} color={props.colors[0]} />
          <Columns context={props.context} title="Tokens" periods={periods()} value={(item) => item.tokens} format={count} width={props.width} color={props.colors[0]} />
          <Table
            context={props.context}
            head={["Period", "Cost", "Tokens", "Steps"]}
            rows={periods()
              .filter((item) => item.steps > 0)
              .reverse()
              .map((item) => [label(item), money(item.cost), count(item.tokens), count(item.steps)])}
          />
        </>
      )}
    </Loaded>
  )
}

function Tokens(props) {
  const text = props.context.theme.text
  const total = () => props.data.total.tokens
  const split = (tokens) =>
    shares(PARTS.map((part) => part.value(tokens)), props.barWidth).map((width, index) => ({ text: "█".repeat(width), fg: props.colors[index] }))
  const sorted = createMemo(() => props.data.models.toSorted((a, b) => b.tokens - a.tokens))
  return (
    <>
      <Table
        context={props.context}
        head={["Token type", "Tokens", "Share"]}
        rows={PARTS.map((part) => [part.title, count(part.value(total())), percent(part.value(total()), totalTokens(total()))])}
        {...props.ranked(PARTS.map((part) => part.value(total())))}
      />
      <box flexShrink={0}>
        <text fg={text.muted} wrapMode="none">
          <For each={PARTS}>
            {(part, index) => (
              <>
                <span style={{ fg: props.colors[index()] }}>█</span>
                {` ${part.title}  `}
              </>
            )}
          </For>
        </text>
        <Table
          context={props.context}
          head={["Mix by model", "Tokens", "Cache read"]}
          rows={sorted().map((item) => [item.name, count(item.tokens), percent(item.parts.cache.read, item.tokens)])}
          bars={sorted().map((item) => split(item.parts))}
          barWidth={props.barWidth}
        />
      </box>
      <Table
        context={props.context}
        head={["Model", ...PARTS.map((part) => part.title)]}
        rows={sorted().map((item) => [item.name, ...PARTS.map((part) => count(part.value(item.parts)))])}
      />
    </>
  )
}

function Tools(props) {
  const text = props.context.theme.text
  const tools = () => props.data.total.tools
  const sorted = createMemo(() => tools().usage.toSorted((a, b) => b.calls - a.calls))
  const failing = createMemo(() => sorted().filter((item) => item.failed > 0).sort((a, b) => b.failed / b.calls - a.failed / a.calls))
  const time = (ms) => (ms === undefined ? "–" : ms < 1000 ? `${Math.round(ms)}ms` : duration(ms))
  return (
    <>
      <text fg={text.base} flexShrink={0}>
        {`${count(tools().totals.calls)} calls · ${count(tools().totals.failed)} failed · ${count(tools().totals.unfinished)} unfinished`}
      </text>
      <Table
        context={props.context}
        head={["Tool (bar: calls)", "Calls", "Median time"]}
        rows={sorted().map((item) => [item.name, count(item.calls), time(item.durationP50)])}
        {...props.ranked(sorted().map((item) => item.calls))}
      />
      <Show when={failing().length > 0}>
        <Table
          context={props.context}
          head={["Failure rate (full bar: 100%)", "Failed", "Rate"]}
          rows={failing().map((item) => [item.name, count(item.failed), percent(item.failed, item.calls)])}
          {...props.ranked(failing().map((item) => item.failed / item.calls), 1)}
        />
      </Show>
    </>
  )
}

function UsagePage(props) {
  const { context } = props
  const text = context.theme.text
  const [range, setRange] = createSignal(RANGES[1])
  const [usage] = createResource(range, ({ days }) => loadUsage(context.client, days))
  const [view, setView] = createSignal(VIEWS[0])
  const cycle = (step) => {
    setView(VIEWS[(VIEWS.indexOf(view()) + step + VIEWS.length) % VIEWS.length])
  }
  const dimensions = useTerminalDimensions()
  const width = () => dimensions().width - 4
  const barWidth = () => (width() < 100 ? 16 : 32)
  const colors = () => COLORS[context.themeMode]
  const ranked = (values, max = Math.max(...values)) => ({
    barWidth: barWidth(),
    bars: values.map((value) => [{ text: bar(value, max, barWidth()), fg: colors()[0] }]),
  })

  context.keymap.layer(() => ({
    commands: [
      { bind: "escape", title: "back", run: props.onClose },
      { bind: "tab", title: "next view", run: () => cycle(1) },
      { bind: "shift+tab", title: "previous view", run: () => cycle(-1) },
      ...RANGES.map((item, index) => ({
        bind: String(index + 1),
        title: item.title,
        run: () => {
          setRange(item)
        },
      })),
    ],
  }))

  return (
    <box width="100%" height="100%" padding={1} paddingLeft={2} paddingRight={2} gap={1} backgroundColor={context.theme.background.base}>
      <box flexDirection="row" gap={1} flexShrink={0}>
        <text fg={text.base}>
          <b>Usage</b>
        </text>
        <For each={RANGES}>
          {(item, index) => (
            <text fg={range() === item ? text.base : text.muted} wrapMode="none" flexShrink={0} onMouseUp={() => setRange(item)}>
              {range() === item ? <b>{`[${index() + 1} ${item.title}]`}</b> : ` ${index() + 1} ${item.title} `}
            </text>
          )}
        </For>
        <text fg={text.muted} wrapMode="none" flexShrink={0}>
          esc back
        </text>
      </box>
      <box flexDirection="row" gap={1} flexShrink={0}>
        <For each={VIEWS}>
          {(item) => (
            <text fg={view() === item ? text.base : text.muted} wrapMode="none" flexShrink={0} onMouseUp={() => setView(item)}>
              {view() === item ? <b>{`[${item}]`}</b> : ` ${item} `}
            </text>
          )}
        </For>
        <text fg={text.muted} wrapMode="none" flexShrink={0}>
          tab next
        </text>
      </box>
      <Loaded context={context} resource={usage}>
        {(data) => {
          const shared = { context, ranked, get data() { return data() }, get width() { return width() }, get barWidth() { return barWidth() }, get colors() { return colors() } }
          return (
            <scrollbox focused flexGrow={1} contentOptions={{ gap: 1 }}>
              <text fg={text.base} flexShrink={0}>
                {[
                  money(data().total.cost),
                  `${count(totalTokens(data().total.tokens))} tokens`,
                  `${data().total.sessions} sessions`,
                  `${data().total.subagents} subagents`,
                  `${data().total.prompts} prompts`,
                  `${data().total.activeDays} active days`,
                ].join(" · ")}
              </text>
              <Switch>
                <Match when={view() === "Overview"}><Overview {...shared} /></Match>
                <Match when={view() === "Activity"}><Activity {...shared} /></Match>
                <Match when={view() === "Trend"}><Trend {...shared} /></Match>
                <Match when={view() === "Tokens"}><Tokens {...shared} /></Match>
                <Match when={view() === "Tools"}><Tools {...shared} /></Match>
              </Switch>
            </scrollbox>
          )
        }}
      </Loaded>
    </box>
  )
}

export function setup(context) {
  let previous = { type: "home" }
  context.ui.router.register({
    name: "usage",
    render: () => <UsagePage context={context} onClose={() => context.ui.router.navigate(previous)} />,
  })
  context.keymap.layer(() => ({
    // Slash completion runs in its own input mode, which hides commands of the default one.
    mode: "global",
    commands: [
      {
        id: "opencode-usage.open",
        title: "Usage by project, model and session",
        group: "System",
        palette: true,
        slash: { name: "board" },
        run() {
          const current = context.ui.router.current()
          if (current.type === "plugin" && current.name === "usage") return
          // The router returns a mutable store, so copy the route before leaving it.
          previous = { ...current }
          context.ui.dialog.clear()
          context.ui.router.navigate({ type: "plugin", name: "usage" })
        },
      },
    ],
  }))
  context.ui.slot({
    append: "session.composer.top",
    render: (props) => <Band context={context} sessionID={props.sessionID} />,
  })
}
