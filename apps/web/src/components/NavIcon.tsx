import type { ComponentProps } from "react";
import { Icon } from "@/components/Icon";

const ICONS: Record<string, ComponentProps<typeof Icon>["name"]> = {
  "/antrean": "calendar",
  "/agen": "spark",
  "/usulan": "swap",
  "/riwayat": "history",
  "/kondisi-toko": "shop",
  "/akun": "user",
};

export const NavIcon = ({ href }: { href: string }) => <Icon name={ICONS[href]} size={22} />;
