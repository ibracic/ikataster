import { useEffect, useMemo, useState } from "react";
import { Checkbox, Table, Text, UnstyledButton } from "@mantine/core";
import { IconChevronDown, IconChevronRight } from "@tabler/icons-react";
import { useI18n, type MsgKey } from "../i18n";
import { valuesForRecords } from "../values/forRecords";
import { ChangesBadge } from "./ChangesNote";
import { Chips, ResultActions, ResultDetails, Value, ownersLine } from "./ResultCard";
import { fmtDay } from "./RightsList";
import { compareProperty, type ResultGroup, type ResultRecord } from "./results";

type Col = "property" | "owners" | "burdens" | "value" | "date";
const COLS: { col: Col; key: MsgKey; desc?: boolean }[] = [
  { col: "property", key: "colProperty" }, { col: "owners", key: "colOwners" }, { col: "burdens", key: "colBurdens", desc: true },
  { col: "value", key: "colValue", desc: true }, { col: "date", key: "extractDate", desc: true },
];
const weight = (r: ResultRecord) => (r.extract.pending ? 1000 : 0) + (r.extract.rights ?? []).reduce((s, x) => s + (x.category === "mortgage" ? 10 : 1), 0);

interface Props {
  groups: ResultGroup[];
  expanded: Set<string>;
  onToggle: (r: ResultRecord) => void;
  selected: Set<string>;
  onSelect: (r: ResultRecord, on: boolean) => void;
  onOpenProperty?: (r: ResultRecord) => void;
  onOpenPdf: (r: ResultRecord) => void;
  onRemove: (r: ResultRecord) => void;
}

/** Desktop table view of downloaded extracts, sortable by column. */
export function ResultsTable({ groups, expanded, onToggle, selected, onSelect, onOpenProperty, onOpenPdf, onRemove }: Props) {
  const { t } = useI18n();
  const [sort, setSort] = useState<{ col: Col; dir: 1 | -1 }>({ col: "property", dir: 1 });
  const [values, setValues] = useState<Map<string, number>>(new Map());
  const records = useMemo(() => groups.map((g) => g.record), [groups]);
  useEffect(() => {
    if (sort.col !== "value") return;
    let live = true;
    void valuesForRecords(records).then((v) => live && setValues(v)).catch(() => {});
    return () => { live = false; };
  }, [sort.col, records]);
  const rows = useMemo(() => {
    const own = (g: ResultGroup) => ownersLine(g.owners, t("ownerOf"));
    const cmp: Record<Col, (a: ResultGroup, b: ResultGroup) => number> = {
      property: (a, b) => compareProperty(a.record, b.record),
      owners: (a, b) => own(a).localeCompare(own(b), "sl"),
      burdens: (a, b) => weight(a.record) - weight(b.record),
      value: (a, b) => (values.get(a.record.key) ?? -1) - (values.get(b.record.key) ?? -1),
      date: (a, b) => (a.record.extract.createdAt ?? "").localeCompare(b.record.extract.createdAt ?? ""),
    };
    return [...groups].sort((a, b) => sort.dir * cmp[sort.col](a, b) || compareProperty(a.record, b.record));
  }, [groups, sort, values, t]);
  const head = (c: (typeof COLS)[number]) => (
    <Table.Th key={c.col}>
      <UnstyledButton fz="sm" fw={600} onClick={() => setSort((s) => (s.col === c.col ? { col: c.col, dir: (-s.dir) as 1 | -1 } : { col: c.col, dir: c.desc ? -1 : 1 }))}>
        {t(c.key)}{sort.col === c.col ? (sort.dir === 1 ? " ▲" : " ▼") : ""}
      </UnstyledButton>
    </Table.Th>
  );
  return (
    <Table.ScrollContainer minWidth={760}>
      <Table verticalSpacing={4} fz="sm" highlightOnHover data-testid="results-table">
        <Table.Thead><Table.Tr><Table.Th w={28} />{COLS.map(head)}<Table.Th w={90} /></Table.Tr></Table.Thead>
        <Table.Tbody>
          {rows.map(({ record, owners }) => {
            const open = expanded.has(record.key);
            const p = record.extract.property;
            return [
              <Table.Tr key={record.key} data-testid="results-row">
                <Table.Td><Checkbox size="xs" checked={selected.has(record.key)} onChange={(e) => onSelect(record, e.currentTarget.checked)} aria-label={`${t("listSelect")} ${p.label}`} /></Table.Td>
                <Table.Td>
                  <UnstyledButton onClick={() => onToggle(record)} aria-expanded={open} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                    {open ? <IconChevronDown size={14} /> : <IconChevronRight size={14} />}<Text size="sm" fw={600} style={{ whiteSpace: "nowrap" }}>{p.label}</Text>
                  </UnstyledButton>
                </Table.Td>
                <Table.Td data-testid="row-owner" style={{ maxWidth: 280 }}><Text size="sm" truncate>{ownersLine(owners, t("ownerOf"))}</Text></Table.Td>
                <Table.Td><div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}><ChangesBadge record={record} /><Chips record={record} size="xs" /></div></Table.Td>
                <Table.Td><Value record={record} /></Table.Td>
                <Table.Td style={{ whiteSpace: "nowrap" }}>{fmtDay(record.extract.createdAt)}</Table.Td>
                <Table.Td><ResultActions record={record} onOpenProperty={onOpenProperty} onOpenPdf={onOpenPdf} onRemove={onRemove} value={false} /></Table.Td>
              </Table.Tr>,
              open && <Table.Tr key={`${record.key}-d`}><Table.Td /><Table.Td colSpan={6}><ResultDetails record={record} owners={owners} meta /></Table.Td></Table.Tr>,
            ];
          })}
        </Table.Tbody>
      </Table>
    </Table.ScrollContainer>
  );
}
