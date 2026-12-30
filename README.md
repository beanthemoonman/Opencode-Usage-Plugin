# OpenCode Usage

Usage tracking for the OpenCode TUI, modeled on [ponytail](https://github.com/DietrichGebert/ponytail)'s band and board.

| View | Shows |
| --- | --- |
| Overview | Usage by project, model and session |
| Activity | Calendar heatmap of steps per day, the longest streak and the busiest days |
| Trend | Cost and tokens over time, in at most 31 columns; longer ranges put several days in each |
| Tokens | Input, output, reasoning and cache tokens, in total and by model |
| Tools | Calls, median time and failure rate by tool |

## Install locally

Use OpenCode **2.5.1 through 2.7.x**. Clone this repository, then add its directory to `~/.config/opencode/cli.json` and restart OpenCode:

```json
{
  "$schema": "https://opencode.ai/v2/cli.json",
  "plugins": ["C:/development/Opencode-Usage"]
}
```

The plugin has no dependencies to install.

## Use it

1. Open a session. The band above the prompt shows the session's cost and tokens (subagents included), plus the last turn's cost, tokens and model time (subagents not included). Tokens read from cache are counted separately: every model request reads the conversation again, so they add up quickly.
2. Enter `/board` to open the board.
3. Press `tab` and `shift+tab` to change view, `1`–`4` for 7, 30, 90 days or all history, and `esc` to go back.

## Where the numbers come from

The numbers come from what OpenCode already records, so past sessions show up immediately. The plugin stores nothing and sends nothing. Deleting a session in OpenCode removes it from the board.

The session table lists whole-session totals for sessions active in the range; everything else counts only usage inside the range. Models without pricing show $0.00.

The board uses `experimental.session.stats`, which OpenCode may change without notice.

## Verify

Run `npm test` for the calculation and chart tests. On Linux, set `USAGE_TEST_OPENCODE` to the absolute path of the OpenCode executable to include the integration test, which starts the OpenCode TUI with an isolated config, opens `/board` and steps through every view. CI runs both against OpenCode 2.5.1, 2.6.7 and 2.7.0 on every push, and against the latest release on every push and every Monday. A failure on the latest leg is an early warning and doesn't block merges.
