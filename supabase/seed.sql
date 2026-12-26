-- ============================================================================
-- AuditTrail Synthetic Demo Seed (NO real personal or site data)
-- Run AFTER creating the 3 synthetic auth users in Supabase Auth and setting
-- their UUIDs below, or adapt via a local seeding script with service role.
-- ============================================================================

-- Synthetic Demo Accounts (create in Supabase Auth Dashboard / CLI first):
--   Manager: manager.demo@audittrail.example
--   Worker:  worker.demo@audittrail.example
--   Client:  client.demo@audittrail.example
--
-- Once created, `on_auth_user_created` automatically creates their `profiles` rows.
-- Then run this idempotent block to seed a synthetic Solar Installation project,
-- site (synthetic coordinates), milestones, and assignments.

DO $$
DECLARE
  v_manager_id UUID;
  v_worker_id UUID;
  v_client_id UUID;
  v_project_id UUID := '11111111-1111-4111-8111-111111111111';
  v_site_id UUID := '22222222-2222-4222-8222-222222222222';
  v_m1_id UUID := '33333333-3333-4333-8333-333333333301';
  v_m2_id UUID := '33333333-3333-4333-8333-333333333302';
  v_m3_id UUID := '33333333-3333-4333-8333-333333333303';
BEGIN
  SELECT id INTO v_manager_id FROM public.profiles WHERE email = 'manager.demo@audittrail.example';
  SELECT id INTO v_worker_id FROM public.profiles WHERE email = 'worker.demo@audittrail.example';
  SELECT id INTO v_client_id FROM public.profiles WHERE email = 'client.demo@audittrail.example';

  IF v_manager_id IS NULL OR v_worker_id IS NULL OR v_client_id IS NULL THEN
    RAISE NOTICE 'Seed skipped: create demo auth users first (manager.demo@audittrail.example, worker.demo@audittrail.example, client.demo@audittrail.example).';
    RETURN;
  END IF;

  INSERT INTO public.projects (id, name, code, description, status, created_by)
  VALUES (
    v_project_id,
    'SunGrid Commercial Rooftop 250kW (Demo)',
    'SG-250-DEMO',
    'Synthetic demonstration project for solar panel installation milestone verification.',
    'active',
    v_manager_id
  )
  ON CONFLICT (id) DO NOTHING;

  -- Penalty enforcement stays FALSE until business rules are confirmed
  INSERT INTO public.project_policies (project_id, penalty_enforcement_enabled, updated_by)
  VALUES (v_project_id, FALSE, v_manager_id)
  ON CONFLICT (project_id) DO NOTHING;

  INSERT INTO public.project_members (project_id, user_id, role, added_by)
  VALUES
    (v_project_id, v_manager_id, 'manager', v_manager_id),
    (v_project_id, v_worker_id, 'worker', v_manager_id),
    (v_project_id, v_client_id, 'client', v_manager_id)
  ON CONFLICT (project_id, user_id) DO NOTHING;

  -- Synthetic site coordinates (Null-safe public landmark area, NOT a real worker location)
  INSERT INTO public.sites (id, project_id, name, address, location, radius_meters, timezone, created_by)
  VALUES (
    v_site_id,
    v_project_id,
    'Sector B Solar Array Roof (Synthetic Demo)',
    'Industrial Park Demo Zone',
    ST_SetSRID(ST_MakePoint(73.0479, 33.6844), 4326)::geography,
    150.00,
    'Asia/Karachi',
    v_manager_id
  )
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.milestones (id, project_id, site_id, title, description, due_at, status, created_by)
  VALUES
    (v_m1_id, v_project_id, v_site_id, 'Mounting Rail Anchoring', 'Verify aluminum rails bolted across roof Zone A with torque markers visible.', NOW() + INTERVAL '3 days', 'pending', v_manager_id),
    (v_m2_id, v_project_id, v_site_id, 'PV Module Array Placement', 'Capture full-row photo of installed 550W panels prior to inverter tie-in.', NOW() + INTERVAL '7 days', 'pending', v_manager_id),
    (v_m3_id, v_project_id, v_site_id, 'Inverter & Earthing Termination', 'Close-up of DC isolator labeling and copper earthing busbar connection.', NOW() - INTERVAL '2 days', 'pending', v_manager_id)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.milestone_assignments (project_id, milestone_id, worker_id, status, assigned_by)
  VALUES
    (v_project_id, v_m1_id, v_worker_id, 'active', v_manager_id),
    (v_project_id, v_m2_id, v_worker_id, 'active', v_manager_id),
    (v_project_id, v_m3_id, v_worker_id, 'active', v_manager_id)
  ON CONFLICT (milestone_id, worker_id) DO NOTHING;
END;
$$;
