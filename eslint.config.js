/**
 * 🎯 Yiveno ESLint 配置（简化版）
 * 前后端统一配置，专为 Bun + Vue + TypeScript 优化
 */

import { fileURLToPath } from 'node:url'
import js from '@eslint/js'
import pluginVue from 'eslint-plugin-vue'
import tseslint from 'typescript-eslint'
import prettierConfig from 'eslint-config-prettier'
import unusedImports from 'eslint-plugin-unused-imports'
import yivenoVueTemplatePlugin from './eslint/yiveno-vue-template-redlines.mjs'

const repoRoot = fileURLToPath(new URL('.', import.meta.url))
const extensionRoot = fileURLToPath(new URL('./extension', import.meta.url))
const websiteRoot = fileURLToPath(new URL('./website', import.meta.url))
const probeRoot = fileURLToPath(new URL('./packages/yiveno-probe', import.meta.url))

/**
 * flat config 的 files/ignores 相对本文件（仓库根），与 process.cwd 无关。
 * GATE-01：禁止按 cwd 裁成 `src/**`——从 extension/ 子目录跑时会匹配不到 `extension/src/**`。
 */
const extensionVueFiles = ['extension/src/**/*.vue']
const extensionTsFiles = ['extension/src/**/*.{ts,tsx}', 'extension/tests/**/*.{ts,tsx}']
const extensionScriptTsFiles = ['extension/scripts/**/*.ts']
const workerTsFiles = ['worker/src/**/*.ts']
const websiteTsFiles = ['website/src/**/*.{ts,tsx}']
const websiteVueFiles = ['website/src/**/*.vue']
/** @yiveno/probe：DEV Console Vue（根目录 lint / lint-staged 须能解析 SFC + import type） */
const probeVueFiles = ['packages/yiveno-probe/src/**/*.vue']
const testFiles = [
  'extension/src/tests/**/*.{ts,tsx,js}',
  'extension/src/**/*.test.{ts,tsx,js}',
  'extension/src/**/*.spec.{ts,tsx,js}',
  'extension/src/**/__tests__/**/*.{ts,tsx,js}',
  'extension/tests/**/*.{ts,tsx,js}',
  'extension/tests/**/*.test.{ts,tsx,js}',
  'extension/tests/**/*.spec.{ts,tsx,js}',
  'worker/src/**/*.test.{ts,tsx,js}',
  'worker/src/**/*.spec.{ts,tsx,js}'
]

const vueParser = pluginVue.configs['flat/recommended'][1].languageOptions.parser

/** Vue SFC 解析配置（放在配置末尾，避免 parserOptions 被 architecture 规则块覆盖） */
function createVueLanguageOptions(tsconfigRoot) {
  return {
    parser: vueParser,
    parserOptions: {
      parser: tseslint.parser,
      extraFileExtensions: ['.vue'],
      ecmaVersion: 'latest',
      sourceType: 'module',
      projectService: true,
      tsconfigRootDir: tsconfigRoot
    }
  }
}

// ============================================================================
// 📦 公共配置
// ============================================================================

const commonGlobals = {
  console: 'readonly',
  setTimeout: 'readonly',
  setInterval: 'readonly',
  clearTimeout: 'readonly',
  clearInterval: 'readonly',
  fetch: 'readonly',
  URL: 'readonly',
  Response: 'readonly',
  Request: 'readonly',
  Headers: 'readonly',
  AbortController: 'readonly',
  performance: 'readonly',
  process: 'readonly',
  Buffer: 'readonly',
  global: 'readonly'
}

const bunGlobals = {
  Bun: 'readonly',
  ...commonGlobals
}

const workerGlobals = {
  ...commonGlobals,
  URLSearchParams: 'readonly',
  FormData: 'readonly',
  ReadableStream: 'readonly',
  WritableStream: 'readonly',
  TransformStream: 'readonly',
  crypto: 'readonly',
  btoa: 'readonly',
  atob: 'readonly',
  TextEncoder: 'readonly',
  TextDecoder: 'readonly'
}

