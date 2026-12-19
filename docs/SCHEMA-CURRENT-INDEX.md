# SCHEMA-CURRENT-INDEX — Peta Schema & RPC Terkini (`dvflow`)

> **Auto-generated** oleh `npm run docs:index` (`scripts/generate-indexes.mjs`). Jangan edit manual.
> **Cara pakai:** Saat butuh cek definisi tabel/RPC, lihat file migrasi **TERAKHIR** + nomor baris exact di tabel ini — **DILARANG** memindai seluruh 96+ file migrasi.

- **Total file migrasi:** 122 (`0001_extensions.sql` .. `20261219040000_same_batch_legacy_event_type_compat.sql`)
- **`public.schema_version()` tertinggi:** **126** (`20261219040000_same_batch_legacy_event_type_compat.sql`)
- **Tabel aktif:** 55 | **Fungsi/RPC aktif:** 124

---

## 1. Tabel Aktif

| Tabel | Dibuat di | Alter Terakhir (jumlah) |
|---|---|---|
| `ad_calendar` | `20261119120000_ad_calendar_dan_performance_discipline.sql`#L36 | `20261219030000_same_batch_event_type_isolation.sql`#L10 (3x) |
| `ad_spend_cards` | `20261121120000_ad_spend_cards.sql`#L13 | `20261121120000_ad_spend_cards.sql`#L49 (1x) |
| `ad_spend_report_entries` | `20261121160000_ad_spend_entries_schema.sql`#L11 | `20261121160000_ad_spend_entries_schema.sql`#L28 (1x) |
| `ad_spend_reports` | `0048_ad_spend_reports.sql`#L9 | `20261121160000_ad_spend_entries_schema.sql`#L41 (4x) |
| `ad_spend_resumes` | `20261121170000_ad_spend_resumes.sql`#L8 | `20261207100000_ad_spend_kpi_and_permanent_history.sql`#L24 (2x) |
| `advertisers` | `0005_advertisers.sql`#L5 | `20261122130000_wa_reminder_assigned_salutation.sql`#L14 (7x) |
| `ai_drafts` | `20261119140000_citta_ai_grup.sql`#L143 | `20261119140000_citta_ai_grup.sql`#L177 (1x) |
| `ai_runs` | `20261119140000_citta_ai_grup.sql`#L184 | `20261119140000_citta_ai_grup.sql`#L201 (1x) |
| `ai_settings` | `20261119140000_citta_ai_grup.sql`#L119 | `20261119140000_citta_ai_grup.sql`#L136 (1x) |
| `app_permissions` | `0024_dynamic_roles_and_product_access.sql`#L16 | `0024_dynamic_roles_and_product_access.sql`#L165 (1x) |
| `app_role_permissions` | `0024_dynamic_roles_and_product_access.sql`#L25 | `0024_dynamic_roles_and_product_access.sql`#L166 (1x) |
| `app_roles` | `0024_dynamic_roles_and_product_access.sql`#L6 | `20261119140000_citta_ai_grup.sql`#L22 (2x) |
| `app_sessions` | `0003_app_sessions.sql`#L13 | `0015_rls_policies_and_grants.sql`#L23 (1x) |
| `app_settings` | `0011_app_settings.sql`#L12 | `20261218010000_wa_fu_full_variables_and_master_toggle.sql`#L64 (4x) |
| `attendance_events` | `0010_attendance_events.sql`#L14 | `0065_presensi_tiket_dan_checkin_bertahap.sql`#L18 (3x) |
| `chat_messages` | `20261116120000_chat_dan_kalender_event.sql`#L86 | `20261116120000_chat_dan_kalender_event.sql`#L100 (1x) |
| `chat_threads` | `20261116120000_chat_dan_kalender_event.sql`#L73 | `20261116120000_chat_dan_kalender_event.sql`#L99 (1x) |
| `event_calendar` | `20261116120000_chat_dan_kalender_event.sql`#L425 | `20261218010000_wa_fu_full_variables_and_master_toggle.sql`#L34 (4x) |
| `event_types` | `0006_event_types.sql`#L9 | `20261113120000_session_active_dev_toggle.sql`#L99 (4x) |
| `follow_up_auto_rules` | `20261216180000_follow_up_priority_queue.sql`#L49 | `20261217010000_fu_schedule_range_1_48h_1_14d.sql`#L5 (3x) |
| `follow_up_dispatches` | `20261216160000_fonnte_fu_6_slots_per_advertiser.sql`#L359 | `20261219010000_wa_fu_multi_provider.sql`#L26 (3x) |
| `follow_up_queue` | `20261216180000_follow_up_priority_queue.sql`#L86 | `20261216230000_wa_broadcast_queue.sql`#L14 (2x) |
| `follow_up_queue_settings` | `20261216180000_follow_up_priority_queue.sql`#L21 | `20261216180000_follow_up_priority_queue.sql`#L42 (1x) |
| `follow_up_templates` | `20261114095000_follow_up_templates.sql`#L24 | `20261216160000_fonnte_fu_6_slots_per_advertiser.sql`#L18 (2x) |
| `landing_pages` | `20261216100000_landing_pages_and_media.sql`#L74 | `20261217020000_lp_and_cta_product_scope.sql`#L16 (3x) |
| `lp_cta_batches` | `20261216120000_lp_archive_and_cta_batches.sql`#L15 | `20261217020000_lp_and_cta_product_scope.sql`#L34 (3x) |
| `lp_cta_sessions` | `20261216120000_lp_archive_and_cta_batches.sql`#L60 | `20261217030000_cta_session_orderonline_tracking.sql`#L13 (3x) |
| `lp_cta_settings` | `20261216140000_cta_templates_and_schedule_fields.sql`#L40 | `20261216140000_cta_templates_and_schedule_fields.sql`#L63 (1x) |
| `lp_media_assets` | `20261216100000_landing_pages_and_media.sql`#L37 | `20261216100000_landing_pages_and_media.sql`#L67 (1x) |
| `order_follow_up_marks` | `20261114095000_follow_up_templates.sql`#L46 | `20261216160000_fonnte_fu_6_slots_per_advertiser.sql`#L49 (2x) |
| `order_refunds` | `0063_reschedule_and_refund.sql`#L86 | `0063_reschedule_and_refund.sql`#L110 (1x) |
| `order_reschedules` | `0063_reschedule_and_refund.sql`#L49 | `0063_reschedule_and_refund.sql`#L67 (1x) |
| `orderonline_connections` | `0022_orderonline_connections.sql`#L1 | `20261218010000_wa_fu_full_variables_and_master_toggle.sql`#L25 (4x) |
| `orderonline_order_sources` | `0022_orderonline_connections.sql`#L16 | `0025_product_aliases_and_multi_connection.sql`#L39 (3x) |
| `orderonline_sync_state` | `20261217040000_orderonline_sync_state.sql`#L10 | `20261218030000_orderonline_backfill_background.sql`#L10 (2x) |
| `orders` | `0009_orders.sql`#L14 | `20261218010000_wa_fu_full_variables_and_master_toggle.sql`#L18 (11x) |
| `payment_fee_rules` | `0008_payment_fee_rules.sql`#L8 | `0032_payment_methods_catalog.sql`#L9 (3x) |
| `performance_frozen_months` | `20261120100000_performance_kpi_dan_snapshot.sql`#L76 | `20261120100000_performance_kpi_dan_snapshot.sql`#L82 (1x) |
| `performance_kpi_targets` | `20261120100000_performance_kpi_dan_snapshot.sql`#L20 | `20261120100000_performance_kpi_dan_snapshot.sql`#L33 (1x) |
| `performance_monthly` | `20261120100000_performance_kpi_dan_snapshot.sql`#L46 | `20261120100000_performance_kpi_dan_snapshot.sql`#L72 (1x) |
| `product_advertisers` | `0059_status_pages.sql`#L55 | `0059_status_pages.sql`#L63 (1x) |
| `product_aliases` | `0025_product_aliases_and_multi_connection.sql`#L94 | `0025_product_aliases_and_multi_connection.sql`#L107 (1x) |
| `products` | `0004_products.sql`#L8 | `20261219020000_product_logo_url.sql`#L14 (8x) |
| `sessions_config` | `0007_sessions_config.sql`#L8 | `20261113120000_session_active_dev_toggle.sql`#L100 (3x) |
| `user_product_access` | `0024_dynamic_roles_and_product_access.sql`#L39 | `0024_dynamic_roles_and_product_access.sql`#L167 (1x) |
| `users` | `0002_users.sql`#L5 | `20261119140000_citta_ai_grup.sql`#L40 (4x) |
| `wa_ai_inbox` | `20261119140000_citta_ai_grup.sql`#L205 | `20261119140000_citta_ai_grup.sql`#L217 (1x) |
| `wa_bot_settings` | `20261111120000_wa_admin_bot.sql`#L21 | `20261216220000_wa_device_identity_and_error_tracking.sql`#L12 (2x) |
| `wa_fu_devices` | `20261216160000_fonnte_fu_6_slots_per_advertiser.sql`#L305 | `20261219010000_wa_fu_multi_provider.sql`#L15 (3x) |
| `wa_product_groups` | `20261112090000_wa_bot_product_level.sql`#L46 | `20261119140000_citta_ai_grup.sql`#L87 (2x) |
| `wa_reminder_groups` | `20261111120000_wa_admin_bot.sql`#L32 | `20261111120000_wa_admin_bot.sql`#L160 (1x) |
| `wa_reminder_logs` | `20261111120000_wa_admin_bot.sql`#L95 | `20261112180000_wa_group_mentions.sql`#L23 (3x) |
| `wa_reminder_schedules` | `20261111120000_wa_admin_bot.sql`#L73 | `20261122130000_wa_reminder_assigned_salutation.sql`#L29 (3x) |
| `wa_reminder_templates` | `20261111120000_wa_admin_bot.sql`#L53 | `20261111120000_wa_admin_bot.sql`#L161 (1x) |
| `webhook_logs` | `0012_webhook_logs.sql`#L13 | `0015_rls_policies_and_grants.sql`#L32 (1x) |

