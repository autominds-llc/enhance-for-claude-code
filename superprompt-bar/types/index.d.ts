export type Mode = 'off' | 'always'

declare module 'claude-code' {
  interface PluginState {
    'superprompt-bar': { mode: Mode; isBusy: boolean; isReviewed: boolean; pending: string }
  }
}
