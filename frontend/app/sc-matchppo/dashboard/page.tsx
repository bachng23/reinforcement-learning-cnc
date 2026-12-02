import { SCWorkspace } from "@/components/sc-matchppo/workspace";
export default async function Page({
  searchParams,
}: {
  searchParams: Promise<{ session?: string }>;
}) {
  const { session } = await searchParams;
  return <SCWorkspace view="dashboard" initialId={session} />;
}
