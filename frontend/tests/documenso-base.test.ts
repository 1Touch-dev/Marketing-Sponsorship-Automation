import { test } from "node:test";
import assert from "node:assert/strict";
import { documensoApiBase } from "../lib/documenso/client";

test("the provider address defaults to the cloud API and can be overridden", () => {
  assert.equal(documensoApiBase({} as NodeJS.ProcessEnv), "https://app.documenso.com/api/v2");
  assert.equal(documensoApiBase({ DOCUMENSO_BASE_URL: "https://sign.example.com/api/v2/" } as unknown as NodeJS.ProcessEnv), "https://sign.example.com/api/v2");
});
