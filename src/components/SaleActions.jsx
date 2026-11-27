export default function SaleActions({ sale, onMarkPaid, onPrintBill }) {
  return (
    <>
      {sale.isDue && (
        <button type="button" className="btn btn-green btn-sm" onClick={() => onMarkPaid(sale.id)}>Mark Paid</button>
      )}
      <button type="button" className="btn btn-ghost btn-sm" onClick={() => onPrintBill(sale.id)}>Print Bill</button>
    </>
  );
}
