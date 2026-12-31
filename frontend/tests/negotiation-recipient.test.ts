import { test } from "node:test";
import assert from "node:assert/strict";
import { replyTargetAddress } from "../lib/agents/langgraph/negotiation-agent";

test("a reply we received is answered to the person who wrote it, not our own mailbox", () => {
  assert.equal(
    replyTargetAddress({ direction: "inbound", sender: "Maria Silva <maria@acme.com>", recipient: "patrocinios@coritiba.com.br" }),
    "maria@acme.com",
  );
  assert.equal(
    replyTargetAddress({ direction: "inbound", sender: "maria@acme.com", recipient: "patrocinios@coritiba.com.br" }),
    "maria@acme.com",
  );
});

test("an outbound email keeps its recipient, and an inbound one without a sender falls back to it", () => {
  assert.equal(replyTargetAddress({ direction: "outbound", sender: "club@x.com", recipient: "lead@acme.com" }), "lead@acme.com");
  assert.equal(replyTargetAddress({ direction: "inbound", sender: null, recipient: "club@x.com" }), "club@x.com");
});
