-- The price-hiding purchase view gives the payment channel of a purchase (#3757).
-- Payables and the purchase details read the channel's name through this view, and the column was missing, so each read failed (PGRST200).
-- The channel is not a price. The view shows the same purchases as before. Test: 3102_masked_purchase_payment_channel.test.sql.
-- Rollback: rollback/3102_masked_purchase_payment_channel_down.sql.
create or replace view public.procurements_masked with (security_invoker = false, security_barrier = true) as
 SELECT amount_approved_by_id,
    approval_notes,
    approved_by_id,
        CASE
            WHEN ( SELECT actor_may_see_prices_now() AS actor_may_see_prices_now) THEN approved_total_value
            ELSE NULL::numeric
        END AS approved_total_value,
    budget_category,
    code,
    created_at,
    currency,
    id,
    import_batch_id,
    import_key,
    import_normalized_ref,
    imported_at,
    is_subcontract,
    org_id,
    origin,
    po_number,
    pr_number,
    project_id,
    rejection_notes,
    requested_by_id,
    status,
    title,
        CASE
            WHEN ( SELECT actor_may_see_prices_now() AS actor_may_see_prices_now) THEN total_value
            ELSE NULL::numeric
        END AS total_value,
    updated_at,
        CASE
            WHEN ( SELECT actor_may_see_prices_now() AS actor_may_see_prices_now) THEN vendor_id
            ELSE NULL::uuid
        END AS vendor_id,
    vendor_invoiced_at,
    purchase_type_id,
    rental_from,
    rental_to,
    extends_procurement_id,
    needed_by,
    payment_channel_id
   FROM procurements x
  WHERE ((org_id = ( SELECT auth_org_id() AS auth_org_id)) AND ( SELECT is_active_member() AS is_active_member) AND (( SELECT actor_is_light() AS actor_is_light) IS NOT TRUE) AND ((( SELECT auth_role() AS auth_role) = ANY (ARRAY['Admin'::user_role, 'Executive'::user_role, 'Project Manager'::user_role, 'Finance'::user_role])) OR ( SELECT actor_may_order_purchases() AS actor_may_order_purchases) OR ((( SELECT actor_bill_job_role() AS actor_bill_job_role) = 'equipment_officer'::text) AND (EXISTS ( SELECT 1
           FROM purchase_types t
          WHERE ((t.id = x.purchase_type_id) AND (t.org_id = x.org_id) AND t.is_rental)))) OR (requested_by_id = ( SELECT auth.uid() AS uid))) AND ((( SELECT actor_built_in_role() AS actor_built_in_role) IS DISTINCT FROM 'operational_manager'::text) OR ((project_id IS NOT NULL) OR (requested_by_id = ( SELECT auth.uid() AS uid)))) AND ((NOT ( SELECT actor_holds_job_role('project_administrator'::text) AS actor_holds_job_role)) OR ((project_id IS NOT NULL) OR (requested_by_id = ( SELECT auth.uid() AS uid)))));
