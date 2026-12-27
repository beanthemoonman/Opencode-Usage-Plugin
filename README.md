# opencode-usage

Usage tracking for the OpenCode TUI, modeled on [ponytail](https://github.com/DietrichGebert/ponytail)'s band and board.

- **Band** above the prompt: the session's cost and tokens (subagents included), plus the last turn's cost, tokens and model time (subagents not included).
- **`/board`**: usage charts and tables. Press `tab` and `shift+tab` to change view, `1`–`4` for 7, 30, 90 days or all history, `esc` to go back.
  - **Overview**: usage by project, model and session.
  - **Activity**: a calendar heatmap of steps per day, the longest streak and the busiest days.
  - **Trend**: cost and tokens over time, in at most 31 columns; longer ranges put several days in each.
  - **Tokens**: input, output, reasoning and cache tokens, in total and by model.
  - **Tools**: calls, median time and failure rate by tool.

The numbers come from what OpenCode already records, so past sessions show up immediately. The plugin stores nothing and sends nothing. Deleting a session in OpenCode removes it from the board.

The session table lists whole-session totals for sessions active in the range; the other tables count only usage inside the range. Models without pricing show $0.00.

## Install

Add the checkout to `plugins` in `~/.config/opencode/cli.json`, then restart OpenCode:

```json
{ "plugins": ["C:/development/Opencode-Usage"] }
```

Tested with OpenCode 2.6.7. The board uses `experimental.session.stats`, which OpenCode may change without notice.

## Test

```
npm test
```
