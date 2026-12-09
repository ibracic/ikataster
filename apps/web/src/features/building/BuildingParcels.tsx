import { useEffect, useState } from "react";
import { Badge, Group } from "@mantine/core";
import { useI18n } from "../../i18n";
import { useGurs } from "../../gurs/instance";
import type { Parcel } from "../../gurs";

/** Parcels the building stands on (from the copy). The building outline often covers them on the map,
 *  and the parcel may be in the land registry when the building and its parts are not. */
export function useBuildingParcels(koId: number, number: number): Parcel[] | null {
  const gurs = useGurs();
  const [parcels, setParcels] = useState<Parcel[] | null>(null);
  useEffect(() => {
    let live = true;
    setParcels(null);
    gurs.buildingParcels(koId, number).then((p) => { if (live) setParcels(p); }).catch(() => { if (live) setParcels([]); });
    return () => { live = false; };
  }, [gurs, koId, number]);
  return parcels;
}

/** Same look as "Stavbe na parceli" in the parcel panel: outline badges that open the parcel. */
export function BuildingParcelBadges({ parcels, koId, onOpen }: { parcels: Parcel[]; koId: number; onOpen?: (ko: number, n: string) => void }) {
  const { t } = useI18n();
  return <Group gap={4} data-testid="building-parcels">
    {parcels.map((p) => <Badge key={p.eid} component="button" type="button" onClick={() => onOpen?.(p.koId, p.number)}
      variant="outline" color="teal" style={{ cursor: "pointer" }} title={`${p.area} m²`}>
      {t("parcel")} {p.koId !== koId ? `${p.koId} ` : ""}{p.number}</Badge>)}
  </Group>;
}
