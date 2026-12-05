import { createDocument } from 'simple-dom'
import Serializer from '@simple-dom/serializer'
import voidMap from '@simple-dom/void-map'
import type { SimpleDocument, SimpleNode } from '@simple-dom/interface'
import type { Render, RenderRequest, RenderResult } from './contract'

/**
 * The parts of an Ember `Application` that the renderer uses. Make the app with
 * `autoboot: false`, as for a test.
 */
export interface EmberApplication {
  boot(): Promise<unknown>
  buildInstance(): EmberInstance
}

/** The parts of an `ApplicationInstance` that the renderer uses. */
export interface EmberInstance {
  register(fullName: string, value: unknown, options?: { instantiate?: boolean }): void
  boot(options: object): Promise<unknown>
  visit(url: string): Promise<unknown>
  getURL(): string
  destroy(): unknown
}

export interface EmberRendererOptions {
  /** Makes the app. The renderer calls it one time and boots the app one time. */
  app: () => EmberApplication | Promise<EmberApplication>
}

/**
 * The request of one render, as the app reads it: `owner.lookup('veneer:request')`. The
 * `veneer` service of `@veneer-ts/ember` reads it for the app.
 */
export interface VeneerRequest {
  readonly url: string
  readonly headers: Readonly<Record<string, string>>
  readonly props: Readonly<Record<string, unknown>>
  /** The HTTP status of the page. A route sets it, for example 404. */
  status: number
}

const serializer = new Serializer(voidMap)
const html = (node: SimpleNode): string => serializer.serializeChildren(node)

const isUnrecognizedURL = (error: unknown): boolean =>
  error instanceof Error && error.name === 'UnrecognizedURLError'

/**
 * Renders a stock Ember app in Node. For each request, the renderer makes an app instance with a
 * SimpleDOM document, as FastBoot did, visits the URL, and serializes the head and the body.
 */
export function createEmberRenderer(options: EmberRendererOptions): Render {
  let booted: Promise<EmberApplication> | undefined
  const boot = async (): Promise<EmberApplication> => {
    const app = await options.app()
    await app.boot()
    return app
  }

  return async (request: RenderRequest): Promise<RenderResult> => {
    const app = await (booted ??= boot().catch((error: unknown) => {
      booted = undefined
      throw error
    }))
    const document = createDocument() as SimpleDocument
    const veneer: VeneerRequest = {
      url: request.url,
      headers: request.headers,
      props: request.props,
      status: 200,
    }
    const instance = app.buildInstance()
    try {
      instance.register('veneer:request', veneer, { instantiate: false })
      await instance.boot({
        isBrowser: false,
        document,
        rootElement: document.body,
        shouldRender: true,
      })
      try {
        await instance.visit(request.url)
      } catch (error) {
        if (!isUnrecognizedURL(error)) throw error
        return {
          status: 404,
          head: '',
          body: '',
          headers: {},
          state: { url: request.url, props: request.props },
        }
      }
      const url = instance.getURL()
      const moved = url !== request.url
      return {
        status: moved ? 302 : veneer.status,
        head: html(document.head),
        body: moved ? '' : html(document.body),
        headers: moved ? { location: url } : {},
        state: { url, props: request.props },
      }
    } finally {
      instance.destroy()
    }
  }
}
