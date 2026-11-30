export type LogLevel = "debug" | "info" | "warn" | "error";

export type LogContext = Record<string, unknown>;

export interface Logger {
	debug: (message: string, context?: LogContext) => void;
	info: (message: string, context?: LogContext) => void;
	warn: (message: string, context?: LogContext) => void;
	error: (message: string, context?: LogContext) => void;
	child: (bindings: LogContext) => Logger;
}

export interface LoggerOptions {
	service?: string;
	level?: LogLevel | (string & {});
	bindings?: LogContext;
}

const SEVERITY: Record<LogLevel, number> = {
	debug: 10,
	info: 20,
	warn: 30,
	error: 40,
};

export const isLogLevel = (value: unknown): value is LogLevel =>
	typeof value === "string" && value in SEVERITY;

const readEnv = (key: string) => {
	try {
		return typeof process === "undefined" ? undefined : process.env?.[key];
	} catch {
		return undefined;
	}
};

const resolveLevel = (explicit?: string): LogLevel => {
	if (isLogLevel(explicit)) return explicit;

	const configured = readEnv("LOG_LEVEL");

	if (isLogLevel(configured)) return configured;

	const nodeEnv = readEnv("NODE_ENV");

	if (nodeEnv === undefined) return "info";

	return nodeEnv === "production" ? "info" : "debug";
};

const serializeError = (error: unknown) => {
	if (error instanceof Error) {
		return {
			name: error.name,
			message: error.message,
			stack: error.stack,
			...(error.cause === undefined ? {} : { cause: String(error.cause) }),
		};
	}

	return { message: String(error) };
};

const build = (threshold: number, bindings: LogContext): Logger => {
	const write = (level: LogLevel, message: string, context?: LogContext) => {
		if (SEVERITY[level] < threshold) return;

		const { error, ...rest } = context ?? {};

		const envelope = { level, message, time: new Date().toISOString() };

		const line = JSON.stringify({
			...envelope,
			...rest,
			...bindings,
			...(error === undefined ? {} : { error: serializeError(error) }),
			...envelope,
		});

		if (level === "error") {
			console.error(line);
			return;
		}

		if (level === "warn") {
			console.warn(line);
			return;
		}

		console.log(line);
	};

	return {
		debug: (message, context) => write("debug", message, context),
		info: (message, context) => write("info", message, context),
		warn: (message, context) => write("warn", message, context),
		error: (message, context) => write("error", message, context),
		child: (extra) => build(threshold, { ...bindings, ...extra }),
	};
};

export const createLogger = ({
	service,
	level,
	bindings,
}: LoggerOptions = {}): Logger =>
	build(SEVERITY[resolveLevel(level)], {
		...(service === undefined ? {} : { service }),
		...bindings,
	});
