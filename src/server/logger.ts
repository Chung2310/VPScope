type LogLevel = 'info' | 'warn' | 'error';
type LogFields = Record<string, string | number | boolean | null | undefined>;

function cleanMessage(value: string): string {
  return value
    .replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, '[redacted private key]')
    .replace(/\b(password|passphrase|token|secret|authorization|credential|botToken)\b\s*[:=]\s*[^\s,;]+/gi, '$1=[redacted]')
    .slice(0, 500);
}

function write(level: LogLevel, event: string, fields: LogFields = {}, error?: unknown): void {
  const errorValue = error instanceof Error
    ? { name: error.name, message: cleanMessage(error.message) }
    : error === undefined ? undefined : { message: cleanMessage(String(error)) };
  const entry = {
    time: new Date().toISOString(),
    level,
    event,
    ...fields,
    ...(errorValue ? { error: errorValue } : {}),
  };
  const output = JSON.stringify(entry);
  if (level === 'error') console.error(output);
  else if (level === 'warn') console.warn(output);
  else console.log(output);
}

export const logger = {
  info: (event: string, fields?: LogFields) => write('info', event, fields),
  warn: (event: string, fields?: LogFields, error?: unknown) => write('warn', event, fields, error),
  error: (event: string, error?: unknown, fields?: LogFields) => write('error', event, fields, error),
};
