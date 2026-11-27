import {
  useQuery,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import { useAuth } from '../hooks/useAuth.jsx';

// Every query in BrainyBox MUST be scoped to the active company —
// otherwise switching tenants (a master user moving between Company A
// and Company B) would show the previous tenant's data from cache for
// a few seconds. Tenant data leakage between merchants is the single
// biggest multi-tenant risk; this wrapper makes it impossible to
// forget.
//
// Usage:
//   const { data, isLoading } = useTenantQuery({
//     queryKey: ['products'],          // your domain key
//     queryFn: () => fetchProducts(),  // existing api/client.js call
//   });
//
// Internally the key becomes ['products', { tenant: <companyId> }], so
// Company A's cache entry and Company B's are different objects. The
// query also automatically pauses (`enabled: false`) until a tenant is
// active, so master users on the "pick a company" screen don't kick
// off requests.

export function useTenantQuery({ queryKey, enabled = true, ...rest }) {
  const { company } = useAuth();
  const tenantId = company?._id || company?.id || null;
  return useQuery({
    ...rest,
    queryKey: [...queryKey, { tenant: tenantId }],
    enabled: enabled && !!tenantId,
  });
}

// Mutations don't need the tenant-key trick (their result isn't
// cached), but they DO need to know which queries to invalidate when
// they succeed. This wrapper supplies the active QueryClient + a small
// helper so callers can write:
//   const { mutate } = useTenantMutation({
//     mutationFn: createProduct,
//     invalidate: ['products'],
//   });
// and have every cached `['products', { tenant: X }]` entry refresh
// after the write completes.

export function useTenantMutation({ invalidate, onSuccess, ...rest }) {
  const queryClient = useQueryClient();
  const { company } = useAuth();
  const tenantId = company?._id || company?.id || null;

  return useMutation({
    ...rest,
    onSuccess: async (data, variables, context) => {
      if (invalidate) {
        const keys = Array.isArray(invalidate[0]) ? invalidate : [invalidate];
        await Promise.all(
          keys.map((key) =>
            queryClient.invalidateQueries({
              queryKey: [...key, { tenant: tenantId }],
            }),
          ),
        );
      }
      if (onSuccess) await onSuccess(data, variables, context);
    },
  });
}
