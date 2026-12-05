/**
 * نموذج تقرير الجرد المالي — أنواع وتحقق فقط، بلا أي محتوى.
 *
 * محتوى التقرير **لا** يوجد في المستودع ولا في حزمة العميل: يُحفظ في مصدر خاص
 * (حاوية Supabase Storage خاصة) وتُجلبه دالة Edge خادمية بعد التحقق من الجلسة
 * والدور والصلاحية. هذا الملف يحتوي شكل البيانات وقارئها فقط، فلا يُسرّب شيئاً
 * ولا يخترع محتوى عند غيابه.
 */

export type InventoryBlock =
  | { kind: 'paragraph'; text: string }
  | { kind: 'bullets'; items: ReadonlyArray<string> }
  | { kind: 'ordered'; items: ReadonlyArray<string> }
  | {
      kind: 'table';
      columns: ReadonlyArray<string>;
      rows: ReadonlyArray<ReadonlyArray<string>>;
      note?: string;
    }
  | { kind: 'code'; language: string; text: string }
  | { kind: 'callout'; tone: 'info' | 'warn'; text: string };

export interface InventorySection {
  id: string;
  title: string;
  blocks: ReadonlyArray<InventoryBlock>;
}

export interface FinancialInventory {
  title: string;
  subtitle: string;
  reference: ReadonlyArray<{ label: string; value: string }>;
  sections: ReadonlyArray<InventorySection>;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function parseBlock(value: unknown): InventoryBlock | null {
  if (!isRecord(value)) return null;
  const kind = readString(value.kind);
  switch (kind) {
    case 'paragraph': {
      const text = readString(value.text);
      return text === null ? null : { kind, text };
    }
    case 'bullets':
    case 'ordered': {
      if (!Array.isArray(value.items)) return null;
      const items = value.items.map(readString);
      if (items.some((item) => item === null)) return null;
      return { kind, items: items as string[] };
    }
    case 'table': {
      if (!Array.isArray(value.columns) || !Array.isArray(value.rows)) return null;
      const columns = value.columns.map(readString);
      if (columns.length === 0 || columns.some((column) => column === null)) return null;
      const rows: string[][] = [];
      for (const row of value.rows) {
        if (!Array.isArray(row)) return null;
        const cells = row.map(readString);
        if (cells.length !== columns.length || cells.some((cell) => cell === null)) return null;
        rows.push(cells as string[]);
      }
      const note = readString(value.note);
      return {
        kind,
        columns: columns as string[],
        rows,
        ...(note === null ? {} : { note }),
      };
    }
    case 'code': {
      const language = readString(value.language);
      const text = readString(value.text);
      return language === null || text === null ? null : { kind, language, text };
    }
    case 'callout': {
      const tone = value.tone === 'warn' ? 'warn' : value.tone === 'info' ? 'info' : null;
      const text = readString(value.text);
      return tone === null || text === null ? null : { kind, tone, text };
    }
    default:
      return null;
  }
}

function parseSection(value: unknown): InventorySection | null {
  if (!isRecord(value)) return null;
  const id = readString(value.id);
  const title = readString(value.title);
  if (id === null || title === null || !Array.isArray(value.blocks)) return null;
  const blocks: InventoryBlock[] = [];
  for (const rawBlock of value.blocks) {
    const block = parseBlock(rawBlock);
    if (block === null) return null;
    blocks.push(block);
  }
  if (blocks.length === 0) return null;
  return { id, title, blocks };
}

/**
 * قراءة تقرير قادم من المصدر الخاص: تُقبل الغلاف `{ report: ... }` أو الكائن
 * مباشرة. أي شكل غير صالح → null (فلا يُعرض محتوى غير متحقق، ولا محتوى مخترع).
 */
export function parseFinancialInventory(value: unknown): FinancialInventory | null {
  if (!isRecord(value)) return null;
  const source = isRecord(value.report) ? value.report : value;

  const title = readString(source.title);
  const subtitle = readString(source.subtitle);
  if (title === null || subtitle === null) return null;

  if (!Array.isArray(source.reference) || !Array.isArray(source.sections)) return null;

  const reference: Array<{ label: string; value: string }> = [];
  for (const item of source.reference) {
    if (!isRecord(item)) return null;
    const label = readString(item.label);
    const entry = readString(item.value);
    if (label === null || entry === null) return null;
    reference.push({ label, value: entry });
  }
  if (reference.length === 0) return null;

  const sections: InventorySection[] = [];
  for (const rawSection of source.sections) {
    const section = parseSection(rawSection);
    if (section === null) return null;
    sections.push(section);
  }
  if (sections.length === 0) return null;

  return { title, subtitle, reference, sections };
}
