import { useState } from "react";
import { createAthlete } from "@/lib/portal-api";
import { chicagoDate } from "@/lib/scheduling";
import { Button } from "@/components/ui/button";

export function AddAthlete({
  onSaved,
  initiallyOpen = false,
}: {
  onSaved: (id: string) => Promise<void>;
  initiallyOpen?: boolean;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  const [busy, setBusy] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const [savedId, setSavedId] = useState("");
  const [refreshFailed, setRefreshFailed] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());

  async function refresh(id: string) {
    setRefreshing(true);
    setRefreshFailed(false);
    try {
      await onSaved(id);
    } catch {
      setRefreshFailed(true);
    } finally {
      setRefreshing(false);
    }
  }

  return (
    <div className="grid gap-2">
      {!open && (
        <Button
          variant="outlineDark"
          disabled={refreshing || refreshFailed}
          onClick={() => {
            setOpen(true);
            setSavedId("");
            setError("");
          }}
          aria-expanded={open}
        >
          Add an athlete
        </Button>
      )}
      {savedId && (
        <p role="status">
          Athlete saved successfully.{refreshing ? " Updating your athlete list…" : ""}
        </p>
      )}
      {refreshFailed && (
        <div role="alert">
          Your athlete was saved, but the list could not refresh. Do not add them again.
          <Button type="button" variant="outlineDark" onClick={() => void refresh(savedId)}>
            Refresh athlete list
          </Button>
        </div>
      )}
      {open && (
        <form
          className="mt-3 grid gap-3 rounded-xl border p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            const f = new FormData(e.currentTarget);
            setBusy(true);
            setError("");
            try {
              const saved = await createAthlete({
                data: {
                  requestId,
                  name: String(f.get("name")),
                  birthDate: String(f.get("birthDate")),
                  sport: f.get("sport") as "baseball" | "softball",
                  throws: f.get("throws") as "R" | "L",
                  bats: f.get("bats") as "R" | "L",
                },
              });
              setSavedId(saved.id);
              setOpen(false);
              setRequestId(crypto.randomUUID());
              void refresh(saved.id);
            } catch (e) {
              setError(e instanceof Error ? e.message : "Athlete did not save.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Athlete’s full name
            <input className="office-control w-full" name="name" required maxLength={120} />
          </label>
          <label>
            Date of birth
            <input className="office-control w-full" type="date" name="birthDate" required max={chicagoDate()} />
          </label>
          <label>
            Sport
            <select className="office-control w-full" name="sport" required defaultValue="">
              <option value="">Choose sport</option>
              <option value="baseball">Baseball</option>
              <option value="softball">Softball</option>
            </select>
          </label>
          {(["throws", "bats"] as const).map((key) => (
            <label key={key}>
              {key === "throws" ? "Throws" : "Bats"}
              <select className="office-control w-full" name={key} required defaultValue="">
                <option value="">Choose hand</option>
                <option value="R">Right</option>
                <option value="L">Left</option>
              </select>
            </label>
          ))}
          {error && <p role="alert">{error}</p>}
          <Button type="submit" disabled={busy}>
            {busy ? "Saving…" : "Save athlete"}
          </Button>
        </form>
      )}
    </div>
  );
}
