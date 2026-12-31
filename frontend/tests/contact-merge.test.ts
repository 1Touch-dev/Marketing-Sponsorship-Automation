import { test } from "node:test";
import assert from "node:assert/strict";
import { contactIssueMessage, mergeIntoExisting } from "../lib/contacts/merge";

test("saving a contact again keeps the details the new request leaves empty", () => {
  const merged = mergeIntoExisting({ email: "a@x.com", full_name: "Ana B", title: null, phone: "" }, { email: "a@x.com", full_name: "Ana", title: "CMO", phone: "123" });
  assert.deepEqual(merged, { email: "a@x.com", full_name: "Ana B", title: "CMO", phone: "123" });
});

test("a new contact is stored as sent", () => {
  const c = { email: "a@x.com", title: null };
  assert.deepEqual(mergeIntoExisting(c, undefined), c);
});

test("a refused contact says what is wrong", () => {
  assert.match(contactIssueMessage([{ path: ["email"], message: "Invalid email" }]), /email address/);
  assert.match(contactIssueMessage([{ path: ["contacts", 0, "email"] }]), /email address/);
});
