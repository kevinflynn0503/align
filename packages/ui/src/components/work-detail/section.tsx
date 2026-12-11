import type { ReactNode } from "react";

/**
 * One block under the body — 验收, 子项, 原文与图片, 活动 — with a 13px heading
 * in the text colour and its one action at the right. Every block keeps the
 * same gap above, so the column reads at one rhythm.
 */
export function Section({
  title,
  right,
  children,
}: {
  title: ReactNode;
  right?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="mt-8">
      <div className="mb-2 flex h-7 items-center gap-2">
        <h3 className="inline-flex min-w-0 items-center gap-2 truncate text-[13px] font-semibold text-text-1">
          {title}
        </h3>
        <span className="flex-1" />
        {right}
      </div>
      {children}
    </section>
  );
}
