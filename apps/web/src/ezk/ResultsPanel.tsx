import {ExportControl} from "./ExportControl";
import { useMemo, useState } from "react";
import {
  Modal, ActionIcon, Alert, Badge, Button, Select, FileButton, Group, Loader, Paper, ScrollArea, Stack, Table, Text, TextInput, UnstyledButton,
} from "@mantine/core";
import { IconDownload, IconFileSpreadsheet, IconFileTypePdf, IconSearch, IconX } from "@tabler/icons-react";
import { useI18n, type MsgKey } from "../i18n";
import { useResults } from "./useResults";
import { useGurs } from "../gurs/instance";
import { buildingGroups, isBurdened, shortLabel, filterRecords, groupResults, propertyOptions, resultDays, type RecordScope, type ResultRecord } from "./results";
import { ResultRow } from "./ResultCard";
import { ResultsTable } from "./ResultsTable";
import { useMediaQuery } from "@mantine/hooks";
import { SegmentedControl } from "@mantine/core";
import { IconChevronDown as IconDown, IconChevronRight as IconRight } from "@tabler/icons-react";
import { RecheckButton } from "./RecheckButton";

interface Props {
  onOpenProperty?: (r: ResultRecord) => void;
  /** Injected in tests; defaults to a browser download. */
  download?: (fileName: string, bytes: Uint8Array, mime: string) => void;
}



const VIEW_KEY = "ikataster.resultsView";

