export interface Customer {
  id: string;
  name: string;
  phone: string;
  nationalId: string;
  address: string;
  notes: string;
}

export interface CustomerSummary extends Customer {
  units: number;
  value: number;
  paid: number;
  overdue: number;
}

export type UnitStatus = "available" | "reserved" | "sold";

export interface Unit {
  id: string;
  unitNo: string;
  floor: number | null;
  area: number | null;
  price: number | null;
  notes: string;
  status: UnitStatus;
  customerId: string | null;
  customerName: string | null;
}

export interface CustomerHistory {
  customer: Customer;
  sales: {
    id: string; projectId: string; projectName: string; unitNo: string; date: string;
    price: number; paid: number; contractNo: number | null;
  }[];
  reservations: { projectId: string; projectName: string; unitNo: string }[];
  payments: { id: string; date: string; amount: number; description: string; receiptNo: number | null }[];
}

export type PayMethod = "cash" | "cheque" | "transfer";

export interface Settings {
  companyName: string;
  companyAddress: string;
  companyPhone: string;
  contractTerms: string;
}

export interface ContractData {
  settings: Settings;
  contractNo: number | null;
  date: string;
  project: { name: string; location: string };
  unit: { unitNo: string; floor: number | null; area: string | null };
  customer: Customer;
  price: number;
  downPayment: number | null;
  paymentMethod: string | null;
  terms: string | null;
  installments: { dueDate: string; amount: number }[];
}

export interface ReceiptData {
  settings: Settings;
  receiptNo: number | null;
  date: string;
  amount: number;
  payMethod: PayMethod;
  description: string;
  customerName: string | null;
  projectName: string | null;
  unitNo: string | null;
}

export interface CollectionRow {
  id: string;
  projectId: string;
  projectName: string;
  unitNo: string;
  buyer: string;
  phone: string;
  amount: number;
  dueDate: string;
  daysLate: number;
  lastNote: string | null;
  lastNoteDate: string | null;
}

export interface ProjectProfit {
  id: string;
  name: string;
  totalUnits: number;
  soldUnits: number;
  salesValue: number;
  collected: number;
  outstanding: number;
  cost: number;
  unsoldValue: number;
}
