import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { test } from "node:test"
import { fileURLToPath } from "node:url"
import { stripVTControlCharacters } from "node:util"

const binary = process.env.USAGE_TEST_OPENCODE
// The TUI needs a terminal, which util-linux's script provides.
const skip = !binary || process.platform !== "linux"

test("OpenCode loads the plugin, opens the board and shows every view", { skip, timeout: 240_000 }, async () => {
  const root = await mkdtemp(path.join(tmpdir(), "usage-opencode-"))
  const env = { ...process.env, HOME: root, USAGE_TEST_OPENCODE: binary, TERM: "xterm-256color" }
  delete env.OPENCODE_CONFIG_DIR
  for (const key of ["DATA", "CONFIG", "STATE", "CACHE"]) env[`XDG_${key}_HOME`] = path.join(root, key.toLowerCase())
  const config = path.join(root, "config", "opencode")
  await mkdir(config, { recursive: true })
  await writeFile(path.join(config, "cli.json"), JSON.stringify({ plugins: [fileURLToPath(new URL("../", import.meta.url))] }))

  // A private server avoids the fixed port of the background service, which may already be running.
  const command = 'stty cols 180 rows 45; exec "$USAGE_TEST_OPENCODE" --standalone'
  const terminal = spawn("script", ["-qec", command, "/dev/null"], { cwd: root, env })
  const exited = once(terminal, "exit")
  let output = ""
  let check = () => {}
  let typing
  terminal.stdout.on("data", (data) => {
    output += data
    check()
  })
  const screen = () => stripVTControlCharacters(output)
  // Resolves when the pattern appears in what the TUI drew since the last send.
  const shows = (pattern) =>
    new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(Error(`No ${pattern} after 45 seconds:\n${screen().slice(-4000)}`)), 45_000)
      check = () => {
        if (!pattern.test(screen())) return
        clearTimeout(timeout)
        resolve()
      }
      check()
      exited.then(([code]) => {
        clearTimeout(timeout)
        reject(Error(`OpenCode exited: ${code}\n${screen()}`))
      }, reject)
    })
  const send = (keys) => {
    output = ""
    terminal.stdin.write(keys)
  }
  try {
    // Input is lost until the prompt is ready, so clear it and type again until the command is offered.
    typing = setInterval(() => terminal.stdin.write("\x15/board"), 2000)
    await shows(/Usage by project, model and session/)
    clearInterval(typing)
    send("\r")
    await shows(/Session \(whole-session totals\)/)
    for (const pattern of [/Longest streak: 0 days/, /None in this range/, /Mix by model/, /0 calls/]) {
      send("\t")
      await shows(pattern)
    }
    assert.doesNotMatch(screen(), /Could not load usage/)
  } finally {
    clearInterval(typing)
    terminal.kill()
    await exited
    await rm(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 })
  }
})
