# Server render benchmark: FastBoot, Veneer and React

This folder compares FastBoot, Veneer and React server rendering. Four variants render the same
blog in Node, with the same markup and data. Three of them render one Ember app, with the same
templates and components:

1. **FastBoot**: a classic ember-cli app, served by the `fastboot` package.
2. **Veneer in the process**: `createEmberRenderer` of `@veneer-ts/ssr/ember`, in the process of
   the Node host.
3. **Veneer sidecar**: the `veneer-sidecar` CLI in a process of its own. A Node host calls it over
   HTTP with `createSidecarClient`. A Rails, Django or Laravel host pays the same extra hop.
4. **React**: the same blog in React 19, rendered with `renderToString` of `react-dom/server`,
   in the process of the Node host. It is the reference for a framework that renders to a string.

The harness (`run.mjs`) measures the cold start, the latency, the throughput and the memory of
each variant. Before it measures, it makes sure that each variant gives the same HTML.

> Compare the variants of one run with each other. The values are not absolute values for your
> servers, and the values of two machines do not compare.

## The app

A small blog. The source of the templates, the components and the data is in `shared/`. Both
builds compile the same files.

| Page         | Route                     | What it renders                                                                                                 |
| ------------ | ------------------------- | --------------------------------------------------------------------------------------------------------------- |
| `/about`     | `about`                   | A static page. No model, no data.                                                                               |
| `/posts`     | `posts`                   | 100 rows. Each row is `PostRow`, with `PostMeta` (with `AuthorBadge`) and `TagList` (with three `TagPill`).     |
| `/posts/:id` | `post` (`/posts/42` here) | `PostArticle` (`PostMeta`, `TagList`, five paragraphs), `CommentList` (eight `CommentItem`) and `RelatedPosts`. |

Each page also has `SiteHeader` and `SiteFooter` (the `application` template). The rendered
HTML is 0.7 KB (`/about`), 74 KB (`/posts`) and 6 KB (`/posts/42`).

| Folder or file | Contents                                                                                                  |
| -------------- | --------------------------------------------------------------------------------------------------------- |
| `shared/`      | The components and the route templates (`.gjs`), the route map, and the data (`data.js`, in memory).      |
| `fastboot/`    | The classic ember-cli app: the blueprint of ember-cli 7.4.0, ember-cli-fastboot, two routes.              |
| `veneer/`      | The Veneer app (`app.js`, two routes), the SSR entry (`ssr.js`) and its build (`build.mjs`).              |
| `servers/`     | The three HTTP servers. Each one is a plain `node:http` server.                                           |
| `lib/`         | The harness: the load client, the processes, the HTML check, the statistics, the environment, the report. |
| `run.mjs`      | The harness entry.                                                                                        |
| `results/`     | The result of each full run: `<date>-<machine>.json` and `<date>-<machine>.md`.                           |

The components and the route templates are strict-mode `.gjs` files: the default of the classic
blueprint of ember-cli 7.4 (`componentAuthoringFormat` and `routeAuthoringFormat` are
`"strict"`). The app uses plain links, not `<LinkTo>`: `<LinkTo>` writes an Ember id
(`id="ember123"`) that is different in each process.

## The variants

### FastBoot

- Build: `ember build --environment=production` (ember-cli 7.4.0). `ember-cli-build.js` adds
  `../shared` to the app tree. ember-template-imports and ember-cli-htmlbars compile the
  templates. ember-auto-import (webpack) adds the production build of ember-source. ember-cli-terser
  minifies the files.
- Server: `servers/fastboot.mjs`. It makes one `FastBoot` instance with `distPath: fastboot/dist`.
- For each request:
  1. `fastboot.visit(url, { request, response })` builds an app instance in the sandbox of
     FastBoot, boots it and visits the URL.
  2. The model hook of the route reads the data from the in-memory module (`listPosts()` or
     `findPost(id)` of `shared/data.js`). It puts the same data in the shoebox
     (`fastboot.shoebox.put`), so the app in the browser does not load it again.
  3. FastBoot serializes the SimpleDOM document. `result.html()` puts the body and the shoebox
     into `dist/index.html`.
  4. The server sends the status, the headers and the HTML, as `fastboot-express-middleware`
     sends them, but with no Express and no log line.

