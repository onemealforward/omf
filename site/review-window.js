const DAY_MS = 24 * 60 * 60 * 1000;

export function utcDateStart(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return NaN;
  const time = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === value ? time : NaN;
}

export function validUtcDate(value) {
  return Number.isFinite(utcDateStart(value));
}

export function validReviewWindow(verifiedAt, expiresAt, now = new Date()) {
  const verified = utcDateStart(verifiedAt);
  const expires = utcDateStart(expiresAt);
  const currentTime = now instanceof Date ? now.getTime() : NaN;
  if (!Number.isFinite(verified) || !Number.isFinite(expires) || !Number.isFinite(currentTime)) return false;
  const today = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  const interval = (expires - verified) / DAY_MS;
  return verified <= today && interval > 0 && interval <= 90;
}
