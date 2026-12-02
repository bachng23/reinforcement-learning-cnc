import { redirect } from "next/navigation";

export default function Home() {
  redirect(
    process.env.SC_MATCHPPO_DEFAULT_ENTRY === "true"
      ? "/dispatch-simulator"
      : "/overview",
  );
}
