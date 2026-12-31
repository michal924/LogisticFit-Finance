// ============================================================
//  Kwoty faktur zaliczkowych i rozliczeniowych z inFakt.
//
//  inFakt w net_price / tax_price / gross_price zwraca dla nich wartość CAŁEGO
//  zamówienia, a nie kwotę dokumentu. Zsumowane wprost zawyżają przychód
//  (2 zaliczki + rozliczenie = 3 × wartość zamówienia).
//
//  Kwota dokumentu:
//   - zaliczkowa (kind=advance): paid_price, czyli otrzymana zaliczka
//   - rozliczeniowa (kind=final): zamówienie minus wcześniejsze zaliczki (łańcuch parent_id)
//  Wszystkie wartości w groszach, tak jak w API.
// ============================================================

export interface InfaktAmounts { net: number; tax: number; gross: number }

export interface InfaktRaw {
  id?: number | string;
  parent_id?: number | string | null;
  kind?: string;
  net_price?: number;
  tax_price?: number;
  gross_price?: number;
  paid_price?: number;
  left_to_pay?: number;
}

const n = (v: unknown) => Number(v) || 0;

/** Zwraca kwoty dokumentów tylko dla faktur zaliczkowych i rozliczeniowych (klucz: id). */
export function advanceAmounts(raws: InfaktRaw[]): Map<string, InfaktAmounts> {
  const byId = new Map(raws.map(r => [String(r.id), r]));
  const out = new Map<string, InfaktAmounts>();

  // Kwota brutto → netto/VAT w proporcji zamówienia (przy jednej stawce VAT dokładnie)
  const split = (r: InfaktRaw, gross: number): InfaktAmounts => {
    const net = n(r.gross_price) ? Math.round(gross * n(r.net_price) / n(r.gross_price)) : gross;
    return { net, tax: gross - net, gross };
  };

  for (const r of raws) {
    if (r.kind !== 'advance' && r.kind !== 'final') continue;
    const total = n(r.gross_price);

    if (r.kind === 'advance') {
      const paid = n(r.paid_price);
      out.set(String(r.id), split(r, paid > 0 ? paid : total));
      continue;
    }

    // Rozliczeniowa: odejmij wszystkie zaliczki z łańcucha
    let advances = 0;
    let complete = true;
    const seen = new Set([String(r.id)]);
    let parentId = r.parent_id;
    while (parentId) {
      const key = String(parentId);
      const parent = byId.get(key);
      if (!parent || seen.has(key)) { complete = false; break; }
      seen.add(key);
      advances += n(parent.paid_price);
      parentId = parent.parent_id;
    }
    // Brak którejś zaliczki w danych → kwota do zapłaty z samego dokumentu
    const gross = complete ? total - advances : n(r.left_to_pay) + n(r.paid_price);
    out.set(String(r.id), split(r, Math.max(0, gross)));
  }
  return out;
}
