// 在庫金額の共通計算と、Supabaseの取得上限（1,000件）を避ける全件取得。
// 在庫評価は全画面で統一し、仕入ロットを原価の高い順に消化した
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

// 商品ごとの在庫金額（原価の高い順に消化）。履歴と在庫数が合わない商品は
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

    const lots = purchases
      .filter(
        (purchase) =>
          purchase.product_id === product.id &&
          Number(purchase.quantity || 0) > 0
      )
      .sort((a, b) => {
        const costDiff = Number(b.unit_cost || 0) - Number(a.unit_cost || 0);
        if (costDiff !== 0) return costDiff;
        const dateDiff = String(a.purchase_date).localeCompare(
          String(b.purchase_date)
        );
        if (dateDiff !== 0) return dateDiff;
        const createdDiff = String(a.created_at || "").localeCompare(
          String(b.created_at || "")
        );
        if (createdDiff !== 0) return createdDiff;
        return String(a.id).localeCompare(String(b.id));
      })
      .map((purchase) => ({
        remaining: Number(purchase.quantity || 0),
        unitCost: Number(purchase.unit_cost || 0),
      }));

    const sold = sales
      .filter(
        (sale) =>
          sale.product_id === product.id &&
          !sale.is_cancelled &&
          Number(sale.quantity || 0) > 0
      )
      .sort((a, b) => {
        const dateDiff = String(a.sale_date).localeCompare(
          String(b.sale_date)
        );
        if (dateDiff !== 0) return dateDiff;
        const createdDiff = String(a.created_at || "").localeCompare(
          String(b.created_at || "")
        );
        if (createdDiff !== 0) return createdDiff;
        return String(a.id).localeCompare(String(b.id));
      });

    for (const sale of sold) {
      let remainingSaleQty = Number(sale.quantity || 0);
      for (const lot of lots) {
        if (remainingSaleQty <= 0) break;
        const consume = Math.min(lot.remaining, remainingSaleQty);
        lot.remaining -= consume;
        remainingSaleQty -= consume;
      }
    }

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
