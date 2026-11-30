/**
 * Releases this package to npm from a local machine.
 *
 *   bun run deploy          # prompts before publishing
 *   bun run deploy --yes    # no prompt
 *
 * The order is deliberate: the version bump is committed and tagged *before*
 * the publish, and pushed only after it succeeds. A failed publish therefore
 * leaves nothing on the remote, and npm never ends up holding a version that no
 * commit corresponds to.
 *
 * Deliberately self-contained — no imports from `src/` — so it can be copied
 * verbatim into any @mckio package. Per-package config is the two constants
 * below; everything else adapts (the build step is skipped when the manifest
 * has no `build` script).
 */

import { spawn } from "node:child_process";
import { readFile } from "node:fs/promises";
import { createInterface } from "node:readline/promises";

const BRANCH = process.env.RELEASE_BRANCH ?? "main";

/**
 * Paths that must appear in the published tarball. A release that silently
 * drops an entry point is the failure mode this guards against. These are build
 * output, so they're also the check that `bun run build` actually ran.
 */
const REQUIRED_FILES = [
	"dist/index.js",
	"dist/index.d.ts",
	"dist/logger.js",
	"dist/logger.d.ts",
];

// ── Plumbing ───────────────────────────────────────────────────────────────

type ExecResult = { exitCode: number; stdout: string; stderr: string; missing: boolean };

/** Never rejects — a missing binary and a failing one need different advice. */
const exec = (command: string, args: string[], { interactive = false } = {}) =>
	new Promise<ExecResult>((resolve) => {
		const child = spawn(command, args, {
			stdio: interactive ? "inherit" : ["ignore", "pipe", "pipe"],
		});

		let stdout = "";
		let stderr = "";

		child.stdout?.setEncoding("utf8");
		child.stderr?.setEncoding("utf8");

		child.stdout?.on("data", (chunk: string) => {
			stdout += chunk;
		});

		child.stderr?.on("data", (chunk: string) => {
			stderr += chunk;
		});

		// A missing binary emits `error` and never `close`.
		child.on("error", (error: NodeJS.ErrnoException) => {
			resolve({ exitCode: 127, stdout, stderr, missing: error.code === "ENOENT" });
		});

		child.on("close", (code) => {
			resolve({ exitCode: code ?? 1, stdout, stderr, missing: false });
		});
	});

const info = (message: string) => {
	console.log(`→  ${message}`);
};

/**
 * The explicit `never` annotation is load-bearing: TypeScript only narrows the
 * code after a call when the callee is a declaration or an annotated const.
 */
const die: (...lines: string[]) => never = (...lines) => {
	console.error(`\n${lines.join("\n")}\n`);
	process.exit(1);
};

const indent = (block: string) =>
	block
		.trim()
		.split("\n")
		.map((line) => `   ${line}`)
		.join("\n");

const run = async (command: string, args: string[], { interactive = false } = {}) => {
	const result = await exec(command, args, { interactive });

	if (result.missing) die(`✖  \`${command}\` not found on PATH.`);

	if (result.exitCode !== 0) {
		// An interactive child printed straight to the terminal, so there is nothing
		// captured to quote back — repeating an empty block would just add noise.
		const captured = result.stderr || result.stdout;

		die(
			`✖  \`${command} ${args.join(" ")}\` failed.`,
			...(captured.trim() ? ["", indent(captured)] : []),
		);
	}

	return result;
};

const capture = async (command: string, args: string[]) =>
	(await run(command, args)).stdout.trim();

const readManifest = async () =>
	JSON.parse(await readFile("package.json", "utf8")) as {
		name?: string;
		version?: string;
		scripts?: Record<string, string>;
	};

const confirm = async (question: string) => {
	if (!process.stdin.isTTY) {
		die("✖  Not an interactive terminal — rerun with `--yes` if that's intended.");
	}

	const readline = createInterface({ input: process.stdin, output: process.stdout });
	const answer = await readline.question(`${question} [y/N] `);

	readline.close();

	return answer.trim().toLowerCase() === "y";
};

/**
 * `@changesets/changelog-github` reads commit authors from the GitHub API to
 * build each changelog entry, so `changeset version` needs a token. CI had one
 * for free; locally we borrow the one `gh` already holds rather than asking for
 * a second personal access token. Child processes inherit `process.env`, so
 * setting it here is enough.
 */
