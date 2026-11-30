# 🧰 @mcko/utils

Small, dependency-free TypeScript helpers 🪶 — the ones that get retyped in every project.

| Export | Kind | What it does |
| --- | --- | --- |
| `tryCatch` | function | Await a promise and get `[data, null]` or `[null, error]` instead of a throw |
| `AsyncReturnType` | type | The resolved return type of an async function |

## 📥 Install

```bash
bun add @mcko/utils
# or: npm i @mcko/utils
```

Zero runtime dependencies 📦. Ships compiled ESM + `.d.ts`, so it works in Node, Bun, and any bundler without `transpilePackages`.

---

## 🎣 `tryCatch`

Turns a throwing call into a tuple, so the error is a value you handle rather than control flow you wrap.

```ts
import { tryCatch } from "@mcko/utils";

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
import type { AsyncReturnType } from "@mcko/utils";

const getUser = async (id: string) => db.user.findFirst({ where: { id } });

type User = AsyncReturnType<typeof getUser>;
```

---

## 🚀 Releasing

Published from a local machine 💻 — no GitHub Actions.

```bash
bun run changeset   # 1️⃣ describe the change
git push            # 2️⃣ the release must match the remote
bun run deploy      # 3️⃣ version, typecheck, build, inspect, publish, push
```

`deploy` refuses to run on a dirty tree, off `main`, with unpushed commits, or with no pending changeset 🚦. It commits and tags **before** publishing and pushes only after npm accepts, so a failed publish leaves nothing on the remote. Add `--yes` to skip the confirmation prompt.
