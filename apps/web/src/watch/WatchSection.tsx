import { useState } from "react";
import { Badge, Button, Collapse, Group, Paper, Stack, Table, Text } from "@mantine/core";
import { IconCheck, IconChevronDown, IconChevronRight, IconRefresh, IconTableExport, IconTrash } from "@tabler/icons-react";
import { useI18n, type MsgKey } from "../i18n";
import { useGurs } from "../gurs/instance";
import { ValuesContext, valuesInstance } from "../values";
import { useContext } from "react";
import { browserDownload } from "../ezk/ExportControl";
import { changesTable, type Change } from "./gursRows";
import { checkWatch } from "./check";
import { useWatches } from "./instance";
import type { Watch } from "./store";
import { copyDate, fmtDate } from "./useCopyDate";
import { safeName } from "./GursDataActions";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

function ChangeList({ changes }: { changes: Change[] }) {
  const { t, lang } = useI18n();
  const nf = new Intl.NumberFormat(lang === "sl" ? "sl-SI" : "en-GB", { maximumFractionDigits: 1 });
  const v = (x: string | number | null) => (x == null || x === "" ? "–" : typeof x === "number" ? nf.format(x) : x);
  return (
    <Table fz="xs" verticalSpacing={3} data-testid="watch-changes">
      <Table.Tbody>
        {changes.map((c) => c.fields.length ? c.fields.map((f, i) => (
          <Table.Tr key={c.key + f.field}>
            <Table.Td w="30%">{i === 0 ? c.key : ""}</Table.Td>
            <Table.Td>{t(`watchField${f.field}` as MsgKey)}</Table.Td>
            <Table.Td>{v(f.before)} → <b>{v(f.after)}</b></Table.Td>
          </Table.Tr>
        )) : (
          <Table.Tr key={c.key}>
            <Table.Td w="30%">{c.key}</Table.Td>
            <Table.Td colSpan={2}><Badge size="xs" variant="light" color={c.type === "added" ? "teal" : "red"}>{t(c.type === "added" ? "watchAdded" : "watchRemoved")}</Badge></Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

function WatchCard({ w }: { w: Watch }) {
  const { t, lang } = useI18n();
  const gurs = useGurs();
  const valuesCtx = useContext(ValuesContext);
  const { store } = useWatches();
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const changes = w.check?.changes ?? [];
  const parts = w.rows.filter((r) => r.kind === "part").length;
  const parcels = w.rows.length - parts;
  const check = async () => {
    setBusy(true);
    try {
      const kos = new Map((await gurs.listKos().catch(() => [])).map((k) => [k.id, k.name]));
      await checkWatch(store, gurs, w, { kos, values: (ko) => (valuesCtx ?? valuesInstance()).get(ko), snapshot: copyDate() });
    } finally { setBusy(false); }
  };
  const exportChanges = async () => {
    const ex = await import("../export");
    browserDownload(`${safeName(w.name)}_spremembe_GURS_${w.check!.snapshot}.xlsx`, await ex.toXlsx([{ name: "Spremembe", table: changesTable(changes, w.check!.rows, w.rows) }]), XLSX);
  };
  return (
    <Paper withBorder radius="md" p="xs" data-testid="watch-card">
      <Group justify="space-between" wrap="nowrap" gap={6} align="flex-start">
        <div style={{ minWidth: 0 }}>
          <Text size="sm" fw={600}>{w.name}</Text>
          <Text size="xs" c="dimmed">
            {parts ? `${parts} ${t("managerParts")}` : ""}{parts && parcels ? " · " : ""}{parcels ? `${parcels} ${t("gursParcelRows").toLowerCase()}` : ""}
            {" · "}{t("watchSaved")} {fmtDate(w.snapshot, lang)}{w.check ? ` · ${t("watchChecked")} ${fmtDate(w.check.snapshot, lang)}` : ""}
          </Text>
        </div>
        {busy ? <Badge variant="light" color="gray">{t("watchChecking")}</Badge>
          : !w.check ? <Text size="xs" c="dimmed" ta="right" maw={140}>{t("watchNotChecked")}</Text>
          : changes.length ? <Badge color="orange" data-testid="watch-status">{t("watchChanges")}: {changes.length}</Badge>
          : <Badge variant="light" color="teal" data-testid="watch-status">{t("watchNoChanges")}</Badge>}
      </Group>
      {changes.length > 0 && (
        <>
          <Button size="compact-xs" variant="subtle" px={4} mt={4} leftSection={open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />} onClick={() => setOpen((o) => !o)}>{t("watchShow")}</Button>
          <Collapse in={open}><ChangeList changes={changes} /></Collapse>
        </>
      )}
      <Group gap={6} mt={6}>
        <Button size="compact-xs" variant="default" leftSection={<IconRefresh size={12} />} loading={busy} onClick={() => void check()}>{t("watchCheckNow")}</Button>
        {changes.length > 0 && <Button size="compact-xs" variant="default" leftSection={<IconTableExport size={12} />} onClick={() => void exportChanges()}>{t("watchExportChanges")}</Button>}
        {changes.length > 0 && <Button size="compact-xs" variant="light" color="teal" leftSection={<IconCheck size={12} />} onClick={() => void store.accept(w.id!)}>{t("watchAccept")}</Button>}
        <Button size="compact-xs" variant="subtle" color="red" leftSection={<IconTrash size={12} />} onClick={() => void store.remove(w.id!)}>{t("watchRemove")}</Button>
      </Group>
    </Paper>
  );
}

export function WatchSection() {
  const { t } = useI18n();
  const { watches } = useWatches();
  return watches.length
    ? <Stack gap={6} data-testid="watch-list">{watches.map((w) => <WatchCard key={w.id} w={w} />)}</Stack>
    : <Text size="sm" c="dimmed">{t("watchEmpty")}</Text>;
}