const chromeGlobals = {
  ...commonGlobals,
  chrome: 'readonly',
  indexedDB: 'readonly'
}

const serviceWorkerGlobals = {
  ...chromeGlobals,
  self: 'readonly',
  clients: 'readonly'
}

/** JS 文件使用的完整代码质量规则 */
const commonCodeQualityRules = {
  'no-console': ['error', { allow: ['warn', 'error'] }],
  'no-debugger': 'error',
  'no-alert': 'error',
  'no-eval': 'error',
  'no-implied-eval': 'error',
  'no-new-func': 'error',
  'no-unreachable': 'error',
  'no-undef': 'error',
  'prefer-const': 'error',
  'no-var': 'error',
  'no-empty': 'warn'
}

/**
 * TS/Vue 运行时质量规则（合入 commonCodeQualityRules 子集，不含 no-undef）
 * TypeScript 已负责名称解析，ESLint no-undef 在 TS/Vue 下容易误报。
 */
const typescriptCodeQualityRules = {
  'no-console': commonCodeQualityRules['no-console'],
  'no-debugger': commonCodeQualityRules['no-debugger'],
  'no-alert': commonCodeQualityRules['no-alert'],
  'no-eval': commonCodeQualityRules['no-eval'],
  'no-implied-eval': commonCodeQualityRules['no-implied-eval'],
  'no-new-func': commonCodeQualityRules['no-new-func'],
  'no-unreachable': commonCodeQualityRules['no-unreachable'],
  'prefer-const': commonCodeQualityRules['prefer-const'],
  'no-var': commonCodeQualityRules['no-var'],
  'no-empty': commonCodeQualityRules['no-empty']
}

/** 仅用于纯 JS 文件；TS/Vue 格式由 Prettier 负责 */
const commonStyleRules = {
  'prefer-template': 'error',
  'object-shorthand': 'error',
  'prefer-arrow-callback': 'error',
  'no-duplicate-imports': 'error',
  'no-throw-literal': 'error',
  'prefer-promise-reject-errors': 'error',
  'no-return-await': 'error',
  'prefer-numeric-literals': 'error',
  'no-implicit-coercion': 'error',
  radix: 'error'
}

const unusedImportsConfig = {
  'unused-imports/no-unused-imports': 'error',
  'unused-imports/no-unused-vars': [
    'warn',
    {
      vars: 'all',
      varsIgnorePattern: '^_',
      args: 'after-used',
      argsIgnorePattern: '^_',
      ignoreRestSiblings: true,
      caughtErrorsIgnorePattern: '^_'
    }
  ]
}

/**
 * ESLint 职责：架构铁律、Vue 响应式安全、TS 类型安全、未使用 import。
 * 格式统一交给 Prettier；复杂度/嵌套深度不做 ESLint 门禁。
 */
const typescriptCommonRules = {
  '@typescript-eslint/no-explicit-any': 'error',
  '@typescript-eslint/no-unused-vars': 'off',
  '@typescript-eslint/no-unused-expressions': 'off',
  'no-unreachable': 'error',
  '@typescript-eslint/no-non-null-assertion': 'off',
  '@typescript-eslint/no-var-requires': 'error',
  '@typescript-eslint/no-namespace': 'error',
  '@typescript-eslint/no-empty-function': 'off',
  '@typescript-eslint/ban-ts-comment': 'warn',
  '@typescript-eslint/no-empty-object-type': 'off',
  '@typescript-eslint/no-require-imports': 'off',
  // 允许 import('pkg').Type（动态 import 取类型）；仍偏好 type-only 静态 import
  '@typescript-eslint/consistent-type-imports': ['warn', { disallowTypeAnnotations: false }],
  '@typescript-eslint/no-floating-promises': 'warn',
  'no-async-promise-executor': 'error',
  'require-atomic-updates': 'off', // Vue ref 跨 await 赋值易误报；真实竞态靠代码审查 / 测试
  'no-shadow': 'off',
  '@typescript-eslint/no-shadow': 'error',
  ...unusedImportsConfig
}

