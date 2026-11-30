import { notFound } from "next/navigation";
import { connection } from "next/server";
import { getRunView } from "@/lib/intake";
import { scheduleDrain } from "@/lib/pipeline/schedule";
import { STAGES } from "@/lib/pipeline/stages";
import { LiveRun } from "./live-run";

export const maxDuration = 60;
export const metadata = { title: "Live run" };

export default async function RunPage(props: PageProps<"/runs/[id]">) {
  await connection();
  const { id } = await props.params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  scheduleDrain();
  const view = await getRunView(id, 0);
  if (!view) notFound();
  return <LiveRun initial={view} stages={STAGES.map((s) => ({ id: s.id, label: s.label, perDocument: !!s.perDocument }))} />;
}
