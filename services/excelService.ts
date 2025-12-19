
import ExcelJS from 'exceljs';
import { Transaction } from '../types';

/**
 * Exports transaction data to an Excel file with a professional "Hybrid Merge" layout.
 * Columns NO, NAMA, JUMLAH, EXP, J.O, JML are merged for each transaction block.
 * Columns NAMA BARANG, QTY, HARGA, TOTAL, TANGGAL, BRI, BCA are un-merged to show details.
 */
export const exportToExcel = async (transactions: Transaction[]) => {
  const workbook = new ExcelJS.Workbook();
  const worksheet = workbook.addWorksheet('Rekapan Sales');

  // 1. Define Columns (Total 13 Columns: A to M)
  worksheet.columns = [
    { header: 'NO', key: 'no', width: 5 },              // A
    { header: 'NAMA', key: 'customer', width: 22 },      // B
    { header: 'NAMA BARANG', key: 'item_name', width: 28 }, // C
    { header: 'QTY', key: 'qty', width: 6 },            // D
    { header: 'HARGA', key: 'price', width: 14 },       // E
    { header: 'TOTAL', key: 'total', width: 14 },       // F
    { header: 'JUMLAH', key: 'grand_total', width: 16 }, // G
    { header: 'EXP', key: 'expedition', width: 12 },    // H
    { header: 'J.O', key: 'shipping', width: 14 },      // I
    { header: 'JML', key: 'total_qty', width: 7 },      // J
    { header: 'TANGGAL', key: 'date', width: 14 },      // K
    { header: 'BRI', key: 'bri', width: 15 },           // L
    { header: 'BCA', key: 'bca', width: 15 },           // M
  ];

  // 2. Format Header Row
  const headerRow = worksheet.getRow(1);
  headerRow.font = { bold: true, name: 'Arial', size: 9 };
  headerRow.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  headerRow.height = 25;
  headerRow.fill = {
    type: 'pattern',
    pattern: 'solid',
    fgColor: { argb: 'FFE0E0E0' }
  };
  headerRow.eachCell((cell) => {
    cell.border = {
      top: { style: 'thin' },
      left: { style: 'thin' },
      bottom: { style: 'thin' },
      right: { style: 'thin' }
    };
  });

  let overallTotal = 0;

  // 3. Populate Data per Transaction
  transactions.forEach((tx, txIdx) => {
    const startRowNumber = worksheet.lastRow ? worksheet.lastRow.number + 1 : 2;
    
    // Calculate Summary Values
    const totalQtyCount = tx.items.reduce((sum, item) => sum + item.qty, 0);
    const subtotalItemsValue = tx.items.reduce((sum, item) => sum + (item.qty * item.price), 0);
    const grandTotalValue = subtotalItemsValue + tx.shippingCost + (tx.kodeUnik || 0);
    
    // Sum transfers (including the header nominals for backward compatibility/adjustments)
    const totalBriValue = tx.items.reduce((sum, item) => sum + (item.bri || 0), 0) + (tx.briNominal || 0);
    const totalBcaValue = tx.items.reduce((sum, item) => sum + (item.bca || 0), 0) + (tx.bcaNominal || 0);
    
    overallTotal += grandTotalValue;

    // Prepare all rows to display in the block
    const dataRows = [
      ...tx.items.map(item => ({
        name: item.itemName,
        qty: item.qty,
        price: item.price,
        total: item.qty * item.price,
        date: item.date || tx.date,
        bri: item.bri || 0,
        bca: item.bca || 0,
        isVirtual: false
      })),
      { name: tx.expedition, qty: 1, price: tx.shippingCost, total: tx.shippingCost, date: tx.date, bri: 0, bca: 0, isVirtual: true },
      { name: 'KU', qty: 1, price: tx.kodeUnik, total: tx.kodeUnik, date: tx.date, bri: 0, bca: 0, isVirtual: true }
    ];

    // Filter out rows with zero values (e.g., zero KU or zero Shipping) to keep it clean
    const filteredRows = dataRows.filter(r => r.total !== 0 || !r.isVirtual);

    // Add Detail Rows
    filteredRows.forEach((dRow, dIdx) => {
      const isFirst = dIdx === 0;
      
      const row = worksheet.addRow({
        no: isFirst ? txIdx + 1 : '',
        customer: isFirst ? tx.customerName.toUpperCase() : '',
        item_name: dRow.name.toUpperCase(),
        qty: dRow.qty,
        price: dRow.price,
        total: dRow.total,
        grand_total: isFirst ? grandTotalValue : '',
        expedition: isFirst ? tx.expedition.toUpperCase() : '',
        shipping: isFirst ? tx.shippingCost : '',
        total_qty: isFirst ? totalQtyCount : '',
        date: dRow.date,
        // In the first row, we add the tx.nominal to the item.bri for correctness
        bri: dRow.bri + (isFirst ? (tx.briNominal || 0) : 0),
        bca: dRow.bca + (isFirst ? (tx.bcaNominal || 0) : 0)
      });

      // Default styling for detail rows
      row.eachCell((cell) => {
        cell.font = { name: 'Arial', size: 9 };
        cell.alignment = { vertical: 'top', horizontal: 'center', wrapText: true };
        cell.border = {
          top: { style: 'thin' },
          left: { style: 'thin' },
          bottom: { style: 'thin' },
          right: { style: 'thin' }
        };
      });

      // Number formatting for money and right alignment for amounts
      [5, 6, 7, 9, 12, 13].forEach(colIdx => {
        const cell = row.getCell(colIdx);
        cell.numFmt = '"Rp "#,##0';
        cell.alignment = { vertical: 'top', horizontal: 'right' };
      });
    });

    // 4. Add Summary Footer Row for this transaction block
    const summaryRow = worksheet.addRow({
      item_name: 'TOTAL TRANSAKSI',
      qty: totalQtyCount,
      total: subtotalItemsValue,
      grand_total: grandTotalValue,
      bri: totalBriValue,
      bca: totalBcaValue
    });

    const summaryRowNumber = summaryRow.number;

    summaryRow.eachCell((cell, colNumber) => {
      cell.font = { bold: true, name: 'Arial', size: 9 };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF9FAFB' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center' };
      cell.border = {
        top: { style: 'medium' },
        left: { style: 'thin' },
        bottom: { style: 'medium' },
        right: { style: 'thin' }
      };

      // Apply currency format and right align to money columns in summary
      if ([5, 6, 7, 9, 12, 13].includes(colNumber)) {
        cell.numFmt = '"Rp "#,##0';
        cell.alignment = { vertical: 'middle', horizontal: 'right' };
      }
    });

    // 5. Apply "Hybrid Merge" Logic
    // Merge vertically static columns: NO, NAMA, JUMLAH, EXP, J.O, JML
    // Columns: A(1), B(2), G(7), H(8), I(9), J(10)
    const columnsToMerge = [1, 2, 7, 8, 9, 10];
    columnsToMerge.forEach(colIndex => {
      worksheet.mergeCells(startRowNumber, colIndex, summaryRowNumber, colIndex);
      
      // Ensure merged cell is perfectly centered
      const mergedCell = worksheet.getRow(startRowNumber).getCell(colIndex);
      mergedCell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    });
  });

  // 6. Overall Grand Total Footer
  worksheet.addRow({}); // spacer
  const finalRow = worksheet.addRow({});
  finalRow.getCell(2).value = 'TOTAL KESELURUHAN (OMSET)';
  finalRow.getCell(7).value = overallTotal;
  finalRow.getCell(7).numFmt = '"Rp "#,##0';
  
  worksheet.mergeCells(finalRow.number, 2, finalRow.number, 6);
  
  finalRow.eachCell((cell) => {
    cell.font = { bold: true, name: 'Arial', size: 11 };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.fill = {
      type: 'pattern',
      pattern: 'solid',
      fgColor: { argb: 'FFFFFF00' } // Yellow
    };
    cell.border = {
      top: { style: 'medium' },
      left: { style: 'thin' },
      bottom: { style: 'medium' },
      right: { style: 'thin' }
    };
  });

  // Final alignment fix for Grand Total value
  finalRow.getCell(7).alignment = { vertical: 'middle', horizontal: 'right' };

  // 7. Write and Download
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  const url = window.URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = `Rekapan_Admin_${new Date().toISOString().split('T')[0]}.xlsx`;
  anchor.click();
  window.URL.revokeObjectURL(url);
};
