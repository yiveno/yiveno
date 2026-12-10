---
title: Queue 2B-1 Stylelint SL-1/SL-2 存量命中盘点（待裁决）
date: 2026-12-10
status: awaiting-adjudication
related: UI audit mechanical gates SL-1 SL-2
---

# Queue 2B-1 · SL-2 存量命中（>30 停下）

> 本文件由门禁 Queue 2B-1 试跑生成。**SL-1（系统色）命中 0**，已转 error。**SL-2 命中超 30**，按提示词停下等裁决；规则插件已合入但 **config 暂不启用**。

## 计数

| 范围                                         |    命中 |
| -------------------------------------------- | ------: |
| extension（现行 stylelint glob css+vue）     |      26 |
| website vue（现行 stylelint glob）           |      33 |
| website css（**现行脚本未 lint**；试跑加扫） |      46 |
| **合计（含 website css 试扫）**              | **105** |
| 现行 lint:check 会拦到的合计（ext+web vue）  |      59 |

## 裁决问题（请拍板）

1. 官网营销面 `clamp(...px/rem...)` 流体字号/间距：新建 fluid token、整文件豁免、还是收窄 SL-2 不拦 clamp 内 px？
2. website stylelint glob 是否扩到 `src/**/*.css`（扩则再 +46）？
3. Getting Started 阅读段 em、clue-url-chip `0.92em`：并入阅读 overrides，还是改 token？
4. 微小 rem（0.1–0.2rem）光学微调：允许映射到 1–2px，还是新增更细 `--space-*`？

## 逐条命中

