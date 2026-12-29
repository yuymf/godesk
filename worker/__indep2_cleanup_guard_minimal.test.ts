import { env, runInDurableObject, SELF } from "cloudflare:test";
import { expect, it } from "vitest";

/** Minimal regression for the desired contract: an old, empty user project must survive
 *  an unrelated rejected generate-rule-system job (cleanup must be bound to THIS request). */
it("IND2-GUARD keeps a pre-existing empty project on an unrelated rejected job", async () => {
  const created = await SELF.fetch("https://godesk.test/api/projects", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "用户原有的空项目" }),
  });
  const { project } = (await created.json()) as any;
  const stub = env.CREATOR_PROJECTS.getByName("local-creator");
  await runInDurableObject(stub, async (_i: any, state: any) => {
    const key = `/projects/${project.id}`;
    const record: any = await state.storage.get(key);
    await state.storage.put(key, {
      ...record,
      project: { ...record.project, createdAt: "2025-01-01T00:00:00.000Z", updatedAt: "2025-01-01T00:00:00.000Z" },
    });
  });
  const rejected = await SELF.fetch(`https://godesk.test/api/projects/${project.id}/jobs`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      kind: "generate-rule-system",
      expectedVersion: project.version,
      idea: "   ",
      sourceContent: "ok",
      sourceKind: "rulebook",
      sourceName: "rules.txt",
      name: "无关的新请求",
      idempotencyKey: "indep2-guard-unrelated",
    }),
  });
  const after = await SELF.fetch(`https://godesk.test/api/projects/${project.id}`);
  console.log("IND2-GUARD", JSON.stringify({ create: created.status, job: rejected.status, after: after.status }));
  expect(rejected.status).toBe(400);
  expect(after.status).toBe(200);
});
