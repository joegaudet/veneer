import 'reflect-metadata'
import { describe, expect, it } from 'vitest'
import type { ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import {
  Body,
  Catch,
  Controller,
  Get,
  Inject,
  Module,
  Param,
  Post,
  Req,
  Res,
  type ArgumentsHost,
  type DynamicModule,
  type ExceptionFilter,
  type LoggerService,
} from '@nestjs/common'
import { NestFactory } from '@nestjs/core'
import type { NestExpressApplication } from '@nestjs/platform-express'
import {
  createSidecarClient,
  fallbackPageHtml,
  FORM_COOKIE_DELETE,
  type VeneerHostOptions,
} from '@veneer-ts/ssr'
import {
  ANSWER_CASE,
  hostPage,
  hostSuite,
  ISLAND_PROPS,
  PAGE_PROPS,
  type HostApp,
} from '../../ssr/tests/host/suite'
import { VeneerModule, VeneerService, type NestRequest } from '@veneer-ts/nestjs'
import * as fixtureFunctions from '../../ssr/tests/functions/fixture-functions'
import { functionSuite, httpPost } from '../../ssr/tests/functions/suite'

// The tests call each Nest decorator as a function, so they need no decorator transform (the
// test of @benchdog-ts/nestjs does the same). In an app, write `@Get('/form')` and so on.

/** The host app of the suite: a controller that injects `VeneerService`. */
class HostController {
  constructor(readonly veneer: VeneerService) {}

  async island(req: NestRequest, name: string): Promise<string> {
    return `<section>${await this.veneer.island(req, name, ISLAND_PROPS)}</section>`
  }

  form(req: NestRequest, res: ServerResponse): Promise<void> {
    return this.veneer.render(req, res, PAGE_PROPS, { status: 422 })
  }

  page(req: NestRequest, res: ServerResponse): Promise<void> {
    // A cookie of the app, set before the render.
    if (req.headers['x-app-cookie']) res.setHeader('set-cookie', 'sid=1')
    const page = hostPage(String(req.headers[ANSWER_CASE] ?? ''), PAGE_PROPS)
    return this.veneer.render(req, res, page.props, { status: page.status })
  }
}
Controller()(HostController)
Inject(VeneerService)(HostController, undefined, 0)
const route = (method: keyof HostController & string, path: string) =>
  Get(path)(
    HostController.prototype,
    method,
    Object.getOwnPropertyDescriptor(HostController.prototype, method)!,
  )
route('island', 'islands/:name')
Req()(HostController.prototype, 'island', 0)
Param('name')(HostController.prototype, 'island', 1)
route('form', 'form')
Req()(HostController.prototype, 'form', 0)
Res()(HostController.prototype, 'form', 1)
route('page', '{*path}')
Req()(HostController.prototype, 'page', 0)
Res()(HostController.prototype, 'page', 1)

/** The error path of the suite: an exception filter for each error. */
class CaughtFilter implements ExceptionFilter {
  catch(error: Error, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse<ServerResponse>()
    res.statusCode = 500
    res.setHeader('content-type', 'text/plain')
    res.end(`caught ${error.name}: ${error.message}`)
  }
}
Catch()(CaughtFilter)

/** Starts a Nest app on the Express platform, on port 0. Fetch sends the requests. */
async function start(
  veneer: DynamicModule,
  logger: LoggerService | false = false,
): Promise<HostApp & { url: string }> {
  class AppModule {}
  Module({ imports: [veneer], controllers: [HostController] })(AppModule)
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger,
    abortOnError: false,
  })
  app.useGlobalFilters(new CaughtFilter())
  // `req.protocol` reads X-Forwarded-Proto from a trusted proxy: `getHttps` uses it.
  app.set('trust proxy', 'loopback')
  await app.listen(0, '127.0.0.1')
  const url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`
  return {
    url,
    get: (path, headers) => fetchPage(url, path, headers),
    getHttps: (path, headers) => fetchPage(url, path, { ...headers, 'x-forwarded-proto': 'https' }),
    close: async () => {
      app.getHttpServer().closeAllConnections()
      await app.close()
    },
  }
}

hostSuite('NestJS', options => start(VeneerModule.forRoot(options)))

/** A sidecar client for a closed port: the sidecar does not run. */
async function down(): Promise<VeneerHostOptions> {
  const { createServer } = await import('node:http')
  const server = createServer()
  await new Promise<void>(done => server.listen(0, '127.0.0.1', done))
  const { port } = server.address() as AddressInfo
  await new Promise<void>(done => server.close(() => done()))
  return createSidecarClient({ url: `http://127.0.0.1:${port}` })
}