const ensureGithubToken = async () => {
	if (process.env.GITHUB_TOKEN) return;

	const token = await exec("gh", ["auth", "token"]);

	if (token.missing || token.exitCode !== 0) {
		die(
			"✖  No GITHUB_TOKEN, and `gh auth token` couldn't supply one.",
			"",
			"   The changelog generator needs it to attribute entries.",
			"",
			"   Either:  gh auth login",
			"       or:  GITHUB_TOKEN=<token> bun run deploy",
		);
	}

	process.env.GITHUB_TOKEN = token.stdout.trim();
};

// ── Preflight ──────────────────────────────────────────────────────────────
// Everything knowable before anything is changed, checked up front.

const preflight = async () => {
	const branch = await capture("git", ["rev-parse", "--abbrev-ref", "HEAD"]);

	if (branch !== BRANCH) {
		die(
			`✖  On branch "${branch}", expected "${BRANCH}".`,
			"",
			"   Release from the default branch, or set RELEASE_BRANCH.",
		);
	}

	// A publish ships the working tree, not a commit — so the tree must match it.
	const dirty = await capture("git", ["status", "--porcelain"]);

	if (dirty) {
		die(
			"✖  Working tree isn't clean. A publish ships your files as they are on disk.",
			"",
			indent(dirty),
		);
	}

	await run("git", ["fetch", "--quiet", "origin", BRANCH]);

	const unpushed = await capture("git", ["log", `origin/${BRANCH}..HEAD`, "--oneline"]);

	if (unpushed) {
		die(
			"✖  Local commits aren't pushed, so the published version wouldn't match the remote.",
			"",
			indent(unpushed),
		);
	}

	const pending = (await capture("git", ["ls-files", "--others", "--cached", ".changeset"]))
		.split("\n")
		.filter((file) => file.endsWith(".md") && !file.endsWith("README.md"));

	if (pending.length === 0) {
		die(
			"✖  No pending changesets — nothing to release.",
			"",
			"   Describe the change first:  bun run changeset",
		);
	}

	const whoami = await capture("npm", ["whoami"]).catch(() =>
		die("✖  Not logged in to npm. Run `npm login`."),
	);

	await ensureGithubToken();

	info(`${pending.length} pending changeset(s), publishing as ${whoami}.`);
};

// ── Release ────────────────────────────────────────────────────────────────

const release = async () => {
	const assumeYes = process.argv.slice(2).some((arg) => arg === "--yes" || arg === "-y");

	await preflight();

	info("Applying changesets (package.json + CHANGELOG.md)…");
	await run("bunx", ["changeset", "version"], { interactive: true });

	const { name = "this package", version, scripts = {} } = await readManifest();

	// `changeset version` is a no-op when the pending changesets target a package
	// this one doesn't own. Catching that here beats a confusing 403 later.
	if (!(await capture("git", ["status", "--porcelain"]))) {
		die(`✖  changeset version changed nothing. Do the changesets target "${name}"?`);
	}

	info(`Releasing ${name}@${version}`);

	info("Typechecking…");
	await run("bun", ["run", "typecheck"]);

	// Packages that publish `src/` directly have nothing to build.
	if (scripts.build) {
		info("Building…");
		await run("bun", ["run", "build"]);
	}

	info("Inspecting the tarball…");
	// --dry-run writes no file; the listing goes to stderr, hence both streams.
	const packed = await exec("npm", ["pack", "--dry-run"]);
	const listing = `${packed.stdout}${packed.stderr}`;

	console.log(listing);

	if (packed.exitCode !== 0) die("✖  `npm pack --dry-run` failed.");

	const missing = REQUIRED_FILES.filter((file) => !listing.includes(file));

	if (missing.length > 0) {
		die(
			`✖  Missing from the tarball: ${missing.join(", ")}`,
			"",
			'   Check "files" in package.json, and that any build produced them.',
		);
	}

	if (!assumeYes && !(await confirm(`\nPublish ${name}@${version} to npm? This cannot be undone.`))) {
		die("✖  Aborted. The version bump is uncommitted — `git checkout .` to undo it.");
	}

	// Commit before publishing: a failed publish leaves a local commit that can be
	// reset, which is far easier to recover from than a published version that
	// exists in no commit.
	info("Committing and tagging…");
	await run("git", ["add", "package.json", "CHANGELOG.md", ".changeset"]);
	await run("git", ["commit", "--message", `Release ${name}@${version}`]);
	await run("git", ["tag", `v${version}`]);

	info("Publishing…");
	await run("npm", ["publish", "--access", "public"], { interactive: true });

	info("Pushing…");
	await run("git", ["push", "origin", BRANCH, "--follow-tags"]);

	console.log(`\n✓  ${name}@${version} published and pushed.\n`);
};

await release();
