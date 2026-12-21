type CheckoutIntent = { key: string; scope: string; quoteId: string };

const storageKey = "sneakerstore.checkout.intent.v1";
let fallback: CheckoutIntent | null = null;

export function readCheckoutIntent(): CheckoutIntent | null {
  try {
    const raw = sessionStorage.getItem(storageKey);
    if (!raw) return null;
    const value = JSON.parse(raw);
    return typeof value.key === "string" && typeof value.scope === "string" && typeof value.quoteId === "string" ? value : null;
  } catch {
    return fallback;
  }
}

export function saveCheckoutIntent(intent: CheckoutIntent | null) {
  fallback = intent;
  try {
    if (intent) sessionStorage.setItem(storageKey, JSON.stringify(intent));
    else sessionStorage.removeItem(storageKey);
  } catch {
    // Browsers that block storage can still retry within the current page session.
  }
}

export async function recoverCheckoutIntent(key: string, signal?: AbortSignal) {
  const response = await fetch("/api/orders/intent", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ idempotencyKey: key }),
    signal,
  });
  if (!response.ok) throw new Error("Chưa kiểm tra được lần đặt hàng.");
  return response.json() as Promise<{ scope: string | null; orderCode: string | null }>;
}