describe('VeneerModule (NestJS)', () => {
  it('keeps a cookie of the app when it deletes the veneer-form cookie', async () => {
    const app = await start(VeneerModule.forRoot({ ...(await down()), logger: { warn: () => {} } }))
    try {
      const response = await fetch(`${app.url}/`, {
        headers: { cookie: 'veneer-form=bad', 'x-app-cookie': '1' },
      })
      expect(response.headers.getSetCookie()).toEqual(['sid=1', FORM_COOKIE_DELETE])
    } finally {
      await app.close()
    }
  })

  it('logs the warning of a fallback with the Nest logger, in the context "Veneer"', async () => {
    const warnings: unknown[][] = []
    const logger: LoggerService = {
      log: () => {},
      error: () => {},
      warn: (...args: unknown[]) => void warnings.push(args),
    }
    const app = await start(VeneerModule.forRoot(await down()), logger)
    try {
      const response = await app.get('/posts/1', { 'accept-language': 'en' })
      expect(response.status).toBe(200)
      expect(response.body).toBe(fallbackPageHtml({ url: '/posts/1', props: PAGE_PROPS }))
      const veneer = warnings.filter(([, context]) => context === 'Veneer')
      expect(veneer).toHaveLength(1)
      expect(veneer[0]![0]).toMatch(
        /^veneer: the renderer is not available .* in the browser only\.$/,
      )
    } finally {
      await app.close()
    }
  })

  it('takes the options from a factory with forRootAsync', async () => {
    const SIDECAR = 'SIDECAR'
    class ConfigModule {}
    Module({
      providers: [{ provide: SIDECAR, useFactory: down }],
      exports: [SIDECAR],
    })(ConfigModule)
    const veneer = VeneerModule.forRootAsync({
      imports: [ConfigModule],
      inject: [SIDECAR],
      useFactory: (sidecar: VeneerHostOptions) => ({
        ...sidecar,
        lang: 'en',
        logger: { warn() {} },
      }),
    })
    const app = await start(veneer)
    try {
      const response = await app.get('/posts/1', { 'accept-language': 'en' })
      expect(response.body).toBe(
        fallbackPageHtml({ url: '/posts/1', props: PAGE_PROPS }, { lang: 'en' }),
      )
    } finally {
      await app.close()
    }
  })

  it('gives VeneerService to each module with isGlobal', async () => {
    class FeatureModule {}
    Module({ controllers: [HostController] })(FeatureModule)
    class AppModule {}
    Module({
      imports: [VeneerModule.forRoot({ ...(await down()), isGlobal: true }), FeatureModule],
    })(AppModule)
    const app = await NestFactory.create<NestExpressApplication>(AppModule, {
      logger: false,
      abortOnError: false,
    })
    try {
      await app.init()
      expect(app.get(VeneerService)).toBeInstanceOf(VeneerService)
    } finally {
      await app.close()
    }
  })

  it('answers a HEAD request with the headers of the page and no body', async () => {
    const render = async () => ({
      status: 200,
      head: '',
      body: '<p>Hi</p>',
      headers: { 'x-rendered-by': 'veneer' },
      state: { url: '/', props: {} },
    })
    const app = await start(VeneerModule.forRoot({ render }))
    try {
      const response = await fetch(`${app.url}/`, { method: 'HEAD' })
      expect(response.status).toBe(200)
      expect(response.headers.get('x-rendered-by')).toBe('veneer')
      expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8')
      expect(await response.text()).toBe('')
    } finally {
      await app.close()
    }
  })
})

/** A controller that sends back the JSON body that the body parser of Nest read. */
class EchoController {
  echo(body: unknown): unknown {
    return body
  }
}
Controller()(EchoController)
Post('echo')(
  EchoController.prototype,
  'echo',
  Object.getOwnPropertyDescriptor(EchoController.prototype, 'echo')!,
)
Body()(EchoController.prototype, 'echo', 0)

/** Starts a Nest app with the module and `EchoController`, on port 0. */
async function startFunctions(veneer: DynamicModule) {
  class AppModule {}
  Module({ imports: [veneer], controllers: [EchoController] })(AppModule)
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    logger: false,
    abortOnError: false,
  })
  await app.listen(0, '127.0.0.1')
  const { port } = app.getHttpServer().address() as AddressInfo
  return {
    port,
    post: (url: string, headers: Record<string, string>, body: Uint8Array) =>
      httpPost(port, url, headers, body),
    close: async () => {
      app.getHttpServer().closeAllConnections()
      await app.close()
    },
  }
}

// The server functions: the module adds POST /_veneer/fn/:name before the body parser of Nest.
functionSuite('NestJS', ({ functions, logger, allowedOrigins }) =>
  startFunctions(
    VeneerModule.forRoot({
      render: () => Promise.reject(new Error('no page in this app')),
      functions,
      logger,
      allowedOrigins,
      context: req => ({ user: req.headers['x-user'] }),
    }),
  ),
)

describe('the functions option (NestJS)', () => {
  it('leaves the body parser of the other routes as it is', async () => {
    const app = await startFunctions(
      VeneerModule.forRoot({ render: () => Promise.reject(new Error('no')), functions: {} }),
    )
    try {
      const answer = await app.post(
        'http://app.test/echo',
        { host: 'app.test', 'content-type': 'application/json' },
        new TextEncoder().encode('{"a":1}'),
      )
      expect(answer.body).toBe('{"a":1}')
    } finally {
      await app.close()
    }
  })

  it('takes the functions from a factory with forRootAsync', async () => {
    const app = await startFunctions(
      VeneerModule.forRootAsync({
        useFactory: () => ({
          render: () => Promise.reject(new Error('no')),
          functions: { nothing: fixtureFunctions.nothing },
        }),
      }),
    )
    try {
      const answer = await app.post(
        'http://app.test/_veneer/fn/nothing',
        {
          host: 'app.test',
          origin: 'http://app.test',
          'content-type': 'application/json',
          'veneer-function': '1',
        },
        new TextEncoder().encode('{"args":{}}'),
      )
      expect(answer.body).toBe('{"ok":true,"value":null,"refresh":false}')
    } finally {
      await app.close()
    }
  })
})

async function fetchPage(url: string, path: string, headers: Record<string, string>) {
  const response = await fetch(`${url}${path}`, { headers, redirect: 'manual' })
  return {
    status: response.status,
    headers: Object.fromEntries(response.headers),
    body: await response.text(),
  }
}
