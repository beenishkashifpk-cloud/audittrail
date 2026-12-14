-- ============================================================================
-- AuditTrail Migration 0009: Revoke Legacy Client Evidence RPC Access
-- public.get_client_approved_evidence(UUID) from Migration 0002 exposed raw
-- `storage_path` values to authenticated callers and was superseded by the
-- service_role-only RPCs in Migration 0008.
-- ============================================================================

REVOKE ALL ON FUNCTION public.get_client_approved_evidence(UUID) FROM PUBLIC;
REVOKE ALL ON FUNCTION public.get_client_approved_evidence(UUID) FROM authenticated;
REVOKE ALL ON FUNCTION public.get_client_approved_evidence(UUID) FROM anon;
