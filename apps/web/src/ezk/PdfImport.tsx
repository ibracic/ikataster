import { useState } from "react";
import { Alert, Button, FileButton, Loader, Stack, Text } from "@mantine/core";
import { IconFileTypePdf } from "@tabler/icons-react";
import { useI18n, type MsgKey } from "../i18n";
import { useResults } from "./useResults";
import { addPdfFiles, type AddFilesResult } from "./addFiles";
import type { EzkExtract } from "./types";

const REASON: Record<string, MsgKey> = {
  notPdf: "ezkNotPdf", tooLarge: "ezkTooLarge", tooManyPages: "ezkTooManyPages", notEzk: "ezkNotEzk", unsupported: "ezkUnsupported",
};

/** Manual import of e-ZK extract PDFs obtained outside the extension (e.g. on iPhone). */
export function PdfImport({ parse }: { parse?: (bytes: Uint8Array) => Promise<EzkExtract> }) {
  const { t } = useI18n();
  const { store } = useResults();
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<AddFilesResult | null>(null);
  const onFiles = async (files: File[]) => {
    if (!files.length) return;
    setBusy(true);
    try { setLast(await addPdfFiles(files, store, parse)); } finally { setBusy(false); }
  };
  return (
    <Stack gap="xs">
      <FileButton multiple accept="application/pdf,.pdf" onChange={(f) => void onFiles(f)}>
        {(props) => <Button {...props} size="sm" variant="light" style={{ alignSelf: "flex-start" }} leftSection={busy ? <Loader size={14} /> : <IconFileTypePdf size={16} />} disabled={busy}>{busy ? t("resultsReading") : t("resultsAdd")}</Button>}
      </FileButton>
      {last && (last.added > 0 || last.failed.length > 0) && (
        <Alert color={last.failed.length ? "orange" : "teal"} p="xs" withCloseButton onClose={() => setLast(null)} data-testid="results-report">
          <Text size="sm">{t("resultsAdded")}: {last.added}</Text>
          {last.failed.map((f) => <Text size="sm" key={f.name}>{t("resultsFailed")}: {f.name} – {t(REASON[f.reason] ?? "ezkUnknown")}</Text>)}
        </Alert>
      )}
    </Stack>
  );
}
