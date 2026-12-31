import { test } from "node:test";
import assert from "node:assert/strict";
import { interestErrorMessage, looksLikeEmail } from "../lib/proposals/interest-errors";

test("each refusal tells the sponsor what to do", () => {
  assert.match(interestErrorMessage(429, 58), /58 segundos/);
  assert.match(interestErrorMessage(429), /um minuto/);
  assert.match(interestErrorMessage(400), /e-mail/);
  assert.match(interestErrorMessage(500), /Tente novamente/);
});
test("an address needs a dot in its domain", () => {
  assert.equal(looksLikeEmail("abc@def"), false);
  assert.equal(looksLikeEmail("nome@empresa.com.br"), true);
});
