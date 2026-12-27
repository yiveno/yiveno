// Stylelint configuration for Vue 3 + Vite project
// 简化配置：移除已废弃的格式化规则，只保留代码质量检查
// Uses postcss-html to parse <style> blocks in .vue SFCs.

export default {
  ignoreFiles: [
    // 构建产物
    '**/dist/**',
    '**/.nuxt/**',
    '**/.output/**',
    
    // 依赖和缓存
    '**/node_modules/**',
    '**/.vite/**',
    '**/.vite-temp/**',
    '**/.cache/**',
    
    // 测试相关
    '**/src/tests/**',
    '**/__tests__/**',
    '**/*.test.vue',
    '**/*.spec.vue',
    '**/coverage/**',

    // 文档和脚本
    '**/docs/**',
    '**/scripts/**',
    
    // 生成的类型文件
    '**/.vue-global-types/**'
  ],

  extends: ['stylelint-config-standard', 'stylelint-config-recommended-vue'],

  plugins: [
    './stylelint/no-motion-on-interaction.mjs',
    './stylelint/design-token-guards.mjs',
    './stylelint/motion-foundation-guards.mjs',
    './stylelint/no-system-colors.mjs',
    './stylelint/token-lock-spacing-radius-font.mjs',
    './stylelint/no-on-surface-overlay.mjs'
  ],

  overrides: [
    {
      files: ['**/*.vue'],
      customSyntax: 'postcss-html'
    },
    {
      files: ['**/*.css']
      // default parser is fine for plain CSS
    },
    {
      // SL-2 阅读区：放行 --text-reading-* 与 em（设计标准 §4.5 · Queue 2B-1b）
      files: [
        '**/excerpt-markdown/**',
        '**/pages/detail/Detail.vue', // .detail-excerpt-original
        '**/pages/getting-started/GettingStartedPassage.vue',
        '**/pages/getting-started/GettingStartedBookmarksPanel.vue',
        '**/pages/sidepanel/composer/clue-url-chip.css'
      ],
      rules: {
        'yiveno/token-lock-spacing-radius-font': [true, { allowReadingTypography: true }]
      }
    }
  ],

  rules: {
    // ========================================
    // 🎨 CSS 统一化规则 - 强制使用设计系统变量
    // ========================================

    // 禁止硬编码颜色（必须使用 var(--*) 语义 token）
    'color-named': 'never', // 禁止颜色名称如 red, blue
    'color-no-hex': [
      true,
      {
        severity: 'error',
        message: '请使用 CSS 变量（语义 token），禁止硬编码 hex'
      }
    ],
    // rgb/hsl 等硬编码色函数（token 定义属性 --* 内放行，见插件）
    'yiveno/no-hardcoded-color-functions': true,
    // 未知 var(--token)：须在 brand/semantic/dark/extension-ui 声明
    'yiveno/no-unknown-design-token': true,
    // 组件禁直用 Brand Core 原始色板（--ink/--paper/--sage…）
    'yiveno/no-raw-palette-token': true,

    // SL-1：零 CSS 系统色（forced-colors 块内除外）
    'yiveno/no-system-colors': true,

    // SL-2：间距/圆角禁 rem/em 与 >2px 字面量；font-size 仅 var(--text-*) / inherit / 100% / token 化 clamp
    'yiveno/token-lock-spacing-radius-font': true,

    // G-5：遮罩类选择器禁 --on-surface / --ink，须 --overlay-scrim
    'yiveno/no-on-surface-overlay': true,

    // ⚠️ 警告但不修复：可能需要人工判断的规则
    'declaration-no-important': null, // 允许 !important（有时需要）
    'selector-max-specificity': ['0,4,0', { severity: 'warning' }], // 选择器复杂度警告（仅警告，不阻止提交）
    // 选择器源码顺序 vs 特异度：不挡行为、也不换性能；关掉以免噪声
    'no-descending-specificity': null,
    // 不拦 longhand/shorthand 偏好（格式债，非行为）
    'declaration-block-no-redundant-longhand-properties': null,
    'declaration-block-no-shorthand-property-overrides': null,
    'rule-selector-property-disallowed-list': null, // 不限制特定属性
    // CSS Anchor Positioning：放行 anchor-* 关键字（stylelint 标准表尚未收录）
    'declaration-property-value-no-unknown': [
      true,
      {
        ignoreProperties: {
          '/^(justify|align|place)-(self|items)$/': ['/^anchor-/']
        }
      }
    ],

    // 🔧 自动修复：数值精度（自动修复小数位数）
    'number-max-precision': 4, // 最多4位小数

    // 🔧 自动修复：命名规范（keyframe 名称使用 kebab-case）
    'keyframes-name-pattern': '^[a-z][a-z0-9-]*$', // kebab-case

    // ⚠️ 无法自动修复：需要手动处理的规则
    'no-duplicate-selectors': [true, { severity: 'error' }], // 重复选择器需要手动删除

    // 🔧 放宽的规则：避免过度严格
    'block-no-empty': null, // 允许空块（有时用于占位）
    'no-empty-source': null, // 允许空文件
    'selector-class-pattern': null, // 不限制类名模式（允许BEM等）
    'custom-property-pattern': null, // 不限制CSS变量名
    'value-keyword-case': null, // 不强制关键字大小写
    'property-no-unknown': null, // 允许未知属性（CSS变量等）

    // 🎯 Vue 特殊支持
    'function-no-unknown': [
      true,
      {
        ignoreFunctions: ['v-bind', 'theme', 'var'] // var() 用于 CSS 变量
      }
    ],
    'selector-pseudo-class-no-unknown': [
      true,
      {
        ignorePseudoClasses: ['deep', 'slotted', 'global', 'v-deep'] // Vue 3 深度选择器
      }
    ],
    'selector-pseudo-element-no-unknown': [
      true,
      {
        ignorePseudoElements: ['v-deep', 'v-global', 'v-slotted'] // Vue 2 兼容写法
      }
    ],

    // Prefer opacity/background/shadow/outline over geometric changes on interactions
    'yiveno/no-motion-on-interaction': [
      true,
      {
        // allow-list examples: color, background, opacity, box-shadow, outline, text-decoration
        // everything else that changes geometry under :hover/:focus/:active will be flagged by the plugin
      }
    ],

    // motion-foundation：时长/缓动闭集、裸缓动、裸 z、布局 transition
    'yiveno/no-bare-motion-easing': true,
    'yiveno/no-bare-z-index': true,
    'yiveno/token-lock-motion-duration': true,
    'yiveno/token-lock-motion-easing': true,
    'yiveno/no-layout-transition': true
  }
}

