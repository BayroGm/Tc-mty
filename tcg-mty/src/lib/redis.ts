import "server-only";
import { randomBytes } from "node:crypto";

/**
 * Minimal Upstash Redis REST client (no SDK): only the commands the loot drop needs.
 * Enabled when REDIS_URL (https://<db>.upstash.io) and REDIS_TOKEN are set; every caller must
 * keep working without it because PostgreSQL remains the source of truth.
 */
function config() {
  const url = process.env.REDIS_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.REDIS_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token || !url.startsWith("https://")) return null;
  return { url: url.replace(/\/$/, ""), token };
}

export function redisEnabled() {
  return config() !== null;
}

async function command<T>(args: (string | number)[]): Promise<T | null> {
  const cfg = config();
  if (!cfg) return null;
  const res = await fetch(cfg.url, {
    method: "POST",
    headers: { Authorization: `Bearer ${cfg.token}`, "Content-Type": "application/json" },
    body: JSON.stringify(args),
    cache: "no-store",
    signal: AbortSignal.timeout(800),
  });
  if (!res.ok) throw new Error(`Redis ${res.status}`);
  const body = (await res.json()) as { result?: T; error?: string };
  if (body.error) throw new Error(`Redis: ${body.error}`);
  return body.result ?? null;
}

const RELEASE_SCRIPT = "if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end";

export type RedisLock = { key: string; token: string } | null;

/**
 * SET key token NX PX ttl, retried for up to `waitMs`. Returns:
 *  - a lock handle when acquired,
 *  - "busy" when another request still holds it after waiting,
 *  - null when Redis is not configured or unreachable (callers fall back to PostgreSQL locking).
 */
export async function acquireLock(key: string, ttlMs: number, waitMs = 0): Promise<RedisLock | "busy"> {
  if (!redisEnabled()) return null;
  const token = randomBytes(12).toString("hex");
  const deadline = Date.now() + waitMs;
  try {
    for (;;) {
      const ok = await command<string>(["SET", key, token, "NX", "PX", ttlMs]);
      if (ok === "OK") return { key, token };
      if (Date.now() >= deadline) return "busy";
      await new Promise((r) => setTimeout(r, 25 + Math.random() * 40));
    }
  } catch (error) {
    console.warn("[redis] lock unavailable, using PostgreSQL only:", error instanceof Error ? error.message : error);
    return null;
  }
}

export async function releaseLock(lock: RedisLock | "busy") {
  if (!lock || lock === "busy") return;
  try {
    await command<number>(["EVAL", RELEASE_SCRIPT, 1, lock.key, lock.token]);
  } catch (error) {
    console.warn("[redis] release failed (expires by TTL):", error instanceof Error ? error.message : error);
  }
}

/** Marks a key as "sold out" for a short time so stampedes can be rejected before touching PostgreSQL. */
export async function setFlag(key: string, ttlMs: number) {
  try {
    await command(["SET", key, "1", "PX", ttlMs]);
  } catch {
    return;
  }
}

export async function hasFlag(key: string) {
  try {
    return (await command<string>(["GET", key])) === "1";
  } catch {
    return false;
  }
}

export async function clearFlag(key: string) {
  try {
    await command(["DEL", key]);
  } catch {
    return;
  }
}
