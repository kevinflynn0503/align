import type { Review } from "@align/contracts";

import { msg } from "./i18n.js";

/** Where a rejection reason went: handed to the executor, or recorded for the task's next Run. */
export function rejectDeliveryText(delivery: NonNullable<Review["rejectDelivery"]>): string {
  switch (delivery) {
    case "started":
    case "delivered":
      return msg("原因已交给执行者");
    case "queued":
      return msg("原因已记下，执行者空闲后带着它开始");
    case "waiting":
      return msg("原因已记下，任务下次执行时交给执行者");
  }
}
