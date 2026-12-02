// Temporary Batch-1 React compatibility facade stub for @mediatool/plugin-ui.
// Full React plugin UI runtime facade will be implemented in S4 Batch 5.
export const pluginUIVersion = 'react-stub-batch1'
export const components: Record<string, unknown> = {}
export function mountPluginSurface() {
  return {
    unmount() {
      // no-op in Batch 1 stub
    },
  }
}
