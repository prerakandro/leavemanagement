import "server-only";
import { cache } from "react";
import { getSession } from "./session";
import { prisma } from "./prisma";

/**
 * Loads the signed-in user once per server render. The layout and the page both call
 * requireUser(); cache() makes them share one database lookup instead of two.
 */
const loadSessionUser = cache(async () => {
  const session = await getSession();
  if (!session.userId) return null;
  return prisma.user.findUnique({ where: { id: session.userId } });
});

export async function requireUser(roles?: Array<"ADMIN" | "MANAGER" | "EMPLOYEE" | "HR">) {
  const user = await loadSessionUser();
  if (!user || !user.isActive) return null;
  if (roles && !roles.includes(user.role)) return null;
  return user;
}
