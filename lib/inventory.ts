// 在庫金額の共通計算と、Supabaseの取得上限（1,000件）を避ける全件取得。
// 在庫評価は全画面で統一し、実際に残っている仕入ロット（原価ごと）で計算した
// 「実際に残っている在庫」の仕入額を使う。

export type InventoryProduct = {
  id: string;
  stock_quantity?: number | null;
  cost_price?: number | null;
};

export type InventoryPurchase = {
  id: string;
  product_id: string;
  purchase_date: string;
  quantity?: number | null;
  unit_cost?: number | null;
  created_at?: string | null;
};

export type InventorySale = {
  id: string;
  product_id: string;
  sale_date: string;
  quantity?: number | null;
  unit_cost?: number | null;
  is_cancelled?: boolean | null;
  created_at?: string | null;
};

// buildQuery は range() を付けられるクエリを返す関数。
// 1,000件ずつページングして全件取得する。
export async function fetchAllPages<T>(
  buildQuery: () => any
): Promise<{ data: T[]; error: { message: string } | null }> {
  const PAGE_SIZE = 1000;
  const allRows: T[] = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const result = await buildQuery().range(offset, offset + PAGE_SIZE - 1);
    if (result.error) return { data: allRows, error: result.error };
    const page = (result.data ?? []) as T[];
    allRows.push(...page);
    if (page.length < PAGE_SIZE) break;
  }
  return { data: allRows, error: null };
}

// 商品ごとの在庫金額（残ロットベース）。履歴と在庫数が合わない商品は
// 従来どおり原価×在庫数へフォールバックする。
export function fifoInventoryValueByProduct(
  products: InventoryProduct[],
  purchases: InventoryPurchase[],
  sales: InventorySale[]
): Record<string, number> {
  const result: Record<string, number> = {};

  for (const product of products) {
    const targetStock = Math.max(0, Number(product.stock_quantity || 0));
    if (targetStock === 0) {
      result[product.id] = 0;
      continue;
    }

    // 実際に残っているロット = 仕入数量 − 過去売上（原価ごと）。
    // 売上原価は登録時にロット原価で確定するため、原価ごとに差し引ける。
    const remainingByCost = new Map<number, number>();
    for (const purchase of purchases) {
      if (purchase.product_id !== product.id) continue;
      const qty = Number(purchase.quantity || 0);
      if (qty <= 0) continue;
      const cost = Number(purchase.unit_cost || 0);
      remainingByCost.set(cost, (remainingByCost.get(cost) || 0) + qty);
    }
    for (const sale of sales) {
      if (sale.product_id !== product.id || sale.is_cancelled) continue;
      const qty = Number(sale.quantity || 0);
      if (qty <= 0) continue;
      const cost = Number((sale as any).unit_cost || 0);
      if (remainingByCost.has(cost)) {
        remainingByCost.set(cost, (remainingByCost.get(cost) || 0) - qty);
      }
    }
    const lots = [...remainingByCost.entries()]
      .filter(([, remaining]) => remaining > 0)
      .map(([unitCost, remaining]) => ({ remaining, unitCost }));

    const lotStock = lots.reduce((sum, lot) => sum + lot.remaining, 0);

    if (lotStock !== targetStock) {
      result[product.id] = targetStock * Number(product.cost_price || 0);
      continue;
    }

    result[product.id] = lots.reduce(
      (sum, lot) => sum + lot.remaining * lot.unitCost,
      0
    );
  }

  return result;
}

export function fifoInventoryTotalValue(
  products: InventoryProduct[],
  purchases: InventoryPurchase[],
  sales: InventorySale[]
): number {
  const byProduct = fifoInventoryValueByProduct(products, purchases, sales);
  return Object.values(byProduct).reduce((sum, value) => sum + value, 0);
}