const vueCommonRules = {
  'vue/multi-word-component-names': 'off',
  'vue/attribute-hyphenation': 'off',
  'vue/max-attributes-per-line': 'off',
  'vue/html-indent': 'off',
  'vue/html-closing-bracket-newline': 'off',
  'vue/html-closing-bracket-spacing': 'off',
  'vue/singleline-html-element-content-newline': 'off',
  'vue/multiline-html-element-content-newline': 'off',
  'vue/no-v-html': 'off',
  'vue/no-use-v-if-with-v-for': 'off',
  'vue/require-default-prop': 'off',
  'vue/no-required-prop-with-default': 'off',
  'vue/no-side-effects-in-computed-properties': 'error',
  'vue/no-mutating-props': 'error',
  'vue/no-async-in-computed-properties': 'error',
  'vue/no-ref-as-operand': 'error',
  'vue/no-watch-after-await': 'error',
  'vue/require-explicit-emits': 'warn',
  'vue/no-ref-object-reactivity-loss': 'error',
  'vue/no-setup-props-reactivity-loss': 'error',
  'vue/component-name-in-template-casing': ['error', 'PascalCase'],
  'vue/custom-event-name-casing': ['error', 'camelCase'],
  'vue/define-macros-order': [
    'warn',
    {
      order: ['defineOptions', 'defineProps', 'defineEmits', 'defineSlots']
    }
  ],
  'vue/block-order': [
    'error',
    {
      order: ['script', 'template', 'style']
    }
  ],
  'vue/no-deprecated-slot-attribute': 'off',
  'vue/no-deprecated-slot-scope-attribute': 'error',
  'vue/no-v-for-template-key': 'error',
  'vue/no-useless-v-bind': 'off',
  'vue/no-useless-mustaches': 'off',
  'vue/prefer-true-attribute-shorthand': 'off'
}

/** chrome.bookmarks.* 调用检测（含 onCreated.addListener 等链式调用） */
const chromeBookmarksCallSelectors = [
  {
    selector:
      "CallExpression[callee.object.object.name='chrome'][callee.object.property.name='bookmarks']",
    message:
      '禁止直接调用 chrome.bookmarks.*，请使用 chrome.runtime.sendMessage 通知 Background Script，或通过 infrastructure adapter'
  },
  {
    selector:
      "CallExpression[callee.object.object.object.name='chrome'][callee.object.object.property.name='bookmarks']",
    message:
      '禁止直接调用 chrome.bookmarks.*，请使用 chrome.runtime.sendMessage 通知 Background Script，或通过 infrastructure adapter'
  }
]

/** chrome.tabs.* 调用检测（presentation 层禁止直连） */
const chromeTabsCallSelectors = [
  {
    selector:
      "CallExpression[callee.object.object.name='chrome'][callee.object.property.name='tabs']",
    message:
      '禁止在 presentation 层直接调用 chrome.tabs.*，请通过 application/browser 服务或 Background Script'
  },
  {
    selector:
      "CallExpression[callee.object.object.object.name='chrome'][callee.object.object.property.name='tabs']",
    message:
      '禁止在 presentation 层直接调用 chrome.tabs.*，请通过 application/browser 服务或 Background Script'
  }
]

/** pages：禁 JS 写 style.top/left 做布局定位（仪式/浮层在 content 与 ui ritual，不进 pages） */
const pagesJsGeometryPositionSelectors = [
  {
    selector:
      "AssignmentExpression[left.type='MemberExpression'][left.property.name='top'][left.object.type='MemberExpression'][left.object.property.name='style']",
    message:
      'pages 禁 JS 写 style.top 定位；布局用 CSS/token。选区工具栏 / 删除碎纸仪式等放 content 或 ui ritual'
  },
  {
    selector:
      "AssignmentExpression[left.type='MemberExpression'][left.property.name='left'][left.object.type='MemberExpression'][left.object.property.name='style']",
    message:
      'pages 禁 JS 写 style.left 定位；布局用 CSS/token。选区工具栏 / 删除碎纸仪式等放 content 或 ui ritual'
  }
]

