import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useAuth } from '@/src/auth/useAuth';
import { orderReceivingRepository } from '@/src/lib/repositories/orderReceiving';

export function useOrderReceivingEnabled(enabled = true) {
  const org = useAuth().currentUser?.org_id;
  return useQuery({ queryKey: ['order-receiving-enabled', org], queryFn: orderReceivingRepository.enabled, enabled: Boolean(org) && enabled });
}
export function useReceivingOrders(query: string) {
  const org = useAuth().currentUser?.org_id;
  return useInfiniteQuery({
    queryKey: ['receiving-orders', org, query],
    queryFn: ({ pageParam }) => orderReceivingRepository.searchOrders({ query, offset: pageParam }),
    enabled: Boolean(org),
    initialPageParam: 0,
    getNextPageParam: (last, pages) => last.hasMore ? pages.reduce((count, page) => count + page.rows.length, 0) : undefined,
  });
}
export function useReceivingOrderById(orderId: string, enabled: boolean) {
  const org = useAuth().currentUser?.org_id;
  return useQuery({
    queryKey: ['receiving-order-by-id', org, orderId],
    queryFn: () => orderReceivingRepository.orderById(orderId),
    enabled: Boolean(org && orderId) && enabled,
  });
}
export function useOrderReceiving(orderId: string) {
  const org = useAuth().currentUser?.org_id;
  return useQuery({ queryKey: ['order-receiving', org, orderId], queryFn: () => orderReceivingRepository.read(orderId), enabled: Boolean(org && orderId) });
}
