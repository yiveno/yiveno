export default {
  ignoreFiles: ['**/dist/**', '**/.astro/**', '**/node_modules/**'],
  extends: ['stylelint-config-standard', 'stylelint-config-recommended-vue'],
  plugins: [
    // 与 extension 共用 SL-1 / SL-2 / G-5 / motion-foundation / 交互几何门禁
    '../extension/stylelint/no-system-colors.mjs',
    '../extension/stylelint/token-lock-spacing-radius-font.mjs',
    '../extension/stylelint/no-on-surface-overlay.mjs',
    '../extension/stylelint/no-motion-on-interaction.mjs',
    '../extension/stylelint/motion-foundation-guards.mjs'
  ],
  overrides: [
    {
      files: ['**/*.vue'],
      customSyntax: 'postcss-html'
    },
    {
      // SL-2 官网 legal / 长文 prose：放行阅读 token 与 em（§4.5）
      files: ['**/styles/pages.css'],
      rules: {
        'yiveno/token-lock-spacing-radius-font': [true, { allowReadingTypography: true }]
      }
    }
  ],
  rules: {
    // 与 extension 对齐：扩 glob 到 css 后不挡历史格式债；硬门禁只守 SL-1/SL-2
    'block-no-empty': null,
    'color-no-hex': null,
    'comment-empty-line-before': null,
    'custom-property-empty-line-before': null,
    'custom-property-pattern': null,
    'declaration-block-no-redundant-longhand-properties': null,
    'declaration-block-no-shorthand-property-overrides': null,
    'declaration-empty-line-before': null,
    'media-feature-range-notation': null,
    'no-descending-specificity': null,
    'no-empty-source': null,
    'property-no-deprecated': null,
    'rule-empty-line-before': null,
    'value-keyword-case': null,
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

    // SL-2：间距/圆角/字阶全锁（Queue 2B-1b 存量清零后启用）
    'yiveno/token-lock-spacing-radius-font': true,

    // G-5：遮罩类选择器禁 --on-surface / --ink，须 --overlay-scrim（Queue 2B-2）
    'yiveno/no-on-surface-overlay': true,

    // 与 extension 对齐：交互几何 + motion-foundation
    'yiveno/no-motion-on-interaction': true,
    'yiveno/no-bare-motion-easing': true,
    'yiveno/no-bare-z-index': true,
    'yiveno/token-lock-motion-duration': true,
    'yiveno/token-lock-motion-easing': true,
    'yiveno/no-layout-transition': true
  }
}
