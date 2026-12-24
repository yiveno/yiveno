/**
 * @yiveno/probe Console DEV 工具台：Stylelint 宽松档。
 * 不挂扩展 token / 系统色硬规则；仅基础 Vue CSS 质量。
 */
export default {
  ignoreFiles: ['**/dist/**', '**/node_modules/**'],
  extends: ['stylelint-config-standard', 'stylelint-config-recommended-vue'],
  overrides: [
    {
      files: ['**/*.vue'],
      customSyntax: 'postcss-html'
    }
  ],
  rules: {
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
    'selector-class-pattern': null,
    'value-keyword-case': null,
    'function-no-unknown': [
      true,
      {
        ignoreFunctions: ['v-bind', 'var']
      }
    ],
    'selector-pseudo-class-no-unknown': [
      true,
      {
        ignorePseudoClasses: ['deep', 'slotted', 'global', 'v-deep']
      }
    ]
  }
}
