import { useEffect, useRef } from "react";
import { recordAccountSource } from "@/lib/acquisition-api";
import { captureFirstTouch, pendingAcquisition, settleAcquisition } from "@/lib/acquisition";
import { useCurrentUser } from "@/lib/auth/use-current-user";

/**
 * First-party, script-free attribution: keeps first-touch UTM tags in this browser
 * and, once a new account is signed in, saves them (with the optional sign-up answer)
 * to that account. Renders nothing; no third-party requests.
 */
export function AcquisitionCapture() {
  const user = useCurrentUser();
  const sent = useRef<string | null>(null);
  useEffect(() => {
    try {
      captureFirstTouch(window.localStorage, window.location.href);
    } catch {
      /* storage unavailable */
    }
  }, []);
  useEffect(() => {
    if (!user || user.isDevFallback || sent.current === user.id) return;
    let storage: Storage;
    try {
      storage = window.localStorage;
    } catch {
      return;
    }
    const pending = pendingAcquisition(storage);
    if (!pending) return;
    sent.current = user.id;
    recordAccountSource({ data: pending })
      .then(() => settleAcquisition(storage, { saved: true }))
      .catch(() => {
        /* keep it for a later visit; attribution is optional */
        settleAcquisition(storage, { saved: false });
        sent.current = null;
      });
  }, [user]);
  return null;
}
