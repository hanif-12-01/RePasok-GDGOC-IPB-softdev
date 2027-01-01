import type { Metadata } from "next";
import { AgentScreen } from "@/screens/AgentScreen";

export const metadata: Metadata = { title: "Agen | RePasok" };

export default function Page() {
  return <AgentScreen />;
}
