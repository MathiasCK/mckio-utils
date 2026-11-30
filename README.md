# 🧰 @mckio/utils

Small, dependency-free TypeScript helpers 🪶 — the ones that get retyped in every project.

| Export | Kind | What it does |
| --- | --- | --- |
| `tryCatch` | function | Await a promise and get `[data, null]` or `[null, error]` instead of a throw |
| `AsyncReturnType` | type | The resolved return type of an async function |
| `createLogger` | function | Structured JSON logging with levels, child bindings, and error serialization — from `@mckio/utils/logger` |

## 📥 Install

```bash
bun add @mckio/utils
# or: npm i @mckio/utils
```

Zero runtime dependencies 📦. Ships compiled ESM + `.d.ts`, so it works in Node, Bun, and any bundler without `transpilePackages`.

---

## 🎣 `tryCatch`

Turns a throwing call into a tuple, so the error is a value you handle rather than control flow you wrap.

```ts
import { tryCatch } from "@mckio/utils";

const [user, error] = await tryCatch(fetchUser(id));

if (error) {
  logger.error(error);
  return null;
}

user; // ✅ narrowed to the success type — no non-null assertion needed
```

It takes a promise **or** a function, so sync throws are caught too:

```ts
const [config, error] = await tryCatch(() => JSON.parse(raw));
```

### 🔔 Callbacks

```ts
const [order, error] = await tryCatch(createOrder(cart), {
  onSuccess: (order) => track("order_created", { id: order.id }),
  onError: (error) => Sentry.captureException(error),
  onSettled: () => setLoading(false),
});
```

Each callback runs inside its own `try/catch` 🛡️ — a throwing `onSuccess` can't turn a successful call into a failed one, and `onSettled` always fires.

### 🏷️ Typing the error

The error is `Error` by default. Pass a second type parameter when you know better:

```ts
const [data, error] = await tryCatch<Data, ApiError>(api.get("/data"));
```

> ⚠️ That's an assertion, not a validation — `tryCatch` labels whatever was thrown, it doesn't check it. Narrow at runtime if the source isn't yours.

---

## 🧬 `AsyncReturnType`

`ReturnType` minus the `Promise` — for deriving a type from an async function instead of declaring it twice.

```ts
import type { AsyncReturnType } from "@mckio/utils";

const getUser = async (id: string) => db.user.findFirst({ where: { id } });

type User = AsyncReturnType<typeof getUser>;
```

---

## 🪵 `createLogger`

One JSON object per line, on `console` 🖨️ — no transport, no dependency, nothing to flush. That's the shape log collectors (Better Stack, Datadog, Cloud Logging) already parse, and it stays readable when you're just tailing a terminal.

It lives behind its own entry point, so importing the logger doesn't pull it into bundles that only want `tryCatch`:

```ts
import { createLogger } from "@mckio/utils/logger";

const logger = createLogger({ service: "api" });

logger.info("server started", { port: 3000 });
// {"level":"info","message":"server started","time":"2026-11-30T11:44:52.219Z","port":3000,"service":"api"}
```

### 🎚️ Levels

`debug` → `info` → `warn` → `error`. Anything below the threshold is dropped before it's serialized 🚫, so a silenced `debug` costs nothing but the call.

The threshold is resolved once, at `createLogger` time:

| Source | Wins when |
| --- | --- |
| `level` option | it's a valid level |
| `LOG_LEVEL` env | no valid option was passed |
| `NODE_ENV` | neither of the above — `production` → `info`, anything else → `debug` |
| default | `info`, when there's no `process` at all (edge runtimes, the browser) |

```ts
createLogger({ service: "worker", level: "warn" }); // explicit
createLogger({ service: "worker" });                // LOG_LEVEL=debug bun run ...
```

`warn` and `error` go to `console.warn` / `console.error`; everything else to `console.log` — so stderr stays the stream that carries problems.

### 🧵 Child loggers

`child` returns a new logger with extra fields baked into every line — a request id threaded through a handler, a job id through a worker:

```ts
const log = logger.child({ requestId });

log.info("handling");          // …,"requestId":"r_123","service":"api"
log.warn("slow", { ms: 840 }); // …,"ms":840,"requestId":"r_123","service":"api"
```

> ℹ️ Bindings win over per-call context 🔒 — a `requestId` passed at the call site can't overwrite the one the child was built with. Same for `level`, `message`, and `time`, which are always the logger's own.

Children are plain values: nest them, pass them around, keep one per unit of work.

### 💥 Errors

An `error` key in the context is serialized rather than stringified into `{}`:

```ts
const [user, error] = await tryCatch(fetchUser(id));

if (error) {
  log.error("fetch failed", { error, userId: id });
  // …,"userId":"u_1","error":{"name":"Error","message":"nope","stack":"Error: nope\n    at …"}
}
```

`Error` instances give up `name`, `message`, `stack`, and `cause` when it's set 🔍. Anything else thrown becomes `{ message: String(value) }`.

### 🏷️ Types

```ts
import type { Logger, LogLevel, LogContext, LoggerOptions } from "@mckio/utils/logger";
import { isLogLevel } from "@mckio/utils/logger";
```

`Logger` is the interface to accept when a function should take a logger rather than make one. `isLogLevel` is the guard used internally to vet `LOG_LEVEL` — handy for validating your own config.

---

## 🚀 Releasing

Published from a local machine 💻 — no GitHub Actions.

```bash
bun run changeset   # 1️⃣ describe the change
git push            # 2️⃣ the release must match the remote
bun run deploy      # 3️⃣ version, typecheck, build, inspect, publish, push
```

`deploy` refuses to run on a dirty tree, off `main`, with unpushed commits, or with no pending changeset 🚦. It commits and tags **before** publishing and pushes only after npm accepts, so a failed publish leaves nothing on the remote. Add `--yes` to skip the confirmation prompt.