### Veneer in the process

- Build: `veneer/build.mjs` bundles `veneer/ssr.js` with esbuild into one ES module,
  `veneer/dist/ssr.js`. content-tag and babel-plugin-ember-template-compilation compile the
  templates, with the same versions and the same template compiler as the FastBoot build. The
  bundle has the production build of ember-source, and it is minified.
- Server: `servers/veneer.mjs`. It imports `render` from the bundle, and gives it to
  `createVeneerHost` of `@veneer-ts/ssr` (the core of each Node adapter of Veneer).
- For each request:
  1. The host loads the data of the page from the same in-memory module (`servers/props.mjs`).
  2. `host.page()` copies the props as JSON, and calls the renderer.
  3. The renderer builds an app instance, boots it and visits the URL. The model hook reads the
     props (`veneer:request`).
  4. The renderer serializes the SimpleDOM document. `pageHtml()` puts the body and the state
     script (with the props) into the document.
  5. The server sends the status, the headers and the HTML.

### Veneer sidecar

- Build: the same bundle as "Veneer in the process".
- Processes: the `veneer-sidecar` CLI (`veneer-sidecar veneer/dist/ssr.js --port P`), and the
  host `servers/veneer-sidecar-host.mjs`.
- For each request:
  1. The host loads the data, as above.
  2. `createSidecarClient().render` sends the render request as JSON to the sidecar
     (`POST /render`, with keep-alive).
  3. The sidecar parses and checks the request, renders as above, and sends the result as JSON.
  4. The host parses the result, makes the document with `pageHtml()`, and sends it.

### React

- Build: `react/build.mjs` bundles `react/ssr.jsx` with esbuild into one minified ES module,
  `react/dist/ssr.js`, with `NODE_ENV` set to `"production"`, so React loads its production
  build. `servers/react.mjs` does not start with another build.
- The app: `react/app.jsx` has one component for each component of `shared/`, with the same
  markup. Its routes get their data as props, as the routes of the Veneer app do. No
  `StrictMode`.
