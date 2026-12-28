export const LOG_PREFIX = '[stats-antigravity]';

export function logError(message: string, err?: unknown): void {
  if (err !== undefined) {
    console.error(`${LOG_PREFIX} ${message}`, err);
  } else {
    console.error(`${LOG_PREFIX} ${message}`);
  }
}
