import * as db from '@/src/lib/db/orderReceiving';

export const orderReceivingRepository = {
  enabled: db.getReceivingEnabled, setEnabled: db.setReceivingEnabled,
  searchOrders: db.searchReceivingOrders, orderById: db.getReceivingOrderById,
  read: db.readOrderReceiving, map: db.mapOrderStock, receive: db.receiveOrderGoods,
  approve: db.approveOrderReceipt, reverse: db.reverseOrderReceipt,
};
