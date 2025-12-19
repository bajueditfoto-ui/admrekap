
export interface LineItem {
  id: string;
  itemName: string;
  qty: number;
  price: number;
  total?: number; // Support for manual total override
  date?: string; // Support for per-item dates
  bri?: number;  // Per-item BRI transfer
  bca?: number;  // Per-item BCA transfer
}

export interface Transaction {
  id: string;
  customerName: string;
  date: string; // Header/default date
  expedition: string;
  shippingCost: number;
  kodeUnik: number;
  briNominal: number; // For backward compatibility or extra adjustments
  bcaNominal: number; // For backward compatibility or extra adjustments
  items: LineItem[];
}

export interface DashboardStats {
  totalOmset: number;
  totalTransactions: number;
  totalItems: number;
}
