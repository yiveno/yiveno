import { describe, expect, test } from 'bun:test'

import type { Env } from '../../types/env'
import {
  createDeviceToken,
  DEVICE_CAP_PER_USER,
  DEVICE_STALE_REVOKE_MS,
  DEVICE_TOKEN_PREFIX,
  deviceTokenKvKey,
  getDeviceTokenRecord,
  getUserDevicesIndex,
  getUserMeta,
  isDeviceTokenFormat,
  issueDeviceToken,
  listDevicesForUser,
  renameDeviceById,
  revokeDeviceById,
  revokeDeviceTokenSelf,
  userDevicesKvKey,
  userMetaKvKey
} from './device-token-kv'

function createKvMock(initial: Record<string, string> = {}) {
  const store = new Map(Object.entries(initial))
  return {
    store,
    get: async (key: string) => store.get(key) ?? null,
    put: async (key: string, value: string) => {
      store.set(key, value)
    },
    delete: async (key: string) => {
      store.delete(key)
    }
  }
}

function createEnv(kv = createKvMock()): Env {
  return {
    AI_USAGE_KV: kv as unknown as Env['AI_USAGE_KV']
  } as unknown as Env
}

describe('device token 生成与 KV', () => {
  test('格式为 ydt_ + 64 hex', () => {
    const token = createDeviceToken()
    expect(token.startsWith(DEVICE_TOKEN_PREFIX)).toBe(true)
    expect(isDeviceTokenFormat(token)).toBe(true)
    expect(token.length).toBe(4 + 64)
    expect(token.slice(4)).toMatch(/^[0-9a-f]{64}$/i)
  })

  test('issue + get + revoke', async () => {
    const kv = createKvMock()
    const env = createEnv(kv)
    const userId = '11111111-1111-1111-1111-111111111111'
    const issued = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      email: 'a@example.com',
      deviceLabel: 'Test',
      platform: 'chrome'
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    expect(isDeviceTokenFormat(issued.deviceToken)).toBe(true)
    const record = await getDeviceTokenRecord(env, issued.deviceToken)
    expect(record?.userId).toBe(userId)
    expect(record?.deviceId).toBe(issued.deviceId)

    const meta = await getUserMeta(env, userId)
    expect(meta?.isAnonymous).toBe(false)
    expect(meta?.email).toBe('a@example.com')

    const revoked = await revokeDeviceTokenSelf(env, issued.deviceToken)
    expect(revoked.ok && revoked.revoked).toBe(true)
    expect(await getDeviceTokenRecord(env, issued.deviceToken)).toBeNull()
    expect(kv.store.has(deviceTokenKvKey(issued.deviceToken))).toBe(false)
  })

  test('第二次签发不覆盖已有 isAnonymous=false', async () => {
    const kv = createKvMock({
      [userMetaKvKey('u1')]: JSON.stringify({
        isAnonymous: false,
        email: 'kept@example.com',
        updatedAt: '2026-01-01T00:00:00.000Z'
      })
    })
    const env = createEnv(kv)
    const issued = await issueDeviceToken(env, {
      userId: 'u1',
      isAnonymous: true,
      email: null
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return
    expect(issued.isAnonymous).toBe(false)
    const meta = await getUserMeta(env, 'u1')
    expect(meta?.isAnonymous).toBe(false)
    expect(meta?.email).toBe('kept@example.com')
  })

  test('listDevicesForUser 过滤索引漂移 id', async () => {
    const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const liveToken = `ydt_${'c'.repeat(64)}`
    const liveId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const driftId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    const kv = createKvMock({
      [deviceTokenKvKey(liveToken)]: JSON.stringify({
        deviceId: liveId,
        userId,
        createdAt: '2026-01-01T00:00:00.000Z',
        // 须在 180 天窗口内，否则会被列表自愈过期撤销
        lastSeenAt: new Date().toISOString(),
        deviceLabel: 'Live',
        platform: 'macOS',
        isAnonymousAtIssue: false
      }),
      [userDevicesKvKey(userId)]: JSON.stringify({
        devices: [
          {
            deviceId: liveId,
            deviceLabel: 'Live',
            platform: 'macOS',
            createdAt: '2026-01-01T00:00:00.000Z',
            lastSeenAt: new Date().toISOString(),
            tokenKeySuffix: liveToken.slice(-8),
            deviceToken: liveToken
          },
          {
            deviceId: driftId,
            deviceLabel: 'Ghost',
            platform: 'macOS',
            createdAt: '2026-01-01T00:00:00.000Z',
            lastSeenAt: new Date().toISOString(),
            tokenKeySuffix: 'deadbeef',
            deviceToken: `ydt_${'d'.repeat(64)}`
          }
        ]
      })
    })
    const listed = await listDevicesForUser(createEnv(kv), userId)
    expect(listed.ok).toBe(true)
    if (!listed.ok) return
    expect(listed.devices).toHaveLength(1)
    expect(listed.devices[0]?.deviceId).toBe(liveId)
  })

  test('revokeDeviceById 他人设备 → not_found', async () => {
    const owner = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const other = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const env = createEnv()
    const issued = await issueDeviceToken(env, {
      userId: owner,
      isAnonymous: false,
      deviceLabel: 'Mine'
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return
    const result = await revokeDeviceById(env, other, issued.deviceId)
    expect(
      result.ok && !result.revoked && 'reason' in result && result.reason === 'not_found'
    ).toBe(true)
    expect(await getDeviceTokenRecord(env, issued.deviceToken)).not.toBeNull()
  })

  test('renameDeviceById 空名 → invalid_name；合法改名成功并带回 extensionId/browserVersion', async () => {
    const env = createEnv()
    const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const issued = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      deviceLabel: 'Old',
      extensionId: 'npaopcapgknadgooegpkondgfhphkjld',
      browserVersion: 'Chrome 131'
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const bad = await renameDeviceById(env, userId, issued.deviceId, '   ')
    expect(bad.ok).toBe(false)
    if (bad.ok) return
    expect(bad.error).toBe('invalid_name')

    const ok = await renameDeviceById(env, userId, issued.deviceId, '  New Name  ')
    expect(ok.ok).toBe(true)
    if (!ok.ok || !('device' in ok)) return
    expect(ok.device.name).toBe('New Name')
    expect(ok.device.extensionId).toBe('npaopcapgknadgooegpkondgfhphkjld')
    expect(ok.device.browserVersion).toBe('Chrome 131')
    const record = await getDeviceTokenRecord(env, issued.deviceToken)
    expect(record?.deviceLabel).toBe('New Name')
  })

  test('设备 cap 超限 → device_limit_reached', async () => {
    const env = createEnv()
    const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    for (let i = 0; i < DEVICE_CAP_PER_USER; i++) {
      const issued = await issueDeviceToken(env, {
        userId,
        isAnonymous: false,
        deviceLabel: `D${i}`
      })
      expect(issued.ok).toBe(true)
    }
    const over = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      deviceLabel: 'over'
    })
    expect(over.ok).toBe(false)
    if (over.ok) return
    expect(over.error).toBe('device_limit_reached')
  })

  test('同 installId 连签两次 → 仍 1 台、deviceId 不变、旧 token 失效', async () => {
    const env = createEnv()
    const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const installId = '11111111-1111-4111-8111-111111111111'
    const first = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      installId,
      deviceLabel: 'Chrome A'
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return

    const second = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      installId,
      deviceLabel: 'Chrome B'
    })
    expect(second.ok).toBe(true)
    if (!second.ok) return

    expect(second.deviceId).toBe(first.deviceId)
    expect(second.deviceToken).not.toBe(first.deviceToken)
    expect(await getDeviceTokenRecord(env, first.deviceToken)).toBeNull()
    expect(await getDeviceTokenRecord(env, second.deviceToken)).not.toBeNull()

    const listed = await listDevicesForUser(env, userId)
    expect(listed.ok).toBe(true)
    if (!listed.ok) return
    expect(listed.devices).toHaveLength(1)
    expect(listed.devices[0]?.deviceId).toBe(first.deviceId)
    expect(listed.devices[0]?.name).toBe('Chrome B')
  })

  test('不同 installId → 2 台；无 installId 行为不变（每次新增）', async () => {
    const env = createEnv()
    const userId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const a = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      installId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    })
    const b = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      installId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    })
    expect(a.ok && b.ok).toBe(true)
    if (!a.ok || !b.ok) return
    expect(a.deviceId).not.toBe(b.deviceId)

    const listed = await listDevicesForUser(env, userId)
    expect(listed.ok).toBe(true)
    if (!listed.ok) return
    expect(listed.devices).toHaveLength(2)

    const noId1 = await issueDeviceToken(env, { userId, isAnonymous: false })
    const noId2 = await issueDeviceToken(env, { userId, isAnonymous: false })
    expect(noId1.ok && noId2.ok).toBe(true)
    if (!noId1.ok || !noId2.ok) return
    expect(noId1.deviceId).not.toBe(noId2.deviceId)
    const listed2 = await listDevicesForUser(env, userId)
    expect(listed2.ok).toBe(true)
    if (!listed2.ok) return
    expect(listed2.devices).toHaveLength(4)
  })

  test('已达 cap 时同 installId 替换仍成功', async () => {
    const env = createEnv()
    const userId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    const installId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    const first = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      installId,
      deviceLabel: 'Keep'
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return

    for (let i = 0; i < DEVICE_CAP_PER_USER - 1; i++) {
      const issued = await issueDeviceToken(env, {
        userId,
        isAnonymous: false,
        deviceLabel: `Fill${i}`
      })
      expect(issued.ok).toBe(true)
    }

    const listedFull = await listDevicesForUser(env, userId)
    expect(listedFull.ok).toBe(true)
    if (!listedFull.ok) return
    expect(listedFull.devices).toHaveLength(DEVICE_CAP_PER_USER)

    const replaced = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      installId,
      deviceLabel: 'Replaced'
    })
    expect(replaced.ok).toBe(true)
    if (!replaced.ok) return
    expect(replaced.deviceId).toBe(first.deviceId)
    expect(await getDeviceTokenRecord(env, first.deviceToken)).toBeNull()
    expect(await getDeviceTokenRecord(env, replaced.deviceToken)).not.toBeNull()

    const listed = await listDevicesForUser(env, userId)
    expect(listed.ok).toBe(true)
    if (!listed.ok) return
    expect(listed.devices).toHaveLength(DEVICE_CAP_PER_USER)
  })

  test('listDevicesForUser 回填 extensionId / browserVersion；不含 installId', async () => {
    const env = createEnv()
    const userId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    const issued = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      deviceLabel: 'Chrome on macOS',
      platform: 'macOS',
      extensionId: 'npaopcapgknadgooegpkondgfhphkjld',
      browserVersion: 'Chrome 131',
      installId: '11111111-1111-4111-8111-111111111111'
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return

    const listed = await listDevicesForUser(env, userId)
    expect(listed.ok).toBe(true)
    if (!listed.ok) return
    expect(listed.devices).toHaveLength(1)
    const row = listed.devices[0]!
    expect(row.extensionId).toBe('npaopcapgknadgooegpkondgfhphkjld')
    expect(row.browserVersion).toBe('Chrome 131')
    expect(row).not.toHaveProperty('installId')
    expect(JSON.stringify(row)).not.toContain('installId')
    expect(JSON.stringify(row)).not.toContain(issued.deviceToken)
  })

  test('注册存 browserVersion；超长按未传', async () => {
    const env = createEnv()
    const userId = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'
    const issued = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      browserVersion: ' Chrome 142 '
    })
    expect(issued.ok).toBe(true)
    if (!issued.ok) return
    const record = await getDeviceTokenRecord(env, issued.deviceToken)
    expect(record?.browserVersion).toBe('Chrome 142')

    const tooLong = await issueDeviceToken(env, {
      userId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeef',
      isAnonymous: false,
      browserVersion: 'X'.repeat(33)
    })
    expect(tooLong.ok).toBe(true)
    if (!tooLong.ok) return
    const skipped = await getDeviceTokenRecord(env, tooLong.deviceToken)
    expect(skipped?.browserVersion).toBeUndefined()
  })

  test('同 installId 替换：无新 browserVersion 保留旧值', async () => {
    const env = createEnv()
    const userId = 'ffffffff-ffff-4fff-8fff-ffffffffffff'
    const installId = '22222222-2222-4222-8222-222222222222'
    const first = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      installId,
      browserVersion: 'Chrome 130',
      extensionId: 'iagoaebpfopfhidcimjehlokhoadphcd'
    })
    expect(first.ok).toBe(true)
    if (!first.ok) return

    const second = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      installId,
      deviceLabel: 'Chrome on macOS'
    })
    expect(second.ok).toBe(true)
    if (!second.ok) return

    const record = await getDeviceTokenRecord(env, second.deviceToken)
    expect(record?.browserVersion).toBe('Chrome 130')
    expect(record?.extensionId).toBe('iagoaebpfopfhidcimjehlokhoadphcd')

    const third = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      installId,
      browserVersion: 'Chrome 131'
    })
    expect(third.ok).toBe(true)
    if (!third.ok) return
    const updated = await getDeviceTokenRecord(env, third.deviceToken)
    expect(updated?.browserVersion).toBe('Chrome 131')
  })

  test('listDevices 同 installId 两行只留 lastSeen 最新且旧 devtok 已删', async () => {
    const kv = createKvMock()
    const env = createEnv(kv)
    const userId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    const installId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'
    const older = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      installId,
      deviceLabel: 'Old'
    })
    expect(older.ok).toBe(true)
    if (!older.ok) return
    // 绕过同 installId 替换：直接再签一条无 installId，再手工改成同 installId + 更新 lastSeen
    const newer = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      deviceLabel: 'New'
    })
    expect(newer.ok).toBe(true)
    if (!newer.ok) return

    const olderRec = await getDeviceTokenRecord(env, older.deviceToken)
    const newerRec = await getDeviceTokenRecord(env, newer.deviceToken)
    expect(olderRec).toBeTruthy()
    expect(newerRec).toBeTruthy()
    if (!olderRec || !newerRec) return

    const oldSeen = new Date(Date.now() - 60_000).toISOString()
    const newSeen = new Date().toISOString()
    await kv.put(
      deviceTokenKvKey(older.deviceToken),
      JSON.stringify({ ...olderRec, lastSeenAt: oldSeen, installId })
    )
    await kv.put(
      deviceTokenKvKey(newer.deviceToken),
      JSON.stringify({ ...newerRec, lastSeenAt: newSeen, installId })
    )

    const listed = await listDevicesForUser(env, userId)
    expect(listed.ok).toBe(true)
    if (!listed.ok) return
    expect(listed.devices).toHaveLength(1)
    expect(listed.devices[0]?.deviceId).toBe(newer.deviceId)
    expect(await getDeviceTokenRecord(env, older.deviceToken)).toBeNull()
    expect(await getDeviceTokenRecord(env, newer.deviceToken)).toBeTruthy()
  })

  test('listDevices lastSeen 181 天撤销、179 天保留；不可解析保留', async () => {
    const kv = createKvMock()
    const env = createEnv(kv)
    const userId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc'
    const stale = await issueDeviceToken(env, { userId, isAnonymous: false, deviceLabel: 'Stale' })
    const fresh = await issueDeviceToken(env, { userId, isAnonymous: false, deviceLabel: 'Fresh' })
    const bad = await issueDeviceToken(env, { userId, isAnonymous: false, deviceLabel: 'Bad' })
    expect(stale.ok && fresh.ok && bad.ok).toBe(true)
    if (!stale.ok || !fresh.ok || !bad.ok) return

    const staleRec = await getDeviceTokenRecord(env, stale.deviceToken)
    const freshRec = await getDeviceTokenRecord(env, fresh.deviceToken)
    const badRec = await getDeviceTokenRecord(env, bad.deviceToken)
    if (!staleRec || !freshRec || !badRec) return

    const day = 24 * 60 * 60 * 1000
    await kv.put(
      deviceTokenKvKey(stale.deviceToken),
      JSON.stringify({
        ...staleRec,
        lastSeenAt: new Date(Date.now() - DEVICE_STALE_REVOKE_MS - day).toISOString()
      })
    )
    await kv.put(
      deviceTokenKvKey(fresh.deviceToken),
      JSON.stringify({
        ...freshRec,
        lastSeenAt: new Date(Date.now() - DEVICE_STALE_REVOKE_MS + day).toISOString()
      })
    )
    await kv.put(
      deviceTokenKvKey(bad.deviceToken),
      JSON.stringify({ ...badRec, lastSeenAt: 'not-a-date' })
    )

    const listed = await listDevicesForUser(env, userId)
    expect(listed.ok).toBe(true)
    if (!listed.ok) return
    const ids = listed.devices.map(d => d.deviceId).sort()
    expect(ids).toEqual([bad.deviceId, fresh.deviceId].sort())
    expect(await getDeviceTokenRecord(env, stale.deviceToken)).toBeNull()
    expect(await getDeviceTokenRecord(env, fresh.deviceToken)).toBeTruthy()
    expect(await getDeviceTokenRecord(env, bad.deviceToken)).toBeTruthy()
  })

  test('listDevices 不同 installId 与无 installId 行不受折叠影响', async () => {
    const env = createEnv()
    const userId = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd'
    const a = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      installId: '11111111-1111-4111-8111-111111111111'
    })
    const b = await issueDeviceToken(env, {
      userId,
      isAnonymous: false,
      installId: '22222222-2222-4222-8222-222222222222'
    })
    const c = await issueDeviceToken(env, { userId, isAnonymous: false })
    const d = await issueDeviceToken(env, { userId, isAnonymous: false })
    expect(a.ok && b.ok && c.ok && d.ok).toBe(true)
    if (!a.ok || !b.ok || !c.ok || !d.ok) return

    const listed = await listDevicesForUser(env, userId)
    expect(listed.ok).toBe(true)
    if (!listed.ok) return
    expect(listed.devices).toHaveLength(4)
    const index = await getUserDevicesIndex(env, userId)
    expect(index.devices).toHaveLength(4)
  })
})
