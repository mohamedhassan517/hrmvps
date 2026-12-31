import type { Unit } from "./sales";

export type TransType = "revenue" | "expense" | "salaries";

export type TransSource =
  | "manual"
  | "inventory_receipt"
  | "inventory_issue"
  | "cost"
  | "sale"
  | "installment"
  | "payroll";

export interface Transaction {
  id: string;
  date: string;
  type: TransType;
  description: string;
  amount: number;
  approved: boolean;
  source: TransSource;
  projectId?: string | null;
  createdBy?: string | null;
  createdAt?: string | null;
  receiptNo?: number | null;
}

export interface InventoryItem {
  id: string;
  name: string;
  updatedAt: string;
  quantity: number;
  unit: string;
  min: number;
  avgCost: number;
}

export interface Movement {
  id: string;
  itemId: string;
  kind: "in" | "out";
  qty: number;
  unitPrice: number;
  total: number;
  party: string;
  date: string;
}

export interface Project {
  id: string;
  name: string;
  location: string;
  floors: number;
  units: number;
  createdAt: string;
}

export type ProjectCostType =
  | "construction"
  | "operation"
  | "expense"
  | "other";

export interface ProjectCost {
  id: string;
  projectId: string;
  type: ProjectCostType;
  customTypeLabel?: string | null;
  amount: number;
  date: string;
  note: string;
}

export interface Installment {
  id: string;
  projectId: string;
  saleId: string;
  unitNo: string;
  buyer: string;
  amount: number;
  dueDate: string;
  paid: boolean;
  paidAt?: string | null;
  receiptId?: string | null;
}

export interface ProjectSale {
  id: string;
  projectId: string;
  unitNo: string;
  buyer: string;
  price: number;
  date: string;
  terms?: string | null;
  area?: string | null;
  paymentMethod?: string | null;
  downPayment?: number | null;
  customerId?: string | null;
  contractNo?: number | null;
  receiptId?: string | null;
}

export interface ProjectSnapshot {
  project: Project;
  costs: ProjectCost[];
  sales: ProjectSale[];
  installments: Installment[];
  units: Unit[];
}

export interface DueInstallment extends Installment {
  projectName: string;
}

export interface AccountingSnapshot {
  due: DueInstallment[];
  transactions: Transaction[];
  items: InventoryItem[];
  movements: Movement[];
  projects: Project[];
  costs: ProjectCost[];
  sales: ProjectSale[];
}

