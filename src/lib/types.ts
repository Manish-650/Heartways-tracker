import type { Marketplace } from "./utils";
import type { OrderStatus } from "./finance/status";

export type Role = "owner" | "staff";

export interface Profile {
  id: string;
  email: string | null;
  full_name: string | null;
  role: Role;
  permissions: Record<string, boolean>;
  active: boolean;
  created_at: string;
}

export interface Client {
  id: string;
  code: string;
  company_name: string;
  contact_person: string | null;
  email: string | null;
  phone: string | null;
  billing_address: string | null;
  shipping_address: string | null;
  city: string | null;
  state: string | null;
  state_code: string | null;
  pincode: string | null;
  country: string;
  gstin: string | null;
  payment_terms: string | null;
  payment_terms_days: number | null;
  invoice_series: string;
  notes: string | null;
  archived_at: string | null;
  created_at: string;
}

export interface Supplier {
  id: string;
  name: string;
  marketplace: Marketplace;
  country: string | null;
  website: string | null;
  contact_name: string | null;
  email: string | null;
  phone: string | null;
  notes: string | null;
  archived_at: string | null;
}

export interface Order {
  id: string;
  order_no: string;
  client_id: string;
  order_date: string;
  expected_delivery_date: string | null;
  status: OrderStatus;
  status_overridden: boolean;
  quotation_confirmed: boolean;
  costs_not_entered?: boolean;
  notes: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  created_at: string;
}

export interface OrderItem {
  id: string;
  order_id: string;
  product_id: string | null;
  line_no: number;
  product_name: string;
  product_url: string | null;
  image_url: string | null;
  description: string | null;
  marketplace: Marketplace | null;
  hsn_code: string | null;
  uom: string;
  quantity: string;
  unit_price_inr: string;
  unit_weight_kg: string | null;
  expected_delivery_date: string | null;
  delivered_qty: string;
  no_logistics?: boolean;
  notes: string | null;
}

export interface Purchase {
  id: string;
  order_item_id: string;
  supplier_id: string | null;
  supplier_name: string;
  marketplace: Marketplace;
  purchase_url: string | null;
  purchase_date: string;
  quantity: string;
  unit_price: string;
  currency: "INR" | "USD";
  exchange_rate: string;
  rate_source: string;
  rate_date: string | null;
  amount_original: string;
  amount_inr_computed: string;
  amount_inr_actual: string | null;
  expected_delivery_date: string | null;
  received_date: string | null;
  status: "ordered" | "received" | "cancelled";
  notes: string | null;
}

export interface ShipmentItem {
  shipment_id: string;
  order_item_id: string;
  quantity: string;
  unit_weight_kg: string | null;
  allocated_cost_inr: string | null;
}

export interface Shipment {
  id: string;
  shipment_no: string;
  provider: string;
  total_cost_inr: string;
  tracking_no: string | null;
  shipment_date: string | null;
  expected_arrival_date: string | null;
  actual_arrival_date: string | null;
  status: "draft" | "in_transit" | "arrived" | "finalised";
  notes: string | null;
  finalised_at?: string | null;
  delivered_at?: string | null;
}

export interface CompanySettings {
  company_name: string;
  address: string;
  city: string;
  state: string;
  state_code: string;
  pincode: string;
  gstin: string;
  pan: string;
  phone: string;
  email: string;
  logo_url: string | null;
  signature_url: string | null;
  bank_name: string;
  bank_account_name: string;
  bank_account_no: string;
  bank_ifsc: string;
  bank_branch: string;
  payable_at: string;
  default_gst_rate: string;
  fy_start_month: number;
  invoice_number_pattern: string;
  invoice_seq_padding: number;
  invoice_number_reset_yearly: boolean;
  invoice_terms: string;
  default_payment_terms: string;
  default_payment_days: number;
  default_transport_mode: string;
  exchange_rate_provider: string;
  rounding_mode: string;
  default_order_status: OrderStatus;
  notify_overdue: boolean;
}
