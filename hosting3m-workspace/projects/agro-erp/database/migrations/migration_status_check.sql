-- migration_status_check.sql: READ ONLY (BEGIN READ ONLY ... ROLLBACK). Shows, for migrations 102-127, whether a signature object of each
-- one exists in the database. No table content is read. Run by the owner from the laptop:
--   ssh vps 'docker exec -i n8n-enterprise-db psql -X -v ON_ERROR_STOP=1 -U n8n_user -d hosting3m_db' < migration_status_check.sql
-- It does not check n8n: workflows changed by a migration are verified by fingerprint (root CLAUDE.md, "Despliegue").
-- Add a row for every new migration. Result on production, 2026-12-19: the 18 rows 102-120 APLICADA; 122-126 were verified with their own state checks (2026-12-24 and 2026-12-25).
BEGIN READ ONLY;
SELECT v.migracion, CASE WHEN v.ok THEN 'APLICADA' ELSE 'no' END AS estado, v.que_revisa
FROM (VALUES
 ('102', EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'sp_register_livestock_panel'), 'funcion sp_register_livestock_panel'),
 ('103', EXISTS (SELECT 1 FROM crud_models WHERE model_name = 'register_livestock_panel'), 'modelo register_livestock_panel'),
 ('104', EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'sp_agri_register_sale'), 'funcion sp_agri_register_sale'),
 ('105', EXISTS (SELECT 1 FROM crud_models WHERE model_name = 'agri_sales'), 'modelo agri_sales'),
 ('106', (SELECT count(*) FROM crud_models WHERE model_name IN ('hotel_rooms', 'hotel_maintenance_tickets') AND allowed_fields::text LIKE '%"id_company"%') = 2, 'id_company en 2 modelos del hotel'),
 ('107', EXISTS (SELECT 1 FROM crud_models WHERE model_name = 'agri_sale_void'), 'modelo agri_sale_void'),
 ('108', to_regclass('public.vw_palpation_events') IS NOT NULL, 'vista vw_palpation_events'),
 ('109', EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'fn_classify_cfdi_role_detail'), 'funcion fn_classify_cfdi_role_detail'),
 ('110', EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'sp_expense_invoice_register' AND pg_get_functiondef(oid) LIKE '%fn_classify_cfdi_role_detail%'), 'sp_expense_invoice_register usa el clasificador'),
 ('111', EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'sp_agri_expense_invoice_preview'), 'funcion sp_agri_expense_invoice_preview'),
 ('112', EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'agri_sale_invoices' AND column_name = 'concept_count'), 'columna agri_sale_invoices.concept_count'),
 ('114', EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'cattle_identifier_history' AND column_name = 'id_company'), 'columna cattle_identifier_history.id_company'),
 ('115', EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'fn_tag_rules'), 'funcion fn_tag_rules'),
 ('116', EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'sp_review_pending_request' AND pg_get_functiondef(oid) LIKE '%chat-guard-cambio-arete%'), 'guarda de cambio de arete en el chat'),
 ('117', EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'ck_agri_sale_invoices_method' AND pg_get_constraintdef(oid) LIKE '%PPD%'), 'ventas PPD permitidas'),
 ('118', EXISTS (SELECT 1 FROM crud_models WHERE model_name = 'cattle_tenants' AND allowed_ops = '{}'), 'modelo cattle_tenants desactivado'),
 ('119', EXISTS (SELECT 1 FROM crud_models WHERE model_name = 'users' AND NOT ('INSERT' = ANY (allowed_ops))), 'modelo users de solo lectura'),
 ('120', EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'expense_invoice_drafts' AND column_name = 'previewed_params'), 'columna expense_invoice_drafts.previewed_params'),
 ('122', to_regclass('agro_private.pii_keys') IS NOT NULL AND EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'fn_pii_key' AND prosrc LIKE '%agro_private.pii_keys%'), 'clave de CURP y RFC rotada'),
 ('123', EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'sp_procesar_venta_autorizada' AND prosrc LIKE '%fn_livestock_chat_today()%'), 'ventas con el dia de Ciudad de Mexico'),
 ('124', to_regclass('public.cattle_expense_date_fixes_124') IS NOT NULL, 'tabla cattle_expense_date_fixes_124'),
 ('128', EXISTS (SELECT 1 FROM crud_models WHERE model_name = 'register_birth_panel' AND 'INSERT' = ANY (allowed_ops)), 'modelo register_birth_panel'),
 ('129', EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'sp_chat_message_begin' AND prosrc NOT LIKE '%disabled by%'), 'funcion sp_chat_message_begin'),
 ('130', EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'sp_offline_capture' AND prosrc NOT LIKE '%disabled by%'), 'funcion sp_offline_capture'),
 ('131', EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'sp_offline_capture' AND prosrc LIKE '%131:offline-livestock%'), 'tipos de ganado en sp_offline_capture'),
 ('132', EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'sp_whatsapp_message_begin' AND prosrc NOT LIKE '%disabled by%'), 'funcion sp_whatsapp_message_begin'),
 ('125', EXISTS (SELECT 1 FROM pg_views WHERE schemaname = 'public' AND viewname = 'vw_cattle_kpi' AND definition LIKE '%fn_livestock_chat_today()%'), 'vw_cattle_kpi con el dia de Ciudad de Mexico'),
 ('126', EXISTS (SELECT 1 FROM pg_proc WHERE proname = 'sp_repro_list_births' AND prosrc LIKE '%fn_livestock_chat_today()%'), 'partos y edades con el dia de Ciudad de Mexico'),
 ('127', EXISTS (SELECT 1 FROM crud_models WHERE model_name = 'salida_ganado' AND allowed_roles_insert = 'ADMIN'), 'venta directa solo para ADMIN')
) AS v(migracion, ok, que_revisa)
ORDER BY v.migracion;
ROLLBACK;
