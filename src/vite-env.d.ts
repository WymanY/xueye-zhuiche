/// <reference types="vite/client" />

interface Window {
  __game?: {
    snapshot: () => Record<string, number | string>
  }
}
