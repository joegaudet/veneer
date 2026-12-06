// Loaded into each server process with `node --expose-gc --import`. It answers the harness on
// the IPC channel with `process.memoryUsage()` of the process. It adds no work to a request.
// - 'bench:memory': the memory as it is.
// - 'bench:memory-after-gc': the memory after a full garbage collection (`gc()` of
//   --expose-gc), so `heapUsed` is the live heap only.
if (process.send) {
  process.on('message', message => {
    if (message === 'bench:memory') process.send({ memory: process.memoryUsage() })
    if (message === 'bench:memory-after-gc') {
      globalThis.gc()
      process.send({ memory: process.memoryUsage() })
    }
  })
}