| #   | 文件:行                                                                       | 问题                                                                                                                                                 |
| --- | ----------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | `extension/src/content/selection-toolbar/selection-toolbar-component.css:93`  | margin 禁止大于 2px 的字面量 4px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                            |
| 2   | `extension/src/content/selection-toolbar/selection-toolbar-component.css:195` | padding 禁止大于 2px 的字面量 4px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                           |
| 3   | `extension/src/content/selection-toolbar/selection-toolbar-component.css:195` | padding 禁止大于 2px 的字面量 10px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                          |
| 4   | `extension/src/infrastructure/ui/AppCheckbox.vue:121`                         | margin-top 禁止 0.2rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                          |
| 5   | `extension/src/infrastructure/ui/AppCheckbox.vue:147`                         | padding-top 禁止 0.15rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                        |
| 6   | `extension/src/infrastructure/ui/AppRadioGroup.vue:200`                       | margin-top 禁止 0.2rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                          |
| 7   | `extension/src/infrastructure/ui/AppRadioGroup.vue:241`                       | padding-top 禁止 0.1rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                         |
| 8   | `extension/src/pages/settings/settings-panel.css:497`                         | padding-left 禁止 1.1rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                        |
| 9   | `extension/src/pages/settings/settings-panel.css:531`                         | padding-left 禁止 1.1rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                        |
| 10  | `extension/src/pages/settings/settings-panel.css:862`                         | padding-left 禁止 1.1rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                        |
| 11  | `extension/src/pages/settings/settings-panel.css:973`                         | margin-top 禁止 0.2rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                          |
| 12  | `extension/src/pages/getting-started/GettingStartedBookmarksPanel.vue:758`    | padding-left 禁止 1.15em；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                        |
| 13  | `extension/src/pages/getting-started/GettingStartedPassage.vue:120`           | margin-top 禁止 0.35em；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                          |
| 14  | `extension/src/pages/getting-started/GettingStartedPassage.vue:124`           | margin-top 禁止 1em；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                             |
| 15  | `extension/src/pages/getting-started/GettingStartedPassage.vue:128`           | margin-top 禁止 1em；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                             |
| 16  | `extension/src/pages/vault/VaultItemHoverDetailCard.vue:480`                  | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「11px」（阅读区 overrides 可放行 --text-reading-_ 与 em）                                    |
| 17  | `extension/src/pages/sidepanel/RecallResultCard.vue:950`                      | padding-right 禁止 2.75rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                      |
| 18  | `extension/src/pages/sidepanel/RecallResultCard.vue:979`                      | padding-bottom 禁止 2rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                        |
| 19  | `extension/src/pages/sidepanel/RecallResultCard.vue:1047`                     | padding-top 禁止大于 2px 的字面量 24px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                      |
| 20  | `extension/src/pages/sidepanel/RecallResultCard.vue:1215`                     | padding-bottom 禁止 2rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                        |
| 21  | `extension/src/pages/sidepanel/RecallResultCard.vue:1219`                     | padding-bottom 禁止 2rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                        |
| 22  | `extension/src/pages/sidepanel/SidePanel.vue:3077`                            | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-display), 7vw, 36px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）   |
| 23  | `extension/src/pages/sidepanel/composer/clue-url-chip.css:14`                 | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「0.92em」（阅读区 overrides 可放行 --text-reading-_ 与 em）                                  |
| 24  | `extension/src/pages/sidepanel/components/PortraitPanel.vue:445`              | gap 禁止 0.25rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                                |
| 25  | `extension/src/pages/sidepanel/components/PortraitPanel.vue:445`              | gap 禁止 0.5rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                                 |
| 26  | `extension/src/pages/sidepanel/components/RecallConversation.vue:1619`        | padding 禁止大于 2px 的字面量 4px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                           |
| 27  | `website/src/components/AccountPage.vue:1364`                                 | margin-top 禁止大于 2px 的字面量 40px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                       |
| 28  | `website/src/components/AccountPage.vue:1416`                                 | padding 禁止 0.1em；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                              |
| 29  | `website/src/components/AccountPage.vue:1416`                                 | padding 禁止 0.45em；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                             |
| 30  | `website/src/components/AccountPage.vue:1505`                                 | margin-bottom 禁止大于 2px 的字面量 40px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                    |
| 31  | `website/src/components/AccountPage.vue:1543`                                 | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(24px, 3.2vw, 30px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）                |
| 32  | `website/src/components/AccountPage.vue:1554`                                 | gap 禁止 0.35em；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                                 |
| 33  | `website/src/components/AccountPage.vue:1634`                                 | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(1.25rem, 2.5vw, 1.5rem)」（阅读区 overrides 可放行 --text-reading-_ 与 em）           |
| 34  | `website/src/components/AccountPage.vue:1663`                                 | margin 禁止 0.15rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                             |
| 35  | `website/src/components/AccountPage.vue:1720`                                 | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(26px, 3.5vw, 32px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）                |
| 36  | `website/src/components/AuthTurnstileBridge.vue:163`                          | margin 禁止 2.5rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                              |
| 37  | `website/src/components/ExtensionUninstalledPage.vue:386`                     | padding-top 禁止大于 2px 的字面量 40px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                      |
| 38  | `website/src/components/ExtensionUninstalledPage.vue:386`                     | padding-top 禁止大于 2px 的字面量 72px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                      |
| 39  | `website/src/components/ExtensionUninstalledPage.vue:392`                     | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-display), 4.2vw, 40px)」（阅读区 overrides 可放行 --text-reading-_ 与 em） |
| 40  | `website/src/components/FromExtensionAuth.vue:383`                            | margin 禁止 2.5rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                              |
| 41  | `website/src/components/FromExtensionAuth.vue:451`                            | margin 禁止 0.15rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                             |
| 42  | `website/src/components/LoginForm.vue:813`                                    | padding 禁止大于 2px 的字面量 40px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                          |
| 43  | `website/src/components/LoginForm.vue:813`                                    | padding 禁止大于 2px 的字面量 88px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                          |
| 44  | `website/src/components/LoginForm.vue:877`                                    | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-display), 4vw, 36px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）   |
| 45  | `website/src/components/LoginForm.vue:982`                                    | margin-top 禁止 0.15rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                         |
| 46  | `website/src/components/LoginForm.vue:991`                                    | margin-top 禁止 0.15rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                         |
| 47  | `website/src/components/LoginForm.vue:1041`                                   | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「1rem」（阅读区 overrides 可放行 --text-reading-_ 与 em）                                    |
| 48  | `website/src/components/LoginForm.vue:1245`                                   | padding-top 禁止大于 2px 的字面量 40px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                      |
| 49  | `website/src/components/PricingPage.vue:305`                                  | padding 禁止 0.55rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                            |
| 50  | `website/src/components/PricingPage.vue:305`                                  | padding 禁止 1.1rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                             |
| 51  | `website/src/components/PricingPage.vue:360`                                  | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(30px, 3.5vw, 40px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）                |
| 52  | `website/src/components/PricingPage.vue:374`                                  | margin-left 禁止 0.2rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                         |
| 53  | `website/src/components/PricingPage.vue:482`                                  | margin-top 禁止大于 2px 的字面量 40px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                       |
| 54  | `website/src/components/SoftToastHost.vue:77`                                 | padding 禁止 0.65rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                            |
| 55  | `website/src/components/SoftToastHost.vue:77`                                 | padding 禁止 0.9rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                             |
| 56  | `website/src/components/SoftToastHost.vue:89`                                 | margin-top 禁止 0.1rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                          |
| 57  | `website/src/components/WebsiteLanguageSwitcher.vue:168`                      | gap 禁止 0.4rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                                 |
| 58  | `website/src/components/WebsiteLanguageSwitcher.vue:170`                      | padding 禁止 0.2rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                             |
| 59  | `website/src/components/WebsiteLanguageSwitcher.vue:170`                      | padding 禁止 0.15rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                            |
| 60  | `website/src/styles/home-critical.css:11`                                     | padding 禁止大于 2px 的字面量 72px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                          |
| 61  | `website/src/styles/home-critical.css:11`                                     | padding 禁止大于 2px 的字面量 96px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                          |
| 62  | `website/src/styles/home-critical.css:11`                                     | padding 禁止大于 2px 的字面量 72px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                          |
| 63  | `website/src/styles/home-critical.css:65`                                     | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-meta), 1.35vw, 15px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）   |
| 64  | `website/src/styles/home-critical.css:75`                                     | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(2rem, 5.5vw + 0.6rem, 88px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）       |
| 65  | `website/src/styles/home-critical.css:88`                                     | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-body), 1.7vw, 18px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）    |
| 66  | `website/src/styles/home-critical.css:98`                                     | padding 禁止大于 2px 的字面量 80px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                          |
| 67  | `website/src/styles/home-deferred.css:100`                                    | gap 禁止大于 2px 的字面量 40px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                              |
| 68  | `website/src/styles/home-deferred.css:100`                                    | gap 禁止大于 2px 的字面量 96px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                              |
| 69  | `website/src/styles/home-deferred.css:106`                                    | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-display), 3.2vw, 44px)」（阅读区 overrides 可放行 --text-reading-_ 与 em） |
| 70  | `website/src/styles/home-deferred.css:114`                                    | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-body), 1.5vw, 17px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）    |
| 71  | `website/src/styles/home-deferred.css:125`                                    | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(17px, 2vw, 21px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）                  |
| 72  | `website/src/styles/home-deferred.css:313`                                    | margin-bottom 禁止大于 2px 的字面量 40px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                    |
| 73  | `website/src/styles/home-deferred.css:318`                                    | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(30px, 3.6vw, 50px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）                |
| 74  | `website/src/styles/home-deferred.css:326`                                    | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-body), 1.5vw, 17px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）    |
| 75  | `website/src/styles/home-deferred.css:402`                                    | padding 禁止大于 2px 的字面量 72px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                          |
| 76  | `website/src/styles/home-deferred.css:817`                                    | gap 禁止大于 2px 的字面量 56px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                              |
| 77  | `website/src/styles/home-deferred.css:827`                                    | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-display), 3.2vw, 44px)」（阅读区 overrides 可放行 --text-reading-_ 与 em） |
| 78  | `website/src/styles/home-deferred.css:835`                                    | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-body), 1.5vw, 17px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）    |
| 79  | `website/src/styles/home-deferred.css:985`                                    | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-display), 3.4vw, 48px)」（阅读区 overrides 可放行 --text-reading-_ 与 em） |
| 80  | `website/src/styles/home-deferred.css:1003`                                   | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-body), 1.4vw, 16px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）    |
| 81  | `website/src/styles/home-deferred.css:1026`                                   | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-display), 3.2vw, 44px)」（阅读区 overrides 可放行 --text-reading-_ 与 em） |
| 82  | `website/src/styles/home-deferred.css:1033`                                   | margin 禁止大于 2px 的字面量 40px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                           |
| 83  | `website/src/styles/home-deferred.css:1033`                                   | margin 禁止大于 2px 的字面量 56px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                           |
| 84  | `website/src/styles/home-deferred.css:1035`                                   | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-body), 1.5vw, 17px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）    |
| 85  | `website/src/styles/home-deferred.css:1066`                                   | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-body), 1.4vw, 16px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）    |
| 86  | `website/src/styles/home-deferred.css:1120`                                   | gap 禁止大于 2px 的字面量 40px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                              |
| 87  | `website/src/styles/home-deferred.css:1120`                                   | gap 禁止大于 2px 的字面量 72px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                              |
| 88  | `website/src/styles/pages.css:14`                                             | padding 禁止大于 2px 的字面量 88px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                          |
| 89  | `website/src/styles/pages.css:14`                                             | padding 禁止大于 2px 的字面量 112px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                         |
| 90  | `website/src/styles/pages.css:34`                                             | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(32px, 5vw, 44px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）                  |
| 91  | `website/src/styles/pages.css:42`                                             | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-body), 1.6vw, 17.5px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）  |
| 92  | `website/src/styles/pages.css:56`                                             | margin 禁止大于 2px 的字面量 40px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                           |
| 93  | `website/src/styles/pages.css:63`                                             | margin-top 禁止大于 2px 的字面量 40px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                       |
| 94  | `website/src/styles/pages.css:78`                                             | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-title), 2.2vw, 22px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）   |
| 95  | `website/src/styles/pages.css:102`                                            | padding-left 禁止 1.2rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                        |
| 96  | `website/src/styles/pages.css:106`                                            | margin 禁止 0.35rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                             |
| 97  | `website/src/styles/pages.css:124`                                            | margin 禁止大于 2px 的字面量 40px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                           |
| 98  | `website/src/styles/pages.css:127`                                            | font-size 仅允许 var(--text-_) / inherit / 100%；当前为「clamp(var(--text-title), 2.2vw, 22px)」（阅读区 overrides 可放行 --text-reading-_ 与 em）   |
| 99  | `website/src/styles/pages.css:155`                                            | padding-left 禁止 1.2rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                        |
| 100 | `website/src/styles/pages.css:159`                                            | margin 禁止 0.35rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                             |
| 101 | `website/src/styles/pages.css:285`                                            | padding 禁止大于 2px 的字面量 96px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                          |
| 102 | `website/src/styles/site-critical.css:137`                                    | padding 禁止 0.35rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                            |
| 103 | `website/src/styles/site-critical.css:168`                                    | gap 禁止 0.65rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                                |
| 104 | `website/src/styles/site-critical.css:224`                                    | gap 禁止 2.1rem；请用 var(--space-_) / var(--radius-_)（阅读区 overrides 可放行 em）                                                                 |
| 105 | `website/src/styles/site-deferred.css:80`                                     | padding-block 禁止大于 2px 的字面量 4px；请用 var(--space-_) / var(--radius-_)（1–2px 发丝除外）                                                     |
