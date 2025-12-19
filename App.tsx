
import React, { useState, useMemo, useCallback, useEffect, useRef } from 'react';
import { Search, Plus, Scan, Download, Trash2, X, Loader2, CheckCircle, Printer, Trash } from 'lucide-react';
import { Transaction, DashboardStats, LineItem } from './types';
import { STORAGE_KEY } from './constants';
import { exportToExcel } from './services/excelService';
import { scanReceipt, compressImage } from './services/geminiService';

// --- UI Utilities ---

const formatRupiah = (value: number): string => {
  if (value === undefined || value === null) return "Rp 0";
  const numberString = Math.round(value).toString().replace(/[^0-9]/g, '');
  if (!numberString) return "Rp 0";
  const sisa = numberString.length % 3;
  let rupiah = numberString.substr(0, sisa);
  const ribuan = numberString.substr(sisa).match(/\d{3}/gi);
  if (ribuan) {
    const separator = sisa ? '.' : '';
    rupiah += separator + ribuan.join('.');
  }
  return `Rp ${rupiah}`;
};

const parseCurrency = (val: string): number => {
  const clean = val.replace(/[^0-9]/g, '');
  return clean ? parseInt(clean, 10) : 0;
};

function useDebounce<T>(value: T, delay: number): T {
  const [debouncedValue, setDebouncedValue] = useState<T>(value);
  useEffect(() => {
    const handler = setTimeout(() => setDebouncedValue(value), delay);
    return () => clearTimeout(handler);
  }, [value, delay]);
  return debouncedValue;
}

// --- Shared Components ---

const GhostInput: React.FC<{
  value: string | number;
  onUpdate: (val: string) => void;
  className?: string;
  placeholder?: string;
  disabled?: boolean;
  align?: "left" | "center" | "right";
  isCurrency?: boolean;
}> = ({ value, onUpdate, className = "", placeholder = "", disabled = false, align = "left", isCurrency = false }) => {
  const [localValue, setLocalValue] = useState<string>(isCurrency ? formatRupiah(Number(value)) : String(value));
  const isFocused = useRef(false);

  useEffect(() => {
    if (!isFocused.current) {
      setLocalValue(isCurrency ? formatRupiah(Number(value)) : String(value));
    }
  }, [value, isCurrency]);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    if (isCurrency) {
      setLocalValue(formatRupiah(parseCurrency(val)));
    } else {
      setLocalValue(val);
    }
  };

  const handleBlur = () => {
    isFocused.current = false;
    const finalValue = isCurrency ? String(parseCurrency(localValue)) : localValue;
    if (finalValue !== String(value)) {
      onUpdate(finalValue);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') e.currentTarget.blur();
  };

  return (
    <input
      type="text"
      disabled={disabled}
      value={localValue}
      placeholder={placeholder}
      onChange={handleChange}
      onFocus={() => { isFocused.current = true; }}
      onBlur={handleBlur}
      onKeyDown={handleKeyDown}
      className={`w-full h-full bg-transparent border border-transparent outline-none px-1 py-0.5 transition-all focus:bg-white focus:border-gray-400 text-[11px] font-medium text-black text-${align} ${className}`}
    />
  );
};

// --- Constants for Financial Logic ---
const EXCLUSION_KEYWORDS = [
  'LION', 'KU', 'JNT', 'JNE', 'POS', 'ID EXPRESS', 'SPX', 'ADMIN', 'BIAYA', 'SICEPAT', 'WAHANA', 'ANTERAJA'
];

// --- Core Application ---

