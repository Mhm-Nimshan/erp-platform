/** Identifies the tenant for a unit of work. Derived from the authenticated session, never from request input. */
export interface TenantContext {
  companyId: string;
}