const storageRestrictionSelectors = [
  {
    selector: "CallExpression[callee.object.name='localStorage']",
    message: 'Chrome Extension 中禁止使用 localStorage，请使用 chrome.storage.local'
  },
  {
    selector: "CallExpression[callee.object.name='sessionStorage']",
    message: 'Chrome Extension 中禁止使用 sessionStorage，请使用 chrome.storage.session'
  }
]

const backgroundImportPatterns = [
  {
    group: ['**/background/**', '@/background/**'],
    message:
      '禁止导入 background 层。请将共享逻辑移到 infrastructure/ 层，或通过 chrome.runtime.sendMessage 通信。'
  }
]

/** 直连 @supabase/supabase-js 禁项（须拼进各层 no-restricted-imports，不可单独后置覆盖） */
const supabaseImportPaths = [
  {
    name: '@supabase/supabase-js',
    message: '请使用 @/infrastructure/supabase/client 而不是直接导入'
  }
]

const coreUiImportPatterns = [
  {
    group: [
      '@/application/**',
      '@/components/**',
      '@/pages/**',
      '@/stores/**',
      '../application/**',
      '../components/**',
      '../pages/**',
      '../stores/**'
    ],
    message: 'core 层禁止依赖 application / UI / store。请将纯领域逻辑保持在 core 内。'
  }
]

const applicationUiImportPatterns = [
  {
    group: ['@/components/**', '@/pages/**', '../components/**', '../pages/**'],
    message: 'application 层禁止依赖 UI 组件/页面。'
  }
]

const indexedDbImportPatterns = [
  {
    group: [
      '@/infrastructure/indexeddb/manager',
      '@/infrastructure/indexeddb/manager.ts',
      '**/infrastructure/indexeddb/manager',
      '**/infrastructure/indexeddb/manager.ts',
      '@/infrastructure/indexeddb/memory-item-repository',
      '@/infrastructure/indexeddb/memory-item-repository.ts',
      '@/infrastructure/indexeddb/keyword-index-repository',
      '@/infrastructure/indexeddb/keyword-index-repository.ts',
      '@/infrastructure/indexeddb/memory-db',
      '@/infrastructure/indexeddb/memory-db.ts',
      '@/infrastructure/indexeddb/memory-db-definition',
      '@/infrastructure/indexeddb/memory-db-definition.ts',
      '@/infrastructure/indexeddb/keyword-index-types',
      '@/infrastructure/indexeddb/keyword-index-types.ts',
      '**/infrastructure/indexeddb/memory-item-repository',
      '**/infrastructure/indexeddb/memory-item-repository.ts',
      '**/infrastructure/indexeddb/keyword-index-repository',
      '**/infrastructure/indexeddb/keyword-index-repository.ts',
      '**/infrastructure/indexeddb/memory-db',
      '**/infrastructure/indexeddb/memory-db.ts',
      '**/infrastructure/indexeddb/memory-db-definition',
      '**/infrastructure/indexeddb/memory-db-definition.ts',
      '**/infrastructure/indexeddb/keyword-index-types',
      '**/infrastructure/indexeddb/keyword-index-types.ts'
    ],
    message:
      'core / UI / store 层禁止直连 IndexedDB，请通过 application 层或 chrome.runtime.sendMessage。'
  }
]

const infraVueImportPatterns = [
  {
    group: ['**/*.vue'],
    message: 'infrastructure 子目录禁止依赖 Vue 组件；UI 组件仅允许位于 extension/src/ui/**。'
  }
]

