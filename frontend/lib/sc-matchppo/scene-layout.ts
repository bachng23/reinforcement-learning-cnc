import type { SCSession } from "./types";
export type MachineKind =
  | "turning"
  | "milling"
  | "inspection"
  | "laser"
  | "press"
  | "welding"
  | "washer"
  | "assembly"
  | "filler"
  | "labeler"
  | "packer"
  | "smt"
  | "reflow"
  | "aoi"
  | "insertion"
  | "solder"
  | "ict"
  | "dispense"
  | "fastening"
  | "hipot"
  | "burnin"
  | "ate"
  | "packout";
export type LayoutStation = {
  x: number;
  z: number;
  kind: MachineKind;
  name: string;
  operation: string;
};
export type FactoryLayout = {
  id: string;
  name: string;
  description: string;
  product: string;
  inputLabel: string;
  outputLabel: string;
  payload: "smt-pcb" | "power-pcb" | "open-psu" | "server-psu";
  stations: LayoutStation[];
  route: { x: number; z: number; station?: number }[];
  home: [number, number];
};
export function sceneLayout(session: SCSession, lineId: string): FactoryLayout {
  const machines = session.observation.machines
    .filter((m) => m.lineId === lineId)
    .sort((a, b) => a.position - b.position);
  const kinds: MachineKind[] = [
    "smt",
    "reflow",
    "aoi",
    "insertion",
    "solder",
    "ict",
  ];
  const stations = machines.map((m) => ({
    x: -10.5 + (m.position - 1) * 4.2,
    z: -0.65,
    kind: kinds[m.position - 1],
    name: m.id,
    operation: `${m.id} · position ${m.position}`,
  }));
  return {
    id: lineId,
    name: lineId,
    description:
      "Illustrative AIMS models. Ordering and labels come from API topology.",
    product: "Engineering simulation",
    inputLabel: `${lineId} input`,
    outputLabel: `${lineId} output`,
    payload: "smt-pcb",
    stations,
    route: [
      { x: -13, z: 0.72 },
      ...stations.map((s, i) => ({ x: s.x, z: 0.72, station: i })),
      { x: 13, z: 0.72 },
    ],
    home: [7, -3.7],
  };
}
