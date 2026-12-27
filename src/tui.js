/** @satisfies {import('@opencode/plugin/tui').Plugin.Definition} */
export default {
  id: "opencode-usage",
  async setup(context) {
    const { setup } = await import("./view.tsx")
    return setup(context)
  },
}
