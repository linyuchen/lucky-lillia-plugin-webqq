import { describe, it, expect, beforeEach, vi } from 'vitest'

const { getImageRkeyMock } = vi.hoisted(() => ({
  getImageRkeyMock: vi.fn(),
}))

vi.mock('../../src/client/utils/webqqApi', () => ({
  getImageRkey: getImageRkeyMock,
}))

import { useImageRkeyStore } from '../../src/client/stores/imageRkeyStore'

describe('useImageRkeyStore', () => {
  beforeEach(() => {
    getImageRkeyMock.mockReset()
    useImageRkeyStore.setState({
      privateRkey: '',
      groupRkey: '',
      fetchedAt: 0,
      lastForceRefreshAt: 0,
      loading: false,
      attempted: false,
    })
  })

  it('does not poison fetchedAt when backend returns empty rkeys', async () => {
    getImageRkeyMock
      .mockResolvedValueOnce({ private_rkey: '', group_rkey: '' })
      .mockResolvedValueOnce({ private_rkey: '&rkey=P1', group_rkey: '&rkey=G1' })

    await useImageRkeyStore.getState().refresh(false)
    expect(useImageRkeyStore.getState().fetchedAt).toBe(0)
    expect(useImageRkeyStore.getState().attempted).toBe(true)

    // ensureRkey should retry immediately instead of sleeping for 10 minutes
    useImageRkeyStore.getState().ensureRkey()
    await vi.waitFor(() => expect(useImageRkeyStore.getState().groupRkey).toBe('&rkey=G1'))
    expect(useImageRkeyStore.getState().fetchedAt).toBeGreaterThan(0)
    expect(getImageRkeyMock).toHaveBeenCalledTimes(2)
    expect(getImageRkeyMock).toHaveBeenNthCalledWith(1, false)
    expect(getImageRkeyMock).toHaveBeenNthCalledWith(2, false)
  })

  it('allows immediate force refresh after initial ensureRkey and throttles repeat force calls', async () => {
    getImageRkeyMock
      .mockResolvedValueOnce({ private_rkey: '&rkey=P1', group_rkey: '&rkey=G1' })
      .mockResolvedValueOnce({ private_rkey: '&rkey=P2', group_rkey: '&rkey=G2' })

    await useImageRkeyStore.getState().refresh(false)
    expect(useImageRkeyStore.getState().groupRkey).toBe('&rkey=G1')

    // Image onError immediately after initial load must be able to force-refresh (?refresh=1)
    await useImageRkeyStore.getState().refresh(true)
    expect(getImageRkeyMock).toHaveBeenNthCalledWith(2, true)
    expect(useImageRkeyStore.getState().groupRkey).toBe('&rkey=G2')

    // Repeated force refresh within 30s is throttled
    await useImageRkeyStore.getState().refresh(true)
    expect(getImageRkeyMock).toHaveBeenCalledTimes(2)
  })

  it('queues force refresh when called while initial non-force fetch is in-flight and returns unchanged rkey', async () => {
    let resolveFirst!: (val: { private_rkey: string; group_rkey: string }) => void
    const firstPromise = new Promise<{ private_rkey: string; group_rkey: string }>((r) => { resolveFirst = r })

    useImageRkeyStore.setState({ privateRkey: '&rkey=OLD_P', groupRkey: '&rkey=OLD_G' })
    getImageRkeyMock
      .mockReturnValueOnce(firstPromise)
      .mockResolvedValueOnce({ private_rkey: '&rkey=NEW_P', group_rkey: '&rkey=NEW_G' })

    const p1 = useImageRkeyStore.getState().refresh(false)
    // While non-force refresh is in-flight, image onError triggers force refresh
    await useImageRkeyStore.getState().refresh(true)
    resolveFirst({ private_rkey: '&rkey=OLD_P', group_rkey: '&rkey=OLD_G' })
    await p1

    await vi.waitFor(() => expect(useImageRkeyStore.getState().groupRkey).toBe('&rkey=NEW_G'))
    expect(getImageRkeyMock).toHaveBeenNthCalledWith(1, false)
    expect(getImageRkeyMock).toHaveBeenNthCalledWith(2, true)
  })
})
