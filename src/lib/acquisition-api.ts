import { createServerFn } from "@tanstack/react-start";
import { authMiddleware } from "./auth/middleware";
import { acquisitionInput } from "./acquisition";

/** Saves the signed-in caller's own first-touch source once. */
export const recordAccountSource = createServerFn({ method: "POST" })
  .middleware([authMiddleware])
  .validator(acquisitionInput)
  .handler(async ({ context, data }) => {
    const [{ getSql }, m] = await Promise.all([import("./db"), import("./acquisition.server")]);
    return m.recordAcquisitionFor(await getSql(), context.userId, data);
  });
