// Leitura do Excel dos imóveis: à parte, para o SheetJS só se carregar quando alguém importa um ficheiro.
import * as XLSX from "xlsx";
export function readWorkbookRows(buffer) {
  const wb = XLSX.read(buffer, { type: "array" });
  return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { defval: "" });
}
