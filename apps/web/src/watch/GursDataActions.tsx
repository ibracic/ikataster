import { useEffect, useState } from "react";
import { Alert, Button, Group, Modal, Progress, Stack, Text, Tooltip } from "@mantine/core";
import { IconEye, IconEyeCheck, IconTableExport } from "@tabler/icons-react";
import { useLiveQuery } from "dexie-react-hooks";
import { useI18n } from "../i18n";
import { useGurs } from "../gurs/instance";
import { ValuesContext, valuesInstance } from "../values";
import { useContext } from "react";
import { browserDownload } from "../ezk/ExportControl";
import { collectRows, gursTable, type GursRow } from "./gursRows";
import { resolveTargets, startWatch } from "./check";
import { useWatches } from "./instance";
import type { WatchSource } from "./store";
import { copyDate, fmtDate, useCopyDate } from "./useCopyDate";

const XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";
export const safeName = (s: string) => s.replace(/[\\/:*?"<>|]+/g, "-").replace(/\s+/g, "_").replace(/_+/g, "_").slice(0, 80);

interface Props {
  /** Shown in the preview and as the watch name, e.g. "657 MARIBOR GRAD · stavba 810". */
  title: string;
  source: WatchSource;
  kos?: Map<number, string>;
  download?: typeof browserDownload;
}

/** GURS-only data for what the panel shows: Excel export and watching for changes (no land register). */
export function GursDataActions({ title, source, kos, download = browserDownload }: Props) {
  const { t, lang } = useI18n();
  const gurs = useGurs();
  const valuesCtx = useContext(ValuesContext);
  const date = useCopyDate();
  const { store } = useWatches();
  const watched = useLiveQuery(() => store.find(source), [store, JSON.stringify(source)]);
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<GursRow[] | null>(null);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [started, setStarted] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const empty = source.type === "targets" && !source.targets.length;
  useEffect(() => setStarted(false), [JSON.stringify(source)]);

  const opts = (signal?: AbortSignal) => ({ kos, values: (ko: number) => (valuesCtx ?? valuesInstance()).get(ko), onProgress: (d: number, n: number) => setProgress(Math.round((100 * d) / n)), signal });
  useEffect(() => {
    if (!open) return;
    const ctl = new AbortController();
    setRows(null); setProgress(0);
    resolveTargets(gurs, source).then((ts) => collectRows(gurs, ts, opts(ctl.signal))).then((r) => { if (!ctl.signal.aborted) setRows(r); }).catch(() => { if (!ctl.signal.aborted) setRows([]); });
    return () => ctl.abort();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const file = `${safeName(title)}_GURS_${date || new Date().toISOString().slice(0, 10)}.xlsx`;
  const doExport = async () => {
    if (!rows) return;
    setBusy(true);
    try {
      const ex = await import("../export");
      download(file, await ex.toXlsx([{ name: "Podatki GURS", table: gursTable(rows) }]), XLSX);
      setOpen(false);
    } finally { setBusy(false); }
  };
  const watch = async () => {
    setBusy(true);
    setFailed(null); setProgress(0);
    try { await startWatch(store, gurs, { name: title, source }, { ...opts(), snapshot: copyDate() }); setStarted(true); }
    catch (e) { setFailed(String((e as Error)?.message ?? e)); }
    finally { setBusy(false); setProgress(0); }
  };
  const parts = rows?.filter((r) => r.kind === "part").length ?? 0;
  const parcels = rows?.filter((r) => r.kind === "parcel").length ?? 0;

  return (
    <Stack gap={6} data-testid="gurs-actions">
      <Group gap={6} justify="flex-end">
        <Button size="xs" variant="default" leftSection={<IconTableExport size={14} />} disabled={empty} onClick={() => setOpen(true)}>{t("gursExport")}</Button>
        {watched ? (
          <Tooltip label={t("watchOnHint")} withArrow multiline w={220}>
            <Button size="xs" variant="light" color="teal" leftSection={<IconEyeCheck size={14} />} style={{ cursor: "default" }}>{t("watchOn")}</Button>
          </Tooltip>
        ) : (
          <Button size="xs" variant="default" leftSection={<IconEye size={14} />} disabled={empty || !date || busy} onClick={() => void watch()} data-testid="watch-button">
            {busy && !open ? `${t("gursCollecting")} ${progress} %` : t("watchStart")}
          </Button>
        )}
      </Group>
      {failed && <Alert color="red" variant="light" p="xs" withCloseButton onClose={() => setFailed(null)} data-testid="watch-failed"><Text size="xs">{t("watchFailed")}: {failed}</Text></Alert>}
      {started && <Alert color="teal" variant="light" p="xs" withCloseButton onClose={() => setStarted(false)} data-testid="watch-started"><Text size="xs">{t("watchStarted")}</Text></Alert>}
      <Modal opened={open} onClose={() => !busy && setOpen(false)} title={t("gursExportTitle")} centered>
        <Stack data-testid="gurs-export-preview">
          <Text fw={700}>{title}</Text>
          <Text size="sm" c="dimmed">{t("gursExportHelp")}</Text>
          {!rows ? (
            <Stack gap={4}><Text size="sm">{t("gursCollecting")}</Text><Progress value={progress || 5} animated size="sm" /></Stack>
          ) : (
            <Text size="sm" data-testid="gurs-export-count">
              {t("gursRows")}: <b>{parts}</b>{parcels ? <> · {t("gursParcelRows")}: <b>{parcels}</b></> : null} · {t("gursState")}: {fmtDate(date, lang)}
            </Text>
          )}
          <Text size="xs" c="dimmed">{file}</Text>
          <Group><Button leftSection={<IconTableExport size={16} />} disabled={!rows?.length} loading={busy} onClick={() => void doExport()}>{t("exportXlsx")}</Button></Group>
        </Stack>
      </Modal>
    </Stack>
  );
}
