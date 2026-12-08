import {useState} from "react";
import {Alert,Button,Checkbox,Group,Modal,ScrollArea,Stack,Text} from "@mantine/core";
import {useI18n} from "../i18n";
import {useCart} from "../cart/useCart";
import {useResults} from "./useResults";
import {useGurs} from "../gurs/instance";
import {exportFileName} from "../export";
const exportFileNameSync=(r:ResultRecord[])=>exportFileName(r,new Date().toISOString().slice(0,10));
import type {ResultRecord} from "./results";
function browserDownload(fileName: string, bytes: Uint8Array, mime: string) {
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: mime }));
  const a = document.createElement("a");
  a.href = url; a.download = fileName; a.rel = "noopener";
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function ExportControl({targets,title,label,additional,download=browserDownload}:{targets:ResultRecord[],title:string,label:string,additional?:()=>Promise<ResultRecord[]>,download?:typeof browserDownload}) {
 const {t}=useI18n();const {store}=useResults(); const cart=useCart(); const gurs=useGurs();
 const [preview,setPreview]=useState<{rows:ResultRecord[],extra:ResultRecord[],title:string}|null>(null);
 const [extra,setExtra]=useState(new Set<string>());
 const [exporting,setExporting]=useState(false);const [exported,setExported]=useState<{missing:string[]}|null>(null);
 const rows=preview?[...preview.rows,...preview.extra.filter(r=>extra.has(r.key))]:[];
 const base=rows.length?exportFileNameSync(rows):"ikataster";
  const doExport = async (kind: "zip" | "xlsx") => {
    if (!preview?.rows.length) return;
    setExporting(true);
    try {
      const ex = await import("../export");
      const recs = rows;
      const date = new Date().toISOString().slice(0, 10);
      const values = await (await import("../values/forRecords")).valuesForRecords(recs).catch(() => new Map<string, number>());
      const cadastre = await ex.cadastreForRecords(recs, gurs).catch(() => new Map());
      if (kind === "zip") {
        const pdfs = await store.pdfs(recs.map((r) => r.key));
        const geometries = new Map(cart.items.map((i) => [i.key, i.geometry]));
        const r = await ex.buildExportZip(recs, { date, pdfs, geometries, values, cadastre });
        download(`${base}.zip`, r.zip, "application/zip");
        setExported({ missing: r.missingPdf });
      } else {
        const bytes = await ex.toXlsx([{ name: "Izpiski", table: ex.extractTable(recs) }, { name: "Lastniki", table: ex.ownerTable(recs, undefined, values, cadastre) }, { name: "Bremena", table: ex.rightsTable(recs) }]);
        download(`${base}.xlsx`, bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        setExported({ missing: [] });
      }
    } finally { setExporting(false); setPreview(null); }
  };

return <><Button size="xs" disabled={!targets.length} onClick={async()=>{setExtra(new Set());setPreview({rows:targets,title,extra:additional?await additional().catch(()=>[]):[]})}}>{label} ({targets.length})</Button>            <Modal opened={!!preview} onClose={() => !exporting && setPreview(null)} title={t("exportPreview")} centered>
              {preview && <Stack data-testid="export-preview"><Text fw={700}>{preview.title}</Text><Text>{t("exportCount")}: {rows.length} · PDF: {rows.filter(r=>r.hasPdf).length}</Text>
              <Text size="xs" c="dimmed">{base}.xlsx / .zip</Text>
              {preview.extra.map(r=><Checkbox key={r.key} label={`${t("includeParcel")}: ${r.extract.property.label}`} checked={extra.has(r.key)} onChange={()=>setExtra(old=>{const n=new Set(old);if(!n.delete(r.key)) n.add(r.key);return n})}/>)}
              <ScrollArea.Autosize mah={240}>{rows.map(r=><Text key={r.key} size="sm">{r.extract.property.label}</Text>)}</ScrollArea.Autosize>
              <Group><Button loading={exporting} onClick={()=>void doExport("xlsx")}>{t("exportXlsx")}</Button><Button loading={exporting} variant="light" onClick={()=>void doExport("zip")}>{t("exportZip")}</Button></Group></Stack>}
            </Modal>
        {exported && (
          <Alert color={exported.missing.length ? "orange" : "teal"} p="xs" withCloseButton onClose={() => setExported(null)} data-testid="export-report">
            <Text size="sm">{t("exportDone")}</Text>
            {exported.missing.length > 0 && <Text size="sm">{t("exportMissingPdf")}: {exported.missing.join(", ")}</Text>}
          </Alert>
        )}
</>;
}
