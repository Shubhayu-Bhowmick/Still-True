import { randomBytes } from "node:crypto";

/**
 * Twelve hex characters: 48 bits, about 2.8e14 possibilities.
 *
 * This is the whole access-control model, so it is worth saying why that is
 * enough. There is no enumeration surface — a project is only reachable by its
 * exact slug, and guessing one at a thousand attempts a second would take
 * thousands of years. What it does NOT protect against is someone sharing
 * their link, which is the same property a calendar invite or a document link
 * has, and an acceptable trade for not having accounts.
 */
export const newSlug = () => randomBytes(6).toString("hex");
