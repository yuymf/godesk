import { env, runInDurableObject, SELF } from "cloudflare:test";
import { expect, it } from "vitest";

/**
 * Minimal regression for the desired contract, kept from the independent
 * reviewer's guard and extended with the requested cases. An existing project
 * (old, freshly created but unrelated, concurrent, malformed, valid-job) must
 * NEVER be removed by an unrelated rejected generate-rule-system job.
 */
const post = (path: string, body: unknown) =>
  SELF.fetch(`https://godesk.test/api/${path}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify(body),
  });
const get = (path: string) => SELF.fetch(`https://godesk.test/api/${path}`);
const stub = () => env.CREATOR_PROJECTS.getByName("local-creator");
const readRecord = (id: string) =>
  runInDurableObject(stub(), async (_i: any, state: any) =>
    (await state.storage.get(`/projects/${id}`)) as any);
const mutateRecord = (id: string, fn: (record: any) => any) =>
  runInDurableObject(stub(), async (_i: any, state: any) => {
    const key = `/projects/${id}`;
    await state.storage.put(key, fn((await state.storage.get(key)) as any));
  });
const keysWith = (prefix: string) =>
  runInDurableObject(stub(), async (_i: any, state: any) =>
    [...(await state.storage.list({ prefix })).keys()]);
const listIds = async () =>
  ((await (await get("projects")).json()) as any).projects.map((p: any) => p.id as string);
async function create(name: string) {
  const r = await post("projects", { name });
  expect(r.status).toBe(201);
  return ((await r.json()) as any).project as { id: string; version: number; createdAt: string };
}
const job = (p: { id: string; version: number }, overrides: Record<string, unknown>, key: string) => ({
  kind: "generate-rule-system",
  expectedVersion: p.version,
  idea: "做一款三人合作桌游",
  sourceContent: "三人合作调查港口失踪货物。",
  sourceKind: "rulebook",
  sourceName: "rules.txt",
  name: "indep3-guard",
  idempotencyKey: key,
  ...overrides,
});
const shape = (record: any) => ({
  present: Boolean(record),
  name: record?.project?.name ?? null,
  createdAt: record?.project?.createdAt ?? null,
  version: record?.project?.version ?? null,
  sources: Array.isArray(record?.sources) ? record.sources.length : "not-array",
  jobs: Array.isArray(record?.jobs) ? record.jobs.length : "not-array",
});

it("IND3-GUARD-OLD pre-existing empty project survives an unrelated rejected job", async () => {
  const p = await create("用户原有的空项目");
  await mutateRecord(p.id, (r) => ({
    ...r,
    project: { ...r.project, createdAt: "2025-01-01T00:00:00.000Z", updatedAt: "2025-01-01T00:00:00.000Z" },
  }));
  const before = await get(`projects/${p.id}`);
  const rejected = await post(`projects/${p.id}/jobs`, job(p, { idea: "   " }, "indep3-unrelated-request"));
  const after = await get(`projects/${p.id}`);
  const record = await readRecord(p.id);
  console.log("IND3-GUARD-OLD", JSON.stringify({ create: 201, before: before.status, job: rejected.status, after: after.status, listed: (await listIds()).includes(p.id), record: shape(record) }));
  expect(rejected.status).toBe(400);
  expect(after.status).toBe(200);
  expect((await listIds())).toContain(p.id);
  expect(shape(record)).toMatchObject({ present: true, name: "用户原有的空项目", createdAt: "2025-01-01T00:00:00.000Z", version: 1, sources: 0, jobs: 0 });
});

it("IND3-GUARD-NEW freshly created but unrelated empty project survives", async () => {
  const p = await create("本次其他用途的空白项目");
  const rejected = await post(`projects/${p.id}/jobs`, job(p, { sourceContent: "   " }, "indep3-other-purpose"));
  const after = await get(`projects/${p.id}`);
  const record = await readRecord(p.id);
  console.log("IND3-GUARD-NEW", JSON.stringify({ job: rejected.status, after: after.status, listed: (await listIds()).includes(p.id), record: shape(record) }));
  expect(rejected.status).toBe(400);
  expect(after.status).toBe(200);
  expect(shape(record)).toMatchObject({ present: true, name: "本次其他用途的空白项目", version: 1, sources: 0, jobs: 0 });
});

it("IND3-GUARD-CONCURRENT edit and rejected job keep the edited project", async () => {
  const rows: string[] = [];
  for (let round = 0; round < 3; round++) {
    const p = await create(`并发编辑-${round}`);
    const change = post(`projects/${p.id}/changes`, {
      expectedVersion: p.version,
      idempotencyKey: `indep3-concurrent-${round}`,
      operations: [{ op: "add_source", source: {
        kind: "brief", name: "并行编辑的规则", content: "三人合作调查港口失踪货物。",
        provenance: { origin: "creator-authored", locator: "Creator Studio" },
      } }],
    });
    const invalid = post(`projects/${p.id}/jobs`, job(p, { idea: "   " }, `indep3-concurrent-job-${round}`));
    const [c, j] = await Promise.all([change, invalid]);
    const after = await get(`projects/${p.id}`);
    const record = await readRecord(p.id);
    rows.push(JSON.stringify({ round, change: c.status, job: j.status, after: after.status, record: shape(record) }));
    expect(c.status).toBe(200);
    expect(j.status).toBe(400);
    expect(after.status).toBe(200);
    expect(record.project.version).toBeGreaterThanOrEqual(2);
    expect(record.sources.length).toBeGreaterThanOrEqual(1);
  }
  console.log("IND3-GUARD-CONCURRENT", rows.join(" | "));
});

it("IND3-GUARD-MALFORMED malformed record still returns 400 and keeps its data", async () => {
  const p = await create("畸形记录的项目");
  await mutateRecord(p.id, (r) => ({ ...r, jobs: "not-an-array" }));
  await runInDurableObject(stub(), async (_i: any, state: any) => {
    await state.storage.put(`generation-plan:${p.id}`, { marker: "keep" });
  });
  let status: number | string;
  let thrown: string | null = null;
  try {
    status = (await post(`projects/${p.id}/jobs`, job(p, { idea: "   " }, "indep3-malformed"))).status;
  } catch (reason) {
    status = "threw";
    thrown = String((reason as Error)?.message ?? reason);
  }
  const record = await readRecord(p.id);
  const plan = await keysWith(`generation-plan:${p.id}`);
  console.log("IND3-GUARD-MALFORMED", JSON.stringify({ status, thrown, record: shape(record), planKeys: plan }));
  expect(status).toBe(400);
  expect(thrown).toBeNull();
  expect(record).toBeTruthy();
  expect(record.jobs).toBe("not-an-array");
  expect(plan).toContain(`generation-plan:${p.id}`);
  await mutateRecord(p.id, (r) => ({ ...r, jobs: [] }));
  const normal = await post(`projects/${p.id}/jobs`, job(p, { idea: "   " }, "indep3-restored"));
  console.log("IND3-GUARD-MALFORMED-RESTORED", JSON.stringify({ status: normal.status, after: (await get(`projects/${p.id}`)).status }));
  expect(normal.status).toBe(400);
  expect((await get(`projects/${p.id}`)).status).toBe(200);
});

it("IND3-GUARD-VALID valid job, retry and synthetic job keys", async () => {
  const kept = await create("已有任务的项目");
  const accepted = await post(`projects/${kept.id}/jobs`, job(kept, {}, "indep3-valid-job"));
  const invalid = await post(`projects/${kept.id}/jobs`, job(kept, { idea: "   " }, "indep3-later-invalid"));
  expect(accepted.status).toBe(202);
  expect(invalid.status).toBe(400);
  expect((await get(`projects/${kept.id}`)).status).toBe(200);

  const retry = await create("重试的空白项目");
  const first = await post(`projects/${retry.id}/jobs`, job(retry, { idea: "   " }, "indep3-same-key"));
  const second = await post(`projects/${retry.id}/jobs`, job(retry, { idea: "   " }, "indep3-same-key"));
  const idem = await keysWith(`job-idempotency:${retry.id}`);

  const synthetic = await create("合成任务键的项目");
  await runInDurableObject(stub(), async (_i: any, state: any) => {
    await state.storage.put(`job-idempotency:${synthetic.id}:indep3-existing`, { id: "job_indep3_existing", status: "queued" });
    await state.storage.put("job:job_indep3_existing", { id: "job_indep3_existing", status: "queued" });
    await state.storage.put(`generation-plan:${synthetic.id}`, { synthetic: true });
  });
  const synth = await post(`projects/${synthetic.id}/jobs`, job(synthetic, { idea: "   " }, "indep3-synthetic"));
  const after = {
    kept: (await get(`projects/${kept.id}`)).status,
    retry: (await get(`projects/${retry.id}`)).status,
    synthetic: (await get(`projects/${synthetic.id}`)).status,
    retryRecord: shape(await readRecord(retry.id)),
    synthRecord: shape(await readRecord(synthetic.id)),
    idemKeys: await keysWith(`job-idempotency:${synthetic.id}`),
    jobKeys: await keysWith("job:job_indep3_existing"),
    planKeys: await keysWith(`generation-plan:${synthetic.id}`),
  };
  console.log("IND3-GUARD-VALID", JSON.stringify({
    accepted: accepted.status, invalid: invalid.status, first: first.status, second: second.status,
    retryIdem: idem, syntheticJob: synth.status, after,
  }));
  expect(first.status).toBe(400);
  expect(second.status).toBe(400);
  expect(idem).toEqual([]);
  expect(synth.status).toBe(400);
  expect(after.kept).toBe(200);
  expect(after.retry).toBe(200);
  expect(after.synthetic).toBe(200);
  expect(after.retryRecord).toMatchObject({ present: true, version: 1, jobs: 0 });
  expect(after.synthRecord.present).toBe(true);
  expect(after.idemKeys).toContain(`job-idempotency:${synthetic.id}:indep3-existing`);
  expect(after.jobKeys).toContain("job:job_indep3_existing");
  expect(after.planKeys).toContain(`generation-plan:${synthetic.id}`);
});
