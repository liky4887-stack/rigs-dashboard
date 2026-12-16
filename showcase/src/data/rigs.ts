/*
 * The 12 rigs. Placeholder standing data (status, type, location) — the
 * fields exist so the picker and the rig page render their real shape, and
 * every value is marked demo in the UI until it is wired to the live system
 * records in Supabase (see src/data/records.ts for the seam).
 */
export interface RigInfo {
  id: string;
  ar: string;
  en: string;
  status: "active" | "maintenance" | "standby";
  typeAr: string;
  typeEn: string;
  locationAr: string;
  locationEn: string;
}

const STATUS_CYCLE: readonly RigInfo["status"][] = ["active", "maintenance", "standby"];

export const RIGS: readonly RigInfo[] = Array.from({ length: 12 }, (_, i) => {
  const n = i + 1;
  return {
    id: `RD-${n}`,
    ar: `الحفارة ${n}`,
    en: `Rig ${n}`,
    status: STATUS_CYCLE[i % STATUS_CYCLE.length],
    typeAr: "حفارة برية",
    typeEn: "Land rig",
    locationAr: "الحقل — يُربط بالسجل",
    locationEn: "Field — from records",
  };
});

export const rigById = (id: string): RigInfo | undefined => RIGS.find((r) => r.id === id);
