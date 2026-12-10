export default {
  ignoreFiles: ['**/dist/**', '**/.astro/**', '**/node_modules/**'],
  extends: ['stylelint-config-standard', 'stylelint-config-recommended-vue'],
  plugins: [
    // 与 extension 共用 SL-1 / SL-2 插件（相对路径；门禁 Queue 2B-1）
    '../extension/stylelint/no-system-colors.mjs',
    '../extension/stylelint/token-lock-spacing-radius-font.mjs'
  ],
  overrides: [
    {
      files: ['**/*.vue'],
      customSyntax: 'postcss-html'
    },
    {
      // SL-2 启用后：官网 legal / 长文 prose 放行阅读 token 与 em（§4.5）
      files: ['**/styles/pages.css'],
      rules: {
        // 'yiveno/token-lock-spacing-radius-font': [true, { allowReadingTypography: true }]
      }
    }
  ],
  rules: {
    'block-no-empty': null,
    'color-no-hex': null,
    'custom-property-pattern': null,
    'no-empty-source': null,
    'function-no-unknown': [
      true,
      {
        ignoreFunctions: ['v-bind', 'var']
      }
    ],
    'selector-class-pattern': null,
    'selector-pseudo-class-no-unknown': [
      true,
      {
        ignorePseudoClasses: ['deep', 'slotted', 'global', 'v-deep']
      }
    ],

    // SL-1：零 CSS 系统色（forced-colors 块内除外）
    'yiveno/no-system-colors': true,

    // SL-2：插件已合入；存量 >30 待裁决（docs/audits/2026-12-10-queue-2b1-stylelint-sl2-inventory.md）
    'yiveno/token-lock-spacing-radius-font': null
  }
}
