import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  scApi,
  validateSession,
  validateAnalysis,
  SCApiError,
  errorState,
} from "@/lib/sc-matchppo/client";
import { allEvents, allMachineHistory } from "@/lib/sc-matchppo/use-read";
import {
  clone,
  event,
  failure,
  fixtures,
  history,
  ok,
  pageContext,
} from "./sc-matchppo-fixtures";
vi.mock("@/lib/auth", () => ({
  endpoint: (p: string) => p,
  authFetch: (p: string, init: RequestInit) => fetch(p, init),
}));
const signal = () => new AbortController().signal;
const fetchMock = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockReset();
});
describe("AIMS SC-MatchPPO public client", () => {
  it("reads the canonical 24/4/3 payload, preserving zero and missing sensor values", async () => {
    fetchMock.mockResolvedValue(ok(fixtures.running));
    const s = await scApi.read(fixtures.running.sessionId, signal());
    expect(s.observation.machines).toHaveLength(24);
    expect(s.observation.lines).toHaveLength(4);
    expect(s.observation.technicians).toHaveLength(3);
    expect(s.observation.machines[0].sensor?.[0]).toBe(0);
    expect(s.observation.machines[12].sensor).toBeNull();
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      cache: "no-store",
      method: "GET",
    });
    expect(fetchMock.mock.calls[0][0]).not.toContain("/internal/");
  });
  it("sends exactly the public body and idempotency key", async () => {
    fetchMock.mockResolvedValue(ok(fixtures.running));
    const body = {
      preset: "dropout-50" as const,
      seed: 991234321,
      reviewMode: "MANUAL" as const,
    };
    await scApi.create(body, "same-key", signal());
    expect(fetchMock.mock.calls[0][1]).toMatchObject({
      method: "POST",
      body: JSON.stringify(body),
      headers: { "Idempotency-Key": "same-key" },
    });
  });
  it.each([401, 403, 404, 409, 422, 503, 504])(
    "returns a safe %i error without the runtime message",
    async (status) => {
      fetchMock.mockResolvedValue(
        failure(status, "SAFE_CODE", {
          violations: { machine_busy: 1, "invalid key": 8, negative: -1 },
        }),
      );
      const error = await scApi.read("id", signal()).catch(errorState);
      expect(error).toBeInstanceOf(SCApiError);
      expect(error).toMatchObject({
        status,
        violations: { machine_busy: 1 },
        requestId: "safe-request-id",
      });
      expect((error as SCApiError).message).not.toContain("secret");
    },
  );
  it("passes cancellation and does not convert AbortError into a usable result", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation(
      (_p, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener("abort", () =>
            reject(new DOMException("Aborted", "AbortError")),
          ),
        ),
    );
    const pending = scApi.read("id", controller.signal);
    controller.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchMock.mock.calls[0][1]?.signal).toBe(controller.signal);
  });
  it.each([
    "wrong-session",
    "wrong-line",
    "missing-machine",
    "bad-sensor",
    "bad-proposal",
  ])("fails closed on %s", (kind) => {
    const s = clone(fixtures.review);
    if (kind === "wrong-session") s.sessionId = "other";
    if (kind === "wrong-line") s.observation.machines[0].lineId = "other";
    if (kind === "missing-machine") s.observation.machines.pop();
    if (kind === "bad-sensor") s.observation.machines[0].sensor = [];
    if (kind === "bad-proposal") s.pendingProposal!.hour = 8;
    expect(() => validateSession(s, fixtures.review.sessionId)).toThrow(
      SCApiError,
    );
  });
  it("keeps sensor dropout separate from never-instrumented machines at hour 48", () => {
    expect(
      validateSession(fixtures.hour47).observation.machines.filter(
        (m) => m.sensorStatus === "AVAILABLE",
      ),
    ).toHaveLength(12);
    const machines = validateSession(fixtures.hour48).observation.machines;
    expect(machines.filter((m) => m.sensorStatus === "AVAILABLE")).toHaveLength(
      4,
    );
    expect(machines.filter((m) => m.sensorStatus === "DROPOUT")).toHaveLength(
      8,
    );
    expect(
      machines.filter((m) => m.sensorStatus === "NOT_INSTRUMENTED"),
    ).toHaveLength(12);
  });
  it("reads every event page once, deduplicates identical boundaries and refreshes without cursor", async () => {
    const s = fixtures.repaired;
    fetchMock
      .mockResolvedValueOnce(
        ok({
          ...pageContext(s),
          items: [event(1)],
          nextCursor: "opaque-watermark",
        }),
      )
      .mockResolvedValueOnce(
        ok({
          ...pageContext(s),
          items: [event(1), event(2)],
          nextCursor: null,
        }),
      );
    expect((await allEvents(s, signal())).map((e) => e.sequence)).toEqual([
      1, 2,
    ]);
    expect(String(fetchMock.mock.calls[1][0])).toContain(
      "cursor=opaque-watermark",
    );
    fetchMock.mockResolvedValueOnce(
      ok({
        ...pageContext(s),
        items: [event(1), event(2), event(3)],
        nextCursor: null,
      }),
    );
    expect(await allEvents(s, signal())).toHaveLength(3);
    expect(String(fetchMock.mock.calls[2][0])).not.toContain("cursor=");
    expect(
      fetchMock.mock.calls.every(([, init]) => init?.method === "GET"),
    ).toBe(true);
  });
  it("rejects pagination revision mismatches, cursor cycles and conflicting IDs", async () => {
    const s = fixtures.repaired;
    for (const bad of [
      { ...pageContext(s), revision: 999, items: [], nextCursor: null },
      { ...pageContext(s), items: [event(1)], nextCursor: "again" },
      {
        ...pageContext(s),
        items: [{ ...event(1), hour: 2 }],
        nextCursor: null,
      },
    ]) {
      fetchMock
        .mockReset()
        .mockResolvedValueOnce(
          ok({ ...pageContext(s), items: [event(1)], nextCursor: "again" }),
        )
        .mockResolvedValueOnce(ok(bad));
      await expect(allEvents(s, signal())).rejects.toBeInstanceOf(SCApiError);
    }
  });
  it("fences machine history by machine/session/revision and walks all pages", async () => {
    const s = fixtures.repaired,
      h = history(s);
    fetchMock
      .mockResolvedValueOnce(
        ok({ ...h, items: [{ ...h.items[0], hour: 0 }], nextCursor: "next" }),
      )
      .mockResolvedValueOnce(ok(h));
    expect(
      (await allMachineHistory(s, "M1", signal())).map((h) => h.hour),
    ).toEqual([0, 3]);
    fetchMock.mockResolvedValueOnce(ok(history(s, "M2")));
    await expect(allMachineHistory(s, "M1", signal())).rejects.toBeInstanceOf(
      SCApiError,
    );
  });
  it("validates paired result provenance, lane policies and supplied window metrics", async () => {
    const a = fixtures.whatIf;
    expect(validateAnalysis(a, fixtures.review)).toBe(a);
    fetchMock.mockResolvedValue(ok(a));
    expect(
      await scApi.analyze(
        fixtures.review,
        "WHAT_IF",
        {
          expectedRevision: 3,
          proposalId: fixtures.review.pendingProposal!.proposalId,
          assignments: [],
          hours: 8,
        },
        "key",
        signal(),
      ),
    ).toEqual(a);
    expect(a.primary.windowMetrics.hours).toBe(8);
    expect(a.primary.observation.metrics.hours).toBe(9);
  });
  it.each(["release", "revision", "hour", "policy", "window", "step"])(
    "rejects mismatched analysis %s",
    (field) => {
      const a = clone(fixtures.compare);
      if (field === "release") a.releaseId = "other";
      if (field === "revision") a.sourceRevision = 100;
      if (field === "hour") a.sourceHour = 100;
      if (field === "policy") a.baseline.policy = "sc-matchppo";
      if (field === "window") a.primary.windowMetrics.hours = 95;
      if (field === "step") a.primary.steps[0].hour = 1;
      expect(() => validateAnalysis(a, fixtures.review)).toThrow(SCApiError);
    },
  );
});
