import type { Page } from "@playwright/test";
import type { SCCommand, SCSession } from "../../lib/sc-matchppo/types";
import {
  clone,
  fixtures,
  history,
  pageContext,
  reviewAtZero,
  event,
} from "../sc-matchppo-fixtures";
/** M1 HTTP protocol fixture only. This does not run a checkpoint or validate policy quality. */
export async function installProtocol(
  page: Page,
  initial?: SCSession,
  role = "ENGINEER",
) {
  const state = {
    session: initial ? clone(initial) : undefined,
    posts: [] as { path: string; key: string | null; body: unknown }[],
    rejectNext: false,
    staleNext: false,
    loseNext: false,
    unavailable: false,
  };
  const receipts = new Map<string, SCSession>();
  await page.route("**/api/v1/auth/me", (route) =>
    route.fulfill({
      json: {
        success: true,
        user: { id: "sc-browser-engineer", role, fullName: "AIMS Engineer" },
      },
    }),
  );
  await page.route("**/api/v1/research/sc-matchppo/**", async (route) => {
    const request = route.request(),
      url = new URL(request.url()),
      path = url.pathname,
      s = state.session;
    const fail = (status: number, code: string, details?: unknown) =>
      route.fulfill({
        status,
        json: {
          success: false,
          requestId: "browser-request",
          error: {
            code,
            message: "Private runtime message should not be shown",
            details,
          },
        },
      });
    const ok = (data: unknown) =>
      route.fulfill({ json: { success: true, data } });
    if (state.unavailable) return fail(503, "SC_MATCHPPO_UNAVAILABLE");
    if (path.endsWith("/capabilities")) return ok(fixtures.capabilities);
    if (request.method() === "POST") {
      const key = request.headers()["idempotency-key"] ?? null,
        body = request.postDataJSON();
      state.posts.push({ path, key, body });
      if (role === "VIEWER") return fail(403, "FORBIDDEN");
      if (key && receipts.has(key)) return ok(receipts.get(key));
      if (path.endsWith("/sessions")) {
        state.session = { ...clone(fixtures.running), ...body };
        return ok(state.session);
      }
      if (!s) return fail(404, "NOT_FOUND");
      if (state.staleNext) {
        state.staleNext = false;
        state.session = clone(fixtures.review);
        return fail(409, "SC_MATCHPPO_STALE");
      }
      if (body.expectedRevision !== s.revision)
        return fail(409, "SC_MATCHPPO_STALE");
      if (path.endsWith("/comparisons") || path.endsWith("/what-if"))
        return ok({
          ...clone(
            path.endsWith("/comparisons") ? fixtures.compare : fixtures.whatIf,
          ),
          sourceRevision: s.revision,
          sourceHour: s.hour,
        });
      if (state.rejectNext) {
        state.rejectNext = false;
        return fail(422, "INVALID_ASSIGNMENTS", {
          violations: { machine_busy: 1 },
        });
      }
      const command = body as SCCommand;
      if (command.command === "advance" && s.reviewMode === "MANUAL") {
        const next = s.hour === 0 ? reviewAtZero() : clone(fixtures.review);
        next.hour = s.hour;
        next.observation = clone(s.observation);
        next.revision = s.revision + 1;
        next.pendingProposal!.hour = s.hour;
        next.pendingProposal!.proposalId = `scp1_browser_hour_${s.hour}`;
        if (s.hour !== 1) next.pendingProposal!.assignments = [];
        state.session = next;
      } else if (s.hour === 47) {
        state.session = clone(fixtures.hour48);
      } else {
        const next =
          s.hour === 0
            ? clone(fixtures.review)
            : s.hour === 1
              ? clone(fixtures.repairing)
              : clone(fixtures.repaired);
        next.revision = s.revision + 1;
        next.status = "RUNNING";
        next.pendingProposal = null;
        state.session = next;
      }
      if (key) receipts.set(key, clone(state.session));
      if (state.loseNext) {
        state.loseNext = false;
        return route.abort("failed");
      }
      return ok(state.session);
    }
    if (!s || !path.includes(s.sessionId)) return fail(404, "NOT_FOUND");
    if (path.endsWith("/events")) {
      const items =
        s.hour >= 1
          ? [
              event(1),
              ...(s.hour >= 2
                ? [
                    {
                      ...event(2),
                      type: "CM_STARTED" as const,
                      jobId: "job-M1",
                      technicianId: "T1",
                    },
                  ]
                : []),
              ...(s.hour >= 3
                ? [
                    {
                      ...event(3, 3),
                      type: "CM_COMPLETED" as const,
                      jobId: "job-M1",
                      technicianId: "T1",
                    },
                  ]
                : []),
            ]
          : [];
      return ok({ ...pageContext(s), items, nextCursor: null });
    }
    if (path.includes("/history")) {
      const id = decodeURIComponent(path.split("/machines/")[1].split("/")[0]);
      return ok(history(s, id));
    }
    return ok(s);
  });
  return state;
}
