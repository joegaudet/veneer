# Server render benchmark: FastBoot and Veneer (full run)

2026-12-06T14:29:53.548Z. Intel(R) Xeon(R) Processor @ 2.10GHz, 4 cores (4 for Node), 15.7 GiB, Ubuntu 24.04.5 LTS, Node v24.11.1. ember-source 7.4.2 in each variant, fastboot 6.0.0, ember-cli-fastboot 6.0.0, ember-cli 7.4.0.

Each value is the median of 5 runs, with the lowest and the highest value in parentheses. Each run starts new processes. Warm-up: 5 s at concurrency 10. Then 10 s at concurrency 1 and 10 s at concurrency 10. Times are in milliseconds, from the start of the request to the last byte of the answer.

## Summary

| Page | FastBoot: mean, c=1 | Veneer (in the process): mean, c=1 | Veneer (sidecar): mean, c=1 | FastBoot: req/s, c=10 | Veneer (in the process): req/s, c=10 | Veneer (sidecar): req/s, c=10 |
| --- | --- | --- | --- | --- | --- | --- |
| /about (static) | 3.02 ms | 2.35 ms (1.28×) | 3.46 ms (0.87×) | 373 | 485 (1.30×) | 443 (1.19×) |
| /posts (100 rows) | 36.8 ms | 23.5 ms (1.56×) | 30.2 ms (1.22×) | 27.4 | 41.9 (1.53×) | 37.7 (1.38×) |
| /posts/:id (detail) | 4.88 ms | 3.48 ms (1.40×) | 4.83 ms (1.01×) | 219 | 279 (1.27×) | 277 (1.26×) |

The factor in parentheses compares the variant with FastBoot: more than 1× is faster.

## /about (static)

| Variant | p50, c=1 | p95, c=1 | p99, c=1 | mean, c=1 | req/s, c=1 | p50, c=10 | p95, c=10 | p99, c=10 | mean, c=10 | req/s, c=10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FastBoot | 2.51 (2.27–2.76) | 6.79 (6.59–7.38) | 9.22 (8.35–10.2) | 3.02 (2.87–3.21) | 328 (309–346) | 24.8 (23.5–26.8) | 43.9 (43.3–51.3) | 59.6 (54.4–66.3) | 26.7 (25.5–29.4) | 373 (339–391) |
| Veneer (in the process) | 1.99 (1.90–2.06) | 4.90 (4.52–7.43) | 6.31 (5.82–11.6) | 2.35 (2.23–2.83) | 421 (350–444) | 18.7 (18.2–21.4) | 35.3 (34.4–43.2) | 46.9 (43.3–58.9) | 20.6 (19.7–24.1) | 485 (413–506) |
| Veneer (sidecar) | 2.91 (2.78–2.99) | 6.98 (6.46–8.42) | 10.3 (9.49–13.0) | 3.46 (3.28–3.75) | 287 (265–302) | 20.6 (19.7–22.3) | 40.0 (36.3–45.3) | 52.5 (47.5–62.8) | 22.5 (21.7–25.1) | 443 (398–461) |

| Variant | Cold start (ms) | RSS at first 200 (MB) | RSS after (MB) | Heap used after (MB) | Live heap (MB) | Answer (KB) |
| --- | --- | --- | --- | --- | --- | --- |
| FastBoot | 505 (488–637) | 100.0 (99.7–101) | 347 (290–398) | 34.9 (29.7–41.7) | 26.7 (26.7–26.9) | 2.11 |
| Veneer (in the process) | 182 (169–222) | 66.1 (65.8–72.0) | 300 (250–322) | 22.8 (18.9–25.9) | 13.9 (13.6–14.0) | 1.07 |
| Veneer (sidecar) | 305 (280–369) | 138 (137–139) | 522 (498–565) | 69.6 (53.4–100.0) | 24.9 (24.2–26.7) | 1.07 |

## /posts (100 rows)

