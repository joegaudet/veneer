// The Harnessed harnesses of the Ember tests. They read the page as a user sees it: by role and
// by the `data-veneer-*` attributes that Veneer writes. The same harness runs on happy-dom (the
// unit tests) and in Chromium (`tests/browser`), because only the env is different.
//
// The decorators are applied as calls: Node runs `tests/browser` with type stripping, which does
// not transform decorators.
import { ComponentHarness, Harness, role, testId } from '@harnessed-ts/core'

/** `testId('island')` finds `[data-veneer-island]`, `testId('root')` finds `[data-veneer-root]`. */
export const VENEER_TEST_IDS = { testIdAttribute: 'data-veneer-*' }

const host = (options: Parameters<typeof Harness>[0]) => (target: typeof ComponentHarness) =>
  Harness(options)(target, {} as ClassDecoratorContext)

/** Each control that a harness here reads: one button, as the counters of the tests have. */
abstract class Live extends ComponentHarness {
  protected get button() {
    return this.elementBy(role('button'))
  }

  /** The text of the button. */
  async label(): Promise<string> {
    return this.button.text()
  }

  /** Clicks the button. */
  async press(): Promise<void> {
    await this.button.click()
  }
}

/** The `<main>` of an app: what `visitWithRehydration` renders or keeps. */
export class MainHarness extends Live {
  /** The text of the `<h1>`. */
  async heading(): Promise<string> {
    return this.elementBy(role('heading', { level: 1 })).text()
  }

  /** The number of `<h1>` elements. */
  async headings(): Promise<number> {
    return this.elementBy(role('heading', { level: 1 })).count()
  }
}
host({ host: role('main') })(MainHarness)

/** An island of the page (`[data-veneer-island]`), as `bootIslands` renders it. */
export class IslandHarness extends Live {
  /** The name of the island, from `data-veneer-island`. */
  async name(): Promise<string | null> {
    return this.self.attribute('data-veneer-island')
  }

  /** The text in the root of the island. */
  async content(): Promise<string> {
    return this.elementBy(testId('root')).text()
  }

  /** The text of the heading in the island. */
  async heading(): Promise<string> {
    return this.elementBy(role('heading')).text()
  }

  /** The island with `name`. Refuses a name that the page does not have. */
  async named(name: string): Promise<this> {
    const [found] = await this.filter(async island => (await island.name()) === name)
    if (!found) throw new Error(`IslandHarness: no island "${name}" on the page`)
    return found
  }
}
host({ host: testId('island') })(IslandHarness)
