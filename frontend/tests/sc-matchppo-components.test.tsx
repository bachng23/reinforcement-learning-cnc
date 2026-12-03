import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeEach, expect, it, vi } from "vitest";
import { SCFactory } from "@/components/sc-matchppo/factory";
import { SCAssignmentEditor } from "@/components/sc-matchppo/assignment-editor";
import { SCAnalysisView } from "@/components/sc-matchppo/analysis";
import { SCMetricsPanel } from "@/components/sc-matchppo/metrics";
import {
  SCSensorChart,
  sensorSegments,
} from "@/components/sc-matchppo/machine-drawer";
import { SCApiError } from "@/lib/sc-matchppo/client";
import { pairErrors } from "@/lib/sc-matchppo/view";
import { clone, fixtures, history } from "./sc-matchppo-fixtures";
vi.mock("next/dynamic", () => ({
  default: () => () => <div>Mock 3D boundary</div>,
}));
beforeEach(() => {
  window.history.replaceState(null, "", "/dispatch-simulator");
  vi.stubGlobal("matchMedia", () => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  }));
});
const editorProps = () => ({
  session: clone(fixtures.review),
  actor: "engineer",
  disabled: false,
  stale: false,
  onAcknowledge: vi.fn(),
  onSubmit: vi.fn(async () => undefined),
  onPreview: vi.fn(async () => undefined),
});
it("renders all 24 machines in API line/position order with stable selection", () => {
  const s = clone(fixtures.hour48);
  s.observation.machines.reverse();
  const onMachine = vi.fn();
  render(
    <SCFactory
      session={s}
      mode="2d"
      lineId="L1"
      playing={false}
      onMachine={onMachine}
      onLine={vi.fn()}
      onMode={vi.fn()}
    />,
  );
  expect(
    screen.getAllByRole("button", { name: /Inspect machine/ }),
  ).toHaveLength(24);
  expect(
    within(screen.getByRole("region", { name: "Line L1" }))
      .getAllByRole("button", { name: /Inspect machine/ })
      .map((b) => b.textContent?.split("Position")[0]),
  ).toEqual(["M1", "M2", "M3", "M4", "M5", "M6"]);
  expect(screen.getAllByText("Signal lost")).toHaveLength(8);
  expect(screen.getAllByText("Not instrumented")).toHaveLength(12);
  fireEvent.click(screen.getByRole("button", { name: "Inspect machine M24" }));
  expect(onMachine).toHaveBeenCalledWith("M24");
});
it("falls back to the complete 2D factory when WebGL is unavailable", () => {
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue(null);
  render(
    <SCFactory
      session={fixtures.running}
      mode="3d"
      lineId="L1"
      playing={false}
      onMachine={vi.fn()}
      onLine={vi.fn()}
      onMode={vi.fn()}
    />,
  );
  expect(screen.getByText(/3D\/WebGL is unavailable/)).toBeVisible();
  expect(
    screen.getAllByRole("button", { name: /Inspect machine/ }),
  ).toHaveLength(24);
});
it("keeps authoritative KPI values and nulls instead of recomputing totals", () => {
  const metrics = clone(fixtures.running.observation.metrics);
  metrics.costs.total = 123.45;
  render(<SCMetricsPanel metrics={metrics} startHour={0} endHour={0} />);
  expect(screen.getAllByText("123.45")).toHaveLength(2);
  expect(screen.getByText("Not provided")).toBeVisible();
  expect(screen.getByText(/hours 0–0/)).toBeVisible();
});
it("uses backend eligibility, blocks duplicate machine/technician and requires confirmation", () => {
  const props = editorProps();
  render(<SCAssignmentEditor {...props} />);
  expect(screen.getByLabelText("T1 assignment")).toHaveValue("M1");
  expect(
    within(screen.getByLabelText("T2 assignment")).getByRole("option", {
      name: /^M1 ·/,
    }),
  ).toBeDisabled();
  expect(
    pairErrors(
      [
        { technicianId: "T1", machineId: "M1" },
        { technicianId: "T1", machineId: "M1" },
      ],
      props.session.pendingProposal!,
    ),
  ).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "Approve matching" }));
  expect(props.onSubmit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Confirm dispatch" }));
  expect(props.onSubmit).toHaveBeenCalledWith(
    [{ technicianId: "T1", machineId: "M1" }],
    expect.any(String),
  );
});
it("shows WAIT, keeps edited input on 422 and displays server violations inline", () => {
  const props = editorProps();
  const { rerender } = render(<SCAssignmentEditor {...props} />);
  fireEvent.change(screen.getByLabelText("T1 assignment"), {
    target: { value: "M2" },
  });
  fireEvent.change(screen.getByLabelText("Decision reason"), {
    target: { value: "Move to M2" },
  });
  rerender(
    <SCAssignmentEditor
      {...props}
      error={new SCApiError(422, "INVALID_ASSIGNMENTS", { machine_busy: 1 })}
    />,
  );
  expect(screen.getByLabelText("T1 assignment")).toHaveValue("M2");
  expect(screen.getByLabelText("Decision reason")).toHaveValue("Move to M2");
  expect(screen.getByRole("alert")).toHaveTextContent("machine busy: 1");
  fireEvent.click(screen.getByRole("button", { name: "Select WAIT" }));
  expect(screen.getByText(/WAIT · no new assignment/)).toBeVisible();
});
it("previews an alternative separately and retains the draft in URL", () => {
  const props = editorProps();
  render(<SCAssignmentEditor {...props} />);
  fireEvent.click(screen.getByRole("button", { name: "Select WAIT" }));
  fireEvent.click(screen.getByRole("button", { name: "Preview What-if" }));
  expect(props.onPreview).toHaveBeenCalledWith([], 8);
  expect(props.onSubmit).not.toHaveBeenCalled();
  expect(new URLSearchParams(window.location.search).get("draftProposal")).toBe(
    props.session.pendingProposal!.proposalId,
  );
});
it("preserves zero readings and breaks charts at both nulls and missing hours", () => {
  const row = history(fixtures.running).items[0];
  const rows = [
    { ...clone(row), hour: 0 },
    { ...clone(row), hour: 1, machine: { ...row.machine, sensor: null } },
    { ...clone(row), hour: 2 },
    { ...clone(row), hour: 4 },
  ];
  expect(sensorSegments(rows, 0).map((s) => s.map((p) => p.hour))).toEqual([
    [0],
    [2],
    [4],
  ]);
  render(<SCSensorChart rows={rows} channel={0} />);
  expect(screen.getByRole("img")).toHaveAccessibleName(
    /gaps at null or missing hours/,
  );
  expect(document.querySelectorAll("[data-series-segment]")).toHaveLength(3);
  expect(screen.getByText("Hour 0: 0")).toBeInTheDocument();
});
it("renders supplied window metrics, both lanes and hour selection without rerunning", () => {
  const run = vi.fn(),
    apply = vi.fn();
  render(
    <SCAnalysisView
      session={fixtures.review}
      kind="WHAT_IF"
      analysis={fixtures.whatIf}
      busy={false}
      disabled={false}
      onRun={run}
      onApply={apply}
    />,
  );
  const table = screen.getByRole("table");
  expect(within(table).getByText("Simulation cost units")).toBeVisible();
  const expected =
    fixtures.whatIf.primary.windowMetrics.costs.total.toLocaleString("en-GB", {
      maximumFractionDigits: 2,
    });
  expect(within(table).getAllByText(expected).length).toBeGreaterThan(0);
  fireEvent.change(screen.getByRole("slider"), { target: { value: "3" } });
  expect(
    screen.getByRole("heading", { name: "Original recommendation · hour 3" }),
  ).toBeVisible();
  expect(new URLSearchParams(window.location.search).get("analysisHour")).toBe(
    "3",
  );
  expect(run).not.toHaveBeenCalled();
  expect(apply).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole("button", {
      name: "Review previewed matching for dispatch",
    }),
  );
  expect(apply).toHaveBeenCalledWith(
    fixtures.whatIf.baseline.steps[0].assignments,
  );
});
it("gates applying an old preview and never enqueues on mount", () => {
  const props = {
    session: fixtures.repairing,
    kind: "WHAT_IF" as const,
    analysis: fixtures.whatIf,
    busy: false,
    disabled: false,
    onRun: vi.fn(),
    onApply: vi.fn(),
  };
  render(<SCAnalysisView {...props} />);
  expect(
    screen.getByRole("button", {
      name: "Review previewed matching for dispatch",
    }),
  ).toBeDisabled();
  expect(screen.getByText(/belongs to an earlier revision/)).toBeVisible();
  expect(props.onRun).not.toHaveBeenCalled();
});
