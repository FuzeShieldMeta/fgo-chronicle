import { createHash } from "node:crypto";

export function sha256Text(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function sha256Json(value: unknown) {
  return sha256Text(JSON.stringify(value));
}
