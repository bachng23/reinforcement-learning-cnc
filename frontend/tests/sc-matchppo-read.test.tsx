import { act, renderHook, waitFor } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { useSCRead } from "@/lib/sc-matchppo/use-read";
import { SCApiError } from "@/lib/sc-matchppo/client";
it("cancels and hides old machine data immediately when scope changes", async () => {
  let resolveOld!: (value: string) => void;
  const read = vi.fn(
    (signal: AbortSignal) =>
      new Promise<string>((resolve) => {
        if (read.mock.calls.length === 1) resolveOld = resolve;
        else resolve("M2 response");
      }),
  );
  const h = renderHook(({ scope }) => useSCRead(scope, read), {
    initialProps: { scope: "engineer:session:1:M1" },
  });
  await waitFor(() => expect(read).toHaveBeenCalledTimes(1));
  const signal = read.mock.calls[0][0];
  h.rerender({ scope: "engineer:session:1:M2" });
  expect(h.result.current.data).toBeUndefined();
  expect(signal.aborted).toBe(true);
  await waitFor(() => expect(h.result.current.data).toBe("M2 response"));
  await act(async () => resolveOld("M1 late response"));
  expect(h.result.current.data).toBe("M2 response");
  h.unmount();
  expect(read.mock.calls[1][0].aborted).toBe(true);
});
it("retries a failed read without inventing an empty success or issuing a write", async () => {
  const read = vi
    .fn<(signal: AbortSignal) => Promise<string>>()
    .mockRejectedValueOnce(new SCApiError(503, "SC_MATCHPPO_UNAVAILABLE"))
    .mockResolvedValueOnce("server result");
  const h = renderHook(() => useSCRead("engineer:session:1:events", read));
  await waitFor(() => expect(h.result.current.error?.status).toBe(503));
  expect(h.result.current.data).toBeUndefined();
  act(() => h.result.current.retry());
  await waitFor(() => expect(h.result.current.data).toBe("server result"));
  expect(read).toHaveBeenCalledTimes(2);
});