export function ResultsPanel({ onOpenProperty, download }: Props) {
  const { t } = useI18n();
  const { store, records } = useResults();
  const [filter, setFilter] = useState("");
  const [scope, setScope] = useState<RecordScope>({});
  const gurs = useGurs();
  const options = useMemo(() => propertyOptions(records, { building: t("building"), parcel: t("parcel") }), [records, t]);
  const days = useMemo(() => resultDays(records), [records]);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const picked = options.find((o) => o.value === scope.property) ?? null;
  const pickedKind = picked?.value.split(":")[0];
  const scoped = !!(picked || scope.day);
  const groups = groupResults(filterRecords(records, scope), filter);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [closedGroups, setClosedGroups] = useState<Set<string>>(new Set());
  const mobile = useMediaQuery("(max-width: 640px)");
  const [viewPref, setViewPref] = useState<string>(() => localStorage.getItem(VIEW_KEY) ?? "cards");
  const view = mobile ? "cards" : viewPref;
  const sections = useMemo(() => buildingGroups(groups, { building: t("building"), parcels: t("parcelsGroup") }), [groups, t]);
  const allOpen = groups.length > 0 && groups.every((g) => expanded.has(g.record.key));
  const burdened = groups.filter((g) => g.record.extract.pending || (g.record.extract.rights ?? []).some((r) => r.category === "mortgage")).length;
  const summary = `${groups.length} ${t("summaryProps")} · ${burdened} ${t("summaryMortgaged")}`;
  const openPdf = async (r: ResultRecord) => {
    const bytes = (await store.pdfs([r.key])).get(r.key);
    if (!bytes) return;
    const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: "application/pdf" }));
    window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 120_000);
  };

  const toggle = (record: ResultRecord) => {
    if (!expanded.has(record.key) && record.changes?.items.length && !record.changes.seen) void store.acknowledge([record.key]);
    setExpanded((e) => { const n = new Set(e); if (n.has(record.key)) n.delete(record.key); else n.add(record.key); return n; });
  };
  const select = (r: ResultRecord, on: boolean) => setSelected((x) => { const n = new Set(x); if (on) n.add(r.key); else n.delete(r.key); return n; });
  const targets = selected.size ? records.filter(r => selected.has(r.key)) : groups.map(g => g.record);
  const action = t(selected.size ? "exportChecked" : picked && !scope.day && !filter.trim() ? (pickedKind === "building" ? "exportThisBuilding" : "exportThisParcel")
    : scoped || filter.trim() ? "exportShown" : "exportLibrary");
  const title = selected.size ? action : [picked?.label.replace(/ \(\d+\)$/, ""), scope.day].filter(Boolean).join(" · ") || action;
  const linkedParcels = !selected.size && pickedKind === "building" ? async () => {
    const [, ko, n] = picked!.value.split(":");
    const keys = new Set((await gurs.buildingParcels(Number(ko), Number(n))).map((p) => `parcel:${p.koId}:${p.number}`));
    return records.filter((r) => keys.has(r.key));
  } : undefined;
  return (
      <Stack gap="sm" data-testid="results-panel">
        {records.length > 0 && (
          <TextInput size="sm" leftSection={<IconSearch size={14} />} placeholder={t("resultsFilter")}
            aria-label={t("resultsFilter")} value={filter} onChange={(e) => setFilter(e.currentTarget.value)} />
        )}
        {records.length > 0 && (
          <Group gap="xs" wrap="wrap" align="flex-end" data-testid="results-scope">
            <Select size="xs" style={{ flex: 1, minWidth: 220 }} label={t("scopeProperty")} placeholder={t("scopePropertyHint")} data={options} searchable clearable
              nothingFoundMessage={t("resultsNoMatch")} value={picked?.value ?? null}
              onChange={(v) => { setSelected(new Set()); setScope((x) => ({ ...x, property: v })); }} />
            <Select size="xs" w={170} label={t("scopeDay")} placeholder={t("scopeAll")} clearable
              data={days.map(([d, n]) => ({ value: d, label: `${d.split("-").reverse().join(". ")} (${n})` }))}
              value={scope.day ?? null} onChange={(v) => setScope((x) => ({ ...x, day: v }))} />
            {scoped && <Button size="xs" variant="subtle" color="gray" onClick={() => { setScope({}); setSelected(new Set()); }}>{t("scopeClear")}</Button>}
          </Group>
        )}
        {records.length > 0 && (
          <Group gap="xs">
            <ExportControl targets={targets} label={action} title={title} additional={linkedParcels} download={download}/>
            {!!selected.size && <><Button size="xs" variant="subtle" onClick={() => setSelected(new Set())}>{t("uncheckAll")}</Button>
              <Button size="xs" variant="subtle" color="red" onClick={async () => {const keys = targets.map(r => r.key); if (keys.length && window.confirm(`${t("deleteExtracts")} (${keys.length})?\n${t("deleteExtractsWarning")}`)) { await store.remove(keys); setSelected(new Set()); }}}>{t("deleteExtracts")} ({targets.length})</Button></>}
            <RecheckButton records={targets} />
          </Group>
        )}
        {records.length === 0 ? (
          <Text c="dimmed" size="sm">{t("resultsEmptyHint")}</Text>
        ) : groups.length === 0 ? (
          <Text c="dimmed" size="sm">{t("resultsNoMatch")}</Text>
        ) : (
          <Stack gap="xs" data-testid="results-list">
            <Group justify="space-between" gap="xs">
              <Text size="sm" c="dimmed" data-testid="results-summary">{summary}</Text>
              {!mobile && <SegmentedControl size="xs" value={view} onChange={(v) => { setViewPref(v); localStorage.setItem(VIEW_KEY, v); }}
                data={[{ value: "cards", label: t("viewCards") }, { value: "table", label: t("viewTable") }]} />}
              <Button size="compact-xs" variant="subtle" onClick={() => setExpanded(allOpen ? new Set() : new Set(groups.map((g) => g.record.key)))}>
                {allOpen ? t("collapseAll") : t("expandAll")}
              </Button>
            </Group>
            {view === "table" ? (
              <ResultsTable groups={groups} expanded={filter.trim() ? new Set(groups.map((g) => g.record.key)) : expanded} onToggle={toggle}
                selected={selected} onSelect={select} onOpenProperty={onOpenProperty} onOpenPdf={(r) => void openPdf(r)} onRemove={(r) => void store.remove([r.key])} />
            ) : sections.map((sec) => {
              const closed = closedGroups.has(sec.key);
              const burd = sec.items.filter((g) => isBurdened(g.record)).length;
              return (
                <Stack gap={4} key={sec.key} data-testid="result-building">
                  <UnstyledButton data-testid="building-head" aria-expanded={!closed} onClick={() => setClosedGroups((c) => { const n = new Set(c); if (n.has(sec.key)) n.delete(sec.key); else n.add(sec.key); return n; })}
                    style={{ display: "flex", alignItems: "center", gap: 6, marginTop: 4 }}>
                    {closed ? <IconRight size={16} /> : <IconDown size={16} />}
                    <Text size="sm" fw={700}>{sec.title} ({sec.items.length})</Text>
                    {burd > 0 && <Text size="xs" c="red.7">· {burd} {t("summaryMortgaged")}</Text>}
                  </UnstyledButton>
                  {!closed && sec.items.map(({ record, owners }) => (
                    <ResultRow key={record.key} record={record} owners={owners} label={sec.key === "other" ? record.extract.property.label : shortLabel(record, t("building"))}
                      open={!!filter.trim() || expanded.has(record.key)} onToggle={() => toggle(record)}
                      selected={selected.has(record.key)} onSelect={select}
                      onOpenProperty={onOpenProperty} onOpenPdf={(r) => void openPdf(r)} onRemove={(r) => void store.remove([r.key])} />
                  ))}
                </Stack>
              );
            })}
          </Stack>
        )}
      </Stack>
  );
}
