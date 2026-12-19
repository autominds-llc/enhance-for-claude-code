export type Mode = 'off' | 'always'
export type Offer = { version: string; note: string }

declare module 'claude-code' {
  interface PluginState {
    'superprompt-bar': { mode: Mode; isBusy: boolean; isReviewed: boolean; pending: string; offer: Offer | null }
  }
}
