/**
 * Storefront product rules:
 *  - a product with no available inventory (in_stock === false) is never shown;
 *  - a product is listed once, however many inventory pieces (articles) it has.
 */
export function storefrontProducts<T extends { _id: string; sku?: string; in_stock?: boolean }>(items: T[]): T[] {
  const seen = new Set<string>();
  return items.filter((p) => {
    if (!p || p.in_stock === false) return false;
    const key = p._id || p.sku || "";
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
