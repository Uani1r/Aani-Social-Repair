/**
 * عرض تقرير الجرد المالي — مكوّن عرض فقط (لا جلب ولا صلاحيات).
 *
 * المحتوى يأتي من النموذج المتحقق كما هو: العناوين والقوائم والجداول والأكواد.
 * لا يُخترع رقم ولا نتيجة، ولا يُنفّذ أي إجراء مالي.
 */

import type { InventoryBlock, InventorySection } from '../reportModel';

function Block({ block }: { block: InventoryBlock }) {
  switch (block.kind) {
    case 'paragraph':
      return <p className="text-sm leading-7 text-zinc-100">{block.text}</p>;
    case 'bullets':
      return (
        <ul className="list-disc pr-5 space-y-2 text-sm leading-7 text-zinc-100">
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
      );
    case 'ordered':
      return (
        <ol className="list-decimal pr-5 space-y-2 text-sm leading-7 text-zinc-100">
          {block.items.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ol>
      );
    case 'table':
      return (
        <div className="space-y-2">
          <div className="-mx-1 overflow-x-auto rounded-xl border border-zinc-800">
            <table className="w-full min-w-[560px] border-collapse text-right text-[13px] leading-6">
              <thead className="bg-zinc-900/80">
                <tr>
                  {block.columns.map((column) => (
                    <th key={column} scope="col" className="whitespace-nowrap p-3 font-bold text-zinc-200">
                      {column}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, rowIndex) => (
                  <tr key={`${rowIndex}-${row.join('|')}`} className="border-t border-zinc-800 align-top">
                    {row.map((cell, cellIndex) => (
                      <td
                        key={`${cellIndex}-${cell}`}
                        className={`p-3 ${cellIndex === 0 ? 'font-semibold text-white' : 'text-zinc-300'}`}
                      >
                        {cell}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {block.note ? (
            <p className="text-xs leading-6 text-amber-200/90">{block.note}</p>
          ) : null}
        </div>
      );
    case 'code':
      return (
        <pre
          dir="ltr"
          className="overflow-x-auto rounded-xl border border-zinc-800 bg-black/60 p-3 text-left text-[12px] leading-6 text-zinc-200"
        >
          <code>{block.text}</code>
        </pre>
      );
    case 'callout':
      return (
        <p
          className={`rounded-xl border p-3 text-sm leading-7 ${
            block.tone === 'warn'
              ? 'border-amber-700/60 bg-amber-950/30 text-amber-100'
              : 'border-zinc-700 bg-zinc-900/60 text-zinc-100'
          }`}
        >
          {block.text}
        </p>
      );
    default:
      return null;
  }
}

function Section({
  section,
  index,
  total,
}: {
  section: InventorySection;
  index: number;
  total: number;
}) {
  return (
    <section key={section.id} id={section.id} className="space-y-3 border-t border-zinc-800 pt-5">
      <h2 className="text-base font-bold leading-7 text-white">
        <span className="ml-2 text-xs font-normal text-zinc-500">
          {index} / {total}
        </span>
        {section.title}
      </h2>
      {section.blocks.map((block, blockIndex) => (
        <Block key={`${section.id}-${block.kind}-${blockIndex}`} block={block} />
      ))}
    </section>
  );
}

export default function InventoryReport({
  title,
  subtitle,
  reference,
  sections,
}: {
  title: string;
  subtitle: string;
  reference: ReadonlyArray<{ label: string; value: string }>;
  sections: ReadonlyArray<InventorySection>;
}) {
  return (
    <div className="space-y-5" data-testid="financial-inventory-report">
      <header className="space-y-3">
        <h1 className="text-xl font-bold leading-8 text-white">{title}</h1>
        <p className="text-sm leading-7 text-zinc-300">{subtitle}</p>
        <dl className="space-y-2 rounded-xl border border-zinc-800 bg-zinc-900/50 p-3">
          {reference.map((item) => (
            <div key={item.label} className="text-xs leading-6">
              <dt className="inline font-semibold text-zinc-200">{item.label}: </dt>
              <dd className="inline text-zinc-400">{item.value}</dd>
            </div>
          ))}
        </dl>
      </header>

      {sections.map((section, index) => (
        <Section key={section.id} section={section} index={index + 1} total={sections.length} />
      ))}
    </div>
  );
}