/** core 层 chrome / Web Storage 禁项 */
const coreChromeSyntaxSelectors = [
  {
    selector: "CallExpression[callee.object.name='chrome']",
    message:
      'core 层禁止调用 chrome.*，请通过 infrastructure/browser adapter 或 background handler。'
  },
  {
    selector: "MemberExpression[object.name='chrome'][property.name='i18n']",
    message: 'core 层禁止访问 chrome.i18n，请通过注入的 t() 或 infrastructure/i18n 模块。'
  },
  {
    selector: "CallExpression[callee.object.name='localStorage']",
    message: 'core 层禁止使用 localStorage，请使用 chrome.storage.local 经 infrastructure。'
  },
  {
    selector: "CallExpression[callee.object.name='sessionStorage']",
    message: 'core 层禁止使用 sessionStorage，请使用 chrome.storage.session 经 infrastructure。'
  },
  {
    selector: "MemberExpression[object.name='window'][property.name='localStorage']",
    message: 'core 层禁止访问 window.localStorage，service worker 无 window。'
  },
  {
    selector: "MemberExpression[object.name='window'][property.name='sessionStorage']",
    message: 'core 层禁止访问 window.sessionStorage，service worker 无 window。'
  }
]

/** 非 background/offscreen/browser：书签 API + Web Storage */
const extensionBookmarksAndStorageSyntax = [
  ...chromeBookmarksCallSelectors,
  ...storageRestrictionSelectors
]

/** chrome.bookmarks 允许直连的层（与既有 ignores 一致） */
const chromeBookmarksAllowedIgnores = [
  'extension/src/background/**',
  'extension/src/offscreen/**',
  'extension/src/infrastructure/browser/**'
]

/** infrastructure 非 ui 子目录（禁 .vue） */
const infrastructureNonUiFiles = [
  'extension/src/infrastructure/identity/**/*.{ts,vue}',
  'extension/src/infrastructure/storage/**/*.{ts,vue}',
  'extension/src/infrastructure/ai/**/*.{ts,vue}',
  'extension/src/infrastructure/auth/**/*.{ts,vue}',
  'extension/src/infrastructure/browser/**/*.{ts,vue}',
  'extension/src/infrastructure/logging/**/*.{ts,vue}',
  'extension/src/infrastructure/analytics/**/*.{ts,vue}',
  'extension/src/infrastructure/indexeddb/**/*.{ts,vue}',
  'extension/src/infrastructure/messaging/**/*.{ts,vue}',
  'extension/src/infrastructure/i18n/**/*.{ts,vue}',
  'extension/src/infrastructure/debug/**/*.{ts,vue}',
  'extension/src/infrastructure/recall/**/*.{ts,vue}',
  'extension/src/infrastructure/sync/**/*.{ts,vue}',
  'extension/src/infrastructure/mcp/**/*.{ts,vue}'
]

// ============================================================================
// 🎯 主配置
// ============================================================================