const App: React.FC = () => {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebounce(searchQuery, 150);
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [batchInfo, setBatchInfo] = useState({ active: false, current: 0, total: 0, errors: 0 });

  useEffect(() => {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) setTransactions(JSON.parse(saved));
  }, []);

  useEffect(() => {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(transactions));
  }, [transactions]);

  // Global Filter: Searches Customer, Expedition, Items, and Bank Tags
  const filteredTransactions = useMemo(() => {
    const s = debouncedSearch.toLowerCase().trim();
    if (!s) return transactions;
    return transactions.filter(t => {
      const matchCustomer = t.customerName?.toLowerCase().includes(s);
      const matchExp = t.expedition?.toLowerCase().includes(s);
      const matchItems = t.items?.some(item => item.itemName?.toLowerCase().includes(s));
      const hasBri = (t.briNominal > 0) || t.items.some(i => (i.bri || 0) > 0);
      const hasBca = (t.bcaNominal > 0) || t.items.some(i => (i.bca || 0) > 0);
      const matchBank = (s === 'bri' && hasBri) || (s === 'bca' && hasBca);
      return matchCustomer || matchExp || matchItems || matchBank;
    });
  }, [transactions, debouncedSearch]);

  // Financial Dashboard Calculation
  const stats = useMemo((): DashboardStats => {
    let totalOmset = 0;
    let totalItems = 0;
    
    filteredTransactions.forEach(tx => {
      // 1. TOTAL OMSET = Sum of (JUMLAH - J.O)
      // JUMLAH is (items subtotal + shippingCost + kodeUnik)
      // J.O is shippingCost
      // Formula simplifies to: Items Subtotal + KodeUnik
      const itemsSubtotal = tx.items.reduce((sum, item) => sum + (item.total !== undefined ? item.total : (item.qty * item.price)), 0);
      const omsetForTx = itemsSubtotal + (tx.kodeUnik || 0);
      totalOmset += omsetForTx;
      
      // 2. TOTAL BARANG (Excluding non-physical items like Expeditions and Fees)
      totalItems += tx.items.reduce((sum, item) => {
        const itemNameUpper = item.itemName.toUpperCase();
        const isExcluded = EXCLUSION_KEYWORDS.some(kw => itemNameUpper.includes(kw));
        return isExcluded ? sum : sum + item.qty;
      }, 0);
    });
    
    return { totalOmset, totalTransactions: filteredTransactions.length, totalItems };
  }, [filteredTransactions]);

  const updateTransaction = useCallback((id: string, updated: Partial<Transaction>) => {
    setTransactions(prev => prev.map(t => t.id === id ? { ...t, ...updated } : t));
  }, []);

  const deleteTransaction = useCallback((id: string) => { 
    if (confirm("Hapus SELURUH transaksi ini?")) {
      setTransactions(prev => prev.filter(t => t.id !== id)); 
    }
  }, []);

  const clearAllData = () => {
    if (confirm("⚠️ PERINGATAN KERAS: Hapus SEMUA data transaksi secara permanen?")) {
      setTransactions([]);
    }
  };

  const handlePrint = () => window.print();

  const handleScan = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    setBatchInfo({ active: true, current: 0, total: files.length, errors: 0 });
    const fileArray = Array.from(files) as File[];

    const scanPromises = fileArray.map(async (file) => {
      try {
        const compressedBase64 = await compressImage(file);
        const data = await scanReceipt(compressedBase64);
        if (data && data.customerName) {
          const newTx: Transaction = {
            id: crypto.randomUUID(),
            customerName: data.customerName || 'CUSTOMER',
            date: data.date || '',
            expedition: data.expedition || 'J&T',
            shippingCost: data.shippingCost || 0,
            kodeUnik: data.kodeUnik || 0,
            briNominal: data.briNominal || 0,
            bcaNominal: data.bcaNominal || 0,
            items: (data.items || []).map((it: any) => ({
              id: crypto.randomUUID(), 
              itemName: it.itemName || 'ITEM', 
              qty: it.qty || 1, 
              price: it.price || 0, 
              date: it.date || '', 
              bri: 0, 
              bca: 0
            }))
          };
          setBatchInfo(prev => ({ ...prev, current: prev.current + 1 }));
          return newTx;
        }
      } catch (err) {
        setBatchInfo(prev => ({ ...prev, current: prev.current + 1, errors: prev.errors + 1 }));
      }
      return null;
    });

    const results = await Promise.all(scanPromises);
    const validTxs = results.filter((tx): tx is Transaction => tx !== null);
    if (validTxs.length > 0) setTransactions(prev => [...validTxs, ...prev]);
    setTimeout(() => setBatchInfo(prev => ({ ...prev, active: false })), 4000);
    e.target.value = '';
  };

  return (
    <div className="min-h-screen bg-white text-black pb-20 font-inter">
      <style>{`
        @media print {
          @page { size: landscape; margin: 5mm; }
          header, .no-print, button, label, .search-container, .aks-col { display: none !important; }
          .print-full { width: 100% !important; margin: 0 !important; padding: 0 !important; box-shadow: none !important; }
          body { background: white !important; font-size: 8pt !important; }
          .print-title { display: block !important; text-align: center; font-weight: 800; font-size: 14pt; margin-bottom: 10mm; text-transform: uppercase; }
          table { width: 100% !important; border-collapse: collapse !important; border: 1px solid black !important; }
          th, td { border: 1px solid black !important; padding: 2px !important; }
          .card-summary { border: none !important; margin-bottom: 5mm; }
        }
        .print-title { display: none; }
      `}</style>

      {/* OCR Processing Indicator */}
      {batchInfo.active && (
        <div className="fixed bottom-6 right-6 z-50 bg-white border border-black rounded shadow-2xl p-4 min-w-[320px] animate-in slide-in-from-right no-print">
          <div className="flex items-center justify-between mb-2">
            <h3 className="text-[10px] font-black uppercase tracking-widest flex items-center gap-2">
              {batchInfo.current < batchInfo.total ? <Loader2 className="w-3 h-3 animate-spin" /> : <CheckCircle className="w-3 h-3 text-green-600" />}
              {batchInfo.current < batchInfo.total ? `PROSES SCAN (${batchInfo.current}/${batchInfo.total})` : 'SELESAI'}
            </h3>
            {batchInfo.errors > 0 && <span className="text-[9px] font-bold text-red-600">ERROR: {batchInfo.errors}</span>}
          </div>
          <div className="w-full bg-slate-100 h-2 rounded-full overflow-hidden">
            <div className="bg-black h-full transition-all duration-300" style={{ width: `${(batchInfo.current / batchInfo.total) * 100}%` }} />
          </div>
        </div>
      )}

      <header className="bg-white border-b border-slate-200 sticky top-0 z-40 px-4 py-3 no-print">
        <div className="max-w-[1600px] mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="bg-black text-white px-2 py-1 rounded font-black text-sm tracking-tighter">RAP</div>
            <h1 className="text-base font-black uppercase tracking-tight">Rekapan Admin Pro</h1>
          </div>
          <div className="flex items-center gap-2 search-container">
            <div className="relative">
              <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400 w-3.5 h-3.5" />
              <input 
                type="text" 
                placeholder="Cari Nama, Bank, Expedition..." 
                className="pl-9 pr-4 py-1.5 bg-slate-50 border border-slate-200 rounded text-[12px] w-72 outline-none font-medium focus:ring-1 focus:ring-black focus:border-black"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
              />
            </div>
            <button onClick={handlePrint} className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 rounded text-[11px] font-bold hover:bg-black hover:text-white transition-all"><Printer className="w-3.5 h-3.5" /> PRINT</button>
            <button onClick={() => exportToExcel(filteredTransactions)} className="flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 rounded text-[11px] font-bold hover:bg-black hover:text-white transition-all"><Download className="w-3.5 h-3.5" /> EXCEL</button>
          </div>
        </div>
      </header>

      <main className="max-w-[1600px] mx-auto px-4 mt-8 print-full">
        <div className="print-title">Laporan Penjualan (Sales Recap Report)</div>
        
        {/* Statistics Dashboard */}
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-8">
          <div className="bg-white p-4 rounded border border-slate-200 shadow-sm card-summary">
            <p className="text-slate-400 text-[10px] font-bold uppercase tracking-widest mb-1">Total Omset (Filtered)</p>
            <p className="text-2xl font-black">{formatRupiah(stats.totalOmset)}</p>
            <p className="text-[9px] text-slate-400 mt-1 italic">*Formula: Jumlah - J.O (Ongkir)</p>
          </div>
          <div className="bg-white p-4 rounded border border-slate-200 shadow-sm card-summary">
            <p className="text-slate-400 text-[10px] font-bold uppercase tracking-widest mb-1">Transaksi</p>
            <p className="text-2xl font-black">{stats.totalTransactions}</p>
          </div>
          <div className="bg-white p-4 rounded border border-slate-200 shadow-sm card-summary">
            <p className="text-slate-400 text-[10px] font-bold uppercase tracking-widest mb-1">Total Barang (Physical)</p>
            <p className="text-2xl font-black">{stats.totalItems}</p>
            <p className="text-[9px] text-slate-400 mt-1 italic">*Excl. Expeditions & KU</p>
          </div>
        </div>

        <div className="flex items-center justify-between mb-3 no-print">
          <h2 className="text-[11px] font-bold text-slate-400 uppercase tracking-widest">Detail Rekapan Data</h2>
          <div className="flex gap-2">
            <label className="cursor-pointer flex items-center gap-1.5 px-4 py-2 bg-black text-white rounded text-[11px] font-bold hover:opacity-90 transition-all shadow-md">
              <Scan className="w-3.5 h-3.5" /> SCAN NOTA
              <input type="file" accept="image/*" multiple className="hidden" onChange={handleScan} />
            </label>
            <button onClick={() => setIsModalOpen(true)} className="flex items-center gap-1.5 px-4 py-2 border-2 border-black text-black rounded text-[11px] font-bold hover:bg-black hover:text-white transition-all shadow-md"><Plus className="w-3.5 h-3.5" /> INPUT MANUAL</button>
          </div>
        </div>

        {/* Master Data Table */}
        <div className="bg-white border border-slate-200 rounded shadow-sm overflow-hidden mb-12 print:border-black">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse table-fixed text-[11px]">
              <thead className="bg-slate-50 border-b border-slate-200 text-black">
                <tr className="font-bold uppercase text-[9px] h-10 text-center">
                  <th className="w-[3%] border-r border-slate-200 p-1">NO</th>
                  <th className="w-[12%] border-r border-slate-200 p-1 text-left">NAMA</th>
                  <th className="w-[15%] border-r border-slate-200 p-1 text-left">NAMA BARANG</th>
                  <th className="w-[4%] border-r border-slate-200 p-1">QTY</th>
                  <th className="w-[8%] border-r border-slate-200 p-1 text-right">HARGA</th>
                  <th className="w-[8%] border-r border-slate-200 p-1 text-right">TOTAL</th>
                  <th className="w-[9%] border-r border-slate-200 p-1 text-right">JUMLAH</th>
                  <th className="w-[6%] border-r border-slate-200 p-1 text-left">EXP</th>
                  <th className="w-[8%] border-r border-slate-200 p-1 text-right">J.O</th>
                  <th className="w-[3%] border-r border-slate-200 p-1">JML</th>
                  <th className="w-[7%] border-r border-slate-200 p-1">TANGGAL</th>
                  <th className="w-[11%] border-r border-slate-200 p-1 text-right">BRI</th>
                  <th className="w-[11%] border-r border-slate-200 p-1 text-right">BCA</th>
                  <th className="w-[3%] p-1 text-center aks-col no-print">AKS</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredTransactions.length === 0 ? (
                  <tr><td colSpan={14} className="p-16 text-center text-slate-400 font-medium italic">Tidak ada data transaksi. Silahkan Scan Nota atau Input Manual.</td></tr>
                ) : (
                  filteredTransactions.map((tx, idx) => (
                    <TransactionRows key={tx.id} transaction={tx} index={idx} onDelete={() => deleteTransaction(tx.id)} onUpdate={updateTransaction} />
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {transactions.length > 0 && (
          <div className="flex justify-center pt-8 pb-12 no-print">
            <button onClick={clearAllData} className="flex items-center gap-2 px-8 py-2.5 border border-red-200 text-red-600 rounded text-[11px] font-black uppercase tracking-widest hover:bg-red-50 transition-all"><Trash className="w-3.5 h-3.5" /> HAPUS SEMUA DATA TRANSAKSI</button>
          </div>
        )}
      </main>

      {isModalOpen && (
        <ManualInputModal onClose={() => setIsModalOpen(false)} onSave={(tx) => { setTransactions(prev => [tx, ...prev]); setIsModalOpen(false); }} />
      )}
    </div>
  );
};

// --- Transaction Data Component ---

const TransactionRows: React.FC<{ 
  transaction: Transaction; 
  index: number; 
  onDelete: () => void;
  onUpdate: (id: string, updated: Partial<Transaction>) => void;
}> = React.memo(({ transaction, index, onDelete, onUpdate }) => {
  // Physical items count logic
  const totalPhysicalQty = useMemo(() => {
    return transaction.items.reduce((sum, item) => {
      const itemNameUpper = item.itemName.toUpperCase();
      const isExcluded = EXCLUSION_KEYWORDS.some(kw => itemNameUpper.includes(kw));
      return isExcluded ? sum : sum + item.qty;
    }, 0);
  }, [transaction.items]);

  const subtotalValue = useMemo(() => transaction.items.reduce((sum, i) => sum + (i.total !== undefined ? i.total : (i.qty * i.price)), 0), [transaction.items]);
  const grandTotal = subtotalValue + transaction.shippingCost + (transaction.kodeUnik || 0);

  const totalBri = useMemo(() => transaction.items.reduce((sum, i) => sum + (i.bri || 0), 0) + (transaction.briNominal || 0), [transaction.items, transaction.briNominal]);
  const totalBca = useMemo(() => transaction.items.reduce((sum, i) => sum + (i.bca || 0), 0) + (transaction.bcaNominal || 0), [transaction.items, transaction.bcaNominal]);

  const displayRows = useMemo(() => [
    ...transaction.items.map(item => ({ ...item, isVirtual: false, type: 'item' })),
    { id: 'v-exp', itemName: transaction.expedition, qty: 1, price: transaction.shippingCost, date: transaction.date, bri: 0, bca: 0, isVirtual: true, type: 'exp' },
    { id: 'v-ku', itemName: 'KU', qty: 1, price: transaction.kodeUnik, date: transaction.date, bri: 0, bca: 0, isVirtual: true, type: 'ku' }
  ].filter(r => !r.isVirtual || (r.price !== 0)), [transaction]);

  const rowSpanCount = displayRows.length + 1;

  const updateItem = (itemId: string, field: keyof LineItem, val: string) => {
    const numeric = ['qty', 'price', 'total', 'bri', 'bca'].includes(field);
    const finalVal = numeric ? parseInt(val, 10) || 0 : val;
    const newItems = transaction.items.map(i => {
      if (i.id === itemId) {
        const updated = { ...i, [field]: finalVal };
        if (field === 'qty' || field === 'price') updated.total = updated.qty * updated.price;
        return updated;
      }
      return i;
    });
    onUpdate(transaction.id, { items: newItems });
  };

  return (
    <>
      {displayRows.map((dRow, dIdx) => {
        const isFirst = dIdx === 0;
        
        return (
          <tr key={dRow.id} className="group hover:bg-slate-50 h-8 text-black transition-colors">
            {isFirst && <td rowSpan={rowSpanCount} className="border-r border-slate-200 text-center align-top py-2 font-bold text-slate-300 bg-white">{index + 1}</td>}
            {isFirst && <td rowSpan={rowSpanCount} className="border-r border-slate-200 align-top py-2 bg-white">
              <GhostInput value={transaction.customerName} onUpdate={val => onUpdate(transaction.id, { customerName: val })} className="uppercase font-black text-slate-900" />
            </td>}
            <td className={`border-r border-slate-200 px-0 py-0 align-middle ${dRow.isVirtual ? 'italic text-slate-400 bg-slate-50' : ''}`}>
              <GhostInput value={dRow.itemName} disabled={dRow.isVirtual} onUpdate={val => !dRow.isVirtual && updateItem(dRow.id, 'itemName', val)} />
            </td>
            <td className="border-r border-slate-200 p-0 text-center"><GhostInput align="center" value={dRow.qty} disabled={dRow.isVirtual} onUpdate={val => !dRow.isVirtual && updateItem(dRow.id, 'qty', val)} /></td>
            <td className="border-r border-slate-200 p-0 text-right"><GhostInput align="right" value={dRow.price} isCurrency disabled={dRow.isVirtual} onUpdate={val => !dRow.isVirtual && updateItem(dRow.id, 'price', val)} /></td>
            <td className="border-r border-slate-200 p-0 text-right font-bold text-slate-400"><GhostInput align="right" value={dRow.isVirtual ? dRow.price : (dRow.total || (dRow.qty * dRow.price))} isCurrency onUpdate={val => {
              if (!dRow.isVirtual) updateItem(dRow.id, 'total', val);
              else if (dRow.type === 'exp') onUpdate(transaction.id, { shippingCost: parseInt(val, 10) || 0 });
              else if (dRow.type === 'ku') onUpdate(transaction.id, { kodeUnik: parseInt(val, 10) || 0 });
            }} /></td>
            {isFirst && <td rowSpan={rowSpanCount} className="border-r border-slate-200 text-right align-top py-2 font-black bg-white px-2 text-slate-900">{grandTotal.toLocaleString('id-ID')}</td>}
            {isFirst && <td rowSpan={rowSpanCount} className="border-r border-slate-200 align-top py-2 bg-white"><GhostInput value={transaction.expedition} onUpdate={val => onUpdate(transaction.id, { expedition: val })} className="font-bold text-slate-500 uppercase" align="center" /></td>}
            {isFirst && <td rowSpan={rowSpanCount} className="border-r border-slate-200 align-top py-2 bg-white px-2 font-bold"><GhostInput value={transaction.shippingCost} isCurrency onUpdate={val => onUpdate(transaction.id, { shippingCost: parseInt(val, 10) || 0 })} align="right" /></td>}
            {isFirst && <td rowSpan={rowSpanCount} className="border-r border-slate-200 text-center align-top py-2 font-black bg-white text-slate-900">{totalPhysicalQty}</td>}
            <td className="border-r border-slate-200 p-0 text-center align-middle">
              <input type="date" value={dRow.date || transaction.date} onChange={e => !dRow.isVirtual && updateItem(dRow.id, 'date', e.target.value)} className="w-full bg-transparent p-0 text-[10px] text-center outline-none border-none appearance-none text-black" />
            </td>
            <td className={`border-r border-slate-200 p-0 align-middle ${dRow.isVirtual ? 'bg-slate-50' : 'bg-white'}`}>
              {!dRow.isVirtual && <GhostInput value={dRow.bri || 0} isCurrency align="right" onUpdate={val => updateItem(dRow.id, 'bri', val)} />}
              {dRow.isVirtual && isFirst && <GhostInput value={transaction.briNominal} isCurrency align="right" className="pt-2 font-bold" onUpdate={val => onUpdate(transaction.id, { briNominal: parseInt(val, 10) || 0 })} />}
            </td>
            <td className={`border-r border-slate-200 p-0 align-middle ${dRow.isVirtual ? 'bg-slate-50' : 'bg-white'}`}>
              {!dRow.isVirtual && <GhostInput value={dRow.bca || 0} isCurrency align="right" onUpdate={val => updateItem(dRow.id, 'bca', val)} />}
              {dRow.isVirtual && isFirst && <GhostInput value={transaction.bcaNominal} isCurrency align="right" className="pt-2 font-bold" onUpdate={val => onUpdate(transaction.id, { bcaNominal: parseInt(val, 10) || 0 })} />}
            </td>
            <td className="p-1 text-center align-middle aks-col no-print">
              {isFirst && <button onClick={onDelete} className="text-slate-200 hover:text-red-500 transition-colors p-1"><Trash2 size={13}/></button>}
              {!dRow.isVirtual && <button onClick={() => updateItem(dRow.id, 'qty', '0')} className="text-slate-100 hover:text-slate-400 mt-1 p-1"><X size={11}/></button>}
            </td>
          </tr>
        );
      })}
      <tr className="bg-slate-100 h-8 border-b border-black font-black text-black">
        <td className="border-r border-slate-200 text-center text-[9px] uppercase italic text-slate-500">TTL</td> 
        <td className="border-r border-slate-200 text-center">{totalPhysicalQty}</td> 
        <td className="border-r border-slate-200"></td> 
        <td className="border-r border-slate-200 text-right px-2">{subtotalValue.toLocaleString('id-ID')}</td> 
        <td className="border-r border-slate-200"></td> 
        <td className="border-r border-slate-200 text-right px-2">{totalBri.toLocaleString('id-ID')}</td> 
        <td className="border-r border-slate-200 text-right px-2">{totalBca.toLocaleString('id-ID')}</td> 
        <td className="p-0 aks-col no-print"></td> 
      </tr>
    </>
  );
});

// --- Modal for Manual Input ---

const ManualInputModal: React.FC<{ onClose: () => void; onSave: (tx: Transaction) => void }> = ({ onClose, onSave }) => {
  const [customerName, setCustomerName] = useState('');
  const [date, setDate] = useState(new Date().toISOString().split('T')[0]);
  const [items, setItems] = useState<LineItem[]>([{ id: crypto.randomUUID(), itemName: '', qty: 1, price: 0, date: '', bri: 0, bca: 0 }]);

  const handleSave = () => {
    if (!customerName) return alert("Nama customer wajib diisi.");
    onSave({
      id: crypto.randomUUID(),
      customerName,
      date,
      expedition: 'J&T',
      shippingCost: 0,
      kodeUnik: 0,
      briNominal: 0,
      bcaNominal: 0,
      items: items.filter(i => i.itemName)
    });
  };

  return (
    <div className="fixed inset-0 bg-black/70 backdrop-blur-md z-50 flex items-center justify-center p-4 no-print">
      <div className="bg-white rounded-lg shadow-2xl w-full max-w-2xl border border-slate-200 flex flex-col overflow-hidden max-h-[90vh]">
        <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between bg-slate-50">
          <h2 className="text-[12px] font-black uppercase tracking-widest text-slate-800">Input Manual Transaksi</h2>
          <button onClick={onClose} className="p-1.5 hover:bg-slate-200 rounded-full transition-colors"><X className="w-4 h-4 text-slate-500"/></button>
        </div>
        <div className="p-6 overflow-y-auto space-y-6">
          <div className="grid grid-cols-2 gap-6">
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Nama Customer</label>
              <input 
                className="w-full px-3 py-2 border border-slate-200 rounded text-[12px] font-bold outline-none focus:border-black focus:ring-1 focus:ring-black" 
                value={customerName} 
                onChange={e => setCustomerName(e.target.value)} 
                placeholder="CONTOH: BUDI SUDARSONO"
              />
            </div>
            <div className="space-y-1.5">
              <label className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Tanggal Header</label>
              <input type="date" className="w-full px-3 py-2 border border-slate-200 rounded text-[12px] font-bold outline-none" value={date} onChange={e => setDate(e.target.value)} />
            </div>
          </div>
          <div className="pt-6 border-t border-slate-100 space-y-3">
            <div className="flex justify-between items-center">
              <span className="text-[10px] font-black text-slate-400 uppercase tracking-wider">Item / Barang</span>
              <button onClick={() => setItems([...items, { id: crypto.randomUUID(), itemName: '', qty: 1, price: 0, date: '', bri: 0, bca: 0 }])} className="text-[10px] font-black text-black border-b border-black pb-0.5 hover:opacity-60">+ TAMBAH BARIS</button>
            </div>
            <div className="space-y-2">
              {items.map((item, idx) => (
                <div key={item.id} className="flex gap-3 items-center bg-slate-50 p-3 rounded-md border border-slate-100">
                  <span className="text-slate-300 font-black text-[10px]">{idx+1}</span>
                  <input placeholder="Nama Barang" className="flex-1 px-3 py-1.5 border border-slate-200 rounded text-[11px] outline-none font-medium" value={item.itemName} onChange={e => setItems(items.map(i => i.id === item.id ? {...i, itemName: e.target.value} : i))} />
                  <input type="number" placeholder="Qty" className="w-16 px-2 py-1.5 border border-slate-200 rounded text-[11px] text-center font-bold" value={item.qty} onChange={e => setItems(items.map(i => i.id === item.id ? {...i, qty: Number(e.target.value)} : i))} />
                  <input type="number" placeholder="Harga" className="w-32 px-3 py-1.5 border border-slate-200 rounded text-[11px] text-right font-black" value={item.price} onChange={e => setItems(items.map(i => i.id === item.id ? {...i, price: Number(e.target.value)} : i))} />
                  {items.length > 1 && <button onClick={() => setItems(items.filter(i => i.id !== item.id))} className="text-slate-300 hover:text-red-500"><Trash2 size={14}/></button>}
                </div>
              ))}
            </div>
          </div>
        </div>
        <div className="p-5 border-t border-slate-100 bg-slate-50 flex justify-end gap-3">
          <button onClick={onClose} className="text-[11px] font-bold uppercase text-slate-400 hover:text-slate-600">Batal</button>
          <button onClick={handleSave} className="bg-black text-white px-8 py-2.5 rounded text-[11px] font-black uppercase tracking-widest shadow-lg hover:opacity-90">Simpan Transaksi</button>
        </div>
      </div>
    </div>
  );
};

export default App;
