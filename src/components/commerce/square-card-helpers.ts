export function buildSquareTokenizeDetails({
  intent,
  recurring,
  amountCents,
  name,
  email,
}: {
  intent: "CHARGE" | "STORE";
  recurring: boolean;
  amountCents: number;
  name: string;
  email: string;
}): Record<string, unknown> {
  const billingContact: Record<string, string> = { countryCode: "US" };
  const trimmedName = name.trim();
  const trimmedEmail = email.trim();
  if (trimmedName) billingContact.givenName = trimmedName;
  if (trimmedEmail) billingContact.email = trimmedEmail;
  return {
    ...(intent === "CHARGE"
      ? { amount: (amountCents / 100).toFixed(2), currencyCode: "USD" }
      : {}),
    intent: intent === "CHARGE" && recurring ? "CHARGE_AND_STORE" : intent,
    billingContact,
    customerInitiated: true,
    sellerKeyedIn: false,
  };
}

export function formatSquareTokenizeError(
  errors?: Array<{ type?: string; field?: string; message?: string }>,
): string {
  const detail = errors
    ?.map((item) => item.message?.trim())
    .find((msg): msg is string => Boolean(msg && msg.length <= 160));
  if (detail) {
    return `${detail.replace(/\.?$/, ".")} Check your card details and try again.`;
  }
  return "Check your card details and complete any bank verification before continuing.";
}
