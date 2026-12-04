import assert from "node:assert/strict";
import { test } from "node:test";
import { endAdminSession } from "./admin-logout.ts";

test("admin logout sends the cookie and accepts a completed or expired session", async () => {
  const calls: [string, RequestInit][] = [];
  const statuses = [200, 400, 401];
  const request = (async (url: string, options: RequestInit) => {
    calls.push([url, options]);
    return new Response(null, { status: statuses.shift() });
  }) as typeof fetch;

  for (let i = 0; i < 3; i++) await endAdminSession(request);
  assert.equal(calls.length, 3);
  for (const call of calls) assert.deepEqual(call, ["/api/users/logout", {
    method: "POST",
    credentials: "same-origin",
    cache: "no-store",
  }]);
});

test("admin logout keeps the current page when the server request fails", async () => {
  const request = (async () => new Response(null, { status: 500 })) as typeof fetch;
  await assert.rejects(endAdminSession(request), /encerrar a sessão/);
});
