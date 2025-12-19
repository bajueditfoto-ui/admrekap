
export const STORAGE_KEY = 'rekapan_admin_data_v1';

export const DEFAULT_LINE_ITEM = (): { itemName: string; qty: number; price: number; id: string } => ({
  id: crypto.randomUUID(),
  itemName: '',
  qty: 1,
  price: 0
});

export const PAYMENT_METHODS = ['BRI', 'BCA'] as const;
export const EXPEDITIONS = ['J&T', 'JNE', 'Sicepat', 'Lion', 'POS', 'Wahana', 'ID Express'] as const;
