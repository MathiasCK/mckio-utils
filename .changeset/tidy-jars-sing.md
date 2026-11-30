---
"@mcko/utils": minor
---

Add `createLogger` at the new `@mcko/utils/logger` entry point: dependency-free structured JSON logging with level filtering (`level` option → `LOG_LEVEL` → `NODE_ENV`), `child` bindings, and `Error` serialization. Also exports the `Logger`, `LogLevel`, `LogContext` and `LoggerOptions` types and the `isLogLevel` guard.
