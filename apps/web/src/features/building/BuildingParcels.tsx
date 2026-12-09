import { useEffect, useState } from "react";
import { ActionIcon, Anchor, Group, Text, Tooltip } from "@mantine/core";
import { IconCheck, IconFilePlus } from "@tabler/icons-react";
import { useI18n } from "../../i18n";
import { useGurs } from "../../gurs/instance";
import { itemKey, type CartInput } from "../../cart/store";
import { useCart } from "../../cart/useCart";
import type { Parcel } from "../../gurs";

/** Parcels the building stands on (from the copy). The building's outline often covers them on the map,
 *  and the parcel may be in the land registry when the building and its parts are not. */
export function BuildingParcels({ koId, number, onOpen }: { koId: number; number: number; onOpen?: (ko: number, n: string) => void }) {
  const { t, lang } = useI18n();
  const gurs = useGurs();
  const { store, keys } = useCart();
  const [parcels, setParcels] = useState<Parcel[] | null>(null);
  useEffect(() => {
    let live = true;
    setParcels(null);
    gurs.buildingParcels(koId, number).then((p) => { if (live) setParcels(p); }).catch(() => { if (live) setParcels([]); });
    return () => { live = false; };
  }, [gurs, koId, number]);
  if (!parcels?.length) return null;
  const nf = new Intl.NumberFormat(lang === "sl" ? "sl-SI" : "en-GB");
  return <>
    <Text size="xs" c="dimmed" tt="uppercase" fw={700} mt="md" mb={4}>{t("buildingParcels")} ({parcels.length})</Text>
    <div data-testid="building-parcels">
      {parcels.map((p) => {
        const item: CartInput = { kind: "parcel", koId: p.koId, koName: p.koName, number: p.number, eid: p.eid, geometry: p.geometry };
        const inCart = keys.has(itemKey(item));
        const label = `${t("addParcelEzk")} ${p.number}`;
        return <Group key={p.eid} justify="space-between" wrap="nowrap" py={4} data-testid="building-parcel"
          style={{ borderBottom: "1px solid var(--mantine-color-default-border)" }}>
          <Group gap={8} wrap="nowrap">
            {onOpen
              ? <Anchor component="button" type="button" fw={600} size="sm" aria-label={`${t("openParcel")} ${p.number}`} onClick={() => onOpen(p.koId, p.number)}>{p.number}</Anchor>
              : <Text fw={600} size="sm">{p.number}</Text>}
            {p.koId !== koId && <Text size="xs" c="dimmed">k.o. {p.koId}</Text>}
            <Text size="xs" c="dimmed">{nf.format(p.area)} m²</Text>
          </Group>
          <Tooltip label={inCart ? t("inCart") : label}>
            <ActionIcon variant={inCart ? "subtle" : "light"} color="teal" disabled={inCart} aria-label={inCart ? `${t("inCart")} ${p.number}` : `${label} ${t("forEzk")}`}
              onClick={() => void store.add([item])}>
              {inCart ? <IconCheck size={16} /> : <IconFilePlus size={16} />}
            </ActionIcon>
          </Tooltip>
        </Group>;
      })}
    </div>
  </>;
}
