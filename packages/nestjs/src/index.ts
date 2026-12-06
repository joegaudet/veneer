// The NestJS adapter of Veneer, for the Express platform (@nestjs/platform-express).
//
// - Dynamic modules (`forRoot`, `forRootAsync`, `global`):
//   https://docs.nestjs.com/fundamentals/dynamic-modules
// - Factory providers (`useFactory`, `inject`): https://docs.nestjs.com/fundamentals/custom-providers
// - The library-specific response (`@Res()`): https://docs.nestjs.com/controllers#library-specific-approach
//
// The module uses no decorator: a factory provider makes the service. So the package needs no
// decorator config, and an app injects `VeneerService` by its class.
import type { IncomingMessage, ServerResponse } from 'node:http'
import {
  Logger,
  type DynamicModule,
  type InjectionToken,
  type ModuleMetadata,
} from '@nestjs/common'
import { createVeneerHost, type VeneerHost, type VeneerHostOptions } from '@veneer-ts/ssr'

export type { VeneerHostOptions as VeneerOptions } from '@veneer-ts/ssr'

/** The injection token of the options of `VeneerModule`. */
export const VENEER_OPTIONS: InjectionToken = Symbol('VENEER_OPTIONS')

/** The request of the Express platform (`@Req()`): Nest gives an Express request. */
export type NestRequest = IncomingMessage & { originalUrl?: string }

/** The options of one page. */
export interface RenderOptions {
  /** The status of the page. It replaces the status of the app, but not of a redirect. */
  status?: number
}

/**
 * Renders the pages and the islands of the Ember app. `VeneerModule` provides it. The warning
 * of a fallback goes to the Nest `Logger` with the context `Veneer`, or to `logger`.
 */
export class VeneerService {
  readonly #host: VeneerHost

  constructor(options: VeneerHostOptions) {
    this.#host = createVeneerHost({ ...options, logger: options.logger ?? new Logger('Veneer') })
  }

  /**
   * Renders the page of the request with the Ember app, and sends it: the HTML document with the
   * status and the headers of the result, or a redirect. The handler gets the response with
   * `@Res()`, so Nest does not send a response of its own. When the renderer is not available,
   * it sends the page for the browser only. Each other error rejects the promise: the
   * exception filters of Nest then get it.
   */
  async render(
    req: NestRequest,
    res: ServerResponse,
    props?: Record<string, unknown>,
    options: RenderOptions = {},
  ): Promise<void> {
    const answer = await this.#host.page({
      url: req.originalUrl ?? req.url ?? '/',
      headers: req.headers,
      props,
      status: options.status,
    })
    res.statusCode = answer.status
    for (const [name, value] of Object.entries(answer.headers)) res.setHeader(name, value)
    if (answer.redirect) {
      res.setHeader('location', answer.location)
      res.end()
    } else {
      res.end(answer.html)
    }
  }

  /** The markup of one island, for a view of the host (`@Render()`) or a handler. */
  island(req: NestRequest, name: string, props?: Record<string, unknown>): Promise<string> {
    return this.#host.island({ name, props, headers: req.headers })
  }
}

/** The options of `VeneerModule.forRoot()`. */
export interface VeneerModuleOptions extends VeneerHostOptions {
  /** Provide `VeneerService` to each module of the app. The default is `false`. */
  isGlobal?: boolean
}

/** The options of `VeneerModule.forRootAsync()`. */
export interface VeneerModuleAsyncOptions {
  /** The modules that export the providers of `inject`. */
  imports?: ModuleMetadata['imports']
  /** The providers that `useFactory` gets, in the same order. */
  inject?: InjectionToken[]
  /** Makes the options, for example from a config service. */
  useFactory: (...args: never[]) => VeneerHostOptions | Promise<VeneerHostOptions>
  /** Provide `VeneerService` to each module of the app. The default is `false`. */
  isGlobal?: boolean
}

const service = {
  provide: VeneerService,
  useFactory: (options: VeneerHostOptions) => new VeneerService(options),
  inject: [VENEER_OPTIONS],
}

/**
 * The Veneer module:
 *
 * ```ts
 * @Module({ imports: [VeneerModule.forRoot({ render, renderIsland, assets })] })
 * export class AppModule {}
 * ```
 */
export class VeneerModule {
  static forRoot(options: VeneerModuleOptions): DynamicModule {
    const { isGlobal = false, ...veneer } = options
    return {
      module: VeneerModule,
      global: isGlobal,
      providers: [{ provide: VENEER_OPTIONS, useValue: veneer }, service],
      exports: [VeneerService],
    }
  }

  static forRootAsync(options: VeneerModuleAsyncOptions): DynamicModule {
    return {
      module: VeneerModule,
      global: options.isGlobal ?? false,
      imports: options.imports ?? [],
      providers: [
        { provide: VENEER_OPTIONS, useFactory: options.useFactory, inject: options.inject ?? [] },
        service,
      ],
      exports: [VeneerService],
    }
  }
}
