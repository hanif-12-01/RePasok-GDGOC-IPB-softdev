import type { ComponentProps, ReactNode } from "react";
import { Icon } from "@/components/Icon";

/** Keadaan kosong: apa artinya dan apa yang bisa dilakukan. */
export function Empty({
  icon,
  title,
  children,
  action,
}: {
  icon: ComponentProps<typeof Icon>["name"];
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <div className="empty">
      <span>
        <Icon name={icon} size={26} />
      </span>
      <strong>{title}</strong>
      <p>{children}</p>
      {action}
    </div>
  );
}

/** Kerangka isi selama data pertama dimuat. */
export function Skeleton({ label, rows = 4 }: { label: string; rows?: number }) {
  return (
    <div className="skeleton" role="status">
      <span className="sr-only">{label}</span>
      {Array.from({ length: rows }, (_, index) => (
        <i key={index} aria-hidden="true" />
      ))}
    </div>
  );
}
