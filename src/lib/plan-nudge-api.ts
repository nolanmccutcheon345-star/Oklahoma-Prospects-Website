import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { paymentAuth } from "./commerce/payment-auth";

/** Display-only plan or pass suggestion for the caller's own paid order. */
export const getPlanNudge = createServerFn({ method: "POST" })
  .middleware([paymentAuth])
  .validator(z.object({ orderId: z.string().uuid() }).strict())
  .handler(async ({ data, context }) => {
    const { planNudge } = await import("./plan-nudge.server");
    return planNudge(context.paymentUserId, data.orderId);
  });
