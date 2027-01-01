import type { Metadata } from "next";
import { QueueScreen } from "@/screens/QueueScreen";

export const metadata: Metadata = { title: "Jadwal kiriman | RePasok" };

export default function Page() {
  return <QueueScreen />;
}
