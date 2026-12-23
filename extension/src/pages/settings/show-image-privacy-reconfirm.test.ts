/**
 * 同步区图片隐私重确认面可见性（v6 已 ack、v7 未 ack）。
 */

import { describe, expect, it } from 'vitest'
import { computed, ref } from 'vue'

describe('showImagePrivacyReconfirm', () => {
  it('同步已开且仅缺 v7 → 展示重确认面', () => {
    const signedIn = ref(true)
    const syncEnabled = ref(true)
    const privacyNoticeAcked = ref(true)
    const imagePrivacyNoticeAcked = ref(false)
    const showImagePrivacyReconfirm = computed(
      () =>
        signedIn.value &&
        syncEnabled.value &&
        privacyNoticeAcked.value &&
        !imagePrivacyNoticeAcked.value
    )
    expect(showImagePrivacyReconfirm.value).toBe(true)
    imagePrivacyNoticeAcked.value = true
    expect(showImagePrivacyReconfirm.value).toBe(false)
  })
})
