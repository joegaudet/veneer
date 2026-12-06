import { describe, expect, it } from 'vitest'
import { renderSettled } from '@ember/renderer'
import { trackedObject } from '@ember/reactive/collections'
import { template } from '@ember/template-compiler/runtime'
import { renderLive } from '@veneer-ts/test-support/ember'

describe('renderLive', () => {
  it('renders the component again after a change of tracked state', async () => {
    const state = trackedObject({ count: 1 })
    const live = renderLive(template('<p>{{@state.count}}</p>'), { args: { state } })
    try {
      expect(live.html()).toBe('<p>1</p>')
      state.count = 2
      // Ember renders again in a later task, not in the change.
      expect(live.html()).toBe('<p>1</p>')
      await renderSettled()
      expect(live.html()).toBe('<p>2</p>')
    } finally {
      live.destroy()
    }
  })

  it('renders with your owner, and keeps it after destroy', async () => {
    const owner = {}
    const state = trackedObject({ name: 'Ada' })
    const live = renderLive(template('<p>{{@state.name}}</p>'), { owner, args: { state } })
    expect(live.html()).toBe('<p>Ada</p>')
    live.destroy()
    // A second render with the same owner works: the owner is not destroyed.
    const again = renderLive(template('<b>{{@state.name}}</b>'), { owner, args: { state } })
    expect(again.html()).toBe('<b>Ada</b>')
    again.destroy()
  })

  it('stops after destroy: a change of tracked state does not render it again', async () => {
    const state = trackedObject({ value: 'one' })
    let renders = 0
    const read = () => {
      renders += 1
      return state.value
    }
    const live = renderLive(template('<p>{{read}}</p>', { scope: () => ({ read }) }))
    expect(live.html()).toBe('<p>one</p>')
    live.destroy()
    state.value = 'two'
    await renderSettled()
    expect(renders).toBe(1)
  })

  it('removes the global Element after the call, also after an error', () => {
    renderLive(template('<p>x</p>')).destroy()
    expect('Element' in globalThis).toBe(false)
    const boom = () => {
      throw new Error('boom')
    }
    expect(() => renderLive(template('<p>{{boom}}</p>', { scope: () => ({ boom }) }))).toThrow(
      'boom',
    )
    expect('Element' in globalThis).toBe(false)
  })
})
