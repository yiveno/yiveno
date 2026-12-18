/// <reference types="vite/client" />

interface ImportMetaEnv {
  readonly VITE_API_BASE_URL?: string
  readonly VITE_WEBSITE_URL?: string
  readonly VITE_SUPABASE_URL?: string
  readonly VITE_SUPABASE_ANON_KEY?: string
}

interface ImportMeta {
  readonly env: ImportMetaEnv
}

/** DEV 探针 buildId：git HEAD short SHA（构建注入；watch 重打包不随重编变） */
declare const __YIVENO_PROBE_BUILD_ID__: string
