/**
 * Display-only per-session math for lesson packages and monthly plans. It never changes a
 * quote, a credit grant or a stored price; it only explains the live catalog amounts.
 */
export function perSessionPrice(price: number, sessions: number): number | undefined {
  if (!Number.isFinite(price) || price <= 0 || !Number.isInteger(sessions) || sessions <= 0)
    return undefined;
  return Math.round((price * 100) / sessions) / 100;
}

type PackageLike = { price: number; credits: number; minutes: number };
type PlanLike = { price: number; lessons: number; minutes: number };

/**
 * True only when, for every session length offered both as a package and as an in-person
 * plan, the cheapest plan costs less per session than the cheapest package. Lets the page
 * say "plans cost less per session" only while the live catalog actually supports it.
 */
export function plansCostLessPerSession(packages: PackageLike[], plans: PlanLike[]): boolean {
  const cheapest = (rows: { minutes: number; each: number | undefined }[], minutes: number) =>
    Math.min(
      ...rows
        .filter((r) => r.minutes === minutes && r.each !== undefined)
        .map((r) => r.each as number),
    );
  const pack = packages.map((p) => ({ minutes: p.minutes, each: perSessionPrice(p.price, p.credits) }));
  const plan = plans
    .filter((p) => p.lessons > 0)
    .map((p) => ({ minutes: p.minutes, each: perSessionPrice(p.price, p.lessons) }));
  const shared = [...new Set(pack.map((p) => p.minutes))].filter((m) =>
    plan.some((p) => p.minutes === m && p.each !== undefined),
  );
  const comparable = shared.filter((m) => Number.isFinite(cheapest(pack, m)));
  return comparable.length > 0 && comparable.every((m) => cheapest(plan, m) < cheapest(pack, m));
}
