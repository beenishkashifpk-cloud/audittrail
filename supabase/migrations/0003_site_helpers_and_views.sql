-- ============================================================================
-- AuditTrail Migration 0003: PostGIS Site Coordinate Helpers (No EWKB Hex Parsing)
-- Ensures ST_MakePoint(longitude, latitude) and ST_X=lon / ST_Y=lat everywhere.
-- ============================================================================

CREATE OR REPLACE FUNCTION public.get_project_sites(p_project_id UUID)
RETURNS TABLE (
  id UUID,
  project_id UUID,
  name TEXT,
  address TEXT,
  notes TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  radius_meters NUMERIC,
  timezone TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user_id UUID := auth.uid();
BEGIN
  IF v_user_id IS NULL OR NOT public.is_project_member(p_project_id, v_user_id) THEN
    RAISE EXCEPTION 'Forbidden';
  END IF;

  RETURN QUERY
  SELECT
    s.id,
    s.project_id,
    s.name,
    s.address,
    s.notes,
    ST_Y(s.location::geometry) AS latitude,
    ST_X(s.location::geometry) AS longitude,
    s.radius_meters,
    s.timezone,
    s.created_by,
    s.created_at,
    s.updated_at
  FROM public.sites s
  WHERE s.project_id = p_project_id
  ORDER BY s.created_at DESC;
END;
$$;

REVOKE ALL ON FUNCTION public.get_project_sites(UUID) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.get_project_sites(UUID) TO authenticated;

CREATE OR REPLACE FUNCTION public.create_site_with_point(
  p_project_id UUID,
  p_name TEXT,
  p_address TEXT,
  p_notes TEXT,
  p_longitude DOUBLE PRECISION,
  p_latitude DOUBLE PRECISION,
  p_radius_meters NUMERIC,
  p_timezone TEXT
)
RETURNS TABLE (
  id UUID,
  project_id UUID,
  name TEXT,
  address TEXT,
  notes TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  radius_meters NUMERIC,
  timezone TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_site public.sites;
BEGIN
  IF v_user_id IS NULL OR NOT public.has_project_role(p_project_id, v_user_id, ARRAY['manager']) THEN
    RAISE EXCEPTION 'Only project managers can create sites';
  END IF;

  IF p_latitude < -90 OR p_latitude > 90 OR p_longitude < -180 OR p_longitude > 180 THEN
    RAISE EXCEPTION 'Invalid latitude or longitude';
  END IF;

  IF p_radius_meters <= 0 OR p_radius_meters > 50000 THEN
    RAISE EXCEPTION 'Geofence radius must be between 0 and 50000 meters';
  END IF;

  INSERT INTO public.sites (
    project_id, name, address, notes, location, radius_meters, timezone, created_by
  )
  VALUES (
    p_project_id,
    trim(p_name),
    NULLIF(trim(COALESCE(p_address, '')), ''),
    NULLIF(trim(COALESCE(p_notes, '')), ''),
    ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::geography,
    p_radius_meters,
    trim(p_timezone),
    v_user_id
  )
  RETURNING * INTO v_site;

  RETURN QUERY
  SELECT
    v_site.id,
    v_site.project_id,
    v_site.name,
    v_site.address,
    v_site.notes,
    ST_Y(v_site.location::geometry) AS latitude,
    ST_X(v_site.location::geometry) AS longitude,
    v_site.radius_meters,
    v_site.timezone,
    v_site.created_by,
    v_site.created_at,
    v_site.updated_at;
END;
$$;

REVOKE ALL ON FUNCTION public.create_site_with_point(UUID, TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.create_site_with_point(UUID, TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, NUMERIC, TEXT) TO authenticated;

CREATE OR REPLACE FUNCTION public.update_site_with_point(
  p_site_id UUID,
  p_name TEXT,
  p_address TEXT,
  p_notes TEXT,
  p_longitude DOUBLE PRECISION,
  p_latitude DOUBLE PRECISION,
  p_radius_meters NUMERIC,
  p_timezone TEXT
)
RETURNS TABLE (
  id UUID,
  project_id UUID,
  name TEXT,
  address TEXT,
  notes TEXT,
  latitude DOUBLE PRECISION,
  longitude DOUBLE PRECISION,
  radius_meters NUMERIC,
  timezone TEXT,
  created_by UUID,
  created_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, extensions
AS $$
DECLARE
  v_user_id UUID := auth.uid();
  v_project_id UUID;
  v_site public.sites;
BEGIN
  SELECT s.project_id INTO v_project_id FROM public.sites s WHERE s.id = p_site_id;
  IF v_project_id IS NULL THEN
    RAISE EXCEPTION 'Site not found';
  END IF;

  IF v_user_id IS NULL OR NOT public.has_project_role(v_project_id, v_user_id, ARRAY['manager']) THEN
    RAISE EXCEPTION 'Only project managers can update sites';
  END IF;

  IF p_latitude < -90 OR p_latitude > 90 OR p_longitude < -180 OR p_longitude > 180 THEN
    RAISE EXCEPTION 'Invalid latitude or longitude';
  END IF;

  IF p_radius_meters <= 0 OR p_radius_meters > 50000 THEN
    RAISE EXCEPTION 'Geofence radius must be between 0 and 50000 meters';
  END IF;

  UPDATE public.sites
  SET
    name = trim(p_name),
    address = NULLIF(trim(COALESCE(p_address, '')), ''),
    notes = NULLIF(trim(COALESCE(p_notes, '')), ''),
    location = ST_SetSRID(ST_MakePoint(p_longitude, p_latitude), 4326)::geography,
    radius_meters = p_radius_meters,
    timezone = trim(p_timezone)
  WHERE public.sites.id = p_site_id
  RETURNING * INTO v_site;

  RETURN QUERY
  SELECT
    v_site.id,
    v_site.project_id,
    v_site.name,
    v_site.address,
    v_site.notes,
    ST_Y(v_site.location::geometry) AS latitude,
    ST_X(v_site.location::geometry) AS longitude,
    v_site.radius_meters,
    v_site.timezone,
    v_site.created_by,
    v_site.created_at,
    v_site.updated_at;
END;
$$;

REVOKE ALL ON FUNCTION public.update_site_with_point(UUID, TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, NUMERIC, TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.update_site_with_point(UUID, TEXT, TEXT, TEXT, DOUBLE PRECISION, DOUBLE PRECISION, NUMERIC, TEXT) TO authenticated;
