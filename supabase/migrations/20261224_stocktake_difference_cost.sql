-- 棚卸し差異を、入力単価で原価ロットにも反映する。
create or replace function public.apply_stocktake_line(
  p_product_id uuid,
  p_counted_stock integer,
  p_difference_unit_cost numeric default 0
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_before integer;
  v_difference integer;
  v_remaining integer;
  v_purchase record;
  v_take integer;
  v_cost numeric := coalesce(p_difference_unit_cost, 0);
begin
  if p_counted_stock is null or p_counted_stock < 0 then
    raise exception '棚卸し数量が不正です。';
  end if;
  if v_cost < 0 then
    raise exception '差異分の単価が不正です。';
  end if;

  select coalesce(stock_quantity, 0) into v_before
    from public.products where id = p_product_id for update;
  if not found then
    raise exception '商品が見つかりません。';
  end if;
  v_difference := p_counted_stock - v_before;

  if v_difference > 0 then
    -- 仕入として記録し、トリガーで原価ロットを作成する。
    insert into public.purchase_history
      (product_id, purchase_date, supplier, unit_cost, quantity, notes)
    values
      (p_product_id, current_date, '棚卸し調整', v_cost, v_difference,
       format('棚卸し差異 +%s個', v_difference));
  elsif v_difference < 0 then
    v_remaining := -v_difference;
    for v_purchase in
      select lot.id as lot_id, lot.source_type, lot.source_id, lot.remaining_quantity
        from public.inventory_cost_lots lot
       where lot.product_id = p_product_id and lot.remaining_quantity > 0
       order by case when lot.unit_cost = v_cost then 0 else 1 end, lot.created_at asc
    loop
      exit when v_remaining <= 0;
      v_take := least(v_purchase.remaining_quantity, v_remaining);
      if v_purchase.source_type = 'purchase' and v_purchase.source_id is not null then
        -- 仕入数量を減らすとトリガーがロット残数も減らす。
        delete from public.purchase_history
         where id = v_purchase.source_id and quantity = v_take;
        if not found then
          update public.purchase_history
             set quantity = quantity - v_take
           where id = v_purchase.source_id and quantity > v_take;
        end if;
        if not found then
          update public.inventory_cost_lots
             set remaining_quantity = remaining_quantity - v_take
           where id = v_purchase.lot_id;
        end if;
      else
        update public.inventory_cost_lots
           set remaining_quantity = remaining_quantity - v_take
         where id = v_purchase.lot_id;
      end if;
      v_remaining := v_remaining - v_take;
    end loop;
  end if;

  update public.products
     set stock_quantity = p_counted_stock,
         cost_price = case when v_difference > 0 then v_cost else cost_price end,
         updated_at = now()
   where id = p_product_id;

  insert into public.inventory_transactions
    (product_id, transaction_type, quantity, stock_before, stock_after, reason)
  values
    (p_product_id, 'adjustment', 0, v_before, p_counted_stock,
     format('棚卸し差異 %s個（単価 %s円）', v_difference, v_cost));

  return jsonb_build_object(
    'success', true,
    'stock_before', v_before,
    'stock_after', p_counted_stock,
    'difference', v_difference,
    'difference_unit_cost', v_cost
  );
end;
$$;

grant execute on function public.apply_stocktake_line(uuid, integer, numeric) to anon, authenticated;
