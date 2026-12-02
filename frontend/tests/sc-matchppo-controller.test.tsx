import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, afterEach, expect, it, vi } from "vitest";
import { useSCController } from "@/lib/sc-matchppo/use-controller";
import { clone, fixtures, reviewAtZero } from "./sc-matchppo-fixtures";
import { scApi, SCApiError } from "@/lib/sc-matchppo/client";
const auth = vi.hoisted(() => ({ user: { id: "engineer", role: "ENGINEER" } }));
vi.mock("@/lib/auth", () => ({
  getUserFromToken: vi.fn(async () => auth.user),
  endpoint: (p: string) => p,
  authFetch: vi.fn(),
}));
beforeEach(() => {
  window.history.replaceState(
    null,
    "",
    `/dispatch-simulator?session=${fixtures.running.sessionId}`,
  );
  auth.user = { id: "engineer", role: "ENGINEER" };
  vi.spyOn(scApi, "read").mockResolvedValue(clone(fixtures.running));
});
afterEach(() => vi.useRealTimers());
async function mounted() {
  const hook = renderHook(() => useSCController());
  await waitFor(() => expect(hook.result.current.loading).toBe(false));
  return hook;
}
it("reload is read-only and paused, with no command or analysis replay", async () => {
  const post = vi.spyOn(scApi, "command"),
    analysis = vi.spyOn(scApi, "analyze");
  const { result } = await mounted();
  expect(result.current.session?.hour).toBe(0);
  expect(result.current.playing).toBe(false);
  expect(post).not.toHaveBeenCalled();
  expect(analysis).not.toHaveBeenCalled();
});
it("guards double submit and stops at REVIEW without advancing physical time", async () => {
  let resolve!: (s: ReturnType<typeof reviewAtZero>) => void;
  const post = vi.spyOn(scApi, "command").mockImplementation(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const hook = await mounted();
  act(() => {
    void hook.result.current.command({ command: "advance" });
    void hook.result.current.command({ command: "advance" });
  });
  expect(post).toHaveBeenCalledTimes(1);
  vi.mocked(scApi.read).mockResolvedValue(reviewAtZero());
  await act(async () => resolve(reviewAtZero()));
  expect(hook.result.current.session?.hour).toBe(0);
  expect(hook.result.current.session?.status).toBe("REVIEW");
  expect(hook.result.current.playing).toBe(false);
});
it("recovers a lost response with the identical key/body after unmount, without POST on reload", async () => {
  const post = vi
    .spyOn(scApi, "command")
    .mockRejectedValue(new TypeError("network"));
  const first = await mounted();
  await act(async () => {
    await first.result.current.command({ command: "advance" });
  });
  expect(first.result.current.uncertain).toBeDefined();
  const original = post.mock.calls[0];
  first.unmount();
  const second = await mounted();
  expect(post).toHaveBeenCalledTimes(1);
  expect(second.result.current.uncertain).toBeDefined();
  post.mockResolvedValue(reviewAtZero());
  vi.mocked(scApi.read).mockResolvedValue(reviewAtZero());
  await act(async () => {
    await second.result.current.recover();
  });
  expect(post.mock.calls[1].slice(0, 3)).toEqual(original.slice(0, 3));
  expect(second.result.current.uncertain).toBeUndefined();
});
it("retains receipt recovery when the follow-up read fails authorization", async () => {
  vi.spyOn(scApi, "command").mockResolvedValue(reviewAtZero());
  const h = await mounted();
  vi.mocked(scApi.read).mockRejectedValue(new SCApiError(403, "FORBIDDEN"));
  await act(async () => {
    await h.result.current.command({ command: "advance" });
  });
  expect(h.result.current.uncertain?.kind).toBe("command");
  expect(sessionStorage.getItem("aims-sc-intent:engineer")).toContain(
    "expectedRevision",
  );
});
it("409 refetches current state, pauses and requires explicit review; it never changes the token and resubmits", async () => {
  const post = vi
    .spyOn(scApi, "command")
    .mockRejectedValue(new SCApiError(409, "SC_MATCHPPO_STALE"));
  const h = await mounted();
  vi.mocked(scApi.read).mockResolvedValue(reviewAtZero());
  await act(async () => {
    await h.result.current.command({ command: "advance" });
  });
  expect(h.result.current.stale).toBe(true);
  expect(h.result.current.session?.revision).toBe(1);
  await act(async () => {
    await h.result.current.command({ command: "advance" });
  });
  expect(post).toHaveBeenCalledTimes(1);
  expect(h.result.current.uncertain).toBeUndefined();
  act(() => h.result.current.acknowledgeStale());
  expect(h.result.current.stale).toBe(false);
});
it("422 preserves authoritative proposal and clears the rejected intent for editing", async () => {
  vi.mocked(scApi.read).mockResolvedValue(clone(fixtures.review));
  vi.spyOn(scApi, "command").mockRejectedValue(
    new SCApiError(422, "INVALID_ASSIGNMENTS", { machine_busy: 1 }),
  );
  const h = await mounted();
  await act(async () => {
    await h.result.current.command({
      command: "override",
      proposalId: fixtures.review.pendingProposal!.proposalId,
      assignments: [],
      reason: "Wait",
    });
  });
  expect(h.result.current.session?.pendingProposal).toEqual(
    fixtures.review.pendingProposal,
  );
  expect(h.result.current.error?.violations.machine_busy).toBe(1);
  expect(h.result.current.uncertain).toBeUndefined();
});
it("VIEWER cannot send a command, create or comparison", async () => {
  auth.user = { id: "viewer", role: "VIEWER" };
  const command = vi.spyOn(scApi, "command"),
    create = vi.spyOn(scApi, "create"),
    analysis = vi.spyOn(scApi, "analyze");
  const h = await mounted();
  await act(async () => {
    await h.result.current.command({ command: "advance" });
    await h.result.current.create({
      preset: "stable-50",
      seed: 1,
      reviewMode: "AUTO",
    });
    await h.result.current.analyze("COMPARE", {
      expectedRevision: 0,
      hours: 96,
    });
  });
  expect(h.result.current.canWrite).toBe(false);
  expect(command).not.toHaveBeenCalled();
  expect(create).not.toHaveBeenCalled();
  expect(analysis).not.toHaveBeenCalled();
});
it("aborts old session reads and ignores their late response after URL navigation", async () => {
  let resolve!: (s: typeof fixtures.running) => void;
  vi.mocked(scApi.read).mockImplementationOnce(
    () =>
      new Promise((r) => {
        resolve = r;
      }),
  );
  const h = renderHook(() => useSCController());
  await waitFor(() => expect(scApi.read).toHaveBeenCalled());
  const firstSignal = vi.mocked(scApi.read).mock.calls[0][1];
  const next = { ...clone(fixtures.running), sessionId: "other-session" };
  vi.mocked(scApi.read).mockResolvedValue(next);
  act(() => {
    window.history.pushState(null, "", "?session=other-session");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await waitFor(() =>
    expect(h.result.current.session?.sessionId).toBe("other-session"),
  );
  expect(firstSignal.aborted).toBe(true);
  await act(async () => resolve(clone(fixtures.running)));
  expect(h.result.current.session?.sessionId).toBe("other-session");
  h.unmount();
  expect(vi.mocked(scApi.read).mock.calls.at(-1)?.[1].aborted).toBe(true);
});
it("pauses automatic playback on a new incident or sensor dropout", async () => {
  vi.mocked(scApi.read).mockResolvedValue(clone(fixtures.hour47));
  const post = vi
    .spyOn(scApi, "command")
    .mockResolvedValue(clone(fixtures.hour48));
  const h = await mounted();
  vi.mocked(scApi.read).mockResolvedValue(clone(fixtures.hour48));
  act(() => {
    h.result.current.setSpeed(1);
    h.result.current.setRunning(true);
  });
  await waitFor(() => expect(post).toHaveBeenCalledTimes(1));
  await waitFor(() => expect(h.result.current.session?.hour).toBe(48));
  expect(h.result.current.playing).toBe(false);
});
it("trial results never advance source; cached reload never reruns an analysis", async () => {
  vi.mocked(scApi.read).mockResolvedValue(clone(fixtures.review));
  const post = vi
    .spyOn(scApi, "analyze")
    .mockResolvedValue(clone(fixtures.whatIf));
  const h = await mounted();
  const source = clone(h.result.current.session);
  await act(async () => {
    await h.result.current.analyze("WHAT_IF", {
      expectedRevision: 3,
      proposalId: fixtures.review.pendingProposal!.proposalId,
      assignments: [],
      hours: 8,
    });
  });
  expect(h.result.current.session).toEqual(source);
  expect(h.result.current.analysis.WHAT_IF).toEqual(fixtures.whatIf);
  h.unmount();
  const restored = await mounted();
  expect(restored.result.current.analysis.WHAT_IF).toEqual(fixtures.whatIf);
  expect(post).toHaveBeenCalledTimes(1);
});
it("does not overwrite an unresolved intent when opening a different session", async () => {
  const post = vi
    .spyOn(scApi, "command")
    .mockRejectedValue(new TypeError("network"));
  const h = await mounted();
  await act(async () => {
    await h.result.current.command({ command: "advance" });
  });
  const original = sessionStorage.getItem("aims-sc-intent:engineer");
  const other = { ...clone(fixtures.running), sessionId: "other-session" };
  vi.mocked(scApi.read).mockResolvedValue(other);
  act(() => {
    window.history.pushState(null, "", "?session=other-session");
    window.dispatchEvent(new PopStateEvent("popstate"));
  });
  await waitFor(() =>
    expect(h.result.current.session?.sessionId).toBe("other-session"),
  );
  await act(async () => {
    await h.result.current.command({ command: "advance" });
  });
  expect(post).toHaveBeenCalledTimes(1);
  expect(sessionStorage.getItem("aims-sc-intent:engineer")).toBe(original);
});
it("fails closed before POST if durable recovery cannot be recorded", async () => {
  const post = vi.spyOn(scApi, "command");
  const h = await mounted();
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new DOMException("Full", "QuotaExceededError");
  });
  await act(async () => {
    await h.result.current.command({ command: "advance" });
  });
  expect(post).not.toHaveBeenCalled();
  expect(h.result.current.error?.code).toBe("SC_MATCHPPO_RECOVERY_UNAVAILABLE");
  expect(h.result.current.busy).toBe(false);
});
it("hides prior actor data and cancels its reads on identity change", async () => {
  const h = await mounted();
  const priorSignal = vi.mocked(scApi.read).mock.calls[0][1];
  auth.user = { id: "different-viewer", role: "VIEWER" };
  vi.mocked(scApi.read).mockRejectedValue(new SCApiError(403, "FORBIDDEN"));
  act(() => window.dispatchEvent(new Event("focus")));
  await waitFor(() =>
    expect(h.result.current.actor?.id).toBe("different-viewer"),
  );
  await waitFor(() => expect(h.result.current.loading).toBe(false));
  expect(h.result.current.session).toBeUndefined();
  expect(h.result.current.canWrite).toBe(false);
  expect(priorSignal.aborted).toBe(true);
});
