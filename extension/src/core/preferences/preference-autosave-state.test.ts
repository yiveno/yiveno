import { describe, expect, it } from 'vitest'

import {
  beginPreferenceAutosave,
  completePreferenceAutosaveSuccess,
  onPreferenceDraftEdited,
  type PreferenceAutosaveSnapshot
} from '@/core/preferences/preference-autosave-state'

const idle = (): PreferenceAutosaveSnapshot => ({
  status: 'idle',
  lastSavedText: 'hello',
  resaveQueued: false
})

describe('preference-autosave-state', () => {
  it('saving 期间编辑：不盖成 saved，完成后 shouldResave', () => {
    let state = idle()
    const begun = beginPreferenceAutosave(state)
    expect('blocked' in begun).toBe(false)
    state = begun as PreferenceAutosaveSnapshot
    expect(state.status).toBe('saving')

    state = onPreferenceDraftEdited(state, 'hello world')
    expect(state.status).toBe('saving')
    expect(state.resaveQueued).toBe(true)

    const done = completePreferenceAutosaveSuccess(state, {
      persistedText: 'hello',
      draftText: 'hello world'
    })
    expect(done.status).toBe('dirty')
    expect(done.shouldResave).toBe(true)
    expect(done.lastSavedText).toBe('hello')
  })

  it('saving 中再次 begin → blocked 且挂队列', () => {
    const saving: PreferenceAutosaveSnapshot = {
      status: 'saving',
      lastSavedText: 'a',
      resaveQueued: false
    }
    const again = beginPreferenceAutosave(saving)
    expect(again).toMatchObject({ blocked: true })
    if (!('blocked' in again)) {
      return
    }
    expect(again.state.resaveQueued).toBe(true)
  })

  it('无并发编辑：成功 → saved', () => {
    const saving: PreferenceAutosaveSnapshot = {
      status: 'saving',
      lastSavedText: 'old',
      resaveQueued: false
    }
    const done = completePreferenceAutosaveSuccess(saving, {
      persistedText: 'new',
      draftText: 'new'
    })
    expect(done.status).toBe('saved')
    expect(done.shouldResave).toBe(false)
    expect(done.lastSavedText).toBe('new')
  })
})
