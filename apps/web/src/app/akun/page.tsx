import type { Metadata } from "next";
import { AccountScreen } from "@/screens/AccountScreen";

export const metadata: Metadata = { title: "Akun | RePasok" };

export default function Page() {
  return <AccountScreen />;
}
