import { assertEquals } from "https://deno.land/std@0.224.0/assert/mod.ts";
import { hasRecoveryAmr } from "./recovery.ts";

Deno.test("accepts the recovery method in object-form AMR", () => {
  assertEquals(hasRecoveryAmr([{ method: "recovery", timestamp: 1 }]), true);
});

Deno.test("accepts the recovery method in string-form AMR", () => {
  assertEquals(hasRecoveryAmr(["password", "recovery"]), true);
});

Deno.test("rejects ordinary authenticated sessions", () => {
  assertEquals(hasRecoveryAmr([{ method: "password", timestamp: 1 }]), false);
  assertEquals(hasRecoveryAmr([{ method: "token_refresh", timestamp: 2 }]), false);
  assertEquals(hasRecoveryAmr(undefined), false);
  assertEquals(hasRecoveryAmr("recovery"), false);
});
