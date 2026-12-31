import { randomBytes } from "crypto";

/**
 * Renders a proposal's PDF needs a view link, but a proposal whose public link was revoked must stay private.
 * When there is no link, one is created only for the render and taken away again afterwards (also when the
 * render fails). A link that already exists is used as it is and never touched.
 */
export async function withViewToken<T>(
  existing: string | null | undefined,
  store: { set: (token: string) => Promise<void>; clear: (token: string) => Promise<void> },
  run: (token: string) => Promise<T>,
): Promise<T> {
  if (existing) return run(existing);
  const temporary = randomBytes(24).toString("base64url");
  await store.set(temporary);
  try {
    return await run(temporary);
  } finally {
    await store.clear(temporary).catch(() => undefined);
  }
}