| Variant | p50, c=1 | p95, c=1 | p99, c=1 | mean, c=1 | req/s, c=1 | p50, c=10 | p95, c=10 | p99, c=10 | mean, c=10 | req/s, c=10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FastBoot | 32.7 (29.2–37.9) | 58.6 (50.3–61.5) | 74.6 (61.1–80.2) | 36.8 (34.6–39.4) | 27.2 (25.3–28.9) | 348 (325–380) | 462 (412–517) | 1285 (947–1451) | 358 (335–394) | 27.4 (25.0–29.5) |
| Veneer (in the process) | 18.8 (18.4–26.0) | 39.7 (38.3–52.0) | 48.3 (45.3–58.5) | 23.5 (23.1–29.2) | 42.5 (34.1–43.3) | 226 (221–288) | 319 (282–373) | 430 (314–869) | 236 (231–300) | 41.9 (32.9–43.0) |
| Veneer (sidecar) | 27.8 (24.3–28.7) | 48.7 (42.6–50.2) | 59.1 (52.1–73.4) | 30.2 (26.3–31.2) | 33.1 (32.0–37.9) | 232 (202–259) | 479 (421–531) | 616 (554–673) | 261 (231–281) | 37.7 (35.2–42.9) |

| Variant | Cold start (ms) | RSS at first 200 (MB) | RSS after (MB) | Heap used after (MB) | Live heap (MB) | Answer (KB) |
| --- | --- | --- | --- | --- | --- | --- |
| FastBoot | 669 (574–701) | 127 (124–131) | 390 (384–444) | 102 (55.4–109) | 28.5 (27.5–29.0) | 123 |
| Veneer (in the process) | 245 (224–324) | 95.6 (90.6–103) | 331 (325–375) | 48.8 (36.7–60.3) | 15.0 (14.8–15.3) | 122 |
| Veneer (sidecar) | 398 (330–422) | 166 (160–169) | 535 (478–551) | 80.1 (36.2–97.5) | 23.7 (23.5–24.2) | 122 |

## /posts/:id (detail)

| Variant | p50, c=1 | p95, c=1 | p99, c=1 | mean, c=1 | req/s, c=1 | p50, c=10 | p95, c=10 | p99, c=10 | mean, c=10 | req/s, c=10 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| FastBoot | 4.15 (3.74–4.86) | 9.54 (9.06–12.5) | 12.3 (11.8–18.8) | 4.88 (4.54–5.77) | 204 (172–219) | 42.0 (39.9–51.6) | 80.4 (74.4–93.9) | 101 (88.1–123) | 45.5 (42.4–55.1) | 219 (181–235) |
| Veneer (in the process) | 3.02 (2.77–3.54) | 6.79 (6.37–10.4) | 9.15 (8.31–15.8) | 3.48 (3.38–4.43) | 285 (224–293) | 32.1 (31.3–35.8) | 62.8 (59.7–69.3) | 80.7 (76.7–86.3) | 35.8 (34.2–39.5) | 279 (253–291) |
| Veneer (sidecar) | 4.25 (3.80–4.48) | 9.20 (8.25–14.8) | 12.3 (11.9–22.9) | 4.83 (4.49–6.01) | 206 (165–221) | 33.1 (30.9–34.4) | 65.1 (59.0–68.4) | 81.3 (73.6–87.8) | 36.0 (33.5–37.7) | 277 (265–298) |

| Variant | Cold start (ms) | RSS at first 200 (MB) | RSS after (MB) | Heap used after (MB) | Live heap (MB) | Answer (KB) |
| --- | --- | --- | --- | --- | --- | --- |
| FastBoot | 536 (515–712) | 105 (104–105) | 299 (274–302) | 47.9 (36.3–57.5) | 28.0 (26.6–28.2) | 12.0 |
| Veneer (in the process) | 222 (194–227) | 73.6 (73.1–74.5) | 297 (281–334) | 27.4 (21.9–38.7) | 14.6 (14.5–14.6) | 10.9 |
| Veneer (sidecar) | 321 (282–443) | 144 (144–148) | 550 (498–591) | 83.4 (43.1–87.1) | 24.3 (24.0–25.1) | 10.9 |

## The HTML check

Before the measurements, the harness got each page from each variant. The HTML that Ember renders and the data in the page are the same in each variant, after the normalisations of README.md ("The HTML check").

| Page | Rendered HTML (KB) | Same bytes before the white space step |
| --- | --- | --- |
| /about (static) | 0.66 | yes |
| /posts (100 rows) | 74.2 | yes |
| /posts/:id (detail) | 5.73 | yes |

Memory: "RSS after" and "Heap used after" are the values at the end of the load. "Live heap" is the heap used after a full garbage collection. For the sidecar variant, each memory value is the sum of the two processes (the host and the sidecar). The JSON file has the value of each process, and the cold start in two parts (to the "listening" lines, and the first request).

