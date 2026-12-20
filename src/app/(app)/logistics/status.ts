import type { Shipment } from "@/lib/types";

export const SHIPMENT_STATUS: Record<Shipment["status"], [string, "neutral" | "blue" | "orange" | "green"]> = {
  draft: ["Planning", "neutral"],
  in_transit: ["In transit", "blue"],
  arrived: ["Arrived · cost not final", "orange"],
  finalised: ["Cost finalised", "green"],
};

