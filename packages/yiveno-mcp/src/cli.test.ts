import { afterAll, describe, expect, test } from 'bun:test'
import { Client } from '@modelcontextprotocol/sdk/client/index.js'
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js'
import { resolve } from 'node:path'

const TOOL_NAME = 'yiveno_recall_evidence' as const
const CLI_PATH = resolve(import.meta.dir, 'cli.ts')

type StubMode = 'ok' | 'forbidden'

/**
 * 起本地 stub HTTP，模拟 Worker /api/mcp/tools 与 /tools/call。
 */
async function startStubServer(mode: StubMode): Promise<{ baseUrl: string; stop: () => void }> {
  const server = Bun.serve({
    port: 0,
    fetch(request) {
      const url = new URL(request.url)
      const auth = request.headers.get('authorization') ?? ''
      if (!auth.startsWith('Bearer ')) {
        return Response.json({ error: 'missing_authorization' }, { status: 401 })
      }

      if (mode === 'forbidden') {
        return Response.json({ error: 'mcp_disabled' }, { status: 403 })
      }

      if (request.method === 'GET' && url.pathname === '/api/mcp/tools') {
        return Response.json({
          success: true,
          data: {
            tools: [
              {
                name: TOOL_NAME,
                description:
                  'Recall personal traces from the user Yiveno cloud vault as a scoped detail export (1–5 items).',
                inputSchema: {
                  type: 'object',
                  properties: {
                    clue: { type: 'string' },
                    limit: { type: 'integer', minimum: 1, maximum: 5 }
                  },
                  required: ['clue']
                }
              }
            ]
          }
        })
      }

      if (request.method === 'POST' && url.pathname === '/api/mcp/tools/call') {
        return Response.json({
          success: true,
          data: {
            ok: true,
            pack: {
              version: 1,
              exportedAt: '2026-12-01T12:00:00.000Z',
              items: [
                {
                  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa1',
                  type: 'bookmark',
                  createdAt: '2026-08-01T00:00:00.000Z',
                  url: 'https://wiki.example.com/runbook',
                  title: 'Deploy runbook',
                  domain: 'wiki.example.com'
                }
              ]
            },
            markdown: '# Yiveno detail export\n\nExported: 2026-12-01T12:00:00.000Z\n',
            backend: 'cloud_keyword'
          }
        })
      }

      return Response.json({ error: 'not_found', path: url.pathname }, { status: 404 })
    }
  })

  return {
    baseUrl: `http://127.0.0.1:${server.port}`,
    stop: () => server.stop(true)
  }
}

async function withMcpClient(
  baseUrl: string,
  run: (client: Client) => Promise<void>
): Promise<void> {
  const transport = new StdioClientTransport({
    command: 'bun',
    args: [CLI_PATH],
    env: {
      ...process.env,
      YIVENO_API_BASE_URL: baseUrl,
      YIVENO_ACCESS_TOKEN: 'test-access-token'
    },
    stderr: 'pipe'
  })
  const client = new Client({ name: 'yiveno-mcp-test', version: '0.0.0' })
  try {
    await client.connect(transport)
    await run(client)
  } finally {
    await client.close().catch(() => undefined)
  }
}

describe('@yiveno/mcp stdio 桥', () => {
  const stops: Array<() => void> = []

  afterAll(() => {
    for (const stop of stops) stop()
  })

  test('initialize → tools/list → tools/call 全程成功', async () => {
    const stub = await startStubServer('ok')
    stops.push(stub.stop)

    await withMcpClient(stub.baseUrl, async client => {
      // connect() 已完成 JSON-RPC initialize
      expect(client.getServerVersion()?.name).toBe('yiveno-mcp')

      const listed = await client.listTools()
      expect(listed.tools).toHaveLength(1)
      expect(listed.tools[0]?.name).toBe(TOOL_NAME)
      expect(listed.tools[0]?.description).toContain('1–5')

      const called = await client.callTool({
        name: TOOL_NAME,
        arguments: { clue: 'deploy checklist', limit: 3 }
      })
      expect(called.isError).toBeFalsy()
      const text = (called.content as Array<{ type: string; text?: string }>)
        .filter(part => part.type === 'text')
        .map(part => part.text ?? '')
        .join('\n')
      expect(text).toContain('# Yiveno detail export')
    })
  })

  test('Worker 403 → tools/call 返回 isError', async () => {
    const stub = await startStubServer('forbidden')
    stops.push(stub.stop)

    await withMcpClient(stub.baseUrl, async client => {
      const called = await client.callTool({
        name: TOOL_NAME,
        arguments: { clue: 'deploy' }
      })
      expect(called.isError).toBe(true)
      const text = (called.content as Array<{ type: string; text?: string }>)
        .map(part => part.text ?? '')
        .join('\n')
      expect(text).toContain('Error 403')
      expect(text).toContain('mcp_disabled')
    })
  })
})