*Tabel dihapus:* `advertiser_notes` (`20261116120000_chat_dan_kalender_event.sql`)

---

## 2. Fungsi & RPC Aktif (Versi Terakhir)

| Fungsi / RPC | File Migrasi Terakhir | Baris | Rev | Signature Ringkas |
|---|---|---|---:|---|
| `activate_ad_spend_card` | `20261121170000_ad_spend_resumes.sql` | L226-L249 | 1x | `(p_actor uuid, p_card_id uuid)` |
| `actor_can_assign_products` | `0058_team_manage_delegation.sql` | L65-L90 | 1x | `(p_actor uuid, p_all boolean, p_codes text[])` |
| `actor_can_assign_role` | `0058_team_manage_delegation.sql` | L30-L61 | 1x | `(p_actor uuid, p_role text)` |
| `actor_can_order` | `0054_advertiser_shared_product.sql` | L9-L11 | 2x | `(p_actor uuid, p_product_code text, p_advertiser_code text)` |
| `actor_can_product` | `0047_remove_legacy_roles.sql` | L49-L62 | 2x | `(p_actor uuid, p_code text)` |
| `actor_has_permission` | `0058_team_manage_delegation.sql` | L13-L25 | 3x | `(p_actor uuid, p_key text)` |
| `ad_calendar_page` | `20261219030000_same_batch_event_type_isolation.sql` | L206-L352 | 4x | `(p_actor uuid, p_from date default null, p_to date default null)` |
| `ad_calendar_publish_date` | `20261219030000_same_batch_event_type_isolation.sql` | L44-L103 | 3x | `(p_advertiser_id uuid, p_product_id uuid, p_batch text, p_event_type text default null)` |
| `ad_calendar_scores` | `20261219030000_same_batch_event_type_isolation.sql` | L110-L204 | 2x | `(p_actor uuid, p_date_from date, p_date_to date, p_advertiser_key text default null, p_...)` |
| `ad_spend_actor_advertiser` | `0048_ad_spend_reports.sql` | L161-L171 | 1x | `(p_actor uuid)` |
| `ad_spend_actor_can_edit_card` | `20261121170000_ad_spend_resumes.sql` | L53-L83 | 1x | `(p_actor uuid, p_card_id uuid)` |
| `ad_spend_cards_list` | `20261123130000_ad_spend_cards_list.sql` | L10-L51 | 1x | `()` |
| `ad_spend_report` | `20261207100000_ad_spend_kpi_and_permanent_history.sql` | L210-L664 | 11x | `(p_date_from date default null, p_date_to date default null, p_product_code text defaul...)` |
| `ad_spend_reports_block_finished` | `20261121170000_ad_spend_resumes.sql` | L597-L613 | 1x | `()` |
| `ad_spend_reports_set_card` | `20261121170000_ad_spend_resumes.sql` | L619-L692 | 2x | `()` |
| `ad_spend_reports_set_entry` | `20261121160000_ad_spend_entries_schema.sql` | L108-L165 | 1x | `()` |
| `admin_create_user` | `20261121150000_product_assignment_sync.sql` | L125-L253 | 6x | `(p_actor_user_id uuid, p_username text, p_display_name text, p_initial_password text, p...)` |
| `admin_delete_user` | `0060_team_delete_policy.sql` | L24-L42 | 3x | `(p_actor uuid, p_target uuid)` |
| `admin_update_user` | `20261121150000_product_assignment_sync.sql` | L258-L372 | 5x | `(p_actor_user_id uuid, p_target_user_id uuid, p_display_name text, p_role text, p_activ...)` |
| `advertiser_breakdown` | `20261219040000_same_batch_legacy_event_type_compat.sql` | L989-L1286 | 4x | `(p_advertiser_code text default null, p_product_code text default null, p_batch text de...)` |
| `advertiser_performance` | `20261219040000_same_batch_legacy_event_type_compat.sql` | L298-L983 | 6x | `(p_advertiser_code text default null, p_product_code text default null, p_batch text de...)` |
| `advertiser_performance_year` | `20261120100000_performance_kpi_dan_snapshot.sql` | L252-L455 | 1x | `(p_advertiser_code text, p_product_code text default null)` |
| `advertiser_status_list` | `0059_status_pages.sql` | L128-L171 | 1x | `()` |
| `ai_cancel_draft` | `20261119140000_citta_ai_grup.sql` | L391-L420 | 1x | `(p_draft_id uuid, p_group_id text)` |
| `ai_confirm_draft` | `20261219040000_same_batch_legacy_event_type_compat.sql` | L14-L292 | 4x | `(p_actor uuid, p_draft_id uuid, p_group_id text, p_selection integer[] default null)` |
| `ai_retention` | `20261119140000_citta_ai_grup.sql` | L426-L439 | 1x | `()` |
| `app_role` | `0027_permission_enforcement.sql` | L2-L4 | 2x | `()` |
| `batch_remap_orders` | `0029_post_audit_fixes.sql` | L77-L152 | 3x | `(p_order_ids text[], p_canonical_target text, p_parsed jsonb, p_save_alias boolean defa...)` |
| `batch_session_summary` | `0064_dashboard_session_summary.sql` | L156-L169 | 4x | `(p_product_code text, p_batch text, p_event_type text default null)` |
| `calc_epayment_fee` | `0032_payment_methods_catalog.sql` | L20-L29 | 1x | `(p_gross numeric, p_type text, p_value numeric, p_flat numeric)` |
| `calc_epayment_tax_amount` | `0031_platform_fee_and_epayment_tax.sql` | L38-L45 | 1x | `(p_epayment_fee numeric, p_type text, p_value numeric)` |
| `calc_tax_amount` | `0014_functions_domain.sql` | L58-L76 | 1x | `(p_gross_amount numeric, p_fee_type text, p_fee_value numeric)` |
| `can_access_order` | `0037_advertiser_role.sql` | L32-L34 | 1x | `(p_product_code text, p_advertiser_code text)` |
| `can_access_product` | `0027_permission_enforcement.sql` | L37-L39 | 1x | `(p_code text)` |
| `can_read_configuration` | `20261116120000_chat_dan_kalender_event.sql` | L30-L38 | 10x | `()` |
| `cancel_refund` | `0063_reschedule_and_refund.sql` | L361-L420 | 1x | `(p_actor uuid, p_order_id text, p_reason text default null)` |
| `change_password` | `0017_write_rpcs.sql` | L495-L539 | 1x | `(p_user_id uuid, p_current_password text, p_new_password text, p_new_password_confirmat...)` |
| `chat_messages_page` | `20261116120000_chat_dan_kalender_event.sql` | L243-L303 | 1x | `(p_actor uuid, p_thread_id uuid)` |
| `chat_recipients` | `20261116120000_chat_dan_kalender_event.sql` | L107-L157 | 1x | `(p_actor uuid)` |
| `chat_threads_page` | `20261116120000_chat_dan_kalender_event.sql` | L163-L237 | 1x | `(p_actor uuid)` |
| `checkin_seminar` | `0066_presensi_operator_dan_koreksi_manual.sql` | L41-L217 | 6x | `(p_order_id text, p_source text, p_scanner_user_id uuid, p_tickets integer default null)` |
| `claim_next_follow_up_job` | `20261216180000_follow_up_priority_queue.sql` | L148-L214 | 1x | `(p_product_code text, p_now timestamptz default now())` |
| `current_advertiser_id` | `0037_advertiser_role.sql` | L35-L37 | 1x | `()` |
| `dashboard_session_summary` | `20261216210000_phone_search_orders_dashboard.sql` | L608-L733 | 2x | `(p_product_code text, p_batch text, p_event_type text DEFAULT NULL::text, p_search text...)` |
| `dashboard_summary` | `20261216210000_phone_search_orders_dashboard.sql` | L333-L606 | 10x | `(p_search text DEFAULT NULL::text, p_date_from date DEFAULT NULL::date, p_date_to date ...)` |
| `delete_ad_spend_card` | `20261121170000_ad_spend_resumes.sql` | L530-L550 | 2x | `(p_actor uuid, p_card_id uuid)` |
| `delete_ad_spend_entry` | `20261121170000_ad_spend_resumes.sql` | L392-L421 | 1x | `(p_actor uuid, p_entry_id uuid)` |
| `delete_ad_spend_report` | `20261121170000_ad_spend_resumes.sql` | L555-L592 | 3x | `(p_actor uuid, p_id uuid)` |
| `delete_config_master` | `20261113120000_session_active_dev_toggle.sql` | L25-L54 | 2x | `(p_actor uuid, p_resource text, p_id uuid)` |
| `delete_ots_registration` | `0041_ots_registrations.sql` | L144-L167 | 1x | `(p_actor uuid, p_order_id text)` |
| `delete_unmapped_orders` | `0051_delete_unmapped_orders.sql` | L7-L48 | 1x | `(p_actor_id uuid, p_order_ids text[])` |
| `developer_reset_data` | `0028_master_configuration_rules.sql` | L140-L220 | 2x | `(p_scopes text[], p_actor_id uuid)` |
| `export_orders_page` | `20261216210000_phone_search_orders_dashboard.sql` | L202-L331 | 8x | `(p_search text DEFAULT NULL::text, p_date_from date DEFAULT NULL::date, p_date_to date ...)` |
| `export_presensi_page` | `20261218000000_presensi_realtime_time_range.sql` | L266-L512 | 10x | `(p_search text DEFAULT NULL::text, p_date_from date DEFAULT NULL::date, p_date_to date ...)` |
| `export_refund_page` | `20261216211000_phone_search_refund_tax_ots.sql` | L126-L244 | 2x | `(p_search text DEFAULT NULL::text, p_date_from date DEFAULT NULL::date, p_date_to date ...)` |
| `finish_ad_spend_card` | `20261121170000_ad_spend_resumes.sql` | L198-L224 | 1x | `(p_actor uuid, p_card_id uuid)` |
| `has_permission` | `0027_permission_enforcement.sql` | L20-L22 | 1x | `(p_key text)` |
| `is_app_user` | `0014_functions_domain.sql` | L33-L46 | 1x | `()` |
| `mark_order_follow_up` | `20261216160000_fonnte_fu_6_slots_per_advertiser.sql` | L252-L299 | 2x | `(p_actor uuid, p_order_id text, p_slot integer)` |
| `master_canonical_parts` | `0029_post_audit_fixes.sql` | L19-L26 | 1x | `(p_text text)` |
| `master_detailed_parts` | `20261114090000_dual_product_name_format.sql` | L74-L90 | 1x | `(p_text text)` |
| `master_is_used` | `20261125120000_tail_product_name_format.sql` | L67-L117 | 6x | `(p_resource text, p_code text, p_id uuid)` |
| `master_setting_parts` | `20261125120000_tail_product_name_format.sql` | L45-L61 | 3x | `(p_key text)` |
| `master_tail_parts` | `20261125120000_tail_product_name_format.sql` | L20-L38 | 1x | `(p_text text)` |
| `normalize_batch` | `0044_normalize_batch.sql` | L8-L12 | 1x | `(p_batch text)` |
| `normalize_code` | `0001_extensions.sql` | L25-L32 | 1x | `(p_value text)` |
| `normalize_payment_identifier` | `0001_extensions.sql` | L40-L50 | 1x | `(p_value text)` |
| `normalize_phone_search` | `20261216210000_phone_search_orders_dashboard.sql` | L21-L33 | 1x | `(p_phone text)` |
| `normalize_product_name` | `20261114090000_dual_product_name_format.sql` | L30-L38 | 1x | `(p_value text)` |
| `operator_display_name` | `0066_presensi_operator_dan_koreksi_manual.sql` | L22-L35 | 1x | `(p_user_id uuid)` |
| `orders_enqueue_follow_up` | `20261218010000_wa_fu_full_variables_and_master_toggle.sql` | L391-L510 | 3x | `()` |
| `orders_page` | `20261216210000_phone_search_orders_dashboard.sql` | L69-L200 | 10x | `(p_search text DEFAULT NULL::text, p_date_from date DEFAULT NULL::date, p_date_to date ...)` |
| `ots_duplicate_candidates` | `20261106062419_ots_source_separation.sql` | L68-L91 | 1x | `(p_actor uuid, p_phone text, p_product_code text, p_batch text, p_session text, p_city ...)` |
| `ots_finance_report` | `20261106090000_advertiser_notes_and_recent_batches.sql` | L499-L626 | 1x | `(p_actor uuid, p_filters jsonb)` |
| `ots_phone_key` | `20261106062419_ots_source_separation.sql` | L61-L65 | 1x | `(p_phone text)` |
| `ots_registrations_page` | `20261216211000_phone_search_refund_tax_ots.sql` | L359-L416 | 2x | `(p_actor uuid, p_filters jsonb)` |
| `performance_freeze` | `20261120100000_performance_kpi_dan_snapshot.sql` | L190-L229 | 1x | `(p_until date default null)` |
| `performance_month_resume` | `20261207100000_ad_spend_kpi_and_permanent_history.sql` | L725-L855 | 2x | `(p_month date)` |
| `phone_search_pattern` | `20261216210000_phone_search_orders_dashboard.sql` | L39-L62 | 1x | `(p_search text)` |
| `platform_fee_percent` | `0031_platform_fee_and_epayment_tax.sql` | L48-L55 | 1x | `()` |
| `presensi_page` | `20261218000000_presensi_realtime_time_range.sql` | L14-L263 | 12x | `(p_search text DEFAULT NULL::text, p_date_from date DEFAULT NULL::date, p_date_to date ...)` |
| `presensi_summary` | `20261218000000_presensi_realtime_time_range.sql` | L515-L687 | 9x | `(p_search text DEFAULT NULL::text, p_date_from date DEFAULT NULL::date, p_date_to date ...)` |
| `product_status_list` | `0059_status_pages.sql` | L83-L126 | 1x | `()` |
| `purge_ad_spend_drafts` | `20261121170000_ad_spend_resumes.sql` | L712-L742 | 1x | `()` |
| `purge_expired_sessions` | `0026_master_features_and_stability.sql` | L185-L201 | 1x | `()` |
| `purge_expired_unmapped_orders` | `0026_master_features_and_stability.sql` | L134-L176 | 1x | `(p_retention_days int default 90)` |
| `recent_batches` | `20261219030000_same_batch_event_type_isolation.sql` | L1574-L1670 | 2x | `(p_product_code text, p_advertiser_code text default null, p_limit integer default 3, p...)` |
| `refresh_ad_spend_resume` | `20261207100000_ad_spend_kpi_and_permanent_history.sql` | L27-L156 | 2x | `(p_card_id uuid)` |
| `refund_order` | `0063_reschedule_and_refund.sql` | L294-L358 | 1x | `(p_actor uuid, p_order_id text, p_reason text)` |
| `refund_page` | `20261216211000_phone_search_refund_tax_ots.sql` | L6-L124 | 2x | `(p_search text DEFAULT NULL::text, p_date_from date DEFAULT NULL::date, p_date_to date ...)` |
| `reschedule_order` | `0063_reschedule_and_refund.sql` | L172-L291 | 1x | `(p_actor uuid, p_order_id text, p_batch text, p_session text, p_city text, p_reason tex...)` |
| `reset_presensi` | `0066_presensi_operator_dan_koreksi_manual.sql` | L225-L307 | 1x | `(p_actor uuid, p_order_id text, p_tickets integer default null)` |
| `reset_product_configuration` | `20261113120000_session_active_dev_toggle.sql` | L60-L107 | 2x | `(p_actor uuid)` |
| `save_ad_spend_card` | `20261121170000_ad_spend_resumes.sql` | L427-L528 | 2x | `(p_actor uuid, p_card_id uuid, p_name text, p_product_code text, p_batch text, p_event_...)` |
| `save_ad_spend_entry` | `20261121170000_ad_spend_resumes.sql` | L254-L390 | 1x | `(p_actor uuid, p_entry_id uuid, p_card_id uuid, p_date_from date, p_date_to date, p_spe...)` |
| `save_ad_spend_report` | `0067_ad_spend_event_type.sql` | L53-L140 | 2x | `(p_actor uuid, p_id uuid, p_product_code text, p_batch text, p_date_from date, p_date_t...)` |
| `save_follow_up_templates` | `20261216160000_fonnte_fu_6_slots_per_advertiser.sql` | L59-L136 | 2x | `(p_actor uuid, p_product_code text, p_event_type_code text, p_slots jsonb)` |
| `save_follow_up_templates_v2` | `20261216160000_fonnte_fu_6_slots_per_advertiser.sql` | L139-L249 | 1x | `(p_actor uuid, p_product_code text, p_event_type_code text, p_advertiser_code text, p_s...)` |
| `save_ots_registration` | `20261113120000_session_active_dev_toggle.sql` | L113-L267 | 4x | `(p_actor uuid, p_order_id text, p_name text, p_phone text, p_product_code text, p_batch...)` |
| `save_role_permissions` | `0058_team_manage_delegation.sql` | L217-L264 | 5x | `(p_actor uuid, p_role text, p_permissions text[], p_create boolean default false, p_nam...)` |
| `save_seminar_ticket` | `0027_permission_enforcement.sql` | L967-L994 | 2x | `(p_actor uuid, p_scope_key text, p_value_json text)` |
| `save_webinar_destination` | `0027_permission_enforcement.sql` | L948-L966 | 2x | `(p_actor uuid, p_product_raw text, p_destination text)` |
| `schema_version` | `20261219040000_same_batch_legacy_event_type_compat.sql` | L8-L9 | 94x | `()` |
| `send_chat_message` | `20261116120000_chat_dan_kalender_event.sql` | L309-L419 | 1x | `(p_actor uuid, p_role_id text, p_recipient_id uuid, p_all boolean, p_body text)` |
| `set_advertiser_products` | `20261121150000_product_assignment_sync.sql` | L428-L468 | 2x | `(p_advertiser_id uuid, p_product_ids uuid[])` |
| `set_advertiser_status` | `0059_status_pages.sql` | L208-L259 | 1x | `(p_advertiser_id uuid, p_status text)` |
| `set_product_advertisers` | `20261121150000_product_assignment_sync.sql` | L377-L423 | 2x | `(p_product_id uuid, p_advertiser_ids uuid[])` |
| `set_product_status` | `0059_status_pages.sql` | L174-L206 | 1x | `(p_product_id uuid, p_status text)` |
| `set_updated_at` | `0001_extensions.sql` | L59-L68 | 1x | `()` |
| `sync_advertiser_product_mapping` | `20261121150000_product_assignment_sync.sql` | L14-L38 | 1x | `(p_advertiser_id uuid, p_actor uuid default null)` |
| `sync_advertiser_user_access` | `20261121150000_product_assignment_sync.sql` | L43-L73 | 1x | `(p_advertiser_id uuid)` |
| `tax_report` | `20261216211000_phone_search_refund_tax_ots.sql` | L246-L357 | 8x | `(p_dimension text, p_search text DEFAULT NULL::text, p_date_from date DEFAULT NULL::dat...)` |
| `upsert_connected_order` | `0025_product_aliases_and_multi_connection.sql` | L46-L90 | 2x | `(p_connection_id uuid, p_payload jsonb)` |
| `upsert_order_webhook` | `20261218010000_wa_fu_full_variables_and_master_toggle.sql` | L86-L380 | 8x | `(p_payload jsonb)` |
| `user_has_business_data` | `0060_team_delete_policy.sql` | L9-L22 | 1x | `(p_user_id uuid)` |
| `users_revoke_sessions_on_disable` | `0060_team_delete_policy.sql` | L46-L55 | 1x | `()` |
| `validate_master_change` | `0028_master_configuration_rules.sql` | L118-L134 | 1x | `()` |
| `verify_developer_password` | `0026_master_features_and_stability.sql` | L10-L33 | 1x | `(p_user_id uuid, p_password text)` |
| `verify_login` | `0017_write_rpcs.sql` | L367-L411 | 1x | `(p_username text, p_password text)` |
| `wa_reminder_claim` | `20261122130000_wa_reminder_assigned_salutation.sql` | L38-L249 | 5x | `(p_now timestamptz, p_base_url text default '', p_limit integer default 10)` |
| `wa_reminder_mark` | `20261112090000_wa_bot_product_level.sql` | L319-L351 | 2x | `(p_id uuid, p_status text, p_fonnte_message_id text default null, p_error text default ...)` |
| `wa_reminder_preview` | `20261122130000_wa_reminder_assigned_salutation.sql` | L256-L424 | 5x | `(p_now timestamptz, p_product_code text, p_template_id uuid, p_event_type text default ...)` |
| `wa_reminder_purge` | `20261112090000_wa_bot_product_level.sql` | L132-L154 | 1x | `(p_now timestamptz default now(), p_keep_days integer default 3)` |
| `wa_render_reminder` | `20261122140000_wa_advertiser_name_salutation.sql` | L11-L53 | 4x | `(p_template text, p_mention text, p_advertiser_name text, p_advertiser_code text, p_pro...)` |

*Fungsi dihapus:* `advertiser_notes_page` (`20261116120000_chat_dan_kalender_event.sql`), `archive_advertiser_note` (`20261116120000_chat_dan_kalender_event.sql`), `master_code_in_text` (`0029_post_audit_fixes.sql`), `save_advertiser_note` (`20261116120000_chat_dan_kalender_event.sql`)
