import { getAuth } from "firebase-admin/auth";
import { onCall } from "firebase-functions/v2/https";
import { z } from "zod";
import { normalizeUsername, usernameKey } from "../../../../shared/rules";
import type { Profile } from "../../../../shared/types";
import { callableOpts, db, now } from "../core/admin";
import { fail, wrapUnexpected } from "../core/errors";
import { requireAuth } from "../core/guards";
import { rateLimit } from "../core/rateLimit";
import { parse } from "../core/schemas";

const Input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("claimUsername"), username: z.string().max(40) }),
]);

/**
 * Username reservation (ROOM-11 adaptation). Usernames are profile identifiers only — never
 * authorization. The normalized name is reserved atomically; a user can change it, releasing the old one.
 */
export const profile = onCall(callableOpts, async (req) => {
  try {
    const auth = requireAuth(req);
    const input = parse(Input, req.data);
    await rateLimit("username", auth.uid);
    const key = normalizeUsername(input.username);
    if (!key) fail("USERNAME_INVALID");

    let owned = false;
    const res = await db().ref(`usernames/${usernameKey(key)}`).transaction((cur: string | null) => {
      if (cur === null || cur === auth.uid) { owned = true; return auth.uid; }
      owned = false;
      return; // taken by someone else
    });
    if (!res.committed || !owned || res.snapshot.val() !== auth.uid) fail("USERNAME_TAKEN");

    // The profile switch is atomic, so concurrent claims each see the name they replace and release it (no leaked reservation).
    const display = input.username.trim();
    let previous = null as Profile | null;
    await db().ref(`profiles/${auth.uid}`).transaction((cur: Profile | null) => {
      previous = cur;
      return { username: key, displayName: display, createdAt: cur?.createdAt ?? now() } satisfies Profile;
    });
    const prev = previous as Profile | null;
    if (prev && prev.username !== key) {
      // Release only if this user still owns it. (null → null makes the SDK read the server value; aborting on the first, uncached run would skip it.)
      await db().ref(`usernames/${usernameKey(prev.username)}`).transaction((cur: string | null) => (cur === null || cur === auth.uid ? null : undefined));
    }
    await getAuth().updateUser(auth.uid, { displayName: display });
    return { username: key, displayName: display };
  } catch (e) { wrapUnexpected(e); }
});
