-- ==============================================================================
-- SÄN STUDIO — Migration 0002: Row Level Security (Supabase / PostgreSQL)
-- Enforces strict role-based isolation across customer & staff/admin roles.
-- ==============================================================================

ALTER TABLE users ENABLE ROW LEVEL SECURITY;
ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_schedules ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_breaks ENABLE ROW LEVEL SECURITY;
ALTER TABLE service_categories ENABLE ROW LEVEL SECURITY;
ALTER TABLE services ENABLE ROW LEVEL SECURITY;
ALTER TABLE body_zones ENABLE ROW LEVEL SECURITY;
ALTER TABLE customers ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointment_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
ALTER TABLE expenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE loyalty_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE promotions ENABLE ROW LEVEL SECURITY;
ALTER TABLE gift_certificates ENABLE ROW LEVEL SECURITY;
ALTER TABLE reviews ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory ENABLE ROW LEVEL SECURITY;
ALTER TABLE inventory_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_leads ENABLE ROW LEVEL SECURITY;
ALTER TABLE crm_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_workflows ENABLE ROW LEVEL SECURITY;
ALTER TABLE automation_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE integrations ENABLE ROW LEVEL SECURITY;
ALTER TABLE site_content ENABLE ROW LEVEL SECURITY;
ALTER TABLE consent_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Helper function returning current user role
CREATE OR REPLACE FUNCTION public.current_app_role()
RETURNS TEXT LANGUAGE SQL STABLE AS $$
  SELECT role FROM public.users WHERE id = auth.uid() LIMIT 1;
$$;

-- Public catalog read policies (non-sensitive public studio catalog only)
CREATE POLICY "public_read_branches" ON branches FOR SELECT USING (is_active = TRUE);
CREATE POLICY "public_read_staff" ON staff FOR SELECT USING (is_active = TRUE);
CREATE POLICY "public_read_categories" ON service_categories FOR SELECT USING (is_active = TRUE);
CREATE POLICY "public_read_services" ON services FOR SELECT USING (is_active = TRUE);
CREATE POLICY "public_read_body_zones" ON body_zones FOR SELECT USING (is_active = TRUE);
CREATE POLICY "public_read_packages" ON packages FOR SELECT USING (is_active = TRUE);
CREATE POLICY "public_read_memberships" ON memberships FOR SELECT USING (is_active = TRUE);
CREATE POLICY "public_read_promotions" ON promotions FOR SELECT USING (is_active = TRUE);
CREATE POLICY "public_read_approved_reviews" ON reviews FOR SELECT USING (status = 'approved');
CREATE POLICY "public_read_site_content" ON site_content FOR SELECT USING (TRUE);

-- Customer self-access policies
CREATE POLICY "customer_read_own_profile" ON customers FOR SELECT
  USING (user_id = auth.uid() OR public.current_app_role() IN ('owner', 'administrator'));

CREATE POLICY "customer_read_own_appointments" ON appointments FOR SELECT
  USING (
    customer_id IN (SELECT id FROM customers WHERE user_id = auth.uid())
    OR public.current_app_role() IN ('owner', 'administrator', 'specialist')
  );

CREATE POLICY "customer_read_own_memberships" ON customer_memberships FOR SELECT
  USING (
    customer_id IN (SELECT id FROM customers WHERE user_id = auth.uid())
    OR public.current_app_role() IN ('owner', 'administrator')
  );

CREATE POLICY "customer_read_own_loyalty" ON loyalty_transactions FOR SELECT
  USING (
    customer_id IN (SELECT id FROM customers WHERE user_id = auth.uid())
    OR public.current_app_role() IN ('owner', 'administrator')
  );

-- Staff / Admin / Accountant scoped policies
CREATE POLICY "admin_manage_all_appointments" ON appointments FOR ALL
  USING (public.current_app_role() IN ('owner', 'administrator', 'specialist'));

CREATE POLICY "finance_access_payments_expenses" ON payments FOR ALL
  USING (public.current_app_role() IN ('owner', 'administrator', 'accountant'));

CREATE POLICY "finance_access_expenses" ON expenses FOR ALL
  USING (public.current_app_role() IN ('owner', 'accountant'));

CREATE POLICY "owner_admin_crm_automation" ON crm_leads FOR ALL
  USING (public.current_app_role() IN ('owner', 'administrator'));

CREATE POLICY "owner_only_integrations_audit" ON integrations FOR ALL
  USING (public.current_app_role() = 'owner');

CREATE POLICY "owner_accountant_audit_read" ON audit_logs FOR SELECT
  USING (public.current_app_role() IN ('owner', 'accountant'));
