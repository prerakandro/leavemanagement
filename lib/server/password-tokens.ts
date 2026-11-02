import "server-only";
import { createHash, randomBytes } from "crypto";

export function createPasswordToken() {
  const token = randomBytes(32).toString("hex");
  return { token, tokenHash: createHash("sha256").update(token).digest("hex") };
}

export function hashPasswordToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
