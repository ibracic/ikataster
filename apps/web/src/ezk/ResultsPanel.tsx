import { useMemo, useState } from "react";
import {
  Modal, ActionIcon, Alert, Badge, Button, Select, FileButton, Group, Loader, Paper, ScrollArea, Stack, Table, Text, TextInput, UnstyledButton,
} from "@mantine/core";
import { IconDownload, IconFileSpreadsheet, IconFileTypePdf, IconSearch, IconX } from "@tabler/icons-react";
import { useI18n, type MsgKey } from "../i18n";
import { useResults } from "./useResults";
import { SavedLists } from "./SavedLists";
import { useLiveQuery } from "dexie-react-hooks";
import { useCart } from "../cart/useCart";
import { filterRecords, groupResults, resultDays, type RecordScope, type ResultRecord } from "./results";
import { ResultCard } from "./ResultCard";
import { RecheckButton } from "./RecheckButton";
import { addPdfFiles, type AddFilesResult } from "./addFiles";
import type { EzkExtract } from "./types";

interface Props {
  onOpenProperty?: (r: ResultRecord) => void;
  /** Injected in tests (pdf.js does not run in jsdom). */
  parse?: (bytes: Uint8Array) => Promise<EzkExtract>;
  /** Injected in tests; defaults to a browser download. */
  download?: (fileName: string, bytes: Uint8Array, mime: string) => void;
}