export default [
  {
    ignores: [
      '**/node_modules/**',
      '**/dist/**',
      '**/.nuxt/**',
      '**/.output/**',
      '**/build/**',
      '**/.wrangler/**',
      '**/.cache/**',
      '**/.vite/**',
      '**/.vite-temp/**',
      '**/.tmp/**',
      '**/*.tsbuildinfo',
      '**/*.log',
      '**/coverage/**',
      '**/.astro/**',
      '**/docs/**',
      '**/scripts/**/*.cjs',
      '**/*.md',
      // flat config 自检时 unused-imports 会把模块顶层 const 误报为 type-only（eslint 10）
      'eslint.config.js',
      '.lintstagedrc.js',
      'vite.config.ts',
      'vitest.config.mts',
      '**/.vue-global-types/**',
      '**/vite-env.d.ts',
      '**/.venv/**',
      '**/*.min.js',
      '**/.git/**',
      '**/bun.lockb',
      '**/*.lock',
      '**/*.sh',
      '**/*.bash',
      '**/*.py',
      // wrangler types 生成物：体积大且会被 types:gen 覆盖（与 lint-staged 一致）
      'worker/worker-configuration.d.ts',
      '**/worker-configuration.d.ts'
    ]
  },

  {
    plugins: {
      '@typescript-eslint': tseslint.plugin
    }
  },

  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'module',
      globals: {
        ...bunGlobals,
        chrome: 'readonly'
      }
    },
    plugins: {
      'unused-imports': unusedImports
    },
    rules: {
      ...js.configs.recommended.rules,
      ...commonCodeQualityRules,
      ...commonStyleRules,
      'no-unused-vars': 'off',
      ...unusedImportsConfig,
      'sort-imports': [
        'error',
        {
          ignoreCase: true,
          ignoreDeclarationSort: true,
          ignoreMemberSort: false
        }
      ]
    }
  },

  ...pluginVue.configs['flat/recommended'],

  // 仅作用于 TS 文件，避免 tseslint parser 覆盖 Vue SFC 解析
  ...tseslint.configs.recommended.map(config => ({
    ...config,
    files: config.files ?? ['**/*.{ts,tsx,mts,cts}']
  })),

  {
    files: extensionVueFiles,
    plugins: {
      'unused-imports': unusedImports,
      '@typescript-eslint': tseslint.plugin
    },
    rules: {
      ...typescriptCodeQualityRules,
      ...vueCommonRules,
      ...typescriptCommonRules
    }
  },

  // ES-1：仅 extension pages（原语目录天然豁免）
  {
    files: ['extension/src/pages/**/*.vue'],
    plugins: {
      yiveno: yivenoVueTemplatePlugin
    },
    rules: {
      'yiveno/vue-template-redlines': 'error'
    }
  },

  {
    files: websiteVueFiles,
    plugins: {
      'unused-imports': unusedImports,
      '@typescript-eslint': tseslint.plugin
    },
    rules: {
      ...typescriptCodeQualityRules,
      ...vueCommonRules,
      ...typescriptCommonRules
    }
  },

  {
    files: probeVueFiles,
    plugins: {
      'unused-imports': unusedImports,
      '@typescript-eslint': tseslint.plugin
    },
    rules: {
      ...typescriptCodeQualityRules,
      ...vueCommonRules,
      ...typescriptCommonRules
    }
  },

  {
    files: extensionTsFiles,
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        projectService: true,
        tsconfigRootDir: extensionRoot
      }
    },
    plugins: {
      'unused-imports': unusedImports,
      '@typescript-eslint': tseslint.plugin
    },
    rules: {
      ...typescriptCodeQualityRules,
      ...typescriptCommonRules
    }
  },

  {
    files: extensionScriptTsFiles,
    rules: {
      '@typescript-eslint/no-unused-vars': [
        'error',
        {
          caughtErrors: 'all',
          caughtErrorsIgnorePattern: '^_',
          argsIgnorePattern: '^_',
          varsIgnorePattern: '^_'
        }
      ]
    }
  },

  {
    files: workerTsFiles,
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        projectService: true,
        tsconfigRootDir: repoRoot
      }
    },
    plugins: {
      'unused-imports': unusedImports,
      '@typescript-eslint': tseslint.plugin
    },
    rules: {
      ...typescriptCodeQualityRules,
      ...typescriptCommonRules
    }
  },

  {
    files: websiteTsFiles,
    languageOptions: {
      parser: tseslint.parser,
      parserOptions: {
        ecmaVersion: 'latest',
        sourceType: 'module',
        projectService: true,
        tsconfigRootDir: websiteRoot
      }
    },
    plugins: {
      'unused-imports': unusedImports,
      '@typescript-eslint': tseslint.plugin
    },
    rules: {
      ...typescriptCodeQualityRules,
      ...typescriptCommonRules
    }
  },

  // =========================================================================
  // GATE-01 架构铁律：每层一块；块内合并该层全部 no-restricted-imports / syntax，
  // 禁止后置块整块覆盖。files 一律相对仓根（与 cwd 无关）。
  // =========================================================================

  // core：DDD import 禁项 + chrome/Web Storage；bookmarks 已被 chrome.* 调用禁覆盖
  {
    files: ['extension/src/core/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: supabaseImportPaths,
          patterns: [
            ...backgroundImportPatterns,
            ...coreUiImportPatterns,
            ...indexedDbImportPatterns
          ]
        }
      ],
      'no-restricted-syntax': ['error', ...coreChromeSyntaxSelectors]
    }
  },

  // application：禁 UI + background + supabase；禁 chrome.bookmarks / Web Storage
  {
    files: ['extension/src/application/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: supabaseImportPaths,
          patterns: [...backgroundImportPatterns, ...applicationUiImportPatterns]
        }
      ],
      'no-restricted-syntax': ['error', ...extensionBookmarksAndStorageSyntax]
    }
  },

  // infrastructure 非 ui：禁 .vue + background + supabase；禁 bookmarks / Web Storage
  // （browser/ 在 ignores 中豁免 bookmarks+storage，但仍禁 .vue / supabase / background）
  {
    files: infrastructureNonUiFiles,
    ignores: chromeBookmarksAllowedIgnores,
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: supabaseImportPaths,
          patterns: [...backgroundImportPatterns, ...infraVueImportPatterns]
        }
      ],
      'no-restricted-syntax': ['error', ...extensionBookmarksAndStorageSyntax]
    }
  },
  // browser adapter：允许 chrome.bookmarks；仍禁 .vue / background / supabase
  {
    files: ['extension/src/infrastructure/browser/**/*.{ts,vue}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: supabaseImportPaths,
          patterns: [...backgroundImportPatterns, ...infraVueImportPatterns]
        }
      ]
    }
  },

  // UI / store：禁 background + IndexedDB + supabase；禁 bookmarks / Web Storage
  {
    files: [
      'extension/src/pages/**/*.{ts,vue}',
      'extension/src/components/**/*.{ts,vue}',
      'extension/src/composables/**/*.ts',
      'extension/src/stores/**/*.ts'
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: supabaseImportPaths,
          patterns: [...backgroundImportPatterns, ...indexedDbImportPatterns]
        }
      ],
      'no-restricted-syntax': ['error', ...extensionBookmarksAndStorageSyntax]
    }
  },

  // pages：在上一块 syntax 基础上叠加 chrome.tabs + JS 几何定位禁令（同层合并，避免后置覆盖丢 bookmarks）
  {
    files: ['extension/src/pages/**/*.{ts,tsx,vue,js}'],
    rules: {
      'no-restricted-syntax': [
        'error',
        ...extensionBookmarksAndStorageSyntax,
        ...chromeTabsCallSelectors,
        ...pagesJsGeometryPositionSelectors
      ]
    }
  },

  // 其余 extension/src（content / dev / ui / …）：禁 bookmarks+storage+supabase
  {
    files: ['extension/src/**/*.{ts,tsx,vue,js}'],
    ignores: [
      'extension/src/core/**',
      'extension/src/application/**',
      'extension/src/pages/**',
      'extension/src/components/**',
      'extension/src/composables/**',
      'extension/src/stores/**',
      ...infrastructureNonUiFiles,
      ...chromeBookmarksAllowedIgnores
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: supabaseImportPaths
        }
      ],
      'no-restricted-syntax': ['error', ...extensionBookmarksAndStorageSyntax]
    }
  },

  // background / offscreen：仅 supabase（bookmarks 允许）
  {
    files: [
      'extension/src/background/**/*.{ts,tsx,vue,js}',
      'extension/src/offscreen/**/*.{ts,tsx,vue,js}'
    ],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: supabaseImportPaths
        }
      ]
    }
  },

  // Service Worker：无 window / document / localStorage（用 chrome.storage.*）
  {
    files: ['extension/src/background/**/*.{ts,tsx,js}'],
    rules: {
      'no-restricted-globals': [
        'error',
        {
          name: 'window',
          message: 'Service Worker 无 window；用 self / chrome.*'
        },
        {
          name: 'document',
          message: 'Service Worker 无 document；DOM 属 pages / content'
        },
        {
          name: 'localStorage',
          message: 'Service Worker 禁止 localStorage；用 chrome.storage.local'
        }
      ]
    }
  },

  {
    files: ['worker/**/*.js'],
    languageOptions: {
      globals: {
        ...workerGlobals,
        Bun: 'readonly',
        __dirname: 'readonly',
        __filename: 'readonly'
      }
    },
    rules: {
      'no-process-exit': 'warn',
      'no-sync': 'warn',
      'no-console': ['error', { allow: ['warn', 'error'] }],
      'prefer-template': 'error',
      'prefer-const': 'error',
      'no-var': 'error',
      'no-unused-vars': 'warn',
      'no-magic-numbers': 'off'
    }
  },

  {
    files: ['worker/**/*.ts'],
    rules: {
      '@typescript-eslint/no-explicit-any': 'error',
      '@typescript-eslint/no-unsafe-member-access': 'off',
      '@typescript-eslint/no-unsafe-assignment': 'off',
      '@typescript-eslint/no-unsafe-argument': 'off'
    }
  },

  {
    files: ['background.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: {
        ...serviceWorkerGlobals,
        openManagementPageWithAI: 'readonly'
      }
    },
    rules: {
      'no-undef': 'error',
      'no-console': ['error', { allow: ['warn', 'error'] }],
      'no-empty': 'warn',
      'no-unused-vars': 'error',
      'no-case-declarations': 'error',
      'no-useless-escape': 'warn',
      'no-magic-numbers': 'off'
    }
  },

  {
    files: ['page-fetcher.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'module',
      globals: {
        ...chromeGlobals,
        Promise: 'readonly',
        Date: 'readonly',
        Map: 'readonly'
      }
    },
    rules: {
      'no-unused-vars': 'warn',
      '@typescript-eslint/no-unused-vars': 'warn'
    }
  },

  // 扩展页首帧 FOUC 经典脚本：浏览器全局（非 Bun/Node）；保持 classic IIFE 语义
  // files 相对 eslint.config.js（仓根），勿用 eslintScopePath（子目录 cwd 会裁成匹配不到的 public/...）
  {
    files: ['extension/public/scripts/**/*.js'],
    languageOptions: {
      ecmaVersion: 2022,
      sourceType: 'script',
      globals: {
        window: 'readonly',
        document: 'readonly',
        localStorage: 'readonly',
        console: 'readonly'
      }
    }
  },

  // 测试文件纳入 lint，但放宽 console / Chrome API 约束（测试需 mock Chrome API）
  {
    files: testFiles,
    languageOptions: {
      parserOptions: {
        projectService: false
      }
    },
    rules: {
      'no-console': 'off',
      'no-restricted-syntax': 'off',
      'no-restricted-imports': 'off',
      '@typescript-eslint/no-unused-vars': 'off',
      'unused-imports/no-unused-vars': 'off',
      '@typescript-eslint/no-floating-promises': 'off',
      'require-atomic-updates': 'off',
      // 单测常同文件挂多个 stub 组件；不计入增量基线
      'vue/one-component-per-file': 'off'
    }
  },

  // logger / DEV expose：console 是刻意出口（非业务路径散落 log）
  {
    files: [
      'extension/src/infrastructure/logging/logger.ts',
      'extension/src/infrastructure/debug/**/*.ts',
      'extension/src/dev/probe/**/*.ts',
      'extension/src/background/main.ts'
    ],
    rules: {
      'no-console': 'off'
    }
  },

  // Vue SFC 解析（必须位于 architecture 规则之后，防止 parserOptions 被覆盖）
  {
    files: extensionVueFiles,
    languageOptions: createVueLanguageOptions(extensionRoot)
  },
  {
    files: websiteVueFiles,
    languageOptions: createVueLanguageOptions(websiteRoot)
  },
  {
    files: probeVueFiles,
    languageOptions: createVueLanguageOptions(probeRoot)
  },

  // 破坏性操作当前用 window.confirm/alert；自定义对话框落地前放行
  {
    files: [
      '**/pages/settings/Settings.vue',
      '**/pages/detail/Detail.vue',
      '**/pages/vault/Vault.vue'
    ],
    rules: {
      'no-alert': 'off'
    }
  },

  prettierConfig
]
