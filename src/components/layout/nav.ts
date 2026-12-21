import {
  BarChart3, Boxes, Building2, CreditCard, FileSpreadsheet, FileText, LayoutDashboard, Package, Settings, ShoppingCart, Truck, Users, UserCog,
} from "lucide-react";

export const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/orders", label: "Client Orders", icon: ShoppingCart },
  { href: "/purchases", label: "Purchase Tracker", icon: Package },
  { href: "/logistics", label: "Logistics", icon: Truck },
  { href: "/invoices", label: "Sales & Invoices", icon: FileText },
  { href: "/payments", label: "Payments", icon: CreditCard },
  { href: "/analytics", label: "Profit & Analytics", icon: BarChart3 },
  { href: "/reports", label: "Reports & Export", icon: FileSpreadsheet },
  { href: "/products", label: "Products", icon: Boxes },
  { href: "/suppliers", label: "Suppliers", icon: Building2 },
  { href: "/clients", label: "Clients", icon: Users },
  { href: "/users", label: "User Management", icon: UserCog, ownerOnly: true },
  { href: "/settings", label: "Settings", icon: Settings, ownerOnly: true },
] as const;

/** The four most-used sections shown in the phone's bottom bar; the rest sit behind "More". */
export const MOBILE_PRIMARY = ["/dashboard", "/orders", "/invoices", "/payments"];