- Server: `servers/react.mjs`. For each request:
  1. The host loads the data from the same module as the other variants (`servers/props.mjs`).
  2. `renderToString` renders the page in one string, as FastBoot and Veneer do
     (https://react.dev/reference/react-dom/server/renderToString). React can also stream
     (`renderToPipeableStream`); the harness measures to the last byte, so the string is the
     same work.
  3. The document has the root (`<div id="root">`) and the data in a JSON script for
     `hydrateRoot`, as Veneer has its state script and FastBoot its shoebox.

The four servers have no framework, no compression and no log line for each request.

## Versions

| Package                                 | Version         |
| --------------------------------------- | --------------- |
| Node                                    | 24.11.1         |
| ember-source (each variant)             | 7.4.2           |
| @glimmer/component                      | 2.2.1           |
| ember-cli                               | 7.4.0           |
| ember-cli-fastboot                      | 6.0.0           |
| fastboot                                | 6.0.0           |
| ember-cli-babel                         | 8.3.2           |
| ember-cli-htmlbars                      | 7.0.1           |
| ember-template-imports                  | 4.4.0           |
| ember-auto-import, webpack              | 2.13.1, 5.113.0 |
| ember-resolver                          | 13.2.0          |
| @veneer-ts/ssr                          | this repository |
| esbuild                                 | 0.27.7          |
| @babel/core (both builds)               | 7.29.17         |
| babel-plugin-ember-template-compilation | 2.4.1           |
| content-tag                             | 4.3.0           |
| react, react-dom                        | 19.3.1          |

FastBoot 6 runs ember-source 7.4.2. The FastBoot build of ember-cli 7.4.0 and the render work,
and the HTML check passes. Note: ember-cli-fastboot 6.0.0 tests ember-source 6.12 in its own
`devDependencies`, so ember-source 7.4 is not a version that its CI tests.

`bench/pnpm-lock.yaml` has the exact version of each package. Each result file has the versions
of its run (`environment.packages`).

## How to run

The benchmark is a pnpm workspace of its own, with its own lockfile. The root install does not
install ember-cli and FastBoot. The benchmark uses the build of `packages/ssr`, so build the
packages first.

```bash
volta run --node 24.11.1 pnpm build          # in the root: builds packages/ssr
cd bench
volta run --node 24.11.1 pnpm install        # about 30 s (most packages were in the pnpm store)
volta run --node 24.11.1 pnpm build          # about 20 s: the FastBoot build and the Veneer bundle
volta run --node 24.11.1 pnpm bench:quick    # about 40 s: a smoke test
volta run --node 24.11.1 pnpm bench          # about 20 min: the full run
```

`node run.mjs` has these options:

| Option              | Default                          | Description                                                                  |
| ------------------- | -------------------------------- | ---------------------------------------------------------------------------- |
| `--quick`           | off                              | One run, 0.5 s of warm-up, 1 s at concurrency 1 and 1.5 s at concurrency 10. |
| `--runs N`          | 5                                | The number of runs.                                                          |
| `--warmup S`        | 5                                | The seconds of warm-up at concurrency 10, before each measurement.           |
| `--c1 S`, `--c10 S` | 10, 10                           | The seconds of load at concurrency 1 and at concurrency 10.                  |
| `--variants a,b`    | `fastboot,veneer,veneer-sidecar` | The variants. The first one is the reference of the summary.                 |
| `--pages a,b`       | `about,posts,post`               | The pages.                                                                   |
| `--machine NAME`    | the host name                    | The machine part of the name of the result files.                            |

A full run writes `results/<date>-<machine>.json` and `results/<date>-<machine>.md`, and writes
the Markdown on stdout. A quick run writes `results/<date>-<machine>-quick.*` (git ignores these
files). The unit tests of the harness: `node --test lib/*.test.mjs`.

## What the harness measures

For each run, each page and each variant, the harness starts new processes, and:

1. **Cold start**: the time from the start of the processes to the end of the first 200
   answer for the page, and the RSS at that time. The JSON file also has the two parts: to the
   "listening" line of each process, and the first request. For the sidecar variant, the two
   processes start at the same time.
2. **Warm-up**: 5 s at concurrency 10. The harness does not keep these values.
3. **Latency at concurrency 1**: one client, 10 s. p50, p95, p99 and the mean.
4. **Latency and throughput at concurrency 10**: ten clients, 10 s. p50, p95, p99, the mean,
   and the requests for each second.
5. **Memory after the load**: the RSS, the heap used, and the live heap (the heap used after a
   full garbage collection). For the sidecar variant, the sum of the two processes.

Then the harness stops the processes. Each value in the tables is the median of 5 runs, with the
lowest and the highest value.

The load client is `lib/client.mjs`: a small client on `node:http`, in the process of the
harness. Each concurrent client has its own keep-alive connection, and sends its next request
when the last answer ends. A latency is the time from the start of the request to the last byte
of the answer (`process.hrtime.bigint()`). The client keeps each value, and the percentiles
use the nearest rank. The harness does not use autocannon: autocannon 9.0.0 records whole
milliseconds (`lib/histUtil.js`: `lowestDiscernibleValue: 1`) and has no p95.

## The fairness rules

- **The same app.** The templates, the components, the route map and the data are the same
  files (`shared/`). Only the two routes are different: FastBoot reads the data in the model
  hook, and Veneer reads the props of the host.
- **The same HTML.** The harness stops when the variants give different HTML or different data
  for a page (see "The HTML check").
- **The same data in the page.** The data is in memory in each variant. Each variant puts the
  data of the page in the HTML for the browser as JSON: FastBoot with the shoebox, Veneer with
  the state script. Veneer does more JSON work, and that cost is in the Veneer values: the host
  copies the props as JSON before the render (`createVeneerHost`), as each Veneer adapter does.
  In the sidecar variant, the props also go to the sidecar and come back (in `state`) as JSON.
- **Production builds.** Each variant runs the production build of ember-source 7.4.2 (no
  assertions), with precompiled templates, in a minified bundle.
- **The same HTTP layer.** Each server is a plain `node:http` server with the same response
  steps: no framework, no compression, no log line.
- **The same Node and the same process environment.** The harness starts each process with the
  Node of the harness (24.11.1), and with the same environment variables: `PATH`,
  `NODE_ENV=production` and `LANG`. A variable of the shell, such as `NODE_OPTIONS` (a heap
  limit) or `NODE_PATH`, does not get to the servers. Each server starts with
  `--expose-gc --import lib/probe.mjs`: the probe answers the memory questions of the harness
  on the IPC channel, and adds no work to a request.
- **One variant at a time.** Only the processes of one variant run during a measurement. Each
  measurement starts new processes.
- **A changing order.** The order of the variants turns with each run. So a slow period of a
  shared machine does not always fall on the same variant.
- **Repeats.** 5 runs. The tables give the median, the lowest and the highest value. The JSON
  file has each run, with the load average of the machine at the end of each measurement.

## The HTML check

Before it measures, the harness gets each page from each variant one time, and compares the
answers (`lib/html.mjs`). It compares the HTML that Ember renders and the data in the page. It
does not compare the document shell: the shell is static text of each variant
(`dist/index.html` of ember-cli, or `pageHtml()`), and the tables give the size of each full
answer.

These are all the normalisations:

1. FastBoot: the harness keeps the part between the boundary markers
   (`<script type="x/boundary" id="fastboot-body-start"></script>` and
   `<script type="x/boundary" id="fastboot-body-end"></script>`). The markers and the shell go.
2. FastBoot: each shoebox tag (`<script type="fastboot/shoebox" id="shoebox-KEY">`) goes. Its
   JSON is the data of the page: `{ KEY: value }`.
3. Veneer: the harness keeps the part between `<body>` and `</body>`. The state script
   (`<script type="application/json" id="veneer-state">`) goes. The `props` of its JSON are the
   data of the page.
4. React: the harness keeps the part in `<div id="root">`. The data script
   (`<script type="application/json" id="react-data">`) goes; its JSON is the data of the page.
   React writes `<!-- -->` between two text parts side by side (`@<!-- -->ada`), so that
   `hydrateRoot` can split them again, and Ember writes no marker there: each `<!-- -->` goes.
   React writes the attribute `dateTime` with a capital T. HTML attribute names have no letter
   case, so it becomes `datetime`.
5. White space: each run of white space between two tags goes, and each other run of white
   space becomes one space.

Then the rendered HTML of each variant must be the same, and the data must be the same (deep
equality). In the runs of the cloud container, the rendered HTML is the same, byte for byte, before step 5. With React, it is the same after steps 4 and 5.

## Results: four variants on an Apple M4

Machine: a MacBook with an Apple M4 (10 cores), 24 GiB of memory, macOS (Darwin 27.0.0) and
Node 24.11.1. Date: 2026-12-06. Files:
[`results/2026-12-06-macbook-m4.json`](results/2026-12-06-macbook-m4.json) and
[`results/2026-12-06-macbook-m4.md`](results/2026-12-06-macbook-m4.md). The full run took 25.5
minutes. The laptop ran other work too: compare the variants with each other.

Each value is the median of 5 runs. "c=1" and "c=10" are the concurrency. The factor compares
with FastBoot: more than 1× is faster.

| Page                | FastBoot, c=1 | Veneer in the process, c=1 | Veneer sidecar, c=1 | React, c=1      | FastBoot, req/s c=10 | Veneer in the process, req/s c=10 | Veneer sidecar, req/s c=10 | React, req/s c=10 |
| ------------------- | ------------- | -------------------------- | ------------------- | --------------- | -------------------- | --------------------------------- | -------------------------- | ----------------- |
| /about (static)     | 0.60 ms       | 0.42 ms (1.43×)            | 0.93 ms (0.64×)     | 0.04 ms (14.5×) | 1917                 | 2722 (1.42×)                      | 2526 (1.32×)               | 71997 (37.6×)     |
| /posts (100 rows)   | 12.8 ms       | 7.70 ms (1.66×)            | 9.40 ms (1.36×)     | 0.64 ms (19.9×) | 79.7                 | 130 (1.63×)                       | 128 (1.61×)                | 1759 (22.1×)      |
| /posts/:id (detail) | 1.25 ms       | 0.77 ms (1.62×)            | 1.49 ms (0.84×)     | 0.08 ms (16.5×) | 768                  | 1242 (1.62×)                      | 1154 (1.50×)               | 20616 (26.9×)     |

On /posts: cold start 456 ms (FastBoot), 120 ms (Veneer in the process), 164 ms (Veneer
sidecar) and 100 ms (React); live heap 29.0, 15.4, 22.9 and 9.1 MB.

React renders 12 to 20 times faster than Veneer. React writes HTML text from the components;
Ember builds a SimpleDOM tree for each request and then serializes it. Veneer is 1.4 to 1.7
times faster than FastBoot.

### Where the time of Veneer goes

Two CPU profiles of Veneer in the process (`node --cpu-prof`, 400 requests of /posts). The first
profile is of the bundle as it is. The second is of an unminified bundle (for the names), with the
fix of the next experiment. Each value is a share of the time of the profile.

| Part                                                          | Profile 1 | Profile 2 |
| ------------------------------------------------------------- | --------- | --------- |
| Garbage collection                                            | 20.5%     | 23.4%     |
| `new URL()` in the protocol check of Glimmer (see below)      | 16.5%     | 0%        |
| The opcode loop of the Glimmer VM (`next`, self time)         |           | 9.5%      |
| `_execute` and `isMachine` of the Glimmer VM (self time)      |           | 5.7%      |
| The serialization of the SimpleDOM tree (`serializeChildren`) |           | 7.4%      |
| The destroy of the app instance (`destroy`)                   |           | 3.4–4.1%  |
| The JSON copy of the props in the host (`jsonProps`)          | 1.5%      | 1.4%      |

### Experiment: the protocol check of ember.js #21826

`experiments/ember-url-scheme.mjs`. For each dynamic `href`, Glimmer finds the protocol of the
URL to block `javascript:` links. When the global `URL` is a function, as on Node and in
browsers, ember-source 7.4.2 calls `new URL(value)`, and a relative link (`/posts/42`) throws
(`findProtocolForURL`). FastBoot does not pay this cost: its sandbox sets `URL` to the `url`
module of Node (fastboot 6.0.0, `src/sandbox.js`), which takes the other branch.

[ember.js #21826](https://github.com/emberjs/ember.js/pull/21826) (merged on 2026-12-05, in no
release yet) checks for a scheme first and calls `new URL` only when there is one. Veneer
carries it as `ember-source/patches/0003-skip-new-url-without-scheme.patch` until a release has
it. The experiment puts the check of #21826 into the Veneer bundle, makes sure that each page
gives the same HTML, then times the render. The median of 5 runs of 300 renders:

| Page      | ember-source 7.4.2 | With #21826 | Change          |
| --------- | ------------------ | ----------- | --------------- |
| /about    | 0.42 ms            | 0.43 ms     | none (no links) |
| /posts    | 8.31 ms            | 5.84 ms     | 30% less time   |
| /posts/42 | 0.77 ms            | 0.73 ms     | 6% less time    |

### Experiment: a pool of sidecar processes

`experiments/sidecar-pool.mjs`. The sidecar is one Node process, so it uses one core. With
`node:cluster`, several sidecar processes serve one port (`experiments/sidecar-cluster.mjs`). The
host and the load client are the ones of `run.mjs`: 10 s at concurrency 10, after a warm-up.

| Sidecar processes | /posts, req/s | /posts, mean | /posts/42, req/s | /posts/42, mean |
| ----------------- | ------------- | ------------ | ---------------- | --------------- |
| 1                 | 118           | 84.6 ms      | 1131             | 8.83 ms         |
| 2                 | 211           | 47.3 ms      | 1853             | 5.39 ms         |
| 4                 | 302           | 33.0 ms      | 2348             | 4.24 ms         |

With 4 processes, the sidecar serves 2.6 times more requests of /posts. On /posts/42 the host
(one process) starts to be the limit.

## Results: three variants in a cloud container

Machine: a shared cloud container with 4 vCPUs (Intel Xeon at 2.10 GHz), 15.7 GiB of memory,
Ubuntu 24.04.5 LTS and Node 24.11.1. Date: 2026-12-06. Files:
[`results/2026-12-06-cloud-container.json`](results/2026-12-06-cloud-container.json) and
[`results/2026-12-06-cloud-container.md`](results/2026-12-06-cloud-container.md). The full run
took 19.5 minutes.

> This is a shared cloud container. Other work on the same host changed the load during the run:
> the 1-minute load average was between 1.5 and 4.7 (the benchmark itself uses about 2 cores).
> Compare the variants with each other. Do not use these values as absolute values.

Each value is the median of 5 runs, with the lowest and the highest value in parentheses. Times
are in milliseconds. "c=1" and "c=10" are the concurrency.

The run used the working tree of `packages/ssr` at commit `6844e02`, with changes that were not
committed (a token option of the sidecar and its client). The runs set no token. The hash of
`packages/ssr/dist` was `a568cd7dc50b2396` at the start and at the end of the run.

### Summary

| Page                | FastBoot: mean, c=1 | Veneer (in the process): mean, c=1 | Veneer (sidecar): mean, c=1 | FastBoot: req/s, c=10 | Veneer (in the process): req/s, c=10 | Veneer (sidecar): req/s, c=10 |
| ------------------- | ------------------- | ---------------------------------- | --------------------------- | --------------------- | ------------------------------------ | ----------------------------- |
| /about (static)     | 3.02 ms             | 2.35 ms (1.28×)                    | 3.46 ms (0.87×)             | 373                   | 485 (1.30×)                          | 443 (1.19×)                   |
| /posts (100 rows)   | 36.8 ms             | 23.5 ms (1.56×)                    | 30.2 ms (1.22×)             | 27.4                  | 41.9 (1.53×)                         | 37.7 (1.38×)                  |
| /posts/:id (detail) | 4.88 ms             | 3.48 ms (1.40×)                    | 4.83 ms (1.01×)             | 219                   | 279 (1.27×)                          | 277 (1.26×)                   |

The factor in parentheses compares the variant with FastBoot: more than 1× is faster.

### /about (static)

| Variant                 | p50, c=1         | p95, c=1         | p99, c=1         | mean, c=1        | req/s, c=1    | p50, c=10        | p95, c=10        | p99, c=10        | mean, c=10       | req/s, c=10   |
| ----------------------- | ---------------- | ---------------- | ---------------- | ---------------- | ------------- | ---------------- | ---------------- | ---------------- | ---------------- | ------------- |
| FastBoot                | 2.51 (2.27–2.76) | 6.79 (6.59–7.38) | 9.22 (8.35–10.2) | 3.02 (2.87–3.21) | 328 (309–346) | 24.8 (23.5–26.8) | 43.9 (43.3–51.3) | 59.6 (54.4–66.3) | 26.7 (25.5–29.4) | 373 (339–391) |
| Veneer (in the process) | 1.99 (1.90–2.06) | 4.90 (4.52–7.43) | 6.31 (5.82–11.6) | 2.35 (2.23–2.83) | 421 (350–444) | 18.7 (18.2–21.4) | 35.3 (34.4–43.2) | 46.9 (43.3–58.9) | 20.6 (19.7–24.1) | 485 (413–506) |
| Veneer (sidecar)        | 2.91 (2.78–2.99) | 6.98 (6.46–8.42) | 10.3 (9.49–13.0) | 3.46 (3.28–3.75) | 287 (265–302) | 20.6 (19.7–22.3) | 40.0 (36.3–45.3) | 52.5 (47.5–62.8) | 22.5 (21.7–25.1) | 443 (398–461) |

| Variant                 | Cold start (ms) | RSS at first 200 (MB) | RSS after (MB) | Heap used after (MB) | Live heap (MB)   | Answer (KB) |
| ----------------------- | --------------- | --------------------- | -------------- | -------------------- | ---------------- | ----------- |
| FastBoot                | 505 (488–637)   | 100.0 (99.7–101)      | 347 (290–398)  | 34.9 (29.7–41.7)     | 26.7 (26.7–26.9) | 2.11        |
| Veneer (in the process) | 182 (169–222)   | 66.1 (65.8–72.0)      | 300 (250–322)  | 22.8 (18.9–25.9)     | 13.9 (13.6–14.0) | 1.07        |
| Veneer (sidecar)        | 305 (280–369)   | 138 (137–139)         | 522 (498–565)  | 69.6 (53.4–100.0)    | 24.9 (24.2–26.7) | 1.07        |

### /posts (100 rows)

| Variant                 | p50, c=1         | p95, c=1         | p99, c=1         | mean, c=1        | req/s, c=1       | p50, c=10     | p95, c=10     | p99, c=10       | mean, c=10    | req/s, c=10      |
| ----------------------- | ---------------- | ---------------- | ---------------- | ---------------- | ---------------- | ------------- | ------------- | --------------- | ------------- | ---------------- |
| FastBoot                | 32.7 (29.2–37.9) | 58.6 (50.3–61.5) | 74.6 (61.1–80.2) | 36.8 (34.6–39.4) | 27.2 (25.3–28.9) | 348 (325–380) | 462 (412–517) | 1285 (947–1451) | 358 (335–394) | 27.4 (25.0–29.5) |
| Veneer (in the process) | 18.8 (18.4–26.0) | 39.7 (38.3–52.0) | 48.3 (45.3–58.5) | 23.5 (23.1–29.2) | 42.5 (34.1–43.3) | 226 (221–288) | 319 (282–373) | 430 (314–869)   | 236 (231–300) | 41.9 (32.9–43.0) |
| Veneer (sidecar)        | 27.8 (24.3–28.7) | 48.7 (42.6–50.2) | 59.1 (52.1–73.4) | 30.2 (26.3–31.2) | 33.1 (32.0–37.9) | 232 (202–259) | 479 (421–531) | 616 (554–673)   | 261 (231–281) | 37.7 (35.2–42.9) |

| Variant                 | Cold start (ms) | RSS at first 200 (MB) | RSS after (MB) | Heap used after (MB) | Live heap (MB)   | Answer (KB) |
| ----------------------- | --------------- | --------------------- | -------------- | -------------------- | ---------------- | ----------- |
| FastBoot                | 669 (574–701)   | 127 (124–131)         | 390 (384–444)  | 102 (55.4–109)       | 28.5 (27.5–29.0) | 123         |
| Veneer (in the process) | 245 (224–324)   | 95.6 (90.6–103)       | 331 (325–375)  | 48.8 (36.7–60.3)     | 15.0 (14.8–15.3) | 122         |
| Veneer (sidecar)        | 398 (330–422)   | 166 (160–169)         | 535 (478–551)  | 80.1 (36.2–97.5)     | 23.7 (23.5–24.2) | 122         |

### /posts/:id (detail)

| Variant                 | p50, c=1         | p95, c=1         | p99, c=1         | mean, c=1        | req/s, c=1    | p50, c=10        | p95, c=10        | p99, c=10        | mean, c=10       | req/s, c=10   |
| ----------------------- | ---------------- | ---------------- | ---------------- | ---------------- | ------------- | ---------------- | ---------------- | ---------------- | ---------------- | ------------- |
| FastBoot                | 4.15 (3.74–4.86) | 9.54 (9.06–12.5) | 12.3 (11.8–18.8) | 4.88 (4.54–5.77) | 204 (172–219) | 42.0 (39.9–51.6) | 80.4 (74.4–93.9) | 101 (88.1–123)   | 45.5 (42.4–55.1) | 219 (181–235) |
| Veneer (in the process) | 3.02 (2.77–3.54) | 6.79 (6.37–10.4) | 9.15 (8.31–15.8) | 3.48 (3.38–4.43) | 285 (224–293) | 32.1 (31.3–35.8) | 62.8 (59.7–69.3) | 80.7 (76.7–86.3) | 35.8 (34.2–39.5) | 279 (253–291) |
| Veneer (sidecar)        | 4.25 (3.80–4.48) | 9.20 (8.25–14.8) | 12.3 (11.9–22.9) | 4.83 (4.49–6.01) | 206 (165–221) | 33.1 (30.9–34.4) | 65.1 (59.0–68.4) | 81.3 (73.6–87.8) | 36.0 (33.5–37.7) | 277 (265–298) |

| Variant                 | Cold start (ms) | RSS at first 200 (MB) | RSS after (MB) | Heap used after (MB) | Live heap (MB)   | Answer (KB) |
| ----------------------- | --------------- | --------------------- | -------------- | -------------------- | ---------------- | ----------- |
| FastBoot                | 536 (515–712)   | 105 (104–105)         | 299 (274–302)  | 47.9 (36.3–57.5)     | 28.0 (26.6–28.2) | 12.0        |
| Veneer (in the process) | 222 (194–227)   | 73.6 (73.1–74.5)      | 297 (281–334)  | 27.4 (21.9–38.7)     | 14.6 (14.5–14.6) | 10.9        |
| Veneer (sidecar)        | 321 (282–443)   | 144 (144–148)         | 550 (498–591)  | 83.4 (43.1–87.1)     | 24.3 (24.0–25.1) | 10.9        |

Memory: "RSS after" and "Heap used after" are the values at the end of the load. "Live heap" is the heap used after a full garbage collection. For the sidecar variant, each memory value is the sum of the two processes (the host and the sidecar). The JSON file has the value of each process, and the cold start in two parts (to the "listening" lines, and the first request).

What the values show:

- Veneer in the process is faster than FastBoot on each page: 1.28× to 1.56× for the mean
  latency at concurrency 1, and 1.27× to 1.53× for the throughput at concurrency 10.
- The sidecar hop costs 1.1 ms (`/about`), 1.4 ms (`/posts/42`) and 6.7 ms (`/posts`) of mean
  latency, compared with Veneer in the process. The props and the result go over HTTP as JSON.
  At concurrency 1, the sidecar variant is slower than FastBoot on `/about` (0.87×), the same on
  `/posts/42` (1.01×), and faster on `/posts` (1.22×).
- At concurrency 10, the sidecar variant gives 1.19× to 1.38× the throughput of FastBoot. Its two
  processes can use two cores at the same time.
- Cold start: 182 to 245 ms for Veneer in the process, 305 to 398 ms for the sidecar variant, and
  505 to 669 ms for FastBoot.
- Live heap: 14 to 15 MB for Veneer in the process, 27 to 29 MB for FastBoot, and 24 to 25 MB for
  the two processes of the sidecar variant.
- The RSS after the load (300 to 550 MB) is mostly heap that V8 keeps for the young generation,
  not live data. Use the live heap to compare the memory of the app.
- The tail latency of `/posts` at concurrency 10 is long in each variant, because ten renders
  share one event loop. The p99 of FastBoot is the longest: 1285 ms (947 to 1451 ms).

## Known limits

- **A shared cloud container.** The values come from a cloud container with 4 vCPUs. Other
  work on the same host can change the values. The harness turns the order of the variants and
  repeats each measurement, but it cannot remove this noise. The JSON file has the load average
  of each measurement.
- **One machine.** The load client runs on the same machine as the servers, and uses CPU time.
- **The sidecar variant has two processes.** At concurrency 10, the host and the sidecar can
  use two CPU cores at the same time. FastBoot and Veneer in the process use one process. The
  sidecar values include the extra hop (JSON over HTTP on the loopback interface), but a sidecar
  on a different machine also adds the network time.
- **Not the production servers.** FastBoot in production often runs `fastboot-app-server`
  (Express, compression, and a cluster of worker processes). A Veneer host often runs a
  framework (Express, Rails, Django). The benchmark measures the render path with the same plain
  HTTP server, not these servers.
- **The Veneer build is esbuild, not Vite.** A Veneer app in production loads a Vite SSR bundle
  of Embroider. The benchmark builds the bundle with esbuild. The code in the bundle is the
  same: the production build of ember-source and precompiled templates.
- **Different bundles.** The ember-source chunk of the FastBoot build is 420 KB (minified), and
  FastBoot runs it in a `vm` sandbox. The Veneer bundle is 338 KB (minified), with the app,
  ember-source and the renderer: esbuild keeps only the modules that the app imports. This
  changes the cold start and the memory.
- **Different JavaScript targets.** The classic build compiles for the browser targets of the
  blueprint (the last version of Chrome, Firefox and Safari), so Babel changes the class fields
  to helper calls. The Veneer bundle targets Node 24 and keeps the class syntax. The components
  use getters, so the effect is small.
- **Different shells.** The FastBoot shell (`dist/index.html`) has the config meta tag and five
  script tags. The Veneer shell is smaller. The tables give the size of each answer.
- **No real data source.** In a real app, the route or the host loads the data from a database
  or an API. The benchmark keeps the data in memory, so the values show the render path only.
- **Not measured.** Rehydration (`rehydrate: true`), islands, ember-data, `<LinkTo>`, page
  titles, HTTP compression, `buildSandboxPerVisit` of FastBoot, and a sidecar with a token.
- **The build of this repository.** The benchmark uses `packages/ssr/dist` of the working tree.
  Each result file has the commit, a flag for changes that are not committed, and a hash of
  `packages/ssr/dist`.