function browserDownload(fileName: string, bytes: Uint8Array, mime: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  const a = document.createElement("a");
  a.href = url; a.download = fileName; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const REASON: Record<string, MsgKey> = {
  notPdf: "ezkNotPdf", tooLarge: "ezkTooLarge", tooManyPages: "ezkTooManyPages", notEzk: "ezkNotEzk", unsupported: "ezkUnsupported",
};


export function ResultsPanel({ onOpenProperty, parse, download = browserDownload }: Props) {
  const { t } = useI18n();
  const { store, records } = useResults();
  const [filter, setFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<AddFilesResult | null>(null);
  const [scope, setScope] = useState<RecordScope>({});
  const kos = useMemo(() => {
    const m = new Map<number, string>();
    for (const r of records) { const ko = Number(r.key.split(":")[1]); if (!m.has(ko)) m.set(ko, r.extract.property.koName ?? ""); }
    return [...m].sort((a, b) => a[0] - b[0]).map(([ko, name]) => ({ value: String(ko), label: `${ko} ${name}`.trim() }));
  }, [records]);
  const days = useMemo(() => resultDays(records), [records]);
  const lists = useLiveQuery(() => store.savedLists(), [store]) ?? [];
  const [listId, setListId] = useState<string | null>(null);
  const active = lists.find((l) => l.id === listId) ?? null;
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const inList = active ? new Set(active.keys) : null;
  const scoped = !!(active || scope.ko != null || scope.number?.trim() || scope.day);
  const groups = groupResults(filterRecords(inList ? records.filter((r) => inList.has(r.key)) : records, scope), filter);
  const cart = useCart();
  const [exporting, setExporting] = useState(false);
  const [exported, setExported] = useState<{ missing: string[] } | null>(null);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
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

  const targets = selected.size ? records.filter(r => selected.has(r.key)) : groups.map(g => g.record);
  const action = t(selected.size ? "exportChecked" : scoped || filter.trim() ? "exportShown" : "exportLibrary");
  const [preview,setPreview] = useState<{rows: ResultRecord[], title: string} | null>(null);
  const doExport = async (kind: "zip" | "xlsx") => {
    if (!preview?.rows.length) return;
    setExporting(true);
    try {
      const ex = await import("../export");
      const recs = preview.rows;
      const date = new Date().toISOString().slice(0, 10);
      const values = await (await import("../values/forRecords")).valuesForRecords(recs).catch(() => new Map<string, number>());
      if (kind === "zip") {
        const pdfs = await store.pdfs(recs.map((r) => r.key));
        const geometries = new Map(cart.items.map((i) => [i.key, i.geometry]));
        const r = await ex.buildExportZip(recs, { date, pdfs, geometries, values });
        download(r.fileName, r.zip, "application/zip");
        setExported({ missing: r.missingPdf });
      } else {
        const bytes = await ex.toXlsx([{ name: "Izpiski", table: ex.extractTable(recs) }, { name: "Lastniki", table: ex.ownerTable(recs, undefined, values) }, { name: "Bremena", table: ex.rightsTable(recs) }]);
        download(`ikataster-izvoz-${date}.xlsx`, bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        setExported({ missing: [] });
      }
    } finally { setExporting(false); setPreview(null); }
  };

  const onFiles = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    try { setLast(await addPdfFiles(files, store, parse)); } finally { setBusy(false); }
  };

  return (
      <Stack gap="sm" data-testid="results-panel">
        <Text size="sm" c="dimmed">{t("resultsHelp")}</Text>
        <Group gap="sm" wrap="wrap">
          <FileButton multiple accept="application/pdf,.pdf" onChange={(f) => void onFiles(f)}>
            {(props) => <Button {...props} size="sm" leftSection={busy ? <Loader size={14} /> : <IconFileTypePdf size={16} />} disabled={busy}>{busy ? t("resultsReading") : t("resultsAdd")}</Button>}
          </FileButton>
          {records.length > 0 && (
            <TextInput style={{ flex: 1, minWidth: 200, maxWidth: "100%" }} size="sm" leftSection={<IconSearch size={14} />} placeholder={t("resultsFilter")}
              aria-label={t("resultsFilter")} value={filter} onChange={(e) => setFilter(e.currentTarget.value)} />
          )}
        </Group>
        {records.length > 0 && (
          <Group gap="xs" wrap="wrap" align="flex-end" data-testid="results-scope">
            <Select size="xs" w={200} label={t("listFilter")} placeholder={t("scopeAll")} clearable
              data={lists.map((l) => ({ value: l.id, label: `${l.name} (${l.keys.length})` }))} value={active?.id ?? null} onChange={setListId} />
            <Select size="xs" w={200} label={t("scopeKo")} placeholder={t("scopeAll")} data={kos} searchable clearable
              value={scope.ko != null ? String(scope.ko) : null} onChange={(v) => setScope((x) => ({ ...x, ko: v ? Number(v) : null }))} />
            <TextInput size="xs" w={170} label={t("scopeNumber")} placeholder="572 / 572/4" value={scope.number ?? ""}
              onChange={(e) => { const v = e.currentTarget.value; setScope((x) => ({ ...x, number: v })); }} />
            <Select size="xs" w={170} label={t("scopeDay")} placeholder={t("scopeAll")} clearable
              data={days.map(([d, n]) => ({ value: d, label: `${d.split("-").reverse().join(". ")} (${n})` }))}
              value={scope.day ?? null} onChange={(v) => setScope((x) => ({ ...x, day: v }))} />
            {scoped && <Button size="xs" variant="subtle" color="gray" onClick={() => { setScope({}); setListId(null); }}>{t("scopeClear")}</Button>}
          </Group>
        )}
        {records.length > 0 && (
          <Group gap="xs">
            <Button size="xs" leftSection={<IconDownload size={14}/>} disabled={!targets.length} onClick={() => setPreview({rows:targets,title:selected.size ? action : active?.name ?? action})}>{action} ({targets.length})</Button>
            <Modal opened={!!preview} onClose={() => !exporting && setPreview(null)} title={t("exportPreview")} centered>
              {preview && <Stack data-testid="export-preview"><Text fw={700}>{preview.title}</Text><Text>{t("exportCount")}: {preview.rows.length} · PDF: {preview.rows.filter(r=>r.hasPdf).length}</Text>
              <ScrollArea.Autosize mah={240}>{preview.rows.map(r=><Text key={r.key} size="sm">{r.extract.property.label}</Text>)}</ScrollArea.Autosize>
              <Group><Button loading={exporting} onClick={()=>void doExport("xlsx")}>{t("exportXlsx")}</Button><Button loading={exporting} variant="light" onClick={()=>void doExport("zip")}>{t("exportZip")}</Button></Group></Stack>}
            </Modal>
            <RecheckButton records={records} />
          </Group>
        )}
        {records.length > 0 && (
          <SavedLists store={store} lists={lists} active={active} onActive={setListId} visibleKeys={groups.map((g) => g.record.key)}
            selected={selected} onSelected={setSelected} />
        )}
        {exported && (
          <Alert color={exported.missing.length ? "orange" : "teal"} p="xs" withCloseButton onClose={() => setExported(null)} data-testid="export-report">
            <Text size="sm">{t("exportDone")}</Text>
            {exported.missing.length > 0 && <Text size="sm">{t("exportMissingPdf")}: {exported.missing.join(", ")}</Text>}
          </Alert>
        )}
        {last && (last.added > 0 || last.failed.length > 0) && (
          <Alert color={last.failed.length ? "orange" : "teal"} p="xs" withCloseButton onClose={() => setLast(null)} data-testid="results-report">
            <Text size="sm">{t("resultsAdded")}: {last.added}</Text>
            {last.failed.map((f) => (
              <Text size="sm" key={f.name}>{t("resultsFailed")}: {f.name} – {t(REASON[f.reason] ?? "ezkUnknown")}</Text>
            ))}
          </Alert>
        )}
        {records.length === 0 ? (
          <Text c="dimmed" size="sm">{t("resultsEmpty")}</Text>
        ) : groups.length === 0 ? (
          <Text c="dimmed" size="sm">{t("resultsNoMatch")}</Text>
        ) : (
          <Stack gap="xs" data-testid="results-list">
            <Group justify="space-between" gap="xs">
              <Text size="sm" c="dimmed" data-testid="results-summary">{summary}</Text>
              <Button size="compact-xs" variant="subtle" onClick={() => setExpanded(allOpen ? new Set() : new Set(groups.map((g) => g.record.key)))}>
                {allOpen ? t("collapseAll") : t("expandAll")}
              </Button>
            </Group>
            {groups.map(({ record, owners }) => (
              <ResultCard key={record.key} record={record} owners={owners}
                open={!!filter.trim() || expanded.has(record.key)}
                onToggle={() => {
                  if (!expanded.has(record.key) && record.changes?.items.length && !record.changes.seen) void store.acknowledge([record.key]);
                  setExpanded((e) => { const n = new Set(e); if (n.has(record.key)) n.delete(record.key); else n.add(record.key); return n; });
                }}
                selected={selected.has(record.key)}
                onSelect={(r, on) => setSelected((x) => { const n = new Set(x); if (on) n.add(r.key); else n.delete(r.key); return n; })}
                onOpenProperty={onOpenProperty} onOpenPdf={(r) => void openPdf(r)} onRemove={(r) => void store.remove([r.key])} />
            ))}
          </Stack>
        )}
      </Stack>
  );
}
