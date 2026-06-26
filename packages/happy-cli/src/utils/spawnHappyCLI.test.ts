import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  mockCrossSpawn: vi.fn(),
  mockExistsSync: vi.fn(),
  mockIsBun: vi.fn(),
  mockLoggerDebug: vi.fn(),
  mockProjectPath: vi.fn(),
}))

vi.mock('cross-spawn', () => ({
  spawn: mocks.mockCrossSpawn,
}))

vi.mock('node:fs', async () => ({
  existsSync: mocks.mockExistsSync,
}))

vi.mock('@/projectPath', () => ({
  projectPath: mocks.mockProjectPath,
}))

vi.mock('@/ui/logger', () => ({
  logger: {
    debug: mocks.mockLoggerDebug,
  },
}))

vi.mock('./runtime', () => ({
  isBun: mocks.mockIsBun,
}))

import { spawnHappyCLI } from './spawnHappyCLI'

describe('spawnHappyCLI', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.mockExistsSync.mockReturnValue(true)
    mocks.mockIsBun.mockReturnValue(false)
    mocks.mockProjectPath.mockReturnValue('/happy-cli')
  })

  it('uses the current Node executable instead of resolving node from PATH', () => {
    const options = { env: { PATH: '/usr/bin' } }

    spawnHappyCLI(['daemon', 'start-sync'], options)

    expect(mocks.mockCrossSpawn).toHaveBeenCalledWith(
      process.execPath,
      [
        '--no-warnings',
        '--no-deprecation',
        '/happy-cli/dist/index.mjs',
        'daemon',
        'start-sync',
      ],
      {
        windowsHide: true,
        ...options,
      },
    )
  })
})
