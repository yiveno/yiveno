/**
 * env:keychain:set 读入 secret 值：TTY 下一行 + Enter；管道则读到 EOF（仅剥末尾换行）。
 */

import { createInterface } from 'node:readline'

/**
 * @param {import('node:stream').Readable} input
 * @returns {Promise<string>}
 */
export function readOneLineFromStream(input) {
  return new Promise((resolve, reject) => {
    const rl = createInterface({ input, crlfDelay: Infinity })
    rl.once('line', line => {
      rl.close()
      resolve(line)
    })
    rl.once('error', reject)
  })
}

/**
 * @param {{ isTTY?: boolean, stdinText?: string }} [options]
 * @returns {Promise<string>}
 */
export async function readKeychainSetValue(options = {}) {
  const isTTY = options.isTTY ?? Boolean(process.stdin.isTTY)

  if (isTTY) {
    console.log('请粘贴密钥值，按 Enter 完成（仅写入钥匙串，不会打印该值）：')
    return readOneLineFromStream(process.stdin)
  }

  const raw =
    options.stdinText !== undefined
      ? options.stdinText
      : typeof Bun !== 'undefined'
        ? await Bun.stdin.text()
        : ''
  return raw.replace(/\r?\n$/u, '')
}
